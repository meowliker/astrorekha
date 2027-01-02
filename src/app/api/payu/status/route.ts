import { mainCheckoutOwner } from "@/lib/main-checkout-owner";
import { privateCustomerHeaders } from "@/lib/customer-email-auth";
import { isSuperProfileSetupPurchase, SUPERPROFILE_LINK_FIELDS, superProfileFinanceTime } from "@/lib/superprofile-finance";
import { priceExperimentTags } from "@/lib/bundle-price-test";
import { canReadSuperProfileOrder } from "@/lib/superprofile-customer";
import { reconcileSuperProfileOrder } from "@/lib/superprofile-reconciliation";
import { isSuperProfileOrderId } from "@/lib/superprofile-checkout";
import { isShiprocketReportId } from "@/lib/shiprocket-checkout-api";
import { reconcileShiprocketOrder } from "@/lib/shiprocket-reconciliation";
import { shiprocketSession } from "@/lib/shiprocket-checkout";
import { isAirpayReportId } from "@/lib/airpay-api";
import { reconcileAirpayOrder } from "@/lib/airpay-reconciliation";
import { isPineLabsReportId } from "@/lib/pinelabs-api";
import { reconcilePineLabsOrder } from "@/lib/pinelabs-reconciliation";
import { isPaytmReportOrderId } from "@/lib/paytm-order-id";
import { reconcilePaytmOrder } from "@/lib/paytm-reconciliation";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { verifyPayUTransaction } from "@/lib/payu-api";
import { fulfillPayUPayment } from "@/lib/payu-fulfillment";
import { taboolaPurchaseForOrder } from "@/lib/taboola-purchase";

export const dynamic = "force-dynamic";

const SUCCESS_STATUSES = new Set(["paid", "success", "captured"]);
const PENDING_STATUSES = new Set(["pending", "in progress", "initiated", "queued"]);
const FAILED_STATUSES = new Set(["failed", "failure", "bounced", "cancelled", "usercancelled", "dropped"]);

