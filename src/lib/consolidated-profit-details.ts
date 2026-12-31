import type { Contribution, Country } from './consolidated-profit';

/** Describe the existing reporting calculations; never recalculate or charge a payment. */
export function gstExplanation(part: Contribution, country: Country): string {
  const normal = part.key.split(':')[0] === 'astrorekha';
  const google = part.key.endsWith(':google');
  const unassigned = part.key.endsWith(':google-unassigned');
  const topUp = normal && !google && !unassigned;
  const formula = country === 'us'
    ? 'No tax or fee deductions. Profit = revenue − ad spend.'
    : google ? '18% of revenue after refunds − 18% of Google ad spend.'
    : unassigned ? '18% of revenue after refunds. No ad spend is assigned.'
    : normal
      ? '18% of revenue after refunds − 18% of direct Meta spend − estimated Shiprocket top-up GST.'
      : '18% of revenue after refunds − 18% of direct Meta spend.';
  if (country === 'us') return formula;
  if (topUp && part.topUpGstCredit === null) return `${formula} Top-up GST is unavailable.`;
  if (part.values.gst === null || part.salesTax == null || part.adTax == null) return formula;
  const money = (amount: number) => new Intl.NumberFormat('en-IN', {style:'currency',currency:country==='india'?'INR':'USD',currencyDisplay:'narrowSymbol',minimumFractionDigits:2,maximumFractionDigits:2}).format(amount);
  const calculation = `${money(part.salesTax)} − ${money(Math.abs(part.adTax))}${topUp ? ` − ${money(part.topUpGstCredit ?? 0)}` : ''} = ${money(part.values.gst)}.`;
  return `${formula} ${calculation}`;
}

export function platformFeeExplanation(part: Contribution): string {
  if (part.values.platformFee === null) return 'Platform fee is not yet available for all payments.';
  if (part.values.orders === 0 && part.values.received === 0) return 'No paid orders; no platform fee.';
  if (part.platformFeeNote?.includes('Fastrr:')) return 'Fastrr: 2% fee + 18% GST on the fee = 2.36% total. Fee rounded per order; base fee ₹1–₹500.';
  if (part.values.platformFee === 0) return 'No platform fee recorded for these orders.';
  return 'Actual recorded provider fees; no extra percentage added.';
}
