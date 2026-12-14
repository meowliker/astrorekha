import crypto from "node:crypto";
import { NextRequest } from "next/server";
import {
  ASTRO_MAP_FUNNEL,
  ASTRO_MAP_PRICE,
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
  readSession,
  sameOrigin,
  validEmail,
} from "@/lib/astro-map/server";
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request),
      session = await readSession(request);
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
        amount: ASTRO_MAP_PRICE,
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
      customer_name: session.answers.name,
      customer_email: session.customer_email,
      answers: session.answers,
      attribution: session.attribution,
      environment: session.environment,
      amount_cents: ASTRO_MAP_PRICE,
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
    if (!order) throw new Error("Missing order");
    const cookie = receiptCookie(order.id);
    const response = json(
      order.payment_status === "paid"
        ? { checkStatus: true, receiptUrl: receiptPath(order.id) }
        : await createCheckout(
            order,
            new URL(request.headers.get("origin")!).origin,
          ),
    );
    response.cookies.set(cookie);
    const event = await db
      .from("us_astro_map_events")
      .upsert(
        { session_id: session.id, event: "checkout", step: "" },
        { onConflict: "session_id,event,step", ignoreDuplicates: true },
      );
    if (event.error) console.error("[astro-map] Checkout event unavailable");
    return response;
  } catch {
    return json(
      { error: "Unable to start secure payment. Please try again." },
      503,
    );
  }
}
