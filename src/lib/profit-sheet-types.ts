export interface AccountSpendBreakdown {
  accountId: string;
  accountName: string;
  currency: string;
  spend: number;
  usd: number;
  inr: number;
}

export interface DailySpendBreakdown {
  date: string;
  accounts: AccountSpendBreakdown[];
  totalUSD: number;
  totalINR: number;
  exchangeRate: number;
  fetchedAt: string;
}

export interface IndianAdAccountSpend {
  accountId: string;
  accountName: string;
  spendInr: number;
}

export interface ProfitSheetGstBreakdown {
  topUpGstCredit?: number | null;
  revenueGst: number;
  indianAdSpendInr: number;
  indianAdAccounts: IndianAdAccountSpend[];
  adGstCredit: number;
}

export interface AccountBalanceBreakdown {
  accountId: string;
  accountName: string;
  currency: "USD" | "INR";
  balanceMode: "outstanding" | "remaining_spend_limit";
  balance: number;
  usd: number;
  inr: number;
}

export interface AccountBalanceSummary {
  date: string;
  dayMode?: "calendar_ist" | "business_1130_ist";
  accounts: AccountBalanceBreakdown[];
  totalUSD: number;
  totalINR: number;
  exchangeRate: number;
  fetchedAt: string;
}

export interface GatewayRevenueBreakdown {
  date: string;
  dayMode: "business_1130_ist" | "calendar_ist";
  gateways: Array<{
    gateway: "payu" | "paytm" | "pinelabs" | "airpay" | "shiprocket";
    name: string;
    received: number;
    refunds: number;
    revenue: number;
    salesCount: number;
    refundCount: number;
  }>;
  received: number;
  refunds: number;
  revenue: number;
  fetchedAt: string;
}
