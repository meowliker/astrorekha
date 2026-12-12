import type { NextRequest } from "next/server";
import { getSupabaseAdmin } from "./supabase-admin";
import { parseAdSource, type AcquisitionFunnel } from "./admin-acquisition";
import { readProfitTopUps, type TopUpDay } from "./profit-topups";
import type { ProfitSheetGstBreakdown } from "./profit-sheet-types";
import { usProfitRow } from "./us-profit-reporting";
import type { ProfitFinancialBounds } from "./profit-financial-bounds";
import { combineRow, totalRows, financialValues, type ConsolidatedReport } from "./consolidated-profit";

type Row = { date: string; revenue: number | null; netRevenue?: number | null; profit?: number | null;
  gst?: number | null; gstBreakdown?: ProfitSheetGstBreakdown; topUpCharge?: number | null; topUpGstCredit?: number | null;
  profitPercent?: number | null; profitUnavailable?: boolean; financialBounds?: ProfitFinancialBounds };
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function applyTopUpDay<T extends Row>(row: T, day: TopUpDay, majorUnits: boolean) {
  const divisor = majorUnits ? 100 : 1;
  const charge = day.topUpCharge === null ? null : day.topUpCharge / divisor;
  const credit = day.topUpGstCredit === null ? null : day.topUpGstCredit / divisor;
  // Replace any previous reporting overlay, so retries cannot apply a credit twice.
  const oldCharge = row.topUpCharge ?? 0, oldCredit = row.topUpGstCredit ?? 0;
  const delta = charge === null || credit === null ? null : oldCharge - oldCredit - charge + credit;
  const baseline = majorUnits ? row.netRevenue : row.profit;
  const profit = delta === null || baseline == null ? null : round(baseline + delta);
  const gst = credit === null || row.gst == null ? null : round(row.gst + oldCredit - credit);
  const bounds = row.financialBounds;
  return { ...row, ...day, topUpCharge: charge, topUpGstCredit: credit,
    ...(majorUnits ? { gst, gstBreakdown: row.gstBreakdown ? {...row.gstBreakdown, topUpGstCredit:credit} : undefined,
      netRevenue: profit, profitPercent: profit === null ? null : row.revenue ? profit / row.revenue * 100 : 0,
      financialBounds: bounds && delta !== null && credit !== null ? { ...bounds,
        gst:{min:round(bounds.gst.min+oldCredit-credit),max:round(bounds.gst.max+oldCredit-credit)},
        netRevenue:{min:round(bounds.netRevenue.min+delta),max:round(bounds.netRevenue.max+delta)},
      } : undefined } : { profit }) };
}

/** Apply after cached reports are read, never persist an already-deducted profit snapshot. */
export async function withTopUpCharges(request: NextRequest, response: Response, funnel: AcquisitionFunnel) {
  if (!response.ok || response.status === 202) return response;
  const body = await response.clone().json();
  if (!Array.isArray(body.rows)) return response;
  if (funnel.startsWith("us-")) {
    const normalize = (report: typeof body) => ({...report, rows:report.rows.map((row: Parameters<typeof usProfitRow>[0])=>usProfitRow(row, report.attributionComplete !== false && !report.unknownRefundTime))});
    return Response.json({...normalize(body), ...(Array.isArray(body.additionalReports)
      ? {additionalReports:body.additionalReports.map(normalize)} : {})}, {status:response.status,headers:response.headers});
  }
  const db = () => getSupabaseAdmin({ fresh: true });
  const source = parseAdSource(request.nextUrl.searchParams);
  const mode = request.nextUrl.searchParams.get("dayMode") === "calendar_ist" ? "calendar_ist" : "business_1130_ist";
  const majorUnits = funnel === "astrorekha";
  const processReport = async (report: typeof body) => {
    const charges = await readProfitTopUps(db, report.rows.map((r: Row) => r.date), funnel, source, mode,
      funnel.startsWith("us-") ? "USD" : "INR", Number(report.exchangeRate || body.exchangeRate));
    const rows = (report.rows as Row[]).map(row => applyTopUpDay(row, charges.get(row.date)!, majorUnits));
    const totalCharge = rows.some(r => r.topUpCharge === null) ? null : round(rows.reduce((sum, r) => sum + r.topUpCharge!, 0));
    const totalCredit = rows.some(r => r.topUpGstCredit === null) ? null : round(rows.reduce((sum, r) => sum + r.topUpGstCredit!, 0));
    const totals = report.totals ? { ...report.totals, topUpCharge: totalCharge, topUpGstCredit:totalCredit,
      gst: totalCredit === null || report.totals.gst == null ? null : round(report.totals.gst + (report.totals.topUpGstCredit ?? 0) - totalCredit),
      netRevenue: totalCharge === null || totalCredit === null || report.totals.netRevenue == null ? null : round(report.totals.netRevenue + (report.totals.topUpCharge ?? 0) - (report.totals.topUpGstCredit ?? 0) - totalCharge + totalCredit) } : undefined;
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
    const contributions = row.contributions.map(part => {
      const owner = part.key === 'astrorekha:meta';
      const credit = owner ? day.topUpGstCredit === null ? null : day.topUpGstCredit / 100 : 0;
      return {...part, topUpGstCredit:credit, ...(report.country === 'us' ? {salesTax:0,adTax:0} : {}), values:financialValues({...part.values,
        gst:report.country === 'us' ? 0 : credit === null || part.values.gst === null ? null : round(part.values.gst + (part.topUpGstCredit ?? 0) - credit),
        topUpCharge:owner ? day.topUpCharge === null ? null : day.topUpCharge / 100 : 0},report.currency)};
    });
    return { ...combineRow(row.date, contributions, row.balances, report.currency), topUpSourceKey:'astrorekha:meta', topUps: day.topUps, topUpNote: day.topUpNote };
  });
  const total = { ...totalRows(rows, report.currency), topUps: rows.flatMap(row => row.topUps),
    topUpNote: rows.some(row => row.topUpNote) ? "Some selected days have incomplete top-up history." : undefined };
  return Response.json({ ...report, rows, total, complete: rows.every(row => row.values.profit !== null) }, { status: response.status, headers: response.headers });
}
