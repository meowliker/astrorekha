import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabase-admin';
import { recentProfitWindow } from './profit-window';
import { shiftReportDate, reportingToday } from './profit-completion';
import { readProfitDays, reportDates, saveProfitDays } from './profit-day-store';
import { google } from 'googleapis';
import { GOOGLE_SPLIT_HOUR_NOTICE } from './google-ads-reporting-notices';
import { campaignNameKey, campaignNameMatches, trackingDayStartUtc, nextTrackingDayStartUtc, type TrackingCampaign, type TrackingDayMode } from './tracking-dashboard';
import type { AcquisitionFunnel as CoreFunnel } from './admin-acquisition';
type AcquisitionFunnel = CoreFunnel | 'us-astro-map';
import { acquisitionTags, acquisitionTouch, type Attribution } from './admin-acquisition';

// Direct, read-only access granted to the existing Google service account.
export const GOOGLE_ADS_CUSTOMERS = ['4870113996', '6752275511'] as const;
const API_VERSION = 'v26';
const HOUR = 3_600_000, DAY = 24 * HOUR;
type Metrics = { costMicros?: string; clicks?: string; impressions?: string };
type Row = {
  customer?: { id: string; descriptiveName: string; currencyCode: string; timeZone: string };
  campaign?: { id: string; name: string; status?: string; advertisingChannelType?: string };
  campaignBudget?: { amountMicros?: string };
  segments?: { date: string; hour?: number };
  landingPageView?: { unexpandedFinalUrl: string };
  adGroupAd?: { ad: { finalUrls?: string[] } };
  metrics?: Metrics;
};
type Snapshot = { customer: NonNullable<Row['customer']>; campaigns: Row[]; destinations: Row[]; landing: Row[]; hours: Row[]; fetchedAt: string };
export type SpendBounds = { min: number; max: number };
export type GoogleDayBounds = { total: SpendBounds; indian: SpendBounds };
export type GoogleAccountReport = {
  account: { id: string; name: string; currency: string; timezone: string; error?: string };
  campaigns: TrackingCampaign[];
  dailySpendInr: Record<string, { total: number; indian: number }>;
  dailyCostMicros?: Record<string, number>;
  dailySpendBounds?: Record<string, GoogleDayBounds>;
  unavailableDates?: string[];
  unavailableReasons?: Record<string, 'updating' | 'unattributed'>;
  hourlySpendInr: Record<string, Record<string, number[]>>;
  warnings: string[];
};
export type GoogleSpendReport = { failedAccountIds?: string[]; accounts: GoogleAccountReport[]; complete: boolean; warnings: string[]; fetchedAt: string };
const cache = new Map<string, { until: number; promise: Promise<Snapshot>; pending: boolean }>();
let auth: InstanceType<typeof google.auth.GoogleAuth> | undefined;

