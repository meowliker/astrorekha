import type { PricingConfig } from "./pricing";
import { quotePaymentOrder } from "./payment-quote";
import { isReportAvailableForPurchase } from "./customer-report-visibility";

/** One fixed-price hosted page per currently offered product. Paused standalone
 * products stay paused even when a bundle still includes the same feature. */
export function superProfileCatalog(pricing: PricingConfig, extended = false, combinations = false) {
  const bundles = pricing.bundles.filter(p => p.active)
    .map(p => quotePaymentOrder(pricing, { type: "bundle", bundleId: p.id }));
  if (!extended) return bundles;
  return [
    ...bundles,
    ...pricing.reports.filter(p => p.active && isReportAvailableForPurchase(p.feature))
      .map(p => quotePaymentOrder(pricing, { type: "report", packageId: p.id })),
    ...pricing.upsells.filter(p => p.active && isReportAvailableForPurchase(p.feature))
      .map(p => quotePaymentOrder(pricing, { type: "upsell", bundleId: p.id })),
    ...pricing.coinPackages.filter(p => p.active)
      .map(p => quotePaymentOrder(pricing, { type: "coins", packageId: p.id })),
    quotePaymentOrder(pricing, { type: "chat_pass" }),
    ...(combinations ? superProfileAddonCombinations(pricing) : []),
  ];
}

/** Materialize every supported cart; never mutate a shared hosted page per buyer. */
export function superProfileAddonCombinations(pricing: PricingConfig) {
  const addons = pricing.upsells.filter(p => p.active && isReportAvailableForPurchase(p.feature));
  if (addons.length > 6) throw new Error("Combined checkout catalog needs review before adding more than six add-ons.");
  const quotes = [];
  for (let mask = 1; mask < 2 ** addons.length; mask++) {
    const selected = addons.filter((_, index) => mask & (1 << index));
    if (selected.length >= 2) quotes.push(quotePaymentOrder(pricing, { type: "upsell", bundleId: selected.map(p => p.id).join(",") }));
  }
  return quotes;
}
