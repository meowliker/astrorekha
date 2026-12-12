/** US reporting policy: net receipts less ad spend, with no tax or fee deductions.
 * This changes only reports, never the underlying receipts, invoices or refunds. */
export function usProfitRow<T extends { revenue: number | null; adsInr: number | null; stale?: boolean; profit?: number | null }>(row: T, complete = true) {
  const known = complete && Number.isFinite(row.revenue) && Number.isFinite(row.adsInr) && !row.stale;
  return {...row, salesGst:0, adGst:0, topUpCharge:0, topUpGstCredit:0, platformFee:0, topUps:[],
    profit:known ? row.revenue! - row.adsInr! : null};
}
