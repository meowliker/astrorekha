import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { authorizeReceipt, captureReceipt, parseReceipt, readReceiptBody, receiptConfig, ReceiptError } from "@/lib/superprofile-receipts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Staged relay inbox only. No redirect, checkout, fulfillment or tracking side effects. */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "Vary": "Authorization" };
  try {
    const config = receiptConfig();
    authorizeReceipt(request.headers.get("authorization"), config.secret);
    const receipt = parseReceipt(await readReceiptBody(request), config);
    const result = await captureReceipt(getSupabaseAdmin({ fresh: true }), receipt);
    return NextResponse.json({ received: true, ...result, state: "awaiting_verification", fulfilled: false }, { status: 202, headers });
  } catch (error) {
    const known = error instanceof ReceiptError;
    return NextResponse.json({ error: known ? error.message : "Receipt storage unavailable; retry delivery" }, {
      status: known ? error.status : 503, headers,
    });
  }
}
