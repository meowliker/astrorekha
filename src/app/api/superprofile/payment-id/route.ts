import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { canReadSuperProfileOrder } from "@/lib/superprofile-customer";
import { isCustomerAccessRevoked } from "@/lib/customer-access-revocation";
import { rateLimit, sameOrigin } from "@/lib/support/auth";
import { SupportError } from "@/lib/support/policy";
import { isSuperProfileOrderId } from "@/lib/superprofile-return";
import { providerPaymentId, verifyUnlinkedPayment } from "@/lib/superprofile-payment-id";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
function reply(status: number) {
  return NextResponse.json({ confirmed: status === 200 }, {
    status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
      || Number(request.headers.get("content-length")) > 1024) return reply(400);
    const body = await request.json().catch(() => null);
    const paymentId = providerPaymentId(body?.paymentId);
    if (!paymentId || typeof body?.txnId !== "string" || !isSuperProfileOrderId(body.txnId)) return reply(400);
    const ip = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
      || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    await rateLimit("superprofile-payment-id:ip:" + ip, 20, 900);
    const db = getSupabaseAdmin({ fresh: true });
    const { data: order, error } = await db.from("payments").select("*").eq("id", body.txnId)
      .eq("gateway", "superprofile").eq("app_id", "astrorekha").eq("funnel_id", "main").eq("payment_mode", "live").maybeSingle();
    if (error) return reply(503);
    if (!order || !canReadSuperProfileOrder(request, order)
      || await isCustomerAccessRevoked(db, { email: order.customer_email, userId: order.user_id })) return reply(401);
    await rateLimit("superprofile-payment-id:owner:" + order.user_id, 6, 900);
    if (order.payment_status === "paid" && order.fulfilled_at) return reply(200);
    return reply(await verifyUnlinkedPayment(db, order, paymentId) ? 200 : 409);
  } catch (error) {
    return reply(error instanceof SupportError ? error.status : 503);
  }
}
