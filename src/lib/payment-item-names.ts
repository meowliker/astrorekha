import { DEFAULT_PRICING, type PricingConfig } from './pricing';
import { CHAT_UNLIMITED_PASS_NAME, CHAT_UNLIMITED_PASS_TYPE } from './chat-unlimited-pass';

type PaymentProduct = { type?: string | null; bundle_id?: string | null; feature?: string | null; coins?: number | null };
const tokens = (value?: string | null) => String(value || '').split(',').map(x => x.trim()).filter(Boolean);
const title = (value: string) => value.replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

/** bundle_id and feature describe the same purchased item, not two invoice lines.
 * Match their product identity, never their display names. Separate payments remain separate.
 */
export function paymentItemNames(payment: PaymentProduct, pricing: PricingConfig): string[] {
  const type = String(payment.type || '').toLowerCase();
  const ids = tokens(payment.bundle_id);
  if (type === 'bundle' || type === 'bundle_payment') {
    return [pricing.bundles.find(x => x.id === ids[0])?.name || title(ids[0] || '') || 'Bundle Purchase'];
  }
  if (type === 'coins') return [`${Math.floor(Math.max(0, Number(payment.coins || 0)) / 3) || 'Question'} Questions`];
  if (type === CHAT_UNLIMITED_PASS_TYPE) return [CHAT_UNLIMITED_PASS_NAME];
  const products = type === 'upsell'
    ? [...pricing.upsells, ...pricing.reports, ...DEFAULT_PRICING.upsells, ...DEFAULT_PRICING.reports]
    : [...pricing.reports, ...pricing.upsells, ...DEFAULT_PRICING.reports, ...DEFAULT_PRICING.upsells];
  const resolve = (token: string) => products.find(x => x.id === token) || products.find(x => x.feature === token);
  const identity = (token: string) => resolve(token)?.feature || token;
  // Keep explicit product entries; omit only feature aliases already represented by them.
  const represented = new Set(ids.map(identity));
  const extra = tokens(payment.feature).filter(token => {
    const key = identity(token);
    if (represented.has(key)) return false;
    represented.add(key);
    return true;
  });
  const names = [...ids, ...extra].map(token => resolve(token)?.name || title(token)).filter(Boolean);
  return names.length ? names : ['AstroRekha Digital Service'];
}

/** Allocate minor units so even three discounted items add up to the captured total. */
export function splitPaymentAmount(total: number, count: number): number[] {
  const minor = Math.round(total * 100);
  return Array.from({ length: count }, (_, index) =>
    (Math.round(minor * (index + 1) / count) - Math.round(minor * index / count)) / 100);
}
