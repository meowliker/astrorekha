import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { isCustomerAccessRevoked } from "./customer-access-revocation";
import { verifySuperProfilePayment } from "./superprofile-api";
import { readSuperProfileBinding, superProfileReference } from "./superprofile-checkout";
import type { SuperProfileNotification } from "./superprofile-notifications";
import { receiptConfig } from "./superprofile-receipts";

export function providerPaymentId(value: unknown) {
  if (typeof value !== "string" || value.length > 40) return null;
  const match = /^(?:order_)?([a-z0-9]{12})$/.exec(value.trim());
  // A bank UTR and an AstroRekha order number are not provider payment IDs.
  return match && /[a-z]/.test(match[1]) ? "order_" + match[1] : null;
}

// Other catalog purchases require the independent signed checkout hint.
// The receipt-ID-only fallback is restricted to bundles and add-ons.
const recoveryTypes = ["bundle", "upsell", "report", "coins", "chat_pass"];

type OwnerOrder = {
  id: string; gateway: string; app_id: string; funnel_id: string; payment_mode: string; gateway_merchant_id: string;
  type: string; payment_status: string; amount: number; currency: string; created_at: string;
  is_test: boolean; is_internal_order: boolean; fulfilled_at: string | null;
};

// Only the authenticated buyer's status poll can resolve a payment ID from
// the signed checkout hint on an authenticated provider receipt. A missing
// hint, a conflict or multiple candidates must never fall back to guessing.
export async function recoverOwnerReceipt(db: SupabaseClient,
  order: OwnerOrder & { user_id: string; customer_email: string }, owner: string) {
  if (!owner || order.user_id !== owner || order.payment_status !== "pending" || order.fulfilled_at
    || !recoveryTypes.includes(order.type) || order.is_test !== false || order.is_internal_order !== false) return false;
  const config = receiptConfig();
  const hash = createHash("sha256").update(superProfileReference(order.id)).digest("hex");
  const candidates = await db.from("superprofile_receipts").select("payment_id")
    .eq("account_id", config.accountId).eq("app_id", "astrorekha").eq("funnel_id", "main").eq("mode", "live")
    .contains("receipt", { version: 2, recovery_reference_hash: hash }).limit(2);
  if (candidates.error) throw new Error("Receipt lookup unavailable");
  if (candidates.data?.length !== 1 || await isCustomerAccessRevoked(db, { userId: owner, email: order.customer_email })) return false;
  return verifyUnlinkedPayment(db, order, candidates.data[0].payment_id, Date.now(), "signed_receipt");
}

/** Process only an exact, administrator-reviewed pair. The native receipt
 * remains unchanged and the independent provider sale is still required. */
export async function recoverReviewedReceipt(db: SupabaseClient, order: OwnerOrder) {
  if (order.type !== "bundle" || order.payment_status !== "pending" || order.fulfilled_at) return false;
  const link = await db.from("superprofile_reviewed_links").select("receipt_id").eq("order_id", order.id).maybeSingle();
  if (link.error) throw new Error("Reviewed receipt lookup unavailable");
  if (!link.data) return false;
  const receipt = await db.from("superprofile_receipts").select("payment_id").eq("id",link.data.receipt_id).single();
  if (receipt.error || !receipt.data) throw new Error("Reviewed receipt unavailable");
  return verifyUnlinkedPayment(db, order, receipt.data.payment_id, Date.now(), "operator_review");
}

