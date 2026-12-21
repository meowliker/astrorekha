import { advertiserDates } from "./profit-window";
import { campaignInsightFilter, selectedCampaignIds, type SoulmateAdAccount } from "./us-soulmate-campaigns";
import { getMetaAccountWindowForRequest } from "./meta-ad-accounts";
import { DAY_MS, profitDay, shiftProfitDate, type SoulmateAccountSpend } from "./us-soulmate-profit";

const BASE = "https://graph.facebook.com/v21.0";
const HOUR = 3600000;
type SpendDayMode = "business_1130_ist" | "calendar_ist";
const spendDay = (at: number, mode: SpendDayMode) => mode === "calendar_ist" ? new Date(at + 19800000).toISOString().slice(0,10) : profitDay(at);
const spendDayStart = (day: string, mode: SpendDayMode) => Date.parse(mode === "calendar_ist" ? `${day}T00:00:00+05:30` : `${day}T06:00:00Z`);
type Insight = { campaign_id: string; date_start: string; spend: string; hourly_stats_aggregated_by_advertiser_time_zone?: string };

async function metaRead(account: SoulmateAdAccount, path: string, params: Record<string, string>) {
  const url = new URL(`${BASE}/act_${account.accountId}${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${account.accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(20000) });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error();
    return data;
  } catch { throw new Error(`Meta data is unavailable for ${account.label || account.accountId}. Check its access token and ads_read permission. Saved figures have been kept.`); }
}
async function insights(account: SoulmateAdAccount, params: Record<string, string>): Promise<Insight[]> {
  const rows: Insight[] = [];
  let after = "";
  for (let page = 0; page < 100; page++) {
    const data = await metaRead(account, "/insights", { ...params, limit: "500", ...(after ? { after } : {}) });
    if (!Array.isArray(data.data)) throw new Error("Meta returned incomplete spend data.");
    rows.push(...data.data);
    if (!data.paging?.next) return rows;
    const cursor = data.paging?.cursors?.after;
    if (!cursor || cursor === after) break;
    after = cursor;
  }
  throw new Error("Meta spend could not be fully paginated. Choose a smaller range.");
}

/** Resolve advertiser-local hours with its named timezone, including historical DST. */
export function accountHourMillis(date: string, hour: number, timezone: string): number {
  const target = Date.parse(`${date}T00:00:00Z`) + hour * HOUR;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const parts = formatter.formatToParts(new Date(candidate));
    const part = (name: string) => parts.find((p) => p.type === name)!.value;
    const represented = Date.parse(`${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:00Z`);
    const delta = target - represented;
    if (!delta) return candidate;
    candidate += delta;
  }
  throw new Error("Meta returned an hour that cannot be mapped to its timezone.");
}
export function allocateSoulmateHour(bucketStart: number, spend: number, window: { startMillis: number; endMillis: number }, now: number, mode: SpendDayMode = "business_1130_ist") {
  const observedEnd = Math.min(bucketStart + HOUR, now);
  const start = Math.max(bucketStart, window.startMillis), end = Math.min(observedEnd, window.endMillis);
  const result = new Map<string, number>();
  if (start >= end || observedEnd <= bucketStart) return result;
  for (let at = start; at < end;) {
    const day = spendDay(at, mode);
    const boundary = spendDayStart(shiftProfitDate(day, 1), mode);
    const until = Math.min(end, boundary);
    result.set(day, (result.get(day) || 0) + spend * (until - at) / (observedEnd - bucketStart));
    at = until;
  }
  return result;
}
export async function fetchSoulmateMetaSpend(accounts: SoulmateAdAccount[], start: string, end: string, rate: number, now = Date.now(), mode: SpendDayMode = "business_1130_ist"): Promise<SoulmateAccountSpend[]> {
  const result: SoulmateAccountSpend[] = [];
  // Bounded sequential accounts prevent a burst against Meta's account rate limits.
  for (const account of accounts) {
    const window = getMetaAccountWindowForRequest(account, start, end, mode);
    if (!window || window.startMillis >= now) continue;
    if (!account.accessToken) throw new Error(`Missing Meta access for ${account.label || account.accountId}.`);
    const allowed = new Set(selectedCampaignIds(account));
    const info = await metaRead(account, "", { fields: "name,currency,timezone_name" });
    if (!info.timezone_name) throw new Error("Missing Meta account timezone.");
    const range = advertiserDates(window.startMillis,Math.min(now,window.endMillis),info.timezone_name);
    const params = { fields: "campaign_id,date_start,spend", level: "campaign", filtering: campaignInsightFilter(account), time_increment: "1", time_range: JSON.stringify(range) };
    const [dailyResult, hourlyResult] = await Promise.all([
      insights(account, params),
      insights(account, { ...params, breakdowns: "hourly_stats_aggregated_by_advertiser_time_zone" }),
    ]);
    const daily = dailyResult.filter((row) => allowed.has(row.campaign_id));
    const hourly = hourlyResult.filter((row) => allowed.has(row.campaign_id));
    const currency = String(info.currency || "");
    if (currency !== "USD" || !info.timezone_name) throw new Error(`Unsupported currency or missing timezone for ${account.label || account.accountId}.`);
    const spend = new Map<string, number>();
    const applied = new Set<string>();
    const add = (day: string, amount: number) => { if (day >= start && day <= end) spend.set(day, (spend.get(day) || 0) + amount); };
    const amountOf = (row: Insight) => {
      const amount = Number(row.spend);
      if (!Number.isFinite(amount) || amount < 0) throw new Error("Meta returned an invalid spend amount.");
      return amount;
    };
    for (const row of daily) {
      const at = accountHourMillis(row.date_start, 0, info.timezone_name);
      const day = spendDay(at, mode);
      if (at === spendDayStart(day, mode) && window.startMillis <= at && window.endMillis >= at + DAY_MS) {
        add(day, amountOf(row)); applied.add(`${row.campaign_id}:${row.date_start}`);
      }
    }
    for (const row of daily) {
      if (!applied.has(`${row.campaign_id}:${row.date_start}`) && amountOf(row) > 0 && !hourly.some((h) => h.date_start === row.date_start && h.campaign_id === row.campaign_id)) throw new Error(`Hourly spend is missing for ${account.label || account.accountId}. Saved figures have been kept.`);
    }
    for (const row of hourly) {
      if (applied.has(`${row.campaign_id}:${row.date_start}`)) continue;
      const hour = Number(row.hourly_stats_aggregated_by_advertiser_time_zone?.match(/^(\d{2}):/)?.[1]);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("Meta returned an invalid hourly bucket.");
      const bucket = accountHourMillis(row.date_start, hour, info.timezone_name);
      for (const [day, amount] of allocateSoulmateHour(bucket, amountOf(row), window, now, mode)) add(day, amount);
    }
    for (let date = start; date <= end; date = shiftProfitDate(date, 1)) {
      if (!getMetaAccountWindowForRequest(account, date, date, mode)) continue;
      const nativeSpend = spend.get(date) || 0;
      result.push({ date, accountId: account.accountId, label: account.label || info.name || account.accountId, currency,
        nativeSpend, adsUsd: Math.round((currency === "USD" ? nativeSpend : nativeSpend / rate) * 100),
        adsInr: Math.round(nativeSpend * 100),
        adGst: 0,
        balance: null, balanceCapturedAt: null });
    }
  }
  return result;
}
