import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { canReadSuperProfileOrder } from "@/lib/superprofile-customer";
import { isSuperProfileOrderId, superProfileReference, superProfileCheckoutUrl } from "@/lib/superprofile-checkout";
import { superProfileProvider } from "@/lib/payments/providers/superprofile";
import { ReceiptError } from "@/lib/superprofile-receipts";
import { orderProductDisplayName } from "@/lib/chat-unlimited-pass";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
async function owned(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("txnid") || "";
  if (!isSuperProfileOrderId(id)) throw new ReceiptError("Invalid order reference", 400);
  const db = getSupabaseAdmin({ fresh: true });
  const r = await db.from("payments").select("*").eq("id", id).eq("gateway", "superprofile")
    .eq("app_id", "astrorekha").eq("funnel_id", "main").single();
  if (r.error || !r.data || !canReadSuperProfileOrder(request, r.data)) throw new ReceiptError("Sign in to access this checkout", 401);
  return { db, order: r.data };
}
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof ReceiptError ? error.message : "Checkout is temporarily unavailable" },
    { status: error instanceof ReceiptError ? error.status : 503, headers });
}
export async function GET(request: NextRequest) {
  try {
    const { db, order } = await owned(request);
    if (order.payment_status === "paid" && order.fulfilled_at) return NextResponse.json({ paid: true, txnId: order.id }, { headers });
    if (order.payment_status !== "pending") throw new ReceiptError("This checkout is no longer available", 409);
    const r = await db.from("superprofile_checkout_bindings").select("*").eq("order_id", order.id).maybeSingle();
    if (r.error) throw new ReceiptError("Checkout is temporarily unavailable", 503);
    if (!r.data) return NextResponse.json({ ready: false, txnId: order.id }, { headers });
    const reference = superProfileReference(order.id);
    if (r.data.reference_hash !== createHash("sha256").update(reference).digest("hex")
      || r.data.account_id !== process.env.SUPERPROFILE_ACCOUNT_ID || r.data.mode !== "live"
      || r.data.creator_id !== process.env.SUPERPROFILE_CREATOR_ID || r.data.amount_minor !== order.amount
      || !/^[a-f0-9]{24}$/.test(r.data.page_id)) throw new ReceiptError("Checkout configuration needs attention", 409);
    const transport = r.data.reference_transport || "manual";
    if (!["manual", "utm_content"].includes(transport)) throw new ReceiptError("Unsupported checkout reference", 409);
    return NextResponse.json({ ready: true, txnId: order.id, reference, automaticReference: transport === "utm_content", title: orderProductDisplayName(order),
      directReturn: transport === "utm_content" && r.data.return_verified === true,
      hostedContact: order.consent_snapshot?.hostedContact === true,
      consentFinalized: order.superprofile_consent_finalized === true, analyticsConsent: order.consent_snapshot?.analytics === true,
      amount: order.amount / 100, checkoutUrl: superProfileCheckoutUrl(r.data.page_id, reference, transport) }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const { db, order } = await owned(request);
    if (request.nextUrl.searchParams.get("action") === "consent") {
      const body = await request.json();
      if (typeof body.analytics !== "boolean") throw new ReceiptError("Choose your analytics preference", 400);
      if (order.payment_status !== "pending" || order.fulfilled_at) throw new ReceiptError("Checkout is already completed", 409);
      if (!order.superprofile_consent_finalized) {
        const saved = await db.from("payments").update({ consent_snapshot: { analytics: body.analytics, marketing: false,
          ...(order.consent_snapshot?.hostedContact === true ? {hostedContact:true, whatsapp:body.whatsapp === true, whatsappInvoice:body.whatsappInvoiceConsent === true} : {}) }, superprofile_consent_finalized: true })
          .eq("id", order.id).eq("payment_status", "pending").eq("superprofile_consent_finalized", false);
        if (saved.error) throw new ReceiptError("Unable to save your preference. Please retry.", 503);
      }
      return NextResponse.json({ ready: true }, { headers });
    }
    await superProfileProvider.assertReady(db, false);
    await superProfileProvider.createCheckout({ kind: "reports", order });
    return NextResponse.json({ ready: true }, { headers });
  } catch (error) { return failure(error); }
}
