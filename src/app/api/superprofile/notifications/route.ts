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
    const receipt = parseSuperProfileNotification(await readReceiptBody(request), config);
    const db = getSupabaseAdmin({ fresh: true });
    // Save first: even unmatched/mismatched payments are retained for reconciliation.
    const captured = await captureReceipt(db, receipt);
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
