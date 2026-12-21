import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const TABLE = "admin_profit_report_cache";
// Scope sync invalidation to the normal sheet, including its in-flight leases.
// Google and consolidated reports rely on their previous snapshots for reconciliation.
const NORMAL_PREFIX = "normal:";
const MAX_AGE_MS = 60_000;
export function profitReportCacheKey(params: URLSearchParams) {
  // Never persist credentials. Timing, source, dates and conversion rate are independent reports.
  return NORMAL_PREFIX + createHash("sha256").update(JSON.stringify([
    7, "astrorekha", params.get("dayMode") || "business_1130_ist", params.get("adSource") || "all",
    params.get("startDate"), params.get("endDate"), params.get("exchangeRate") || "auto",
    ...(params.has("refreshDates") ? [params.get("refreshDates")] : []),
  ])).digest("hex");
}

export async function cachedProfitReport(
  db: SupabaseClient, key: string, load: () => Promise<Response>,
  schedule: (task: () => Promise<void>) => void,
  reconcile?: (fresh: Record<string, unknown>, previous: Record<string, unknown> | null) => Record<string, unknown> | Promise<Record<string, unknown>>,
  manual = false,
  // Reconcile cached range responses against saved daily evidence, without
  // taking a refresh lease, persisting overlays or contacting providers.
  onSaved?: (report: Record<string, unknown>) => Promise<Record<string, unknown>>,
): Promise<Response> {
  const saved = await db.from(TABLE).select("payload,fetched_at,refresh_error,refresh_until").eq("cache_key", key).maybeSingle();
  if (saved.error) throw new Error("Profit report storage is unavailable. Please retry.");
  const refresh = async () => {
    const token = randomUUID();
    const claim = await db.rpc("claim_profit_report_refresh", { p_key: key, p_token: token });
    if (claim.error) throw new Error("Unable to prepare the saved Profit Sheet.");
    if (!claim.data) return null;
    try {
      const response = await load();
      if (!response.ok) throw new Error("Unable to refresh the Profit Sheet. Previous saved figures are retained.");
      const fresh = await response.json();
      const payload = reconcile ? await reconcile(fresh, saved.data?.payload || null) : fresh;
      const fetchedAt = new Date().toISOString();
      const write = await db.from(TABLE).update({ payload: { ...payload, fetchedAt }, fetched_at: fetchedAt,
        refresh_token: null, refresh_until: null, refresh_error: null }).eq("cache_key", key).eq("refresh_token", token);
      if (write.error) throw new Error("Unable to save the refreshed Profit Sheet.");
      return { ...payload, fetchedAt, savedReport: true, refreshing: false };
    } catch (error) {
      await db.from(TABLE).update({ refresh_token: null, refresh_until: null,
        refresh_error: "Refresh failed. Showing the last saved report; use Refresh to retry." }).eq("cache_key", key).eq("refresh_token", token);
      throw error;
    }
  };
  if (saved.data?.payload) {
    // A manual read bypasses the TTL, but still shares the database lease.
    // Pollers must see an in-progress refresh even on a recently saved report.
    const active = Date.parse(saved.data.refresh_until) > Date.now();
    if (manual && !active) {
      const updated = await refresh();
      if (updated) return Response.json(updated);
    }
    const stale = Date.now() - Date.parse(saved.data.fetched_at) >= MAX_AGE_MS;
    if (stale && !manual && !active) schedule(async () => { try { await refresh(); } catch { console.error("[profit snapshot] Background refresh failed"); } });
    const payload = onSaved ? await onSaved(saved.data.payload) : saved.data.payload;
    return Response.json({ ...payload, fetchedAt: saved.data.fetched_at, savedReport: true, refreshing: manual || active || stale,
      syncWarning: [payload.syncWarning, saved.data.refresh_error].filter(Boolean).join(" ") || null });
  }
  const loaded = await refresh();
  if (!loaded) return Response.json({ preparing: true, rows: [], message: "Preparing this reporting window for the first time." }, { status: 202 });
  return Response.json(loaded);
}

export async function invalidateProfitReports(db: SupabaseClient) {
  const result = await db.from(TABLE).delete().like("cache_key", NORMAL_PREFIX + "%");
  if (result.error) throw new Error("Unable to refresh saved reports. Please retry.");
}
