import { percentageCharge, RECHARGE_GST_BPS, type TopUpBreakdownEntry } from "./profit-fees";
import { indianAdGstApplies } from "./profit-sheet-gst";
import type { ProfitSheetGstBreakdown } from "./profit-sheet-types";

// The normal India table is a view of the already loaded daily rows. Never use
// the old profit or net GST as inputs, because both have credits applied.
type SavedDay = {
  date: string;
  revenue: number;
  grossRevenue?: number;
  refundAmount?: number;
  platformFee?: number | null;
  topUpCharge?: number | null;
  topUpGstCredit?: number | null;
  topUps?: TopUpBreakdownEntry[];
  gstBreakdown?: ProfitSheetGstBreakdown;
  adsCostINR: number | null;
  spendUnavailable?: boolean;
  profitUnavailable?: boolean;
  bundlePurchases: number;
  transactionCount: number;
};

type Amount = number | null;
const paise = (v: number | null | undefined): Amount =>
  v != null && Number.isSafeInteger(Math.round(v * 100)) ? Math.round(v * 100) : null;

function commissionTax(day: SavedDay, fee: Amount): Amount {
  if (fee == null || fee < 0) return null;
  if (!day.topUps?.length) return percentageCharge(fee, RECHARGE_GST_BPS);
  // Preserve per-recharge rounding and use the same saved FX rate as the fee.
  let tax = 0,
    sum = 0;
  const seen = new Set<string>();
  for (const entry of day.topUps) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const fx = entry.currency === "INR" ? 1 : entry.exchangeRate;
    if (
      !fx ||
      !Number.isFinite(fx) ||
      fx < 0 ||
      !Number.isSafeInteger(entry.agencyFeeMinor) ||
      entry.agencyFeeMinor < 0
    )
      return null;
    sum += Math.round(entry.agencyFeeMinor * fx);
    tax += Math.round(percentageCharge(entry.agencyFeeMinor, RECHARGE_GST_BPS) * fx);
  }
  return sum === fee ? tax : null;
}

function ratios(profit: Amount, netRevenue: number, adCost: Amount) {
  return {
    profitPercent: profit != null && netRevenue > 0 ? (100 * profit) / netRevenue : null,
    roas: adCost != null && adCost > 0 ? netRevenue / adCost : null,
  };
}

export function indiaProfitDay(day: SavedDay) {
  const savedNet = Math.round(day.revenue * 100);
  const gross = paise(day.grossRevenue);
  const refund = paise(day.refundAmount) ?? (gross == null ? 0 : gross - savedNet);
  const revenue = gross ?? savedNet + refund;
  const afterRefund = revenue - refund;
  const gst = Math.sign(afterRefund) * Math.round((Math.abs(afterRefund) * 18) / 118);
  const netRevenue = afterRefund - gst;
  const platformFee = paise(day.platformFee);
  const agencyFee = paise(day.topUpCharge);
  const commissionGst = commissionTax(day, agencyFee);
  const commission = agencyFee == null || commissionGst == null ? null : agencyFee + commissionGst;
  const adCost = day.spendUnavailable ? null : paise(day.adsCostINR);
  const profit =
    day.profitUnavailable || platformFee == null || commission == null || adCost == null
      ? null
      : netRevenue - platformFee - commission - adCost;
  const directAdGst =
    !indianAdGstApplies(day.date) || adCost === 0
      ? 0
      : adCost == null
        ? null
        : paise(day.gstBreakdown?.adGstCredit);
  // Saved recharge GST already includes the tax on the agency fee. Split
  // that amount for the detail view without ever adding the same GST twice.
  const savedCredit =
    day.topUpGstCredit === undefined ? day.gstBreakdown?.topUpGstCredit : day.topUpGstCredit;
  const rechargeTotal = savedCredit === undefined && agencyFee === 0 ? 0 : paise(savedCredit);
  const rechargeGst =
    rechargeTotal == null || commissionGst == null || rechargeTotal < commissionGst
      ? null
      : rechargeTotal - commissionGst;
  const inputCredit =
    rechargeGst == null || commissionGst == null || directAdGst == null
      ? null
      : rechargeGst + commissionGst + directAdGst;
  const actualProfit = profit == null || inputCredit == null ? null : profit + inputCredit;
  return {
    bundles: day.bundlePurchases,
    orders: day.transactionCount,
    revenue,
    refund,
    afterRefund,
    gst,
    netRevenue,
    platformFee,
    agencyFee,
    commissionGst,
    commission,
    adCost,
    profit,
    rechargeGst,
    directAdGst,
    inputCredit,
    actualProfit,
    ...ratios(actualProfit, netRevenue, adCost),
  };
}

export type IndiaProfit = ReturnType<typeof indiaProfitDay>;

export function indiaProfitTotal(days: IndiaProfit[]): IndiaProfit {
  function sum(key: keyof IndiaProfit) {
    let total = 0;
    for (const day of days) {
      const value = day[key];
      if (value == null) return null;
      total += value;
    }
    return total;
  }
  const netRevenue = sum("netRevenue")!,
    actualProfit = sum("actualProfit"),
    adCost = sum("adCost");
  return {
    bundles: sum("bundles")!,
    orders: sum("orders")!,
    revenue: sum("revenue")!,
    refund: sum("refund")!,
    afterRefund: sum("afterRefund")!,
    gst: sum("gst")!,
    netRevenue,
    platformFee: sum("platformFee"),
    agencyFee: sum("agencyFee"),
    commissionGst: sum("commissionGst"),
    commission: sum("commission"),
    adCost,
    profit: sum("profit"),
    rechargeGst: sum("rechargeGst"),
    directAdGst: sum("directAdGst"),
    inputCredit: sum("inputCredit"),
    actualProfit,
    ...ratios(actualProfit, netRevenue, adCost),
  };
}

export function matchesIndiaRoas(day: IndiaProfit, filter: string) {
  if (filter === "positive") return day.roas != null && day.roas > 1;
  if (filter === "negative") return day.roas != null && day.roas <= 1;
  if (filter === "noads") return day.adCost === 0;
  return true;
}
