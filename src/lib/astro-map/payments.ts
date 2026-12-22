import crypto from "node:crypto";
// Reuse only the authenticated Stripe transport. All order handling below is Astro Map-specific.
import { stripeRequest, stripeCheckoutConfig } from "@/lib/us-soulmate-stripe";
import {
  ASTRO_MAP_DELIVERY_HOURS,
  ASTRO_MAP_FUNNEL,
  validOrderId,
  type Answers,
  type MapPlanId,
  getMapPlan,
} from "./catalog";
import { database } from "./server";
import type { BirthDetails } from "./birth-details";
import { scheduleMapTracking } from "./tracking-server";
export { stripeCheckoutConfig };
type StripeSession = {
  id: string;
  ui_mode: string;
  mode: string;
  client_reference_id: string;
  metadata?: Record<string, string>;
  currency: string;
  amount_total: number;
  livemode: boolean;
  status: string;
  payment_status: string;
  payment_intent?: {
    id: string;
    status: string;
    currency: string;
    amount_received: number;
    livemode: boolean;
    metadata?: Record<string, string>;
    latest_charge?: {
      id: string;
      paid: boolean;
      captured: boolean;
      currency: string;
      amount: number;
      created: number;
    };
  };
};
export type MapOrder = {
  id: string;
  session_id: string;
  customer_name: string;
  customer_email: string;
  answers: Answers;
  amount_cents: number;
  plan_id?: MapPlanId | null;
  currency: "USD";
  environment: string;
  payment_mode: "live" | "test";
  payment_status: string;
  paid_at: string | null;
  delivery_due_at: string | null;
  stripe_session_id: string | null;
  stripe_payment_id: string | null;
  stripe_charge_id: string | null;
  review_status: string;
  report_bundle_approved_at?: string | null;
  refunded_cents: number;
  birth_details_required?: boolean;
  birth_details?: BirthDetails | null;
  birth_details_confirmed_at?: string | null;
};
export const receiptPath = (id: string) => `/us/astro-map/payment?order=${id}`;
function receiptToken(id: string) {
  const secret = process.env.US_SOULMATE_RECEIPT_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Receipt secret unavailable");
  return crypto
    .createHmac("sha256", secret)
    .update(`astro-map-receipt:v1:${id}`)
    .digest("hex");
}
export const receiptCookie = (id: string) => ({
  name: `ar_am_receipt_${id}`,
  value: receiptToken(id),
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/us/astro-map/payment",
  maxAge: 30 * 86400,
});
export function validReceipt(id: string, token: string) {
  return (
    validOrderId(id) &&
    /^[a-f0-9]{64}$/.test(token) &&
    crypto.timingSafeEqual(
      Buffer.from(token, "hex"),
      Buffer.from(receiptToken(id), "hex"),
    )
  );
}
export async function getOrder(id: string): Promise<MapOrder | null> {
  if (!validOrderId(id)) return null;
  const r = await database()
    .from("us_astro_map_orders")
    .select("*")
    .eq("id", id)
    .eq("funnel", ASTRO_MAP_FUNNEL)
    .maybeSingle();
  if (r.error) throw new Error("Order unavailable");
  return r.data;
}
export function validateSession(order: MapOrder, s: StripeSession) {
  if (
    (order.stripe_session_id && s.id !== order.stripe_session_id) ||
    s.mode !== "payment" ||
    s.ui_mode !== "elements" ||
    s.client_reference_id !== order.id ||
    s.metadata?.order_id !== order.id ||
    s.metadata?.funnel !== ASTRO_MAP_FUNNEL ||
    (order.plan_id != null && (s.metadata?.plan_id !== order.plan_id || getMapPlan(order.plan_id)?.price !== order.amount_cents)) ||
    s.currency !== "usd" ||
    s.amount_total !== order.amount_cents ||
    s.livemode !== (order.payment_mode === "live")
  )
    throw new Error("Astro Map session mismatch");
}
export async function createCheckout(order: MapOrder, origin: string) {
  let session;
  if (order.stripe_session_id)
    session = await stripeRequest(
      `/checkout/sessions/${encodeURIComponent(order.stripe_session_id)}`,
    );
  else {
    const params = new URLSearchParams({
      mode: "payment",
      ui_mode: "elements",
      customer_email: order.customer_email,
      client_reference_id: order.id,
      return_url: `${origin}${receiptPath(order.id)}`,
      "payment_method_types[0]": "card",
      locale: "en",
      "metadata[funnel]": ASTRO_MAP_FUNNEL,
      "metadata[order_id]": order.id,
      "payment_intent_data[metadata][funnel]": ASTRO_MAP_FUNNEL,
      "payment_intent_data[metadata][order_id]": order.id,
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(order.amount_cents),
      "line_items[0][price_data][product_data][name]":
        getMapPlan(order.plan_id)?.name ?? "Personalized Astro Map Report",
      "line_items[0][quantity]": "1",
    });
    if (order.plan_id) {
      params.set("metadata[plan_id]", order.plan_id);
      params.set("payment_intent_data[metadata][plan_id]", order.plan_id);
    }
    session = await stripeRequest(
      "/checkout/sessions",
      params,
      `astro-map-v1-${order.id}`,
    );
    validateSession(order, session);
    const saved = await database()
      .from("us_astro_map_orders")
      .update({ stripe_session_id: session.id, payment_status: "pending" })
      .eq("id", order.id)
      .is("stripe_session_id", null);
    if (saved.error) throw new Error("Unable to save checkout");
  }
  validateSession(order, session);
  if (session.status !== "open")
    return { checkStatus: true, receiptUrl: receiptPath(order.id) };
  if (typeof session.client_secret !== "string" || !session.client_secret)
    throw new Error("Missing secure checkout");
  return {
    clientSecret: session.client_secret,
    amount: order.amount_cents,
    receiptUrl: receiptPath(order.id),
    orderId: order.id,
  };
}
export function verifiedPayment(
  order: MapOrder,
  s: StripeSession,
  now = new Date(),
) {
  validateSession(order, s);
  if (s.payment_status !== "paid")
    return {
      payment_status: s.status === "expired" ? "failed" : "pending",
      last_verified_at: now.toISOString(),
    };
  const p = s.payment_intent,
    c = p?.latest_charge;
  if (
    !p ||
    typeof p !== "object" ||
    p.status !== "succeeded" ||
    p.currency !== "usd" ||
    p.amount_received !== order.amount_cents ||
    p.livemode !== (order.payment_mode === "live") ||
    p.metadata?.funnel !== ASTRO_MAP_FUNNEL ||
    p.metadata?.order_id !== order.id ||
    (order.plan_id != null && p.metadata?.plan_id !== order.plan_id) ||
    typeof p.id !== "string" ||
    !c ||
    typeof c !== "object" ||
    !c.paid ||
    !c.captured ||
    c.currency !== "usd" ||
    c.amount !== order.amount_cents ||
    typeof c.id !== "string" ||
    !Number.isFinite(c.created) ||
    c.created * 1000 > now.getTime()
  )
    throw new Error("Astro Map charge mismatch");
  const paid = new Date(c.created * 1000);
  return {
    payment_status: "paid",
    stripe_payment_id: p.id,
    stripe_charge_id: c.id,
    paid_at: paid.toISOString(),
    delivery_due_at: new Date(
      paid.getTime() + ASTRO_MAP_DELIVERY_HOURS * 3600000,
    ).toISOString(),
    last_verified_at: now.toISOString(),
  };
}
export async function reconcileOrder(order: MapOrder) {
  if (!order.stripe_session_id) return order;
  if (order.payment_mode !== stripeCheckoutConfig().mode)
    throw new Error("Payment environment mismatch");
  const session = await stripeRequest(
    `/checkout/sessions/${encodeURIComponent(order.stripe_session_id)}?expand[]=payment_intent.latest_charge.balance_transaction`,
  );
  const update = verifiedPayment(order, session);
  const db = database();
  if (order.payment_status !== "paid") {
    const r = await db
      .from("us_astro_map_orders")
      .update(update)
      .eq("id", order.id)
      .neq("payment_status", "paid");
    if (r.error) throw new Error("Unable to save payment");
  }
  if (update.payment_status === "paid") {
    const c = session.payment_intent.latest_charge,
      b = c.balance_transaction;
    if (
      !Number.isSafeInteger(c.amount_refunded) ||
      c.amount_refunded < 0 ||
      c.amount_refunded > order.amount_cents
    )
      throw new Error("Invalid refund amount");
    const patch = {
      refunded_cents: c.amount_refunded,
      last_verified_at: new Date().toISOString(),
      ...(b &&
      typeof b === "object" &&
      b.currency === "usd" &&
      Number.isSafeInteger(b.fee) &&
      b.fee >= 0
        ? { stripe_fee_cents: b.fee }
        : {}),
    };
    const r = await db
      .from("us_astro_map_orders")
      .update(patch)
      .eq("id", order.id)
      .eq("payment_status", "paid");
    if (r.error) throw new Error("Unable to reconcile fees");
  }
  if (update.payment_status === "paid") scheduleMapTracking();
  return (await getOrder(order.id))!;
}
/** Called only after the existing shared webhook has verified its raw-body signature. */
export async function handleAstroMapWebhook(
  session: { id?: string; metadata?: Record<string, string> } | undefined,
) {
  if (session?.metadata?.funnel !== ASTRO_MAP_FUNNEL) return false;
  const order = await getOrder(session.metadata.order_id);
  if (!order || order.stripe_session_id !== session.id)
    throw new Error("Astro Map order not ready");
  await reconcileOrder(order);
  return true;
}
