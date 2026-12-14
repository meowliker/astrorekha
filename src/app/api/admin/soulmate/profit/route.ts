import { recentProfitWindow } from "@/lib/profit-window";
import { withPlatformFees } from "@/lib/platform-fee-response";
import { withTopUpCharges } from "@/lib/profit-topup-response";
import { refreshRegionalProfit } from "@/lib/profit-refresh-jobs";
import { googleProfitResponse, googleCombinedSoulmateTax } from "@/lib/google-profit-sheet";
import { readGoogleSpend, googleSpendForDay } from "@/lib/google-ads-reporting";
import {withAdminAccess} from "@/lib/admin-access";
import { parseAdSource } from "@/lib/admin-acquisition";
import { readAdSourceFinance } from "@/lib/admin-source-finance";
import { NextRequest, NextResponse } from "next/server";
import { soulmateAdmin } from "@/lib/soulmate-admin";
import { DAY_MS, SOULMATE_PROFIT_START, latestSoulmateProfitRange, profitDay, validProfitDate } from "@/lib/soulmate-profit";
import { readSoulmateProfitLedger, syncSoulmateProfitLedger } from "@/lib/soulmate-profit-ledger";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function handleGET(request: NextRequest) {
  if (parseAdSource(request.nextUrl.searchParams) === "google") return googleProfitResponse(request, "soulmate");
  const db = await soulmateAdmin(request);
  if (!db) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const start = request.nextUrl.searchParams.get("start") || SOULMATE_PROFIT_START;
  const end = request.nextUrl.searchParams.get("end") || profitDay(Date.now());
  if (!validProfitDate(start) || !validProfitDate(end) || start < SOULMATE_PROFIT_START || end > profitDay(Date.now()) || end < start || Date.parse(end) - Date.parse(start) >= 366 * DAY_MS) return json({ error: "Choose valid dates from 15 October 2026, up to 366 days at a time." }, 400);
  try {
    const picked = request.nextUrl.searchParams.get("refreshDates")?.split(",");
    const recent = recentProfitWindow(start,end,profitDay(Date.now()),picked);
    const recovery = recent ? await refreshRegionalProfit(db,"soulmate",recent.start,recent.end,1) : {failed:[]};
    const result = {...await readSoulmateProfitLedger(db, start, end),syncWarning:recovery.failed.map(f=>f.error).join(" ")||null};
    const adSource = parseAdSource(request.nextUrl.searchParams);
    const google = adSource === "meta" ? null : await readGoogleSpend("soulmate", start, end, "business_1130_ist", Number(result.exchangeRate), db, picked);
    const finance = await readAdSourceFinance(db, "soulmate", adSource, start, end);
    if (adSource === "all") {
      const googleFinance = await readAdSourceFinance(db, "soulmate", "google", start, end);
      const rows = result.rows.map(saved => {
        const cost = google ? googleSpendForDay(google, saved.date) : null;
        const adsInr = cost && saved.adsInr !== null && !saved.stale ? saved.adsInr + Math.round(cost.total * 100) : null;
        const {salesGst,adGst} = googleCombinedSoulmateTax(saved,googleFinance.find(day=>day.date===saved.date),cost?.indian ?? null);
        return { ...saved, bundles: finance.find(day => day.date === saved.date)?.bundleOrders, adsInr, adsUsd: cost && saved.adsUsd !== null ? saved.adsUsd + Math.round(cost.total * 100 / Number(result.exchangeRate)) : null, salesGst, adGst,
          profit: adsInr === null || adGst === null || saved.revenue === null ? null : saved.revenue - salesGst - adsInr - adGst,
          roas: adsInr && saved.revenue !== null ? saved.revenue / adsInr : null };
      });
      return json({ ...result, rows, warnings: google?.warnings || [] });
    }
    const rows = finance.map((day) => {
      const saved = result.rows.find((row) => row.date === day.date);
      const cost = google ? googleSpendForDay(google, day.date) : null;
      const known = adSource === "meta" ? !!saved && !saved.stale : cost !== null;
      const adsInr = adSource === "google" ? cost ? Math.round(cost.total * 100) : null : known ? saved!.adsInr : null;
      const adGst = adSource === "google" ? cost ? -Math.round(cost.indian * 18) : null : known ? saved!.adGst : null;
      const revenue = day.received - day.refund;
      return { ...saved, date: day.date, orders: day.orders, bundles: day.bundleOrders, received: day.received, refund: day.refund, revenue,
        salesGst: day.salesTax, adsUsd: adSource === "google" ? cost ? Math.round(cost.total * 100 / Number(result.exchangeRate)) : null : known ? saved!.adsUsd : null, adsInr, adGst, balance: null, balanceCapturedAt: null,
        profit: adsInr === null || adGst === null ? null : revenue - day.salesTax - adsInr - adGst,
        roas: adsInr ? revenue / adsInr : null, accounts: adSource === "meta" && known ? saved!.accounts : [], stale: adSource === "meta" ? !saved || saved.stale : false };
    });
    return json({ ...result, rows, adSource, missing: adSource === "meta" ? result.missing : [], warnings: google?.warnings || [] });
  } catch { return json({ error: "Unable to load saved Soulmate profit rows." }, 503); }
}
async function handlePOST(request: NextRequest) {
  const db = await soulmateAdmin(request);
  if (!db) return json({ error: "Unauthorized" }, 401);
  try {
    const body = await request.json();
    let selected = latestSoulmateProfitRange();
    if (body.mode === "range") {
      if (!validProfitDate(body.start) || !validProfitDate(body.end)) return json({ error: "Choose valid backfill dates." }, 400);
      selected = { start: body.start, end: body.end };
    } else if (body.mode === "last2") {
      const start = body.start ?? selected.start, end = body.end ?? selected.end;
      if (!validProfitDate(start) || !validProfitDate(end) || start > end ||
          (body.days != null && (!Array.isArray(body.days) || !body.days.every(validProfitDate)))) {
        return json({error:"Choose valid refresh dates."},400);
      }
      const recent = recentProfitWindow(start < selected.start ? selected.start : start,end,selected.end,body.days);
      if (!recent) return json({syncedRange:null});
      selected = recent;
    } else return json({ error: "Choose a valid refresh mode." }, 400);
    return json({ syncedRange: await syncSoulmateProfitLedger(db, selected.start, selected.end) });
  } catch (e) { return json({ error: e instanceof Error ? e.message : "Unable to refresh. Saved figures have been kept." }, 503); }
}

export const GET=withAdminAccess(async request => withPlatformFees(request, await withTopUpCharges(request, await handleGET(request), "soulmate"), "soulmate"));
export const POST=withAdminAccess(handlePOST);
