/** Reporting-only charges. Amounts stay in integer minor units until display. */
export type ProfitFeeKind = "top_up" | "platform";
export type ProfitFeeCurrency = "INR" | "USD";
export type ProfitFeeRecord = {
  // Provider/transaction/component key, shared across all imports and reporting windows.
  id: string;
  kind: ProfitFeeKind;
  occurredAt: string;
  currency: ProfitFeeCurrency;
  amountMinor: number;
  label: string;
};

function minor(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid charge basis");
  return value;
}

export const AGENCY_FEE_BPS = 350;
export const RECHARGE_GST_BPS = 1800;

/** Confirmed agency rate on credited ad funds BEFORE GST. GST is not added here. */
export function agencyTopUpCharge(principalMinor: number) {
  return percentageCharge(principalMinor, AGENCY_FEE_BPS);
}

export type TopUpBreakdownEntry = {
  id: string; accountName: string; accountId: string; occurredAt: string;
  currency: ProfitFeeCurrency; rechargeMinor: number; agencyFeeMinor: number; gstMinor: number;
  exchangeRate?: number;
};

/** Reconstruct the agreed agency recharge formula, retaining GST separately for reporting. */
export function reconstructAgencyTopUp(creditedMinor: number) {
  const agencyFeeMinor = agencyTopUpCharge(creditedMinor);
  const taxableMinor = creditedMinor + agencyFeeMinor;
  const gstMinor = percentageCharge(taxableMinor, RECHARGE_GST_BPS);
  const rechargeMinor = taxableMinor + gstMinor;
  if (!Number.isSafeInteger(rechargeMinor)) throw new Error("Recharge exceeds supported amount");
  return { rechargeMinor, agencyFeeMinor, gstMinor };
}

export function percentageCharge(principalMinor: number, basisPoints: number) {
  minor(principalMinor); minor(basisPoints);
  if (basisPoints > 10000) throw new Error("Invalid fee rate");
  // Integer half-up rounding; no intermediate floating-point amount conversion.
  const rounded = (BigInt(principalMinor) * BigInt(basisPoints) + BigInt(5000)) / BigInt(10000);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Charge exceeds supported amount");
  return Number(rounded);
}

export type FeeWindow = { startMillis: number; endMillis: number; currency: ProfitFeeCurrency };

/** Caller supplies the same half-open time bounds as the sheet's revenue rows. */
export function summarizeProfitFees(records: ProfitFeeRecord[], window: FeeWindow) {
  if (!Number.isFinite(window.startMillis) || !Number.isFinite(window.endMillis) || window.endMillis <= window.startMillis)
    throw new Error("Invalid charge reporting window");
  const seen = new Map<string, ProfitFeeRecord>();
  for (const record of records) {
    if (!record.id || !["top_up", "platform"].includes(record.kind) ||
        !["INR", "USD"].includes(record.currency) || !Number.isSafeInteger(record.amountMinor) ||
        !/(Z|[+-]\d{2}:\d{2})$/.test(record.occurredAt) || !Number.isFinite(Date.parse(record.occurredAt)))
      throw new Error("Invalid fee evidence");
    const existing = seen.get(record.id);
    if (existing && (existing.kind !== record.kind || existing.currency !== record.currency ||
        existing.amountMinor !== record.amountMinor || Date.parse(existing.occurredAt) !== Date.parse(record.occurredAt)))
      throw new Error("Conflicting fee evidence");
    seen.set(record.id, record);
  }
  const entries = [...seen.values()].filter(record => {
    const at = Date.parse(record.occurredAt);
    return at >= window.startMillis && at < window.endMillis;
  });
  // Conversion needs an explicit saved rate; never combine INR and USD silently.
  if (entries.some(entry => entry.currency !== window.currency)) throw new Error("Fee currency conversion required");
  const sum = (kind: ProfitFeeKind) => {
    const result = entries.filter(entry => entry.kind === kind).reduce((total, entry) => total + BigInt(entry.amountMinor), BigInt(0));
    if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error("Fee total exceeds supported amount");
    return Number(result);
  };
  return { topUpChargeMinor: sum("top_up"), platformFeeMinor: sum("platform"), entries };
}

/** Missing fee evidence must never silently become a confirmed zero deduction. */
export function profitAfterFees(profitMinor: number | null, topUpMinor: number | null, platformMinor: number | null) {
  if (profitMinor === null || topUpMinor === null || platformMinor === null) return null;
  if (![profitMinor, topUpMinor, platformMinor].every(Number.isSafeInteger)) throw new Error("Invalid profit or charge amount");
  const result = profitMinor - topUpMinor - platformMinor;
  if (!Number.isSafeInteger(result)) throw new Error("Profit exceeds supported amount");
  return result;
}
