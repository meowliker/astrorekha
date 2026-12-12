import type { NextRequest } from "next/server";
import { getSupabaseAdmin } from "./supabase-admin";
import { parseAdSource, type AcquisitionFunnel } from "./admin-acquisition";
import { readProfitTopUps, type TopUpDay } from "./profit-topups";
import type { ProfitFinancialBounds } from "./profit-financial-bounds";
import { combineRow, totalRows, type ConsolidatedReport } from "./consolidated-profit";

type Row = { date: string; revenue: number | null; netRevenue?: number | null; profit?: number | null;
  profitPercent?: number | null; profitUnavailable?: boolean; financialBounds?: ProfitFinancialBounds };
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function applyTopUpDay<T extends Row>(row: T, day: TopUpDay, majorUnits: boolean) {
  const charge = day.topUpCharge === null ? null : day.topUpCharge / (majorUnits ? 100 : 1);
  const baseline = majorUnits ? row.netRevenue : row.profit;
  const profit = charge === null || baseline == null ? null : round(baseline - charge);
  const bounds = row.financialBounds;
  return { ...row, ...day, topUpCharge: charge,
    ...(majorUnits ? { netRevenue: profit, profitPercent: profit === null ? null : row.revenue ? profit / row.revenue * 100 : 0,
      financialBounds: bounds ? { ...bounds, netRevenue: charge === null ? undefined : {
        min: round(bounds.netRevenue.min - charge), max: round(bounds.netRevenue.max - charge),
      } } : undefined } : { profit }) };
}

/** Apply after cached reports are read, never persist an already-deducted profit snapshot. */
export async function withTopUpCharges(request: NextRequest, response: Response, funnel: AcquisitionFunnel) {
  if (!response.ok || response.status === 202) return response;
  const body = await response.clone().json();
  if (!Array.isArray(body.rows)) return response;
  const db = () => getSupabaseAdmin({ fresh: true });
  const source = parseAdSource(request.nextUrl.searchParams);
  const mode = request.nextUrl.searchParams.get("dayMode") === "calendar_ist" ? "calendar_ist" : "business_1130_ist";
  const majorUnits = funnel === "astrorekha";
  const processReport = async (report: typeof body) => {
    const charges = await readProfitTopUps(db, report.rows.map((r: Row) => r.date), funnel, source, mode,
      funnel.startsWith("us-") ? "USD" : "INR", Number(report.exchangeRate || body.exchangeRate));
    const rows = (report.rows as Row[]).map(row => applyTopUpDay(row, charges.get(row.date)!, majorUnits));
    const totalCharge = rows.some(r => r.topUpCharge === null) ? null : round(rows.reduce((sum, r) => sum + r.topUpCharge!, 0));
    const totals = report.totals ? { ...report.totals, topUpCharge: totalCharge,
      netRevenue: totalCharge === null || report.totals.netRevenue == null ? null : round(report.totals.netRevenue - totalCharge) } : undefined;
    if (totals) totals.profitPercent = totals.netRevenue === null ? null : totals.revenue ? totals.netRevenue / totals.revenue * 100 : 0;
    return { ...report, rows, ...(totals ? { totals } : {}),
      syncWarning: [report.syncWarning, ...new Set(rows.map(r => r.topUpNote).filter(Boolean))].filter(Boolean).join(" ") || null };
  };
  const result = await processReport(body);
  if (Array.isArray(body.additionalReports)) result.additionalReports = await Promise.all(body.additionalReports.map(processReport));
  return Response.json(result, { status: response.status, headers: response.headers });
}

export async function withConsolidatedTopUps(response: Response) {
  if (!response.ok || response.status === 202) return response;
  const report = await response.clone().json() as ConsolidatedReport & { preparing?: boolean };
  if (report.preparing || !Array.isArray(report.rows)) return response;
  const charges = await readProfitTopUps(() => getSupabaseAdmin({ fresh: true }), report.rows.map(row => row.date),
    report.country === "india" ? "astrorekha" : "us-main", "meta", "calendar_ist", report.currency, report.exchangeRate);
  const rows = report.rows.map(row => {
    const day = charges.get(row.date)!;
    const contributions = row.contributions.map(part => ({ ...part, values: { ...part.values,
      topUpCharge: part.key === "astrorekha:meta" ? day.topUpCharge === null ? null : day.topUpCharge / 100 : 0 } }));
    return { ...combineRow(row.date, contributions, row.balances, report.currency), topUpSourceKey:'astrorekha:meta', topUps: day.topUps, topUpNote: day.topUpNote };
  });
  const total = { ...totalRows(rows, report.currency), topUps: rows.flatMap(row => row.topUps),
    topUpNote: rows.some(row => row.topUpNote) ? "Some selected days have incomplete top-up history." : undefined };
  return Response.json({ ...report, rows, total, complete: rows.every(row => row.values.profit !== null) }, { status: response.status, headers: response.headers });
}
