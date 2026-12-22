import crypto from "node:crypto";
import { NextRequest } from "next/server";
import {
  ASTRO_MAP_FUNNEL,
  getMapPlan,
  completeAnswers,
  validUuid,
} from "@/lib/astro-map/catalog";
import {
  createCheckout,
  receiptCookie,
  receiptPath,
  stripeCheckoutConfig,
  type MapOrder,
} from "@/lib/astro-map/payments";
import {
  database,
  digest,
  json,
  limitedJson,
  startSession,
  sameOrigin,
  validEmail,
} from "@/lib/astro-map/server";
import { recordMapEvent, scheduleMapTracking } from "@/lib/astro-map/tracking-server";
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request),
      { session } = await startSession(request, body.context);
    if (
      !session ||
      !completeAnswers(session.answers) ||
      !validEmail(session.customer_email)
    )
      return json(
        { error: "Please complete your quiz and email details first." },
        400,
      );
    if (!validUuid(body.checkoutKey))
      return json({ error: "Please reload checkout." }, 400);
    const plan = getMapPlan(body.plan);
    if (!plan) return json({ error: "Please reload and select a package." }, 400);
    const { mode } = stripeCheckoutConfig();
    // Existing keys are live. Local/preview checkouts never create live charges or orders.
    if (session.environment !== "production")
      return json(
        {
          error:
            "This is a preview. Live payment is available on astrorekha.com after release.",
        },
        409,
      );
    const fingerprint = digest(
      JSON.stringify({
        session: session.id,
        answers: session.answers,
        email: session.customer_email,
        plan: plan.id,
        amount: plan.price,
        mode,
      }),
    );
    const db = database();
    const record = {
      id: `us_am_${crypto.randomBytes(10).toString("hex")}`,
      funnel: ASTRO_MAP_FUNNEL,
      session_id: session.id,
      checkout_key: body.checkoutKey,
      checkout_fingerprint: fingerprint,
      customer_name: session.answers.name || "Astro Map customer",
      customer_email: session.customer_email,
      answers: session.answers,
      attribution: session.attribution,
      environment: session.environment,
      plan_id: plan.id,
      amount_cents: plan.price,
      birth_details_required: true,
      currency: "USD",
      payment_mode: mode,
    };
    const result = await db
      .from("us_astro_map_orders")
      .insert(record)
      .select("*")
      .single();
    let order = result.data as MapOrder | null;
    if (result.error?.code === "23505") {
      const existing = await db
        .from("us_astro_map_orders")
        .select("*")
        .eq("checkout_key", body.checkoutKey)
        .eq("session_id", session.id)
        .single();
      if (existing.error || existing.data.checkout_fingerprint !== fingerprint)
        return json(
          { error: "Your details changed. Please reopen checkout." },
          409,
        );
      order = existing.data;
    } else if (result.error) throw new Error("Unable to create order");
    if (!order || order.plan_id !== plan.id || order.amount_cents !== plan.price) throw new Error("Invalid order package");
    const cookie = receiptCookie(order.id);
    const checkout = order.payment_status === "paid"
        ? { checkStatus: true, receiptUrl: receiptPath(order.id) }
        : await createCheckout(
            order,
            new URL(request.headers.get("origin")!).origin,
          );
    const event = await db.rpc("record_us_astro_map_stage", { p_session: session.id, p_event: "checkout", p_step: "" });
    if (event.error) console.error("[astro-map] Checkout event unavailable");
    let tracking;
    try { tracking = await recordMapEvent(session, "checkout", "", "/us/astro-map/checkout", undefined, plan.price); scheduleMapTracking(); }
    catch { console.warn("[astro-map] Checkout tracking could not be recorded"); }
    const response = json({ ...checkout, tracking });
    response.cookies.set(cookie);
    return response;
  } catch {
    return json(
      { error: "Unable to start secure payment. Please try again." },
      503,
    );
  }
}
