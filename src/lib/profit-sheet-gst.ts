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

export function calculateProfitSheetGst(revenue: number, revenueGstRate: number, indianAdSpendInr: number) {
  const revenueGst = roundInr(revenue * revenueGstRate);
  const adGstCredit = roundInr(indianAdSpendInr * INDIAN_AD_GST_RATE);
  return { revenueGst, adGstCredit, gst: roundInr(revenueGst - adGstCredit) };
}