// Only called for an authenticated checkout owner. The buyer payment ID
// comes from their verified receipt hint or a manually supplied receipt.
// Require BOTH an unlinked native notification and the independent creator
// sales lookup. Never select a payment based on price, email, phone or timing.
export async function verifyUnlinkedPayment(db: SupabaseClient, order: OwnerOrder, paymentId: string, now = Date.now(),
  source: "manual" | "signed_receipt" | "operator_review" = "manual") {
  const config = receiptConfig();
  if (process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true" || config.mode !== "live"
    || !paymentId || providerPaymentId(paymentId) !== paymentId || order.gateway !== "superprofile" || order.app_id !== "astrorekha"
    || order.funnel_id !== "main" || order.payment_mode !== "live" || order.gateway_merchant_id !== config.accountId
    || order.currency !== "INR" || order.payment_status !== "pending" || order.fulfilled_at
    || order.is_test !== false || order.is_internal_order !== false || !recoveryTypes.includes(order.type)) return false;
  const start = Date.parse(order.created_at);
  if (!Number.isFinite(start) || start > now || now - start > 86400000) return false;

  const [saved, notification, previous] = await Promise.all([
    db.from("superprofile_checkout_bindings").select("*").eq("order_id", order.id).maybeSingle(),
    db.from("superprofile_receipts").select("id,receipt").eq("account_id", config.accountId)
      .eq("app_id", "astrorekha").eq("funnel_id", "main").eq("mode", "live").eq("payment_id", paymentId).maybeSingle(),
    db.from("superprofile_grants").select("order_id").eq("creator_id", process.env.SUPERPROFILE_CREATOR_ID)
      .eq("provider_order_id", paymentId).maybeSingle(),
  ]);
  if (saved.error || notification.error || previous.error) throw new Error("Verification unavailable");
  if (previous.data) return previous.data.order_id === order.id;
  const b = saved.data;
  const r = notification.data?.receipt as SuperProfileNotification | undefined;
  if (!b || !r || b.reference_transport !== "utm_content" || b.mode !== "live" || b.account_id !== config.accountId
    || b.currency !== "INR" || !config.pageIds.includes(b.page_id)
    || r.version !== 2 || r.checkout_reference_hash !== null || r.event !== "purchase.notification"
    || (source === "operator_review" && (order.type !== "bundle" || r.recovery_reference_hash !== undefined))
    || ((source === "signed_receipt" || !["bundle", "upsell"].includes(order.type) || r.recovery_reference_hash !== undefined) && r.recovery_reference_hash !== b.reference_hash)
    || r.account_id !== b.account_id || r.mode !== "live" || r.status !== "Payment Completed" || r.payment_id !== paymentId
    || r.page_id !== b.page_id || r.amount_minor !== order.amount || r.product_title !== b.product_title
    || JSON.stringify(r.selected_product_titles) !== JSON.stringify(b.selected_product_titles)) return false;
  readSuperProfileBinding(order, b);
  const created = Date.parse(r.provider_date || "");
  if (!Number.isFinite(created) || created < start || created > start + 7200000 || created > now) return false;
  const evidence = await verifySuperProfilePayment(r);
  if (!evidence || evidence.orderId !== paymentId || evidence.creatorId !== b.creator_id || evidence.pageId !== b.page_id
    || evidence.amountMinor !== order.amount || evidence.checkoutReferenceHash || evidence.refundMinor !== 0) return false;

  // Row locks, competing-order checks, grants and follow-up jobs share a
  // transaction with normal fulfillment. Retain the actual unmodified receipt.
  const result = await db.rpc("fulfill_superprofile_payment", { p_receipt: notification.data!.id,
    p_evidence: { ...evidence, appOrderId: order.id, savedReferenceHash: b.reference_hash, recoveryMethod: source === "operator_review" ? "operator_review" : "buyer_payment_id",
      ...(source === "signed_receipt" ? { paymentIdSource: source } : {}) } });
  if (result.error) {
    if (["P0001", "23505"].includes(result.error.code)) return false;
    throw new Error("Could not verify payment");
  }
  if (result.data === false) {
    const grant = await db.from("superprofile_grants").select("order_id")
      .eq("creator_id", evidence.creatorId).eq("provider_order_id",paymentId).maybeSingle();
    return grant.data?.order_id === order.id;
  }
  return result.data === true;
}
