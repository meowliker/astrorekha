import type { SupabaseClient } from "@supabase/supabase-js";
import { acquisitionChannel, acquisitionTags, acquisitionTouch } from "../admin-acquisition";
import {
  campaignNameKey,
  campaignNameMatches,
  isMetaSource,
  trackingHourBucket,
  type TrackingCampaign,
  type TrackingDayMode,
  type TrackingHour,
} from "../tracking-dashboard";
import {
  getMetaAccountCredentialsFromSettings,
  type MetaAdAccountCredentialRange,
} from "../meta-ad-accounts";
import { selectedCampaignIds, type SoulmateCredential } from "../us-soulmate-campaigns";
import { mapSettings } from "./admin-reporting";

export async function mapTrackingCredentials(
  db: SupabaseClient,
  range: MetaAdAccountCredentialRange,
): Promise<SoulmateCredential[]> {
  const { accounts } = await mapSettings(db, AbortSignal.timeout(5000));
  return getMetaAccountCredentialsFromSettings({ accounts }, range).map((credential) => ({
    ...credential,
    campaignIds: selectedCampaignIds(accounts.find((account) => account.accountId === credential.accountId)!),
  }));
}

type Arrival = { created_at: string; attribution: Record<string, unknown> | null };
type Paid = Arrival & {
  id: string;
  customer_email: string;
  plan_id: string | null;
  amount_cents: number;
  refunded_cents: number;
  paid_at: string;
};

async function pages<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  description: string,
) {
  const rows: T[] = [];
  for (let offset = 0; offset < 100000; offset += 500) {
    const result = await read(offset, offset + 499);
    if (result.error || !result.data) throw new Error("Unable to load Astro Map " + description + ".");
    rows.push(...result.data);
    if (result.data.length < 500) return rows;
  }
  throw new Error("Choose fewer days to load Astro Map " + description + ".");
}

export function mapSales(db: SupabaseClient, start: string, end: string) {
  return pages<Paid>(
    (from, to) =>
      db
        .from("us_astro_map_orders")
        .select("id,plan_id,customer_email,created_at,paid_at,amount_cents,refunded_cents,attribution")
        .eq("environment", "production")
        .eq("payment_mode", "live")
        .eq("payment_status", "paid")
        .gte("paid_at", start)
        .lt("paid_at", end)
        .order("paid_at", { ascending: false })
        .order("id")
        .range(from, to),
    "orders",
  );
}

export function mapVisits(db: SupabaseClient, start: string, end: string) {
  // Use the same session cohort and saved last touch as the Astro Map revenue dashboard.
  return pages<Arrival>(
    (from, to) =>
      db
        .from("us_astro_map_sessions")
        .select("created_at,attribution")
        .eq("environment", "production")
        .gte("created_at", start)
        .lt("created_at", end)
        .order("created_at")
        .order("id")
        .range(from, to),
    "visits",
  );
}

export function mapChannel(tags: Record<string, unknown>) {
  const channel = acquisitionChannel(tags);
  // Some older ads saved a source without a medium.
  return channel === "other" &&
    typeof tags.utm_source === "string" &&
    isMetaSource(tags.utm_source) &&
    !tags.utm_medium
    ? "meta"
    : channel;
}

export function mapTags(row: Arrival, selected?: ReadonlyMap<string | null, TrackingCampaign>) {
  const tags = acquisitionTags(acquisitionTouch({ attribution: row.attribution }));
  const value = (key: string) => (typeof tags[key] === "string" ? tags[key].trim() || null : null);
  const source = value("utm_source"),
    medium = value("utm_medium"),
    name = value("utm_campaign");
  const channel = mapChannel(tags);
  const meta = channel === "meta";
  // Meta links can lose the tail of campaign_id while the earlier utm_id survives.
  // Keep IDs as strings. Never infer an ID from a shared prefix or a different visit.
  const explicitId = meta ? value("meta_campaign_id") : null;
  const utmId = meta ? value("utm_id") : null;
  const primaryId = explicitId || (meta && name && /^\d{8,24}$/.test(name) ? name : null);
  const useUtmId =
    utmId &&
    /^\d{8,24}$/.test(utmId) &&
    (!primaryId ||
      (utmId.length > primaryId.length && utmId.startsWith(primaryId) && !selected?.has(primaryId)));
  const metaId = useUtmId ? utmId : primaryId;
  const idSource: TrackingCampaign["attribution"] = explicitId && !useUtmId ? "meta_id" : "utm_id";
  return {
    source,
    medium,
    name,
    channel,
    id: channel === "google" ? value("google_campaign_id") : metaId,
    idSource,
    adsetId: meta ? value("meta_adset_id") : null,
    adId: meta ? value("meta_ad_id") : null,
    term: value("utm_term"),
    content: value("utm_content"),
  };
}

