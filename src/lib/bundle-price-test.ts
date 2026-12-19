import { GATEWAY_TEST_ID } from './gateway-test';
import type { PricingConfig } from './pricing';
export const BUNDLE_PRICE_TEST_ID = 'bundle-prices-729-999-1769-v1';
export const BUNDLE_PRICE_TEST_COOKIE = 'ar_bundle_price_test';
export const BUNDLE_PRICE_TEST_PRICES: Record<string, number> = {
  'palm-reading': 729, 'palm-birth': 999, 'palm-birth-sketch': 1769,
};
export type PriceAssignment = { id: string; variant: 'A' | 'B'; prices: Record<string, number>; exposed_at?: string | null };
export function applyBundlePrices(pricing: PricingConfig, prices: Record<string, number>): PricingConfig {
  return { ...pricing, bundles: pricing.bundles.map(plan => {
    const price = prices[plan.id];
    if (!Number.isFinite(price) || price <= 0) return plan;
    const discount = plan.originalPrice > price ? `${Math.round((1 - price / plan.originalPrice) * 100)}% OFF` : '';
    return { ...plan, price, displayPrice: price, discount };
  }) };
}
export function priceExperimentTags(order: { paywall_test_id?: string | null; paywall_variant?: string | null }) {
  return (order.paywall_test_id === BUNDLE_PRICE_TEST_ID || order.paywall_test_id === GATEWAY_TEST_ID) && ['A', 'B'].includes(order.paywall_variant || '')
    ? { experiment_id: order.paywall_test_id, experiment_variant: order.paywall_variant! } : {};
}