export function validateGoogleRange(start: string, end: string) {
  for (const value of [start, end]) if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Choose valid Google Ads report dates.');
  if (end < start || Date.parse(end) - Date.parse(start) >= 366 * DAY) throw new Error('Choose up to 366 days for Google Ads reporting.');
}
function shift(day: string, n: number) { return new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10); }
export function googleAccountDate(at: string | number, timezone: string) { return localParts(typeof at === 'number' ? at : Date.parse(at), timezone).date; }
export function googleAccountDayWindow(date: string, timezone: string) {
  const hours = [...googleClockHours(date, timezone).values()].flat();
  if (!hours.length) throw new Error('Google account calendar day is unavailable.');
  return {start:Math.min(...hours),end:Math.max(...hours)+HOUR};
}
function credentialAuth() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) throw new Error('Google Ads service-account credentials are not configured.');
  return auth ||= new google.auth.GoogleAuth({ credentials: { client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL, private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n') }, scopes: ['https://www.googleapis.com/auth/adwords'] });
}
async function search<T = Row>(customerId: string, query: string): Promise<T[]> {
  if (!(GOOGLE_ADS_CUSTOMERS as readonly string[]).includes(customerId)) throw new Error('Google Ads account is not configured.');
  const token = await credentialAuth().getAccessToken();
  const rows: T[] = []; let pageToken: string | undefined;
  for (let page = 0; page < 100; page++) {
    const response = await fetch(`https://googleads.googleapis.com/${API_VERSION}/customers/${customerId}/googleAds:search`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) }), signal: AbortSignal.timeout(20_000), cache: 'no-store',
    });
    const body = await response.json();
    if (!response.ok) {
      const code = body.error?.details?.flatMap((d: { errors?: { errorCode?: Record<string, string> }[] }) => d.errors || []).map((e: { errorCode?: Record<string, string> }) => Object.values(e.errorCode || {}).join(',')).join(',') || response.status;
      throw new Error(`Google Ads ${customerId}: ${code}. Check account access and Cloud API access.`);
    }
    rows.push(...(body.results || [])); pageToken = body.nextPageToken;
    if (!pageToken) return rows;
  }
  throw new Error('Google Ads report exceeds the pagination limit. Choose fewer dates.');
}
export function googleSpendReportsDisagree(landing: Row[], hours: Row[]) {
  const totals = (rows: Row[]) => {
    const result = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.campaign?.id}:${row.segments?.date}`;
      result.set(key, (result.get(key) || 0) + metric(row.metrics?.costMicros));
    }
    return result;
  };
  const a = totals(landing), b = totals(hours);
  return [...new Set([...a.keys(), ...b.keys()])].some(key => (a.get(key) || 0) !== (b.get(key) || 0));
}
async function snapshot(id: string, start: string, end: string, manual = false): Promise<Snapshot> {
  const key = `${id}:${start}:${end}`;
  const cached = cache.get(key);
  if (cached && (cached.pending || (!manual && cached.until > Date.now()))) return cached.promise;
  for (const [cacheKey, entry] of cache) {
    const [account, first, last] = cacheKey.split(':');
    if (account === id && first <= start && last >= end && (entry.pending || (!manual && entry.until > Date.now()))) return entry.promise;
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  const promise = (async () => {
    const range = `segments.date BETWEEN '${start}' AND '${end}'`;
    const [customer, campaigns, destinations, firstLanding, firstHours] = await Promise.all([
      search(id, 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1'),
      search(id, 'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.status IN (\'ENABLED\', \'PAUSED\', \'REMOVED\')'),
      search(id, 'SELECT campaign.id, ad_group_ad.ad.final_urls FROM ad_group_ad'),
      search(id, `SELECT campaign.id, landing_page_view.unexpanded_final_url, segments.date, metrics.cost_micros FROM landing_page_view WHERE ${range}`),
      search(id, `SELECT campaign.id, segments.date, segments.hour, metrics.cost_micros, metrics.clicks, metrics.impressions FROM campaign WHERE ${range}`),
    ]);
    let landing = firstLanding, hours = firstHours;
    // Google updates these reports independently. Retry once before withholding a day.
    if (googleSpendReportsDisagree(landing, hours)) {
      [landing, hours] = await Promise.all([
        search(id, `SELECT campaign.id, landing_page_view.unexpanded_final_url, segments.date, metrics.cost_micros FROM landing_page_view WHERE ${range}`),
        search(id, `SELECT campaign.id, segments.date, segments.hour, metrics.cost_micros, metrics.clicks, metrics.impressions FROM campaign WHERE ${range}`),
      ]);
    }
    if (!customer[0]?.customer) throw new Error(`Google Ads ${id}: account metadata unavailable.`);
    return { customer: customer[0].customer, campaigns, destinations, landing, hours, fetchedAt: new Date().toISOString() };
  })();
  const entry = { until: Date.now() + 300_000, promise, pending: true };
  cache.set(key, entry);
  try {
    const result = await promise;
    entry.pending = false;
    if (googleSpendReportsDisagree(result.landing, result.hours)) entry.until = Date.now() + 15_000;
    return result;
  } catch (error) { if (cache.get(key) === entry) cache.delete(key); throw error; }
}

/** Use the actual reported landing URL, never the account's country or campaign name. */
export function googleDestination(url: string): AcquisitionFunnel | null {
  try {
    const parsed = new URL(url); if (!['astrorekha.com', 'www.astrorekha.com'].includes(parsed.hostname)) return null;
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    if (/^\/us\/astro-map(?:\/|$)/.test(path)) return 'us-astro-map';
    if (/^\/us\/soulmate(?:\/|$)/.test(path)) return 'us-soulmate';
    if (/^\/soulmate(?:\/|$)/.test(path)) return 'soulmate';
    if (/^\/us(?:\/|$)/.test(path)) return 'us-main';
    if (path === '/' || /^\/(?:discover|google-ads|onboarding)(?:\/|$)/.test(path)) return 'astrorekha';
    return null;
  } catch { return null; }
}
const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(ms: number, zone: string) {
  let fmt = formatters.get(zone);
  if (!fmt) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); formatters.set(zone, fmt); }
  const p = Object.fromEntries(fmt.formatToParts(ms).map(p => [p.type, p.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
/** Enumerate actual clock hours, preserving DST's repeated hour. No half-hour spend estimates. */
export function googleClockHours(date: string, zone: string): Map<number, number[]> {
  const hours = new Map<number, number[]>(), midnight = Date.parse(date);
  for (let at = midnight - DAY; at <= midnight + 2 * DAY; at += 30 * 60_000) {
    const p = localParts(at, zone); if (p.date !== date || p.minute !== 0) continue;
    hours.set(p.hour, [...(hours.get(p.hour) || []), at]);
  }
  return hours;
}
function metric(value: string | undefined) { const n = Number(value || 0); if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid Google Ads metric.'); return n; }
function campaignRow(row: Row, customer: Snapshot['customer']): TrackingCampaign {
  return { network: 'google', key: `google:${customer.id}:${row.campaign!.id}`, accountId: `google:${customer.id}`, accountName: `Google · ${customer.descriptiveName}`, currency: customer.currencyCode,
    campaignId: row.campaign!.id, campaignName: row.campaign!.name, objective: row.campaign!.advertisingChannelType || null, status: row.campaign!.status === 'ENABLED' ? 'ACTIVE' : row.campaign!.status || null,
    dailyBudget: row.campaignBudget?.amountMicros ? Number(row.campaignBudget.amountMicros) / 1e6 : null, lifetimeBudget: null, bidAmount: null, bidStrategy: null,
    spend: 0, spendInr: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, landingPageViews: 0, addToCarts: 0, checkouts: 0, metaPurchases: 0, metaPurchaseValue: 0, leads: 0,
    metaPurchaseWindowAligned: false, orders: 0, grossRevenue: 0, refunds: 0, refundAmount: 0, revenue: 0, utmSources: [], utmMediums: [], utmTerms: [], utmContents: [], attribution: 'none', adBreakdown: [] };
}
export function aggregateGoogleSnapshot(data: Snapshot, funnel: AcquisitionFunnel, start: string, end: string, mode: TrackingDayMode, rate: number, accountDay = false, includedFunnels: AcquisitionFunnel[] = [funnel]): GoogleAccountReport {
  const { customer } = data;
  const targetCurrency = funnel.startsWith('us-') ? 'USD' : 'INR';
  const factor = customer.currencyCode === targetCurrency ? 1 : customer.currencyCode === 'USD' && targetCurrency === 'INR' ? rate : customer.currencyCode === 'INR' && targetCurrency === 'USD' ? 1 / rate : NaN;
  const report: GoogleAccountReport = { account: { id: `google:${customer.id}`, name: `Google · ${customer.descriptiveName}`, currency: customer.currencyCode, timezone: customer.timeZone }, campaigns: [], dailySpendInr: {}, hourlySpendInr: {}, warnings: [] };
  report.dailySpendBounds = {};
  report.dailyCostMicros = {};
  const unavailable = new Set<string>();
  report.unavailableReasons = {};
  for (let date = start; date <= end; date = shift(date, 1)) {
    report.dailySpendInr[date] = { total: 0, indian: 0 };
    report.dailyCostMicros[date] = 0;
    report.dailySpendBounds[date] = { total: { min: 0, max: 0 }, indian: { min: 0, max: 0 } };
  }
  const windows = Object.keys(report.dailySpendInr).map(date => {
    if (!accountDay) return { date, start: Date.parse(trackingDayStartUtc(date, mode)), end: Date.parse(nextTrackingDayStartUtc(date, mode)) };
    // Account calendar days include every real clock hour, including DST repeats.
    const hours = [...googleClockHours(date, customer.timeZone).values()].flat();
    if (!hours.length) throw new Error('Google account calendar day is unavailable.');
    return { date, start: Math.min(...hours), end: Math.max(...hours) + HOUR };
  });
  const destinationFor = (url: string) => {
    const destination = googleDestination(url);
    return destination && includedFunnels.includes(destination) ? funnel : destination;
  };
  const current = new Map<string, Set<AcquisitionFunnel | null>>();
  for (const row of data.destinations) for (const url of row.adGroupAd?.ad.finalUrls || []) { const id = row.campaign!.id; const set = current.get(id) || new Set(); set.add(destinationFor(url)); current.set(id, set); }
  const landing = new Map<string, { funnels: Set<AcquisitionFunnel | null>; micros: number }>();
  for (const row of data.landing) { const key = `${row.campaign!.id}:${row.segments!.date}`, value = landing.get(key) || { funnels: new Set(), micros: 0 }; value.funnels.add(destinationFor(row.landingPageView!.unexpandedFinalUrl)); value.micros += metric(row.metrics?.costMicros); landing.set(key, value); }
  const dailyCosts = new Map<string, number>();
  for (const row of data.hours) { const key = `${row.campaign!.id}:${row.segments!.date}`; dailyCosts.set(key, (dailyCosts.get(key) || 0) + metric(row.metrics?.costMicros)); }
  const rows = new Map<string, TrackingCampaign>();
  const getRow = (id: string) => { let row = rows.get(id); if (!row) { const info = data.campaigns.find(r => r.campaign!.id === id); if (!info) throw new Error('Google campaign metadata is incomplete.'); row = campaignRow(info, customer); rows.set(id, row); } return row; };
  // Zero-spend campaigns may use current URLs. Paid hours must agree with reported landing-page cost.
  for (const [id, destinations] of current) if (destinations.size === 1 && destinations.has(funnel)) getRow(id);
  const clocks = new Map<string, Map<number, number[]>>();
  const warnings = new Set<string>();
  for (const item of data.hours) {
    const id = item.campaign!.id, date = item.segments!.date, cost = metric(item.metrics?.costMicros);
    let hours = clocks.get(date); if (!hours) { hours = googleClockHours(date, customer.timeZone); clocks.set(date, hours); }
    const instants = hours.get(item.segments!.hour!) || [];
    if (!instants.length) throw new Error('Google Ads returned an invalid account-local hour.');
    const overlaps = windows.filter(w => instants.some(at => at < w.end && at + HOUR > w.start));
    if (!overlaps.length) continue;
    const mapping = landing.get(`${id}:${date}`);
    const destinations = mapping?.funnels || current.get(id) || new Set([null]);
    if (!destinations.has(null) && !destinations.has(funnel)) continue;
    const mapped = destinations.size === 1 && destinations.has(funnel) && (cost === 0 || !!mapping && mapping.micros === dailyCosts.get(`${id}:${date}`));
    if (!mapped) {
      if (cost > 0) {
        const live = current.get(id);
        const updating = !!mapping && destinations.size === 1 && destinations.has(funnel) && live?.size === 1 && live.has(funnel);
        warnings.add(updating ? 'Google spend reports are updating.' : 'Some Google spend has an unknown or mixed funnel destination.');
        report.account.error = 'Incomplete funnel attribution';
        for (const w of overlaps) {
          unavailable.add(w.date);
          if (!updating || !report.unavailableReasons![w.date]) report.unavailableReasons![w.date] = updating ? 'updating' : 'unattributed';
        }
      }
      continue;
    }
    const row = getRow(id);
    const exact = overlaps.length === 1 && instants.every(at => at >= overlaps[0].start && at + HOUR <= overlaps[0].end);
    if (!Number.isFinite(factor) || factor <= 0) { report.account.error = 'Configure a valid currency exchange rate'; row.spendInr = null; for (const w of overlaps) unavailable.add(w.date); continue; }
    const native = cost / 1e6, converted = native * factor;
    // A split positive-cost hour contributes between zero and its entire cost.
    // These are conservative bounds, never an assumed proportional allocation.
    for (const w of overlaps) {
      const bounds = report.dailySpendBounds[w.date];
      bounds.total.max += converted;
      if (exact) bounds.total.min += converted;
      if (customer.currencyCode === 'INR' && targetCurrency === 'INR') {
        bounds.indian.max += converted;
        if (exact) bounds.indian.min += converted;
      }
    }
    if (!exact && cost > 0) {
      row.spendInr = null; report.account.error = 'Reporting window splits a Google clock hour';
      warnings.add(GOOGLE_SPLIT_HOUR_NOTICE); continue;
    }
    if (!exact) continue;
    const window = overlaps[0];
    report.dailyCostMicros[window.date] += cost;
    if (!Number.isSafeInteger(report.dailyCostMicros[window.date])) throw new Error('Google cost exceeds safe precision.');
    row.spend += native; if (row.spendInr !== null) row.spendInr += converted;
    row.clicks += metric(item.metrics?.clicks); row.linkClicks = row.clicks; row.impressions += metric(item.metrics?.impressions);
    report.dailySpendInr[window.date].total += converted;
    if (customer.currencyCode === 'INR' && targetCurrency === 'INR') report.dailySpendInr[window.date].indian += converted;
    const bucket = (instants[0] - window.start) / HOUR;
    if (Number.isInteger(bucket) && instants.length === 1) {
      const day = ((report.hourlySpendInr[row.key] ||= {})[window.date] ||= Array(24).fill(0)); day[bucket] += converted;
    } else if (cost > 0) row.hourlySpendUnavailable = true;
  }
  report.campaigns = [...rows.values()];
  report.unavailableDates = [...unavailable];
  report.warnings = [...warnings];
  if (report.account.error && !warnings.size) report.warnings.push(report.account.error);
  return report;
}

export type GoogleAccountDaySpend = {
  funnel: AcquisitionFunnel; start: string; end: string; fetchedAt: string;
  accounts: Array<{
    id: string; name: string; currency: string; timezone: string; error?: string;
    rows: Array<{date: string; costMicros: number | null; status: 'reported' | 'updating' | 'not_started' | 'unavailable'; unavailableReason?: 'updating' | 'unattributed'}>;
  }>;
};

export function aggregateGoogleAccountDays(data: Snapshot, funnel: AcquisitionFunnel, start: string, end: string, now = Date.now(), includedFunnels: AcquisitionFunnel[] = [funnel]): GoogleAccountDaySpend['accounts'][number] {
  // Native integer micros are authoritative here; no currency conversion is displayed.
  const result = aggregateGoogleSnapshot(data, funnel, start, end, 'calendar_ist', 1, true, includedFunnels);
  const today = localParts(now, data.customer.timeZone).date;
  const rows = Object.entries(result.dailyCostMicros || {}).map(([date, micros]) => {
    const unavailable = result.unavailableDates?.includes(date) || (!!result.account.error && !result.unavailableDates?.length);
    const status = date > today ? 'not_started' : unavailable ? 'unavailable' : date === today ? 'updating' : 'reported';
    return {date, costMicros: status === 'unavailable' || status === 'not_started' ? null : micros, status, ...(result.unavailableReasons?.[date] ? {unavailableReason: result.unavailableReasons[date]} : {})} as GoogleAccountDaySpend['accounts'][number]['rows'][number];
  });
  return {id:data.customer.id, name:data.customer.descriptiveName, currency:data.customer.currencyCode, timezone:data.customer.timeZone, rows,
    ...(result.account.error ? {error:'Some spend could not be assigned to this workspace. Affected dates are unavailable.'} : {})};
}

export type GoogleCampaignAccount = {id:string;name:string;accountId:string};
/** A campaign must match uniquely; account names and landing regions are not attribution. */
export function googleOrderCampaign(order: Attribution, campaigns: GoogleCampaignAccount[]): GoogleCampaignAccount | null {
  const tags = acquisitionTags(acquisitionTouch(order));
  const id = String(tags.google_campaign_id || tags.gad_campaignid || '').trim();
  const campaign = id || String(tags.utm_campaign || '').trim();
  if (!campaign) return null;
  if (id || /^\d+$/.test(campaign)) {
    const matches = campaigns.filter(row => row.id === campaign);
    return matches.length === 1 ? matches[0] : null;
  }
  const byName = new Map<string, GoogleCampaignAccount[]>();
  for (const row of campaigns) {
    const key = campaignNameKey(row.name);
    byName.set(key, [...(byName.get(key) || []), row]);
  }
  const matches = campaignNameMatches(byName, campaign);
  return matches.length === 1 ? matches[0] : null;
}
export function googleOrderAccount(order: Attribution, campaigns: GoogleCampaignAccount[]): string | null {
  return googleOrderCampaign(order, campaigns)?.accountId || null;
}
/** Coalesce only destinations owned by the same regional profit workspace before validation. */
export function googleWorkspaceFunnels(accountId: string, funnel: AcquisitionFunnel): AcquisitionFunnel[] {
  return accountId === '4870113996' && funnel === 'us-main' ? ['us-main', 'astrorekha'] : [funnel];
}
export function aggregateGoogleWorkspaceDays(raw: Snapshot, funnel: AcquisitionFunnel, start:string, end:string, now=Date.now()) {
  return aggregateGoogleAccountDays(raw,funnel,start,end,now,googleWorkspaceFunnels(raw.customer.id,funnel));
}
// The reporting store holds account-local spend evidence only, never access tokens,
// buyer data or landing URLs. Keep the hourly evidence for legacy mixed windows.
type SavedGoogleDay = {
  customer: Snapshot['customer']; fetchedAt:string;
  landing:Array<[string,AcquisitionFunnel|null,string]>;
  hours:Array<[string,number,string]>;
  destinations:Array<[string,AcquisitionFunnel|null]>;
};
const landingPaths = {'us-astro-map':'/us/astro-map',astrorekha:'/',soulmate:'/soulmate','us-main':'/us','us-soulmate':'/us/soulmate'};
const destinationUrl = (f:AcquisitionFunnel|null)=> f ? 'https://astrorekha.com'+landingPaths[f] : '';
const googleScope = (id:string)=>'google:'+id;
const googleZone = (id:string)=>id==='4870113996'?'America/New_York':'Asia/Kolkata';
const catalogKey='profit-catalog:google:v1';

export async function savedGoogleCampaigns(db:SupabaseClient):Promise<GoogleCampaignAccount[]> {
  const {data,error}=await db.from('admin_profit_report_cache').select('payload').eq('cache_key',catalogKey).maybeSingle();
  if(error || !Array.isArray(data?.payload)) throw new Error('Saved Google campaign attribution unavailable.');
  return data.payload;
}

async function collectGoogleDays(db:SupabaseClient,id:string,start:string,end:string,manual:boolean,repair=false) {
  const other=GOOGLE_ADS_CUSTOMERS.find(value=>value!==id)!;
  const [raw,otherRows]=await Promise.all([snapshot(id,start,end,manual),
    search(other,"SELECT campaign.id, campaign.name FROM campaign WHERE campaign.status IN ('ENABLED','PAUSED','REMOVED')")]);
  if(raw.customer.id!==id || new Intl.DateTimeFormat('en-US',{timeZone:raw.customer.timeZone}).resolvedOptions().timeZone!==
    new Intl.DateTimeFormat('en-US',{timeZone:googleZone(id)}).resolvedOptions().timeZone) throw new Error('Google account or reporting timezone changed.');
  const campaigns=[...raw.campaigns.map(r=>({id:r.campaign!.id,name:r.campaign!.name,accountId:id})),
    ...otherRows.map(r=>({id:r.campaign!.id,name:r.campaign!.name,accountId:other}))];
  const days=new Map<string,SavedGoogleDay>();
  for(const date of reportDates(start,end)) {
    const landing=raw.landing.filter(r=>r.segments!.date===date);
    const hours=raw.hours.filter(r=>r.segments!.date===date);
    const ids=new Set(hours.map(row=>row.campaign!.id));
    const destinations:SavedGoogleDay['destinations']=[];
    for(const row of raw.destinations) if(ids.has(row.campaign!.id)) {
      for(const url of row.adGroupAd?.ad.finalUrls||[]) destinations.push([row.campaign!.id,googleDestination(url)]);
    }
    days.set(date,{customer:raw.customer,fetchedAt:raw.fetchedAt,destinations,
      landing:landing.map(r=>[r.campaign!.id,googleDestination(r.landingPageView!.unexpandedFinalUrl),String(metric(r.metrics?.costMicros))]),
      hours:hours.map(r=>[r.campaign!.id,r.segments!.hour!,String(metric(r.metrics?.costMicros))])});
  }
  const {error}=await db.from('admin_profit_report_cache').upsert({cache_key:catalogKey,payload:campaigns,fetched_at:raw.fetchedAt},{onConflict:'cache_key'});
  if(error) throw new Error('Unable to save Google attribution.');
  // A partial current day must never become a final historical zero on rollover.
  const observed=googleAccountDate(raw.fetchedAt,raw.customer.timeZone);
  const verified=new Map([...days].filter(([date])=>date<observed && !googleSpendReportsDisagree(
    raw.landing.filter(r=>r.segments!.date===date),raw.hours.filter(r=>r.segments!.date===date))));
  await saveProfitDays(db,googleScope(id),verified,repair);
  return {days,campaigns};
}

export async function recoverGoogleProfitDays(db:SupabaseClient,id:string,start:string,end:string,maxBatches=1) {
  validateGoogleRange(start,end);
  if(!(GOOGLE_ADS_CUSTOMERS as readonly string[]).includes(id)) throw new Error('Invalid account.');
  const last=shift(googleAccountDate(Date.now(),googleZone(id)),-1);
  const saved=await readProfitDays<SavedGoogleDay>(db,googleScope(id),start,end);
  const missing=reportDates(start,end).filter(d=>d<=last && !saved.has(d));
  // A single Google date query covers a contiguous gap. Never span saved dates.
  for(let batch=0,index=missing.length-1;batch<maxBatches && index>=0;batch++) {
    const to=missing[index];
    while(index>0 && missing[index-1]===shiftReportDate(missing[index],-1) && missing[index-1]>=shiftReportDate(to,-30)) index--;
    await collectGoogleDays(db,id,missing[index--],to,true,true);
  }
  return missing.length;
}

async function profitSnapshot(db:SupabaseClient,id:string,start:string,end:string,manual=false,picks?:string[],onlySaved=false) {
  const today=googleAccountDate(Date.now(),googleZone(id));
  const window=recentProfitWindow(start,end,today,picks);
  const saved=await readProfitDays<SavedGoogleDay>(db,googleScope(id),start,end);
  const live=!onlySaved && window ? await collectGoogleDays(db,id,window.start,window.end,manual) : null;
  const campaigns=live?.campaigns || await savedGoogleCampaigns(db);
  const missing:string[]=[];
  const raw:Snapshot={customer:{id,timeZone:googleZone(id),currencyCode:id==='4870113996'?'USD':'INR',descriptiveName:id==='4870113996'?'Astro USA':'Astro India'},
    campaigns:campaigns.filter(c=>c.accountId===id).map(c=>({campaign:{id:c.id,name:c.name}})),
    destinations:[],hours:[],landing:[],fetchedAt:''};
  for(const date of reportDates(start,end)) {
    if(date>today)continue;
    const day=live?.days.get(date) || saved.get(date);
    if(!day || day.customer.id!==id) {missing.push(date);continue;}
    raw.customer=day.customer;
    if(day.fetchedAt>raw.fetchedAt) raw.fetchedAt=day.fetchedAt;
    const campaign=(cid:string)=>({id:cid,name:''});
    for(const [cid,destination] of day.destinations)raw.destinations.push({campaign:campaign(cid),adGroupAd:{ad:{finalUrls:[destinationUrl(destination)]}}});
    for(const [cid,destination,costMicros] of day.landing)raw.landing.push({campaign:campaign(cid),segments:{date},landingPageView:{unexpandedFinalUrl:destinationUrl(destination)},metrics:{costMicros}});
    for(const [cid,hour,costMicros] of day.hours)raw.hours.push({campaign:campaign(cid),segments:{date,hour},metrics:{costMicros}});
  }
  return {raw,campaigns,missing};
}

function markGoogleGaps(report:GoogleAccountReport,missing:string[]) {
  if(missing.length){
    report.unavailableDates=[...new Set([...(report.unavailableDates||[]),...missing])];
    report.account.error='Some Google spend is awaiting historical recovery.';
    report.warnings.push(report.account.error);
  }
  return report;
}

export async function readGoogleProfitContext(accountId:string,funnel:AcquisitionFunnel,start:string,end:string,manual=false,picks?:string[],onlySaved=false) {
  if (!(GOOGLE_ADS_CUSTOMERS as readonly string[]).includes(accountId)) throw new Error('Choose a configured Google account.');
  validateGoogleRange(start,end);
  const {raw,campaigns,missing}=await profitSnapshot(getSupabaseAdmin({fresh:true}),accountId,start,end,manual,picks,onlySaved);
  const account=aggregateGoogleWorkspaceDays(raw,funnel,start,end);
  if(missing.length){
    account.error='Some Google spend is awaiting historical recovery.';
    for(const row of account.rows)if(missing.includes(row.date)){row.costMicros=null;row.status='unavailable';}
  }
  return {account,campaigns,fetchedAt:raw.fetchedAt};
}
export async function readGoogleSpend(funnel: AcquisitionFunnel, start: string, end: string, mode: TrackingDayMode, rate: number, db?:SupabaseClient, picks?:string[]): Promise<GoogleSpendReport> {
  validateGoogleRange(start, end);
  const results = await Promise.all(GOOGLE_ADS_CUSTOMERS.map(async id => {
    try {
      if(db) {
        const zone=googleZone(id);
        const first=googleAccountDate(trackingDayStartUtc(start,mode),zone);
        const last=googleAccountDate(Date.parse(nextTrackingDayStartUtc(end,mode))-1,zone);
        const recent=recentProfitWindow(start,end,reportingToday(mode),picks);
        const overlap=recent ? reportDates(googleAccountDate(trackingDayStartUtc(recent.start,mode),zone),
          googleAccountDate(Date.parse(nextTrackingDayStartUtc(recent.end,mode))-1,zone)) : [];
        const {raw,missing}=await profitSnapshot(db,id,first,last,false,overlap,!recent);
        const gaps=reportDates(start,end).filter(d=>missing.some(m=>{
          const span=googleAccountDayWindow(m,zone);
          return span.start<Date.parse(nextTrackingDayStartUtc(d,mode)) && span.end>Date.parse(trackingDayStartUtc(d,mode));
        }));
        return {report:markGoogleGaps(aggregateGoogleSnapshot(raw,funnel,start,end,mode,rate),gaps),fetchedAt:raw.fetchedAt};
      }
      const raw = await snapshot(id, shift(start, -1), shift(end, 2)); return { report: aggregateGoogleSnapshot(raw, funnel, start, end, mode, rate), fetchedAt: raw.fetchedAt }; }
    catch (error) { return { report: { account: { id: `google:${id}`, name: `Google · ${id}`, currency: '', timezone: '', error: error instanceof Error ? error.message : 'Google Ads unavailable' }, campaigns: [], dailySpendInr: {}, hourlySpendInr: {}, warnings: [error instanceof Error ? error.message : 'Google Ads unavailable'] } satisfies GoogleAccountReport, fetchedAt: new Date().toISOString() }; }
  }));
  return googleSpendReport(results);
}
export function googleSpendReport(results: {report: GoogleAccountReport; fetchedAt: string}[]): GoogleSpendReport {
  return { failedAccountIds: results.filter(r => r.report.account.error).map(r => r.report.account.id), accounts: results.map(r => r.report).filter(r => r.campaigns.length > 0 || r.account.error), complete: results.every(r => !r.report.account.error), warnings: results.flatMap(r => r.report.warnings), fetchedAt: results.map(r => r.fetchedAt).sort()[0] };
}
/** Saved Google campaign IDs/names only. A click ID by itself cannot identify a campaign. */
export function matchGoogleCampaign(campaigns: TrackingCampaign[], campaign: string | null | undefined, explicitId?: string | null) {
  const google = campaigns.filter(row => row.network === 'google');
  const id = explicitId || (/^\d+$/.test(campaign || '') ? campaign : null);
  if (id) {
    const matches = google.filter(row => row.campaignId === id);
    return matches.length === 1 ? matches[0] : undefined;
  }
  const byName = new Map<string, TrackingCampaign[]>();
  for (const row of google) {
    const key = campaignNameKey(row.campaignName);
    byName.set(key, [...(byName.get(key) || []), row]);
  }
  const matches = campaignNameMatches(byName, campaign || null);
  return matches.length === 1 ? matches[0] : undefined;
}

export function googleSpendForDay(report: GoogleSpendReport, date: string) {
  const bounds = googleSpendBoundsForDay(report, date);
  if (!bounds || bounds.total.min !== bounds.total.max) return null;
  return { total: bounds.total.min, indian: bounds.indian.min };
}

export function googleSpendBoundsForDay(report: GoogleSpendReport, date: string): GoogleDayBounds | null {
  // An inaccessible/omitted account is not evidence of zero spend.
  if (!report.complete && (!report.accounts.length || report.failedAccountIds?.some(id => !report.accounts.some(a => a.account.id === id)))) return null;
  const sum: GoogleDayBounds = { total: { min: 0, max: 0 }, indian: { min: 0, max: 0 } };
  for (const account of report.accounts) {
    if (account.account.error && account.account.error !== 'Reporting window splits a Google clock hour' && !account.unavailableDates?.length) return null;
    if (account.unavailableDates?.includes(date)) return null;
    const bounds = account.dailySpendBounds?.[date];
    if (!bounds && (!report.complete || account.account.error)) return null;
    const exact = account.dailySpendInr[date];
    if (!bounds && !exact) return null;
    for (const field of ['total', 'indian'] as const) {
      sum[field].min += bounds ? bounds[field].min : exact[field];
      sum[field].max += bounds ? bounds[field].max : exact[field];
    }
  }
  return sum;
}

/** The selected-day endpoint uses campaign -> 24 values, unlike the range snapshot. */
export function googleHourlySpendForDay(report: GoogleSpendReport | null, day: string): Record<string, number[]> {
  return Object.fromEntries((report?.accounts || []).flatMap(account => Object.entries(account.hourlySpendInr).map(([key, dates]) => [key, dates[day] || Array(24).fill(0)])));
}

/** Country roll-up: reuse verified Google snapshots on each country account’s calendar day.
 * Legacy INR /discover campaigns in Astro USA remain exclusively in USA reporting. */
export async function readConsolidatedGoogleContext(country: 'india' | 'us', start: string, end: string, mode: TrackingDayMode, rate: number, manual=false) {
  validateGoogleRange(start, end);
  const id=country==='india'?'6752275511':'4870113996';
  const {raw,campaigns,missing}=await profitSnapshot(getSupabaseAdmin({fresh:true}),id,start,end,manual);
  const funnels: AcquisitionFunnel[] = country === 'india' ? ['astrorekha', 'soulmate'] : ['us-main', 'us-soulmate'];
  return { accountId: raw.customer.id,
    campaigns,
    reports: Object.fromEntries(funnels.map(funnel => [funnel, markGoogleGaps(aggregateGoogleSnapshot(raw, funnel, start, end, mode, rate, true, googleWorkspaceFunnels(raw.customer.id,funnel)),missing)])),
    fetchedAt: raw.fetchedAt };
}

// Team reports use fixed, read-only queries. No client-supplied GAQL or account IDs.
type ConversionMetrics = Record<'conversions' | 'conversionsValue' | 'allConversions' | 'allConversionsValue' |
  'conversionsByConversionDate' | 'conversionsValueByConversionDate' | 'allConversionsByConversionDate' |
  'allConversionsValueByConversionDate',number>;
export type NativeConversion = {
  campaign:{id:string;name:string};
  segments:{date:string;conversionAction:string;conversionActionName:string;conversionActionCategory:string};
  metrics:ConversionMetrics;
};
export async function googleConversionEvidence(id:string,start:string,end:string) {
  validateGoogleRange(start,end);
  const [raw,conversions]=await Promise.all([
    snapshot(id,start,end),
    search<NativeConversion>(id,`SELECT campaign.id, campaign.name, segments.date, segments.conversion_action,
      segments.conversion_action_name, segments.conversion_action_category, metrics.conversions, metrics.conversions_value,
      metrics.all_conversions, metrics.all_conversions_value, metrics.conversions_by_conversion_date,
      metrics.conversions_value_by_conversion_date, metrics.all_conversions_by_conversion_date,
      metrics.all_conversions_value_by_conversion_date FROM campaign WHERE segments.date BETWEEN '${start}' AND '${end}'`),
  ]);
  if(raw.customer.id!==id)throw Error('Google account mismatch');
  return {raw,conversions};
}
export type GoogleBudget = {status:string;approvedStartDateTime:string;approvedEndDateTime?:string;
  adjustedSpendingLimitMicros?:string;approvedSpendingLimitType?:string;amountServedMicros?:string;
  approvedSpendingLimitMicros?:string;totalAdjustmentsMicros?:string};
export type GoogleLimitChange={accountBudget:string;id:string;status:string;proposalType:string;approvalDateTime?:string;approvedSpendingLimitMicros?:string};
export async function googleBillingEvidence(id:string,start:string,end:string,kind:"billing"|"topups"|"balances") {
  validateGoogleRange(start,end);
  const [customer,budgets,setups,costs,changes]=await Promise.all([
    search(id,'SELECT customer.id, customer.currency_code, customer.time_zone FROM customer LIMIT 1'),
    search<{accountBudget:GoogleBudget}>(id,`SELECT account_budget.status, account_budget.approved_start_date_time,
      account_budget.approved_end_date_time, account_budget.approved_spending_limit_type,
      account_budget.approved_spending_limit_micros, account_budget.adjusted_spending_limit_micros,
      account_budget.amount_served_micros, account_budget.total_adjustments_micros FROM account_budget`),
    search<{billingSetup:{status:string}}>(id,'SELECT billing_setup.status FROM billing_setup'),
    kind==='billing' ? search(id,`SELECT segments.date, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${start}' AND '${end}'`) : [],
    kind!=="balances" ? search<{accountBudgetProposal:GoogleLimitChange}>(id,`SELECT account_budget_proposal.account_budget,
      account_budget_proposal.id, account_budget_proposal.status, account_budget_proposal.proposal_type,
      account_budget_proposal.approval_date_time, account_budget_proposal.approved_spending_limit_micros FROM account_budget_proposal`) : [],
  ]);
  if(customer[0]?.customer?.id!==id)throw Error('Google account mismatch');
  return {customer:customer[0].customer,changes:changes.map(c=>c.accountBudgetProposal),budgets:budgets.map(r=>r.accountBudget),setupStatuses:setups.map(r=>r.billingSetup.status),
    costs:costs.map(r=>({date:r.segments!.date!,costMicros:metric(r.metrics?.costMicros)})),fetchedAt:new Date().toISOString()};
}
