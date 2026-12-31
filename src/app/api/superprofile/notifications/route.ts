import { normalizeIndianWhatsappNumber } from "@/lib/whatsapp";
import { recoveryEmail } from "@/lib/superprofile-recovery";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { authorizeReceipt, captureReceipt, readReceiptBody, receiptConfig, ReceiptError } from "@/lib/superprofile-receipts";
import { matchSuperProfileNotification, parseSuperProfileNotification } from "@/lib/superprofile-notifications";
import { fulfillSuperProfileNotification } from "@/lib/superprofile-reconciliation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/** Persist relay evidence before independently verifying payment and fulfillment. */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "Vary": "Authorization" };
  try {
    const config = receiptConfig();
    authorizeReceipt(request.headers.get("authorization"), config.secret);
    const payload = await readReceiptBody(request);
    const { buyer, ...fields } = (payload || {}) as {buyer?: {email?:unknown;phone?:unknown;whatsapp?:unknown;source?:unknown}};
    const receipt = parseSuperProfileNotification(fields, config);
    const db = getSupabaseAdmin({ fresh: true });
    // Save first: even unmatched/mismatched payments are retained for reconciliation.
    const captured = await captureReceipt(db, receipt);
    const ref = receipt.checkout_reference_hash || receipt.recovery_reference_hash;
    const email = recoveryEmail(buyer?.email);
    const phone = typeof buyer?.phone === "string" && /^[+() 0-9-]+$/.test(buyer.phone)
      ? normalizeIndianWhatsappNumber(buyer.phone) : "";
    if (config.mode === "live" && buyer?.source === "checkout_form" && email && /^\+91[6-9]\d{9}$/.test(phone)) {
      // The authenticated relay supplies the form contact even if the provider
      // dropped its checkout reference. Recording it never assigns an order.
      const saved = await db.rpc("record_superprofile_form_contact", {
        p_account:config.accountId,p_payment:receipt.payment_id,p_email:email,p_phone:phone,p_whatsapp:buyer?.whatsapp === true,
      });
      if (saved.error) throw new ReceiptError("Checkout contact could not be saved",503);
      if (ref) {
        const staged = await db.rpc("stage_superprofile_contact", {
          p_account:config.accountId,p_payment:receipt.payment_id,p_hash:ref,p_email:email,p_phone:phone,
        });
        if (staged.error) throw new ReceiptError("Checkout contact could not be saved",503);
      }
    }
    const match = await matchSuperProfileNotification(db, receipt);
    if (process.env.SUPERPROFILE_FULFILLMENT_ENABLED === "true" && await fulfillSuperProfileNotification(receipt, !captured.duplicate)) {
      return NextResponse.json({ received: true, ...captured, state: "fulfilled", payment_verified: true, fulfilled: true }, { status: 202, headers });
    }
    return NextResponse.json({ received: true, ...captured, state: "awaiting_verification", match,
      payment_verified: false, fulfilled: false }, { status: 202, headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof ReceiptError ? error.message : "Notification storage unavailable; retry delivery" }, {
      status: error instanceof ReceiptError ? error.status : 503, headers,
    });
  }
}
