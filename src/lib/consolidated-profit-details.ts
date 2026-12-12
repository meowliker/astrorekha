import type { Contribution, Country } from './consolidated-profit';

/** Describe the existing reporting calculations; never recalculate or charge a payment. */
export function gstExplanation(part: Contribution, country: Country): string {
  const normal = part.key.split(':')[0] === 'astrorekha';
  const formula = country === 'us'
    ? 'Recorded sales tax on paid orders. No ad GST is added.'
    : normal
      ? '18% of net revenue − 18% of eligible India ad spend.'
      : 'Recorded sales GST + 18% of eligible India ad spend.';
  if (part.values.gst === null || part.salesTax == null || part.adTax == null) return formula;
  const money = (amount: number) => new Intl.NumberFormat('en-IN', {style:'currency',currency:country==='india'?'INR':'USD',currencyDisplay:'narrowSymbol',minimumFractionDigits:2,maximumFractionDigits:2}).format(amount);
  const calculation = country === 'us'
    ? `${money(part.salesTax)} sales tax = ${money(part.values.gst)}.`
    : `${money(part.salesTax)} ${normal ? '−' : '+'} ${money(Math.abs(part.adTax))} = ${money(part.values.gst)}.`;
  return `${formula} ${calculation}`;
}

export function platformFeeExplanation(part: Contribution): string {
  if (part.values.platformFee === null) return 'Platform fee is not yet available for all payments.';
  if (part.values.orders === 0 && part.values.received === 0) return 'No paid orders; no platform fee.';
  if (part.platformFeeNote?.includes('Fastrr:')) return 'Fastrr: 2% fee + 18% GST on the fee = 2.36% total. Fee rounded per order; base fee ₹1–₹500.';
  if (part.values.platformFee === 0) return 'No platform fee recorded for these orders.';
  return 'Actual recorded provider fees; no extra percentage added.';
}
