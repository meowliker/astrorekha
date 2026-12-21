import type { SupabaseClient } from "@supabase/supabase-js";
import type { AcquisitionFunnel } from "./admin-acquisition";
import type { BalanceHistory } from "./account-balances-types";
import { reconstructAgencyTopUp, type TopUpBreakdownEntry } from "./profit-fees";
import { trackingDayStartUtc, nextTrackingDayStartUtc, type TrackingDayMode } from "./tracking-dashboard";

import { SHIPROCKET_TOPUP_ACCOUNTS } from "./profit-sheet-gst";
export { SHIPROCKET_TOPUP_ACCOUNTS } from "./profit-sheet-gst";

export type TopUpDay = { topUpCharge: number | null; topUpGstCredit: number | null; topUps: TopUpBreakdownEntry[]; topUpNote?: string };

export function balanceAdditionsForWindow(history: BalanceHistory[], accountIds: string[], start: number, end: number) {
  const seen = new Map<string, BalanceHistory>();
  const sourceIds = new Map<string, string>();
  for (const event of history) {
    if (!accountIds.includes(event.accountId)) continue;
    const at = Date.parse(event.at);
    if (!Number.isFinite(at) || at < start || at >= end) continue;
    if (event.kind !== "limit_change" || event.amount <= 0) continue;
    // Match the existing balance-added detection: an initial spend-limit setup is not a confirmed recharge.
    if (event.before === 0) continue;
    if (!Number.isFinite(event.before) || !Number.isFinite(event.after) || event.before! < 0 ||
        Math.round((event.after! - event.before!) * 100) !== Math.round(event.amount * 100) ||
        !["INR", "USD"].includes(event.currency)) throw new Error("Invalid top-up evidence");
    // Use the source identity, not a caller-provided row ID, to deduplicate imports.
    const key = [event.accountId, at, event.currency, event.before, event.after].join(":");
    const sourceKey = `${event.accountId}:${event.id}`;
    if (!event.id || sourceIds.has(sourceKey) && sourceIds.get(sourceKey) !== key) throw new Error("Conflicting top-up evidence");
    sourceIds.set(sourceKey, key);
    seen.set(key, event);
  }
  return [...seen];
}

export function topUpsForWindow(history: BalanceHistory[], accountIds: string[], start: number, end: number) {
  return balanceAdditionsForWindow(history, accountIds, start, end).map(([id, event]): TopUpBreakdownEntry => ({
    id, accountId: event.accountId, accountName: event.accountName, occurredAt: event.at,
    currency: event.currency, ...reconstructAgencyTopUp(Math.round(event.amount * 100)),
  })).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
}

/** Read the same durable event ledger populated by the existing balance-addition checks.
 * This never fetches or changes payments, budgets, balances, or alert delivery state. */
export async function readProfitTopUps(client: SupabaseClient | (() => SupabaseClient), dates: string[], funnel: AcquisitionFunnel,
  source: string, mode: TrackingDayMode, currency: "INR" | "USD", exchangeRate: number): Promise<Map<string, TopUpDay>> {
  const zero = () => new Map(dates.map(date => [date, { topUpCharge: 0, topUpGstCredit: 0, topUps: [] } as TopUpDay]));
  const ids = Object.keys(SHIPROCKET_TOPUP_ACCOUNTS).filter(id => SHIPROCKET_TOPUP_ACCOUNTS[id] === funnel);
  if (!dates.length || source === "google" || !ids.length) return zero();
  const sorted = [...dates].sort(), start = trackingDayStartUtc(sorted[0], mode), end = nextTrackingDayStartUtc(sorted.at(-1)!, mode);
  try {
    const db = typeof client === "function" ? client() : client;
    const [first, last] = await Promise.all([
      db.from("admin_balance_runs").select("started_at,completed_at").not("completed_at", "is", null).is("history_note", null).order("started_at").limit(1).maybeSingle(),
      db.from("admin_balance_runs").select("started_at,completed_at").not("completed_at", "is", null).is("history_note", null).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (first.error || last.error || !first.data || !last.data) throw new Error("Top-up sync coverage unavailable");
    const coverageStart = Date.parse(first.data.started_at) - 90 * 86400000;
    const coverageEnd = Date.parse(last.data.started_at);
    const history: BalanceHistory[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await db.from("admin_balance_history").select("id,payload").in("account_id", ids)
        .gte("occurred_at", start).lt("occurred_at", end).order("occurred_at").order("id").range(offset, offset + 499);
      if (page.error) throw new Error("Unable to read top-ups");
      history.push(...(page.data || []).map(row => row.payload as BalanceHistory));
      if ((page.data || []).length < 500) break;
      if (offset >= 20000) throw new Error("Top-up range is too large");
    }
    return new Map(dates.map(date => {
      const from = Date.parse(trackingDayStartUtc(date, mode)), to = Date.parse(nextTrackingDayStartUtc(date, mode));
      const topUps = topUpsForWindow(history, ids, from, to);
      const covered = Number.isFinite(coverageStart) && Number.isFinite(coverageEnd) && from >= coverageStart &&
        (to <= coverageEnd || coverageEnd >= from && Date.now() - coverageEnd < 24 * 3600000);
      let total = 0, gst = 0;
      for (const entry of topUps) {
        if (entry.currency === currency) { total += entry.agencyFeeMinor; gst += entry.gstMinor; }
        else {
          if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error("Top-up exchange rate unavailable");
          if (entry.currency === "USD") entry.exchangeRate = exchangeRate;
          total += Math.round(entry.agencyFeeMinor * (currency === "INR" ? exchangeRate : 1 / exchangeRate));
          gst += Math.round(entry.gstMinor * (currency === "INR" ? exchangeRate : 1 / exchangeRate));
        }
      }
      return [date, { topUpCharge: covered ? total : null, topUpGstCredit: covered ? gst : null, topUps,
        topUpNote: covered ? undefined : "Top-up history is incomplete for this reporting day." } as TopUpDay];
    }));
  } catch {
    return new Map(dates.map(date => [date, { topUpCharge: null, topUpGstCredit: null, topUps: [], topUpNote: "Top-up history is unavailable. Refresh after the balance sync completes." }]));
  }
}
