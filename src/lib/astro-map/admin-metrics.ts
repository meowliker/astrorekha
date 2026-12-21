export const ASTRO_MAP_ADMIN_START = "2026-12-16";
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const istDay = (at = Date.now()) => new Date(at + 19800000).toISOString().slice(0, 10);
export const businessDay = (at = Date.now()) => new Date(at - 21600000).toISOString().slice(0, 10);
export const istDateTime = (at: string | null | undefined) => at ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(at)) + " IST" : "—";
export const scheduledReportTime = (paid: string | null) => paid ? new Date(Date.parse(paid) + 12 * 3600000).toISOString() : null;
export type MapDaily = { day: string; orders: number; gross: number; refunds: number; fees: number | null; ad_spend: number | null; fulfillment: number | null; profit: number | null; note: string | null; spendSource?: string; syncedAt?: string; balance?: number | null };
export function profitRow(d: MapDaily) {
 const revenue = d.gross - d.refunds;
 // Match the other US profit sheets: net receipts less advertising spend.
 const profit = d.ad_spend === null ? null : revenue - d.ad_spend;
 return { date: d.day, orders: d.orders, bundles: d.orders, received: d.gross, refund: d.refunds, revenue,
  adsUsd: d.ad_spend, adsInr: d.ad_spend, salesGst: 0, adGst: 0, balance: d.balance ?? null,
  profit, roas: d.ad_spend ? revenue / d.ad_spend : null, platformFee: d.fees,
  fulfillment: d.fulfillment, afterCosts: profit === null || d.fees === null || d.fulfillment === null ? null : profit - d.fees - d.fulfillment };
}
