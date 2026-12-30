/** Inspect the page already returned by get_product. This verifies the merchant
 * settings only. No setting on a page proves Meta received a matching event ID. */
export type HostedTracking = {
  fbPixels?: unknown[];
  facebook?: {
    isEnabled?: boolean;
    items?: { pixelId?: string; metrics?: string[] }[];
  };
};

export function checkSuperProfileMeta(
  tracking: HostedTracking | undefined,
  internal: boolean,
  expectedPixel = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim(),
) {
  const fb = tracking?.facebook;
  if (!fb || !Array.isArray(fb.items) || typeof fb.isEnabled !== "boolean") return "unavailable";
  if (tracking?.fbPixels?.length) return "legacy-pixel";
  if (internal) return !fb.isEnabled && !fb.items.length ? "ok" : "test-tracking-enabled";
  if (!fb.isEnabled || !fb.items.length) return "disabled";
  if (fb.items.length !== 1) return "multiple-pixels";
  const item = fb.items[0];
  if (!expectedPixel || item?.pixelId !== expectedPixel) return "pixel-mismatch";
  if (!Array.isArray(item.metrics)) return "unavailable";
  const triggers = item.metrics.filter(m => m === "paymentComplete").length;
  if (triggers > 1) return "duplicate-purchase-trigger";
  return triggers === 1 ? "ok" : "missing-purchase-trigger";
}
