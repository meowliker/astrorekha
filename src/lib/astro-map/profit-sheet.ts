import type { ProfitSheetRow } from "@/components/admin/revenue/ProfitSheetTab";
import type { MapDaily } from "./admin-metrics";

/** Adapt only Astro Map's verified minor-unit totals to the normal profit sheet. */
export function mapProfitSheetRows(daily: MapDaily[]): ProfitSheetRow[] {
  return daily.map(row => {
    const revenue = (row.gross - row.refunds) / 100;
    const ads = row.ad_spend === null ? Number.NaN : row.ad_spend / 100;
    const fee = row.fees === null ? null : row.fees / 100;
    const profit = fee === null || !Number.isFinite(ads) ? Number.NaN : revenue - ads - fee;
    return {
      date: row.day,
      day: new Date(`${row.day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
      grossRevenue: row.gross / 100, refundAmount: row.refunds / 100, revenue,
      adsCostUSD: ads, adsCostINR: ads, gst: 0, topUpCharge: 0,
      platformFee: fee, knownPlatformFee: fee ?? 0,
      netRevenue: profit, profitPercent: revenue > 0 ? profit / revenue * 100 : 0,
      bundleRevenue: revenue, bundlePurchases: row.orders, transactionCount: row.orders,
      roas: ads > 0 ? revenue / ads : Number.NaN,
      spendUnavailable: row.ad_spend === null, profitUnavailable: !Number.isFinite(profit),
    };
  });
}
