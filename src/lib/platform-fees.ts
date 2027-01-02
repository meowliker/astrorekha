/** Reporting only: never use these amounts to charge or refund a customer. */
import { percentageCharge } from './profit-fees';

export type PlatformFeeEvidence = {
  paymentKey: string;
  component: 'checkout' | 'gateway';
  amountMinor: number;
  gstMinor?: number;
  evidenceId: string;
};
export type PlatformFeePurchase = {
  id: string; paymentKey: string; gateway: string; amountMinor: number;
  currency: string; occurredAt: string;
};
export type PlatformFeeSummary = {
  platformFee: number | null;
  platformFeeGst: number | null;
  knownPlatformFee: number;
  fastrrCommission: number;
  gatewayFee: number | null;
  missingFeePayments: number;
  estimatedFeePayments?: number;
  platformFeeNote?: string;
};

/** Verified against Fastrr wallet AirPay debits on 7 Dec 2026.
 * Round commission first, then its GST: ₹659.62 -> ₹13.19 + ₹2.37 = ₹15.56.
 * This is a rate calculation, not an imported settlement/commission statement.
 */
function fastrrAirpayCharges(amountMinor: number) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Invalid paid amount');
  const baseFee = Math.min(50000, Math.max(100, percentageCharge(amountMinor, 200)));
  return { baseFee, gst: percentageCharge(baseFee, 1800) };
}

export function fastrrAirpayCommission(amountMinor: number) {
  const charge = fastrrAirpayCharges(amountMinor);
  return charge.baseFee + charge.gst;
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
    const tax = fee.gstMinor ?? (fee.amountMinor === 0 ? 0 : undefined);
    if (tax !== undefined && (!Number.isSafeInteger(tax) || tax < Math.min(fee.amountMinor, 0) || tax > Math.max(fee.amountMinor, 0)))
      throw new Error("Invalid fee GST");
    const key = `${fee.paymentKey}:${fee.component}`, old = fees.get(key);
    const evidenceKey = `${fee.paymentKey}:${fee.evidenceId}`;
    if (evidenceComponents.has(evidenceKey) && evidenceComponents.get(evidenceKey) !== fee.component) throw new Error("Same fee evidence reused for checkout and gateway");
    evidenceComponents.set(evidenceKey,fee.component);
    if (old && (old.amountMinor !== fee.amountMinor || (old.gstMinor !== undefined && tax !== undefined && old.gstMinor !== tax)))
      throw new Error('Conflicting fee evidence');
    fees.set(key, { ...fee, gstMinor: tax ?? old?.gstMinor });
  }
  const payments = new Map<string, PlatformFeePurchase>();
  for (const purchase of purchases) {
    if (!purchase.id || !purchase.paymentKey || purchase.currency !== 'INR' || !Number.isSafeInteger(purchase.amountMinor) || purchase.amountMinor <= 0 || !Number.isFinite(Date.parse(purchase.occurredAt))) throw new Error('Invalid fee purchase');
    const old = payments.get(purchase.paymentKey);
    if (old && (old.amountMinor !== purchase.amountMinor || old.gateway !== purchase.gateway || old.occurredAt !== purchase.occurredAt)) throw new Error('Conflicting payment copies');
    payments.set(purchase.paymentKey,purchase);
  }
  let checkout = 0, gateway = 0, missing = 0, estimatedCosmofeed = 0, estimatedPineLabs = 0, calculated = false;
  let gst = 0, gstComplete = true;
  const addGst = (tax: number | undefined) => {
    if (tax === undefined) gstComplete = false;
    else gst += tax;
  };
  for (const purchase of payments.values()) {
    const checkoutFee = fees.get(`${purchase.paymentKey}:checkout`);
    const gatewayFee = fees.get(`${purchase.paymentKey}:gateway`);
    if (purchase.gateway === 'superprofile') {
      if (checkoutFee) throw new Error('Expected a single inclusive Cosmofeed gateway fee');
      if (gatewayFee) {
        gateway += gatewayFee.amountMinor;
        addGst(gatewayFee.gstMinor);
      } else {
        const baseFee = percentageCharge(purchase.amountMinor, 500);
        const tax = percentageCharge(baseFee, 1800);
        gateway += baseFee + tax;
        addGst(tax);
        estimatedCosmofeed++;
      }
      continue;
    }
    if (checkoutFee) {
      checkout += checkoutFee.amountMinor;
      addGst(checkoutFee.gstMinor);
    } else if (purchase.gateway === 'shiprocket') {
      const charge = fastrrAirpayCharges(purchase.amountMinor);
      checkout += charge.baseFee + charge.gst;
      addGst(charge.gst);
      calculated = true;
    }
    if (gatewayFee) {
      gateway += gatewayFee.amountMinor;
      addGst(gatewayFee.gstMinor);
    } else if (purchase.gateway === 'pinelabs') {
      // Provisional total deduction. The 2.30% payout rows do not establish a GST split.
      gateway += percentageCharge(purchase.amountMinor, 230);
      gstComplete = false;
      estimatedPineLabs++;
    } else if (purchase.gateway !== 'shiprocket') missing++;
  }
  const knownPlatformFee = checkout + gateway;
  if (!Number.isSafeInteger(knownPlatformFee)) throw new Error('Fee total exceeds supported amount');
  return { platformFee: missing ? null : knownPlatformFee, platformFeeGst: missing || !gstComplete ? null : gst, knownPlatformFee,
    fastrrCommission: checkout, gatewayFee: missing ? null : gateway, missingFeePayments: missing,
    estimatedFeePayments: estimatedCosmofeed + estimatedPineLabs,
    platformFeeNote: [calculated ? 'Fastrr: 2% fee + 18% GST on the fee = 2.36% total. ₹1–₹500 base fee per order.' : '',
      estimatedCosmofeed ? `${estimatedCosmofeed} Cosmofeed fee(s) estimated at 5% of gross plus 18% GST on the fee. Verified settlement charges replace estimates.` : '',
      estimatedPineLabs ? `${estimatedPineLabs} Pine Labs fee(s) estimated at 2.30% total. GST is unverified. Verified settlement charges replace estimates.` : '',
      missing ? 'Separate gateway fees are not yet verified. The complete platform fee and profit remain unavailable; missing fees are not treated as zero.' : ''].filter(Boolean).join(' ') || undefined };
}
