import { reportSessionUser } from "@/lib/report-session";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { mainCheckoutOrder, mainCheckoutOwner } from "@/lib/main-checkout-owner";
import { privateCustomerHeaders } from "@/lib/customer-email-auth";

export async function GET(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: privateCustomerHeaders });
  const userId = mainCheckoutOwner(request);
  if (!userId) return reply({ error: "Sign in to view your payment status." }, 401);
  const orderId = mainCheckoutOrder(request);
  if (!reportSessionUser(request) && !orderId) return reply({ error: "Sign in to view your payment status." }, 401);
  const db = getSupabaseAdmin();
  let paymentQuery = db.from("payments").select("type,bundle_id,payment_status,fulfilled_at").eq("user_id", userId)
    .is("account_reset_at", null).order("created_at", { ascending: false }).limit(30);
  if (!reportSessionUser(request) && orderId) paymentQuery = paymentQuery.eq("id", orderId);
  const [account, orders] = await Promise.all([
    db.from("users").select("id,email,password_hash,payment_status").eq("id", userId).maybeSingle(),
    paymentQuery,
  ]);
  if (account.error || orders.error) return reply({ error: "Unable to check your payments." }, 503);
  const requestedEmail = request.nextUrl.searchParams.get("email")?.trim().toLowerCase();
  if (!account.data || (requestedEmail && requestedEmail !== account.data.email?.trim().toLowerCase()))
    return reply({ error: "Sign in with the email used at checkout." }, 401);

  const accountStatus = account.data.payment_status;
  const statuses = orders.data || [];
  const paid = statuses.filter(order => ["paid", "success", "captured"].includes(order.payment_status)
    && (order.fulfilled_at || ["paid", "success", "captured"].includes(accountStatus)));
  const bundle = paid.find(order => ["bundle", "bundle_payment"].includes(order.type));
  return reply({
    success: true, hasPaidPayment: paid.length > 0, hasPaidBundlePayment: !!bundle,
    hasPendingPayment: statuses.some(order => ["created", "pending"].includes(order.payment_status)),
    hasRegisteredAccount: !!account.data.password_hash, latestBundleId: bundle?.bundle_id || null,
    userId, paymentStatus: account.data.payment_status || null,
  });
}
