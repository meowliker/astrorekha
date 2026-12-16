import type { AcquisitionFunnel } from "./admin-acquisition";

// Confirmed Shiprocket agency accounts. Explicit ownership prevents shared-account charges
// being deducted once in every funnel. Other accounts are not inferred from their names.
export const SHIPROCKET_TOPUP_ACCOUNTS: Record<string, AcquisitionFunnel> = {
  "1824756195370935": "astrorekha",
  "1123080110423751": "astrorekha",
};

export function usesTopUpGst(accountId: string) {
  return Object.hasOwn(SHIPROCKET_TOPUP_ACCOUNTS, String(accountId).replace(/^act_/, ""));
}

// Preserve the full spend for reporting. Only identified direct INR accounts
// contribute a spend-based credit. Shiprocket is handled once on the funding day.
export function directIndianSpend(accounts: readonly {accountId:string; spendInr:number}[]) {
  return accounts.reduce((total, account) => {
    if (!account.accountId || usesTopUpGst(account.accountId)) return total;
    return total + account.spendInr;
  }, 0);
}

export const INDIAN_AD_GST_PERCENT = 18;
export const INDIAN_AD_GST_RATE = INDIAN_AD_GST_PERCENT / 100;
export const INDIAN_AD_GST_START_DATE = "2026-10-01";

export function indianAdGstApplies(date: string): boolean {
  return date >= INDIAN_AD_GST_START_DATE;
}

export function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Recorded GST is already part of the receipt. Keep amounts in paise until display.
 * For partial refunds use the original order's tax ratio, rounded once per event.
 * Unitemized inclusive prices use the tax fraction. Untagged legacy rows retain
 * their existing reporting estimate when no order tax is available. */
export function orderSalesGstPaise(order: {amount?:unknown; gst_amount?:unknown; tax_mode?:unknown; gst_rate?:unknown},
  amountPaise: number, date: string): number {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0) throw new Error('Invalid order amount');
  if (order.gst_amount != null) {
    const tax = Math.abs(Number(order.gst_amount)), gross = Math.abs(Number(order.amount));
    if (!Number.isSafeInteger(tax) || !Number.isSafeInteger(gross) || tax > gross) throw new Error('Invalid recorded order GST');
    if (amountPaise === gross || tax === 0) return tax;
    return Math.round(amountPaise * tax / gross);
  }
  const rate = Number(order.gst_rate ?? (indianAdGstApplies(date) ? 18 : 5));
  if (!Number.isFinite(rate) || rate < 0) throw new Error('Invalid GST rate');
  return Math.round(amountPaise * rate / (order.tax_mode === 'inclusive' ? 100 + rate : 100));
}

/** Management estimate on total receipts less refunds, including the tax in the
 * price. Round once per reporting row. Invoice and refund tax remain separate. */
export function indiaRevenueGstPaise(revenuePaise: number) {
  if (!Number.isSafeInteger(revenuePaise)) throw new Error("Invalid reporting revenue");
  const tax = Math.round(Math.abs(revenuePaise) * 18 / 100);
  return revenuePaise < 0 && tax ? -tax : tax;
}

export function calculateProfitSheetGst(revenue: number, revenueGstRate: number, indianAdSpendInr: number) {
  const revenueGst = revenueGstRate === 0.18
    ? indiaRevenueGstPaise(Math.round(revenue * 100)) / 100
    : roundInr(revenue * revenueGstRate);
  const adGstCredit = roundInr(indianAdSpendInr * INDIAN_AD_GST_RATE);
  return { revenueGst, adGstCredit, gst: roundInr(revenueGst - adGstCredit) };
}
