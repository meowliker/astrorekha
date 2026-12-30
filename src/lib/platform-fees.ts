/** Reporting only: never use these amounts to charge or refund a customer. */
import { percentageCharge } from './profit-fees';

export type PlatformFeeEvidence = {
  paymentKey: string;
  component: 'checkout' | 'gateway';
  amountMinor: number;
  evidenceId: string;
};
export type PlatformFeePurchase = {
  id: string; paymentKey: string; gateway: string; amountMinor: number;
  currency: string; occurredAt: string;
};
export type PlatformFeeSummary = {
  platformFee: number | null;
  knownPlatformFee: number;
  fastrrCommission: number;
  gatewayFee: number | null;
  missingFeePayments: number;
  platformFeeNote?: string;
};

/** Verified against Fastrr wallet AirPay debits on 7 Dec 2026.
 * Round commission first, then its GST: ₹659.62 -> ₹13.19 + ₹2.37 = ₹15.56.
 * This is a rate calculation, not an imported settlement/commission statement.
 */
export function fastrrAirpayCommission(amountMinor: number) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Invalid paid amount');
  const commission = Math.min(50000, Math.max(100, percentageCharge(amountMinor, 200)));
  return commission + percentageCharge(commission, 1800);
}

/** Each captured payment owns exactly one checkout fee and one gateway fee.
 * Imported actual fees REPLACE calculated fees; they are never added on top.
 * Owner confirmed 7 Dec 2026: Airpay via Fastrr has no additional gateway charge.
 * That confirmation applies only to the verified shiprocket/Airpay integration.
 * Refund principal is not a fee credit. Fee credits need provider evidence.
 */
export function summarizePlatformFees(purchases: PlatformFeePurchase[], evidence: PlatformFeeEvidence[] = []): PlatformFeeSummary {
  const fees = new Map<string, PlatformFeeEvidence>();
  const evidenceComponents = new Map<string,string>();
  for (const fee of evidence) {
    if (!fee.paymentKey || !fee.evidenceId || !['checkout','gateway'].includes(fee.component) || !Number.isSafeInteger(fee.amountMinor)) throw new Error('Invalid fee evidence');
    const key = `${fee.paymentKey}:${fee.component}`, old = fees.get(key);
    const evidenceKey = `${fee.paymentKey}:${fee.evidenceId}`;
    if (evidenceComponents.has(evidenceKey) && evidenceComponents.get(evidenceKey) !== fee.component) throw new Error("Same fee evidence reused for checkout and gateway");
    evidenceComponents.set(evidenceKey,fee.component);
    if (old && old.amountMinor !== fee.amountMinor) throw new Error('Conflicting fee evidence');
    fees.set(key,fee);
  }
  const payments = new Map<string, PlatformFeePurchase>();
  for (const purchase of purchases) {
    if (!purchase.id || !purchase.paymentKey || purchase.currency !== 'INR' || !Number.isSafeInteger(purchase.amountMinor) || purchase.amountMinor <= 0 || !Number.isFinite(Date.parse(purchase.occurredAt))) throw new Error('Invalid fee purchase');
    const old = payments.get(purchase.paymentKey);
    if (old && (old.amountMinor !== purchase.amountMinor || old.gateway !== purchase.gateway || old.occurredAt !== purchase.occurredAt)) throw new Error('Conflicting payment copies');
    payments.set(purchase.paymentKey,purchase);
  }
  let checkout = 0, gateway = 0, missing = 0, estimated = 0, calculated = false;
  for (const purchase of payments.values()) {
    const checkoutFee = fees.get(`${purchase.paymentKey}:checkout`);
    const gatewayFee = fees.get(`${purchase.paymentKey}:gateway`);
    if (purchase.gateway === 'superprofile') {
      if (checkoutFee) throw new Error('Expected a single inclusive Cosmofeed gateway fee');
      if (gatewayFee) gateway += gatewayFee.amountMinor;
      else {
        const commission = percentageCharge(purchase.amountMinor, 500);
        gateway += commission + percentageCharge(commission, 1800);
        estimated++;
      }
      continue;
    }
    const derived = purchase.gateway === 'shiprocket' ? fastrrAirpayCommission(purchase.amountMinor) : 0;
    checkout += checkoutFee?.amountMinor ?? derived;
    calculated ||= !checkoutFee && purchase.gateway === 'shiprocket';
    gateway += gatewayFee?.amountMinor ?? 0;
    if (!gatewayFee && purchase.gateway !== "shiprocket") missing++;
  }
  const knownPlatformFee = checkout + gateway;
  if (!Number.isSafeInteger(knownPlatformFee)) throw new Error('Fee total exceeds supported amount');
  return { platformFee: missing ? null : knownPlatformFee, knownPlatformFee,
    fastrrCommission: checkout, gatewayFee: missing ? null : gateway, missingFeePayments: missing,
    platformFeeNote: [calculated ? 'Fastrr: 2% commission plus 18% GST on the commission, rounded per paid order. Airpay: no additional charge. Provider fee credits require separate evidence.' : '',
      estimated ? `${estimated} Cosmofeed fee(s) estimated at 5% of gross plus 18% GST on the fee. Verified settlement charges replace estimates.` : '',
      missing ? 'Separate gateway fees are not yet verified. The complete platform fee and profit remain unavailable; missing fees are not treated as zero.' : ''].filter(Boolean).join(' ') || undefined };
}