type Tags = ReturnType<typeof mapTags>;
function emptyCampaign(key: string, tags: Tags): TrackingCampaign {
  return {
    key,
    accountId: null,
    accountName: tags.channel === "google" ? "Google Ads · saved attribution" : "UTM only / unmatched",
    campaignId: tags.id,
    campaignName:
      tags.name ||
      tags.id ||
      tags.source ||
      (tags.channel === "other"
        ? "Unattributed / other sources"
        : tags.channel === "meta"
          ? "Meta Ads"
          : "Google Ads"),
    currency: "USD",
    objective: null,
    status: null,
    dailyBudget: null,
    lifetimeBudget: null,
    bidAmount: null,
    bidStrategy: null,
    spend: 0,
    spendInr: null,
    impressions: 0,
    reach: 0,
    clicks: 0,
    linkClicks: 0,
    landingPageViews: 0,
    addToCarts: 0,
    checkouts: 0,
    metaPurchases: 0,
    metaPurchaseValue: 0,
    leads: 0,
    orders: 0,
    grossRevenue: 0,
    refunds: 0,
    refundAmount: 0,
    revenue: 0,
    utmSources: [],
    utmMediums: [],
    utmTerms: [],
    utmContents: [],
    attribution: key === "unattributed" ? "none" : "utm_only",
    adBreakdown: [],
  };
}

/** Refunds are allocated back to the original payment just like the Astro Map Profit Sheet. */
export function joinMapTracking(
  meta: TrackingCampaign[],
  sales: Paid[],
  visits: Arrival[] | null,
  mode: TrackingDayMode,
) {
  const rows = new Map(meta.map((row) => [row.key, row]));
  const byId = new Map(meta.map((row) => [row.campaignId, row]));
  const byName = new Map<string, TrackingCampaign[]>();
  for (const row of meta) {
    const name = campaignNameKey(row.campaignName);
    byName.set(name, [...(byName.get(name) || []), row]);
  }
  const hourly = new Map<string, TrackingHour>();
  const hourlyUtmVisits: Record<string, Record<string, number[]>> = {};
  let attributedOrders = 0,
    gross = 0,
    refunds = 0;
  function campaign(tags: Tags) {
    const { channel, id, name, source } = tags;
    let match: TrackingCampaign | undefined;
    if (channel === "meta") {
      if (id) match = byId.get(id);
      else if (name) {
        const matches = campaignNameMatches(byName, name);
        if (matches.length === 1) match = matches[0];
      }
    }
    // An unknown ID must never be assigned by name to a different campaign.
    const key =
      match?.key ||
      (id
        ? "utm-id:" + channel + ":" + id
        : name || source || channel !== "other"
          ? "utm-name:" +
            JSON.stringify([channel, channel === "other" ? source : null, campaignNameKey(name)])
          : "unattributed");
    const row = match || rows.get(key) || emptyCampaign(key, tags);
    if (match) row.attribution = id ? tags.idSource : "unique_name";
    rows.set(key, row);
    for (const [list, value] of [
      [row.utmSources, source],
      [row.utmMediums, tags.medium],
      [row.utmTerms, tags.term],
      [row.utmContents, tags.content],
    ] as const)
      if (value && !list.includes(value)) list.push(value);
    return row;
  }
  function breakdown(tags: Tags) {
    const { adsetId, adId } = tags,
      term = tags.term || "—",
      content = tags.content || "—";
    const dimensions = { adsetId, adId, term, content };
    return {
      dimensions,
      matches: (item: typeof dimensions) =>
        item.adsetId === adsetId && item.adId === adId && item.term === term && item.content === content,
    };
  }
  for (const sale of sales) {
    const tags = mapTags(sale, byId),
      row = campaign(tags);
    const { dimensions, matches } = breakdown(tags);
    let part = row.adBreakdown.find(matches);
    if (!part) {
      part = { ...dimensions, orders: 0, grossRevenue: 0, refundAmount: 0, refunds: 0, revenue: 0 };
      row.adBreakdown.push(part);
    }
    if (row.accountId) attributedOrders++;
    gross += sale.amount_cents;
    refunds += sale.refunded_cents;
    for (const item of [row, part]) {
      item.orders++;
      item.grossRevenue += sale.amount_cents / 100;
      if (sale.refunded_cents > 0) item.refunds++;
      item.refundAmount += sale.refunded_cents / 100;
      item.revenue = item.grossRevenue - item.refundAmount;
    }
    const { date, hour } = trackingHourBucket(new Date(sale.paid_at), mode);
    const key = date + ":" + hour + ":" + row.key;
    const bucket = hourly.get(key) || { date, hour, campaignKey: row.key, orders: 0, revenue: 0 };
    bucket.orders++;
    bucket.revenue += (sale.amount_cents - sale.refunded_cents) / 100;
    hourly.set(key, bucket);
  }
  if (visits) {
    for (const visit of visits) {
      const tags = mapTags(visit, byId);
      if (!tags.name && !tags.id && !tags.source && tags.channel === "other") continue;
      const row = campaign(tags);
      row.utmVisits = (row.utmVisits || 0) + 1;
      const { dimensions, matches } = breakdown(tags);
      const parts = (row.utmVisitBreakdown ||= []);
      const part = parts.find(matches);
      if (part) part.visits++;
      else parts.push({ ...dimensions, visits: 1 });
      const { date, hour } = trackingHourBucket(new Date(visit.created_at), mode);
      const buckets = (hourlyUtmVisits[row.key] ||= {});
      (buckets[date] ||= Array(24).fill(0))[hour]++;
    }
    for (const row of rows.values()) if (row.key !== "unattributed") row.utmVisits ??= 0;
  }
  return {
    campaigns: [...rows.values()],
    hourly: [...hourly.values()],
    hourlyUtmVisits,
    totals: {
      orders: sales.length,
      attributedOrders,
      grossRevenue: gross / 100,
      refundAmount: refunds / 100,
      revenue: (gross - refunds) / 100,
    },
  };
}
