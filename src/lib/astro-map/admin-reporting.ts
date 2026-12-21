import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchSoulmateMetaSpend } from "@/lib/us-soulmate-meta-spend";
import { getMetaAccountWindowForRequest } from "@/lib/meta-ad-accounts";
import { validateSoulmateAccounts, publicSoulmateSettings } from "@/lib/us-soulmate-profit-settings";
import type { SoulmateAdAccount } from "@/lib/us-soulmate-campaigns";
import { ASTRO_MAP_ADMIN_START, businessDay, istDay, shiftDay, type MapDaily } from "./admin-metrics";
export type MapDayMode = "business_1130_ist" | "calendar_ist";
export { publicSoulmateSettings as publicMapSettings };
export async function mapSettings(db: SupabaseClient, signal?: AbortSignal) {
 const query = db.from("us_astro_map_admin_settings").select("accounts,revision").eq("id", true);
 if (signal) query.abortSignal(signal);
 const r = await query.single();
 if (r.error || !r.data) throw new Error("Astro Map reporting migration is required.");
 return { ...r.data, accounts: r.data.accounts as SoulmateAdAccount[], exchange_rate: 1 };
}
export function validateMapAccounts(raw: unknown, existing: SoulmateAdAccount[]) {
 const accounts = validateSoulmateAccounts(raw, existing);
 if (accounts.some(a => a.startDate! < ASTRO_MAP_ADMIN_START)) throw new Error("Astro Map reporting starts December 16, 2026.");
 return accounts.map(account => { const scoped = { ...account }; delete scoped.adIds; delete scoped.excludedAdIds; return scoped; });
}
export async function readMapSpend(db: SupabaseClient, daily: MapDaily[], start: string, end: string, mode: MapDayMode = "business_1130_ist") {
 // A spend lookup must finish before the sales request times out.
 const signal = AbortSignal.timeout(5000);
 const settings = await mapSettings(db, signal);
 const saved = settings.accounts.length
   ? await db.from(mode === "calendar_ist" ? "us_astro_map_calendar_spend" : "us_astro_map_spend")
       .select("day,amount_cents,synced_at").eq("revision", settings.revision)
       .gte("day", start).lte("day", end).abortSignal(signal)
   : { data: [], error: null };
 if (saved.error) throw new Error("Unable to read saved Astro Map spend.");
 return { accountCount: settings.accounts.length, daily: daily.map(d => {
  const covered = settings.accounts.some(a => getMetaAccountWindowForRequest(a, d.day, d.day, mode));
  const s = saved.data?.find(s => s.day === d.day);
  const ad_spend = covered ? s?.amount_cents ?? null : mode === "calendar_ist" ? null : d.ad_spend;
  return { ...d, ad_spend, profit: ad_spend === null ? null : d.gross-d.refunds-ad_spend,
   spendSource: covered ? s ? "Meta · selected campaigns" : "Meta · sync required" : d.ad_spend === null ? "Not configured" : "Manual",
   syncedAt: s?.synced_at };
 }) };
}
export async function syncMapSpend(db: SupabaseClient, start: string, end: string, mode: MapDayMode = "business_1130_ist") {
 if (start < ASTRO_MAP_ADMIN_START || end > (mode === "calendar_ist" ? istDay() : businessDay()) || end < start || Date.parse(end)-Date.parse(start) > 6*86400000) throw new Error("Refresh up to seven reporting days at a time.");
 const settings = await mapSettings(db);
 if (!settings.accounts.length) return { synced: 0, notice: "No Astro Map ad accounts configured. Manual costs are unchanged." };
 const now = new Date().toISOString();
 const spend = await fetchSoulmateMetaSpend(settings.accounts, start, end, 1, Date.now(), mode);
 const rows = [];
 for (let day=start;day<=end;day=shiftDay(day,1)) {
  if (!settings.accounts.some(a=>getMetaAccountWindowForRequest(a,day,day,mode))) continue;
  const accounts=spend.filter(a=>a.date===day);
  rows.push({day,revision:settings.revision,amount_cents:accounts.reduce((sum,a)=>sum+a.adsUsd,0),accounts,synced_at:now});
 }
 // Versioned rows are never used after the account selection changes.
 if (rows.length) {const result=await db.rpc(mode === "calendar_ist" ? "save_us_astro_map_calendar_spend" : "save_us_astro_map_spend",{p_revision:settings.revision,p_rows:rows});if(result.error)throw new Error("Spend refresh could not be saved.");}
 return {synced:rows.length,notice:`Updated ${rows.length} Astro Map reporting days.`};
}
