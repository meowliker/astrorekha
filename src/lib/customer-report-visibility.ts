import type { NormalizedUnlockedFeatures } from "@/lib/unlocked-features";

const RETIRED_REPORTS = new Set(["prediction2026", "vastuShastraGuide"]);

// Paused reports remain available to customers who already unlocked them.
const HIDDEN_UNPURCHASED_REPORTS = new Set<string>([
  "pastLifeReport",
  "futurePartnerReport",
]);

export function isCustomerReportRetired(feature: string): boolean {
  return RETIRED_REPORTS.has(feature);
}

export function isReportAvailableForPurchase(feature: string): boolean {
  return !isCustomerReportRetired(feature) && !HIDDEN_UNPURCHASED_REPORTS.has(feature);
}

export function isCustomerReportVisible(
  feature: keyof NormalizedUnlockedFeatures,
  unlockedFeatures: Partial<NormalizedUnlockedFeatures>,
): boolean {
  if (isCustomerReportRetired(feature)) return false;
  return unlockedFeatures[feature] === true || isReportAvailableForPurchase(feature);
}
