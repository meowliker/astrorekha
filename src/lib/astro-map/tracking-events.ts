import { ASTRO_MAP_PRICE, ASTRO_MAP_PLANS, getMapPlan } from "./catalog";
export const eventNames = ["page_view", "landing", "quiz_started", "quiz_step", "quiz_completed", "email_saved", "promo_view", "offer", "checkout_view", "payment_info", "checkout", "checkout_error", "purchase"] as const;
export type MapEvent = typeof eventNames[number];
export const eventMapping: Record<MapEvent, { ga: string; meta: string; custom?: boolean }> = {
  // The shared stream already owns standard page_view via Enhanced Measurement.
  page_view: { ga: "astro_map_page_view", meta: "PageView" },
  landing: { ga: "view_item", meta: "ViewContent" },
  quiz_started: { ga: "astro_map_quiz_start", meta: "AstroMapQuizStart", custom: true },
  quiz_step: { ga: "astro_map_quiz_step", meta: "AstroMapQuizStep", custom: true },
  quiz_completed: { ga: "astro_map_quiz_complete", meta: "AstroMapQuizComplete", custom: true },
  email_saved: { ga: "generate_lead", meta: "Lead" },
  promo_view: { ga: "view_promotion", meta: "AstroMapPromoView", custom: true },
  offer: { ga: "astro_map_offer_view", meta: "AstroMapOfferView", custom: true },
  checkout_view: { ga: "begin_checkout", meta: "InitiateCheckout" },
  payment_info: { ga: "add_payment_info", meta: "AddPaymentInfo" },
  checkout: { ga: "astro_map_checkout_created", meta: "AstroMapCheckoutCreated", custom: true },
  checkout_error: { ga: "astro_map_checkout_error", meta: "AstroMapCheckoutError", custom: true },
  purchase: { ga: "purchase", meta: "Purchase" },
};
export function eventCommerce(event: MapEvent, cents = ASTRO_MAP_PRICE, purchasedPlan?: string | null) {
  const value = cents / 100;
  // Checkout amounts come from the current catalog. Historical purchases can
  // share the same amount with a different package, so use only their order ID's plan.
  const plan = event === "purchase"
    ? getMapPlan(purchasedPlan)
    : ["checkout_view", "payment_info", "checkout"].includes(event)
      ? ASTRO_MAP_PLANS.find(p => p.price === cents)
      : undefined;
  const variant = plan ? { plan_id: plan.id } : {};
  const items = [{
    item_id: "astro_map_report", item_name: "Personalized Astro Map Report",
    ...(plan ? { item_variant: plan.name } : {}),
    price: value, quantity: 1,
  }];
  const commerce = ["landing", "offer", "promo_view", "checkout_view", "payment_info", "checkout", "purchase"].includes(event);
  return {
    ga: { funnel: "us_astro_map", ...(commerce ? { ...variant, value, currency: "USD", items } : {}) },
    meta: { funnel: "us_astro_map", ...(commerce ? {
      ...variant, value, currency: "USD", content_ids: ["astro_map_report"],
      content_name: plan?.name ?? "Personalized Astro Map Report", content_type: "product", num_items: 1,
    } : {}) },
  };
}
