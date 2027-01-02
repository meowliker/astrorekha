import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { superProfileRead } from "@/lib/superprofile-api";
import { prepareSuperProfileCheckout, readSuperProfileBinding, superProfileCheckoutResponse } from "@/lib/superprofile-checkout";
import { receiptConfig, ReceiptError } from "@/lib/superprofile-receipts";
import { authorizedPrivateSuperProfileCheck, privateSuperProfileCheck as check, privateSuperProfileReceiptConfig } from "@/lib/superprofile-private-check";
import { SUPERPROFILE_RETURN_URL } from "@/lib/superprofile-return";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: Request) {
  if (!authorizedPrivateSuperProfileCheck(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Not found" }, { status: 404, headers });
  }
  try {
    const liveConfig = receiptConfig();
    if (process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true"
      || process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED !== "true") {
      throw new ReceiptError("Live test fulfillment or purchase email is disabled", 503);
    }
    const db = getSupabaseAdmin({ fresh: true });
    const { data: order, error } = await db.from("payments")
      .select("id,amount,currency,type,bundle_id,customer_email,gateway_merchant_id,created_at,payment_status,fulfilled_at,consent_snapshot")
      .eq("id", check.orderId).eq("app_id", "astrorekha").eq("funnel_id", "main")
      .eq("gateway", "superprofile").eq("payment_mode", "live").maybeSingle();
    if (error) throw new ReceiptError("Test order unavailable", 503);
    const config = order && privateSuperProfileReceiptConfig(liveConfig, order);
    const age = order && Date.now() - Date.parse(order.created_at);
    if (!order || !config?.pageIds.includes(check.pageId) || order.gateway_merchant_id !== config.accountId
      || order.payment_status !== "pending" || order.fulfilled_at || order.currency !== "INR"
      || order.consent_snapshot?.analytics !== false || typeof age !== "number" || !Number.isFinite(age)
      || age < 0 || age > 24 * 3600000) throw new ReceiptError("Test order is unavailable or expired", 409);

    const page = await superProfileRead<{spec?: {
      products?: {_id?: string}[]; redirectSuccessURL?: string;
    }}>("get_product", { productId: check.pageId });
    const itemId = page.spec?.products?.[0]?._id || "";
    if (!/^[a-f0-9]{24}$/.test(itemId) || page.spec?.redirectSuccessURL !== SUPERPROFILE_RETURN_URL) {
      throw new ReceiptError("Verify the separate hosted test page and its return URL", 503);
    }
    const binding = await db.from("superprofile_checkout_bindings")
      .select("reference_hash,creator_id,amount_minor,page_id,reference_transport,account_id,mode,return_verified")
      .eq("order_id", order.id).maybeSingle();
    if (binding.error) throw new ReceiptError("Test binding unavailable", 503);
    if (binding.data) {
      const saved = binding.data;
      if (saved.page_id !== check.pageId || saved.account_id !== config.accountId || saved.mode !== "live"
        || saved.reference_transport !== "utm_content" || saved.return_verified !== true) {
        throw new ReceiptError("Invalid saved test binding", 409);
      }
      const { reference, transport } = readSuperProfileBinding(order, saved);
      return NextResponse.json(superProfileCheckoutResponse(order.id, check.pageId, reference, transport, true), { headers });
    }
    const checkout = await prepareSuperProfileCheckout(order.id, {
      type: "bundle", productIds: ["palm-reading"], coupon: "astroisone", amountMinor: check.amount,
      pageId: check.pageId, title: check.title, itemId, itemTitle: check.itemTitle, referenceTransport: "utm_content",
    }, config);
    return NextResponse.json(checkout, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof ReceiptError ? error.message : "Test checkout unavailable" },
      { status: error instanceof ReceiptError ? error.status : 503, headers });
  }
}