function normalizeStatus(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

export async function GET(request: NextRequest) {
  try {
    const txnid = request.nextUrl.searchParams.get("txnid")?.trim();
    if (!txnid) {
      return NextResponse.json({ success: false, error: "txnid is required" }, { status: 400 });
    }

    if (txnid.startsWith("ARSP")) {
      const headers={"Cache-Control":"private, no-store"};
      if (!isSuperProfileOrderId(txnid)) return NextResponse.json({error:"Invalid reference"},{status:400,headers});
      const found=await getSupabaseAdmin({fresh:true}).from("payments").select("*").eq("id",txnid).eq("gateway","superprofile").eq("app_id","astrorekha").eq("funnel_id","main").maybeSingle();
      if(found.error||!found.data||!canReadSuperProfileOrder(request,found.data))return NextResponse.json({error:"Sign in to access this checkout"},{status:401,headers});
      const email=request.nextUrl.searchParams.get("checkoutEmail")?.trim().toLowerCase();
      if(email)return NextResponse.json({success:true,matchesCheckout:found.data.customer_email===email},{headers});
      const order=await reconcileSuperProfileOrder(txnid, false, found.data.user_id);
      if (!canReadSuperProfileOrder(request,order)) return NextResponse.json({error:"Sign in to access this checkout"},{status:401,headers});
      const paid = !!order.fulfilled_at && order.payment_status === "paid";
      const customer = paid && order.is_internal_order === false && order.is_test === false && !isSuperProfileSetupPurchase(order);
      if (customer) {
        const proof = await getSupabaseAdmin({ fresh: true }).from("payments").select(SUPERPROFILE_LINK_FIELDS)
          .eq("id", txnid).eq("user_id", found.data.user_id).single();
        if (proof.error || !proof.data || !superProfileFinanceTime({ ...order, ...proof.data }))
          return NextResponse.json({error:"Could not confirm purchase evidence"},{status:503,headers});
      }
      const db = getSupabaseAdmin({fresh:true});
      if (!paid && order.consent_snapshot?.hostedContact) {
        const held = await db.from("superprofile_contacts").select("verified_at,email")
          .eq("order_id",txnid).not("verified_at","is",null).maybeSingle();
        if (held.error) throw new Error("Contact unavailable");
        if (held.data) {
          const missing = !held.data.email;
          // A delayed notification can arrive during the reconciliation cooldown.
          // Only challenge an existing account, never a new buyer waiting for the grant.
          const existing = missing ? null : await db.from("users").select("id")
            .eq("email",held.data.email).maybeSingle();
          if (existing?.error) throw new Error("Contact unavailable");
          const canRecover = missing ? Date.now() - Date.parse(held.data.verified_at) >= 30000
            : !!existing?.data && existing.data.id !== order.user_id;
          return NextResponse.json({success:true,status:"pending",contactPending:true,
            ...(canRecover ? {verifyContact:{email:held.data.email || "",missing}} : {})},{headers});
        }
      }
      let checkoutContact;
      if (customer && (order.consent_snapshot?.hostedContact || order.type==="upsell" && order.receipt_parent_order_id)) {
        const parent = order.type==="upsell" ? await db.from("payments").select("id,customer_email,customer_phone,consent_snapshot")
          .eq("gateway","superprofile").eq("id",order.receipt_parent_order_id).eq("user_id",order.user_id)
          .eq("customer_email",order.customer_email).eq("payment_status","paid").not("fulfilled_at","is",null).maybeSingle() : null;
        if (parent?.error) throw new Error("Checkout contact unavailable");
        const root = parent?.data || order;
        if (root.consent_snapshot?.hostedContact && root.customer_email && root.customer_phone)
          checkoutContact={email:root.customer_email,phone:root.customer_phone,whatsapp:root.consent_snapshot.whatsapp===true,mainId:root.id};
      }
      return NextResponse.json({success:true,gateway:"superprofile",checkoutContact,status:paid?"paid":"pending",purchaseEventId:order.id,paidAt:null,
        taboolaPurchase:customer && order.consent_snapshot?.analytics === true ? taboolaPurchaseForOrder(order) : undefined,
        amount:order.amount/100,userId:order.user_id,type:order.type,bundleId:order.bundle_id,feature:order.feature,
        checkoutUrl:`/payment/superprofile?txnid=${order.id}`},{headers});
    }
    if (txnid.startsWith("src") || txnid.startsWith("arp") || txnid.startsWith("ptm") || txnid.startsWith("pnl")) {
      const gateway = txnid.startsWith("src") ? "shiprocket" : txnid.startsWith("arp") ? "airpay" : txnid.startsWith("pnl") ? "pinelabs" : "paytm";
      if (!(gateway === "shiprocket" ? isShiprocketReportId(txnid) : gateway === "airpay" ? isAirpayReportId(txnid) : gateway === "pinelabs" ? isPineLabsReportId(txnid) : isPaytmReportOrderId(txnid))) return NextResponse.json({ error: "Invalid reference" }, { status: 400 });
      const email = request.nextUrl.searchParams.get("checkoutEmail")?.trim().toLowerCase();
      if (email) {
        const row = await getSupabaseAdmin({ fresh: true }).from("payments").select("customer_email").eq("id", txnid).eq("gateway", gateway).maybeSingle();
        if (row.error) throw row.error;
        return NextResponse.json({ success: true, matchesCheckout: !!row.data && row.data.customer_email?.toLowerCase() === email }, { headers: { "Cache-Control": "no-store" } });
      }
      const order = await (gateway === "shiprocket" ? reconcileShiprocketOrder : gateway === "airpay" ? reconcileAirpayOrder : gateway === "pinelabs" ? reconcilePineLabsOrder : reconcilePaytmOrder)(txnid);
      let checkoutUrl: string | undefined;
      const ownsOrder = !!order.user_id && mainCheckoutOwner(request) === order.user_id;
      if (ownsOrder && gateway === "shiprocket" && ["created", "pending"].includes(order.payment_status)) {
        // Reopen only the existing, unexpired session after server reconciliation.
        // A missing session must not hide the payment's verified status.
        try {
          const session = await shiprocketSession(txnid);
          if (session?.token_encrypted && session.return_state && Date.parse(session.expires_at) > Date.now()) {
            checkoutUrl = `/api/shiprocket/checkout?state=${encodeURIComponent(session.return_state)}`;
          }
        } catch { /* Status remains useful when resume is temporarily unavailable. */ }
      }
      return NextResponse.json({ success: true, gateway, status: order.payment_status === "paid" && !order.fulfilled_at ? "pending" : order.payment_status,
        ...(checkoutUrl ? { checkoutUrl } : {}),
        ...priceExperimentTags(order), purchaseEventId: order.payu_txn_id || order.id, paidAt: order.paid_at || order.fulfilled_at,
        ...(ownsOrder ? { amount: order.amount / 100, userId: order.user_id, type: order.type, bundleId: order.bundle_id, feature: order.feature,
          gatewayTransactionId: order.gateway_transaction_id, taboolaPurchase: taboolaPurchaseForOrder(order) } : {}) }, { headers: { "Cache-Control": "no-store" } });
    }
    const supabase = getSupabaseAdmin();
    const { data: payment, error: lookupError } = await supabase
      .from("payments")
      .select("paywall_test_id, paywall_variant, id, payu_txn_id, payu_payment_id, fulfilled_at, paid_at, user_id, type, bundle_id, feature, coins, customer_email, payment_status, amount, currency, payment_mode, app_id, funnel_id, is_internal_order, is_test")
      .eq("payu_txn_id", txnid)
      .not("id", "like", "pay_refund_%")
      .maybeSingle();
    if (lookupError) throw lookupError;
    // Checkout ownership check is read-only, including for legacy browser records.
    // Do not expose the other email or trigger fulfilment while changing emails.
    const checkoutEmail = request.nextUrl.searchParams.get("checkoutEmail")?.trim().toLowerCase();
    if (checkoutEmail) {
      return NextResponse.json({
        success: true,
        matchesCheckout: !!payment && String(payment.customer_email || "").trim().toLowerCase() === checkoutEmail,
      });
    }
    if (!payment) {
      return NextResponse.json({ success: false, error: "Payment not found" }, { status: 404 });
    }

    const ownsOrder = !!payment.user_id && mainCheckoutOwner(request) === payment.user_id;
    if (SUCCESS_STATUSES.has(normalizeStatus(payment?.payment_status)) && payment.fulfilled_at) {
      return NextResponse.json({
        success: true,
        status: "paid",
        ...priceExperimentTags(payment), purchaseEventId: payment.payu_txn_id || payment.id, paidAt: payment.paid_at || payment.fulfilled_at,
        amount: payment.amount / 100,
        userId: ownsOrder ? payment.user_id : null,
        type: payment?.type || null,
        bundleId: payment?.bundle_id || null,
        feature: payment?.feature || null,
        payuPaymentId: ownsOrder ? payment.payu_payment_id : null,
        taboolaPurchase: ownsOrder ? taboolaPurchaseForOrder(payment, process.env.PAYU_MODE === "live") : undefined,
      }, { headers: privateCustomerHeaders });
    }

    const payuTxn = await verifyPayUTransaction(txnid);

    if (!payuTxn) {
      return NextResponse.json({
        success: true,
        status: "pending",
        userId: ownsOrder ? payment.user_id : null,
        type: payment?.type || null,
        bundleId: payment?.bundle_id || null,
      });
    }

    const payuStatus = normalizeStatus(payuTxn.status || payuTxn.unmappedstatus || "pending");
    if (PENDING_STATUSES.has(payuStatus) ||
        (!SUCCESS_STATUSES.has(payuStatus) && !FAILED_STATUSES.has(payuStatus))) {
      return NextResponse.json({
        success: true,
        status: "pending",
        userId: ownsOrder ? payment.user_id : null,
        type: payment?.type || null,
        bundleId: payment?.bundle_id || null,
        payuPaymentId: ownsOrder ? payuTxn.mihpayid : null,
      });
    }

    // Never fulfil or fail an order from a gateway response for a different amount.
    const payuAmount = Number(payuTxn.amt ?? payuTxn.transaction_amount);
    if (!Number.isFinite(payuAmount) || Math.round(payuAmount * 100) !== payment.amount) {
      console.error("[payu/status] verified amount mismatch", { txnid });
      return NextResponse.json({ success: false, error: "Payment amount mismatch" }, { status: 502 });
    }

    const result = await fulfillPayUPayment({
      txnid: payuTxn.txnid,
      mihpayid: payuTxn.mihpayid,
      status: payuTxn.status || payuTxn.unmappedstatus || "pending",
      amount: payuAmount.toFixed(2),
      productinfo: payuTxn.productinfo,
      firstname: payuTxn.firstname,
      email: payuTxn.email || payment?.customer_email || undefined,
      phone: payuTxn.phone || undefined,
      udf1: payuTxn.udf1 || payment?.user_id || undefined,
      udf2: payuTxn.udf2 || payment?.type || undefined,
      udf3: payuTxn.udf3 || payment?.bundle_id || undefined,
      udf4: payuTxn.udf4 || payment?.feature || undefined,
      udf5: payuTxn.udf5 || (typeof payment?.coins === "number" ? String(payment.coins) : undefined),
      key: process.env.PAYU_MERCHANT_KEY,
    }, { verifiedByPayUApi: true });

    // Use the timestamp saved by fulfilment, never the current receipt-view time.
    const { data: completed } = result.success
      ? await supabase.from("payments").select("paid_at,fulfilled_at").eq("id", payment.id).maybeSingle()
      : { data: null };
    return NextResponse.json({
      success: true,
      status: result.success ? "paid" : payuStatus,
      ...priceExperimentTags(payment), purchaseEventId: payment.payu_txn_id || payment.id, paidAt: completed?.paid_at || completed?.fulfilled_at || payment.paid_at || payment.fulfilled_at,
      amount: payment.amount / 100,
      userId: ownsOrder && (!result.userId || result.userId === payment.user_id) ? payment.user_id : null,
      type: payment.type || null,
      bundleId: payment.bundle_id || null,
      feature: payment.feature || null,
      payuPaymentId: ownsOrder ? payuTxn.mihpayid : null,
      taboolaPurchase: ownsOrder && result.success && completed?.fulfilled_at
        ? taboolaPurchaseForOrder({ ...payment, ...completed, payment_status: "paid" }, process.env.PAYU_MODE === "live")
        : undefined,
    }, { headers: privateCustomerHeaders });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to check PayU status";
    console.error("[payu/status] error", error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
