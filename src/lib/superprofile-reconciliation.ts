import { createHash, randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "./supabase-admin";
import { captureReceipt, receiptConfig, ReceiptError } from "./superprofile-receipts";
import { matchSuperProfileNotification, type SuperProfileNotification } from "./superprofile-notifications";
import { isSuperProfileOrderId, superProfileReference } from "./superprofile-checkout";
import { verifySuperProfilePayment } from "./superprofile-api";
import { findMissingSuperProfileNotification } from "./superprofile-missing-notification";
import { recoverOwnerReceipt, recoverReviewedReceipt } from "./superprofile-payment-id";
import { privateSuperProfileReceiptConfig } from "./superprofile-private-check";

export async function reconcileSuperProfileOrder(id: string, freshNotification = false, verifiedOwner?: string) {
  if (!isSuperProfileOrderId(id)) throw new ReceiptError("Invalid order reference", 400);
  const db = getSupabaseAdmin({ fresh: true }), liveConfig = receiptConfig();
  const read = async () => {
    const r = await db.from("payments").select("*").eq("id", id).eq("gateway", "superprofile")
      .eq("app_id", "astrorekha").eq("funnel_id", "main").eq("payment_mode", "live").eq("gateway_merchant_id", liveConfig.accountId).single();
    if (r.error || !r.data) throw new ReceiptError("Saved order unavailable", 503);
    return r.data;
  };
  const order = await read();
  const config = privateSuperProfileReceiptConfig(liveConfig, order);
  if (order.fulfilled_at || process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true") return order;
  const owner = randomUUID(), now = new Date();
  const lease = db.from("payments").update({ gateway_lease_owner: owner, gateway_check_until: new Date(Date.now() + 60000).toISOString() })
    .eq("id", id).eq("gateway", "superprofile").is("fulfilled_at", null);
  // A just-arrived receipt should not wait for a previous empty poll's
  // cooldown. Never take over an in-flight worker or bypass verification.
  const claim = await (freshNotification && !order.gateway_lease_owner
    ? lease.is("gateway_lease_owner", null)
    : lease.or(`gateway_check_until.is.null,gateway_check_until.lt.${now.toISOString()}`))
    .select("id").maybeSingle();
  if (claim.error) throw new ReceiptError("Payment verification unavailable", 503);
  if (!claim.data) return order;
  try {
    const hash = createHash("sha256").update(superProfileReference(id)).digest("hex");
    const readReceipts = () => db.from("superprofile_receipts").select("id,receipt").eq("account_id", config.accountId)
      .eq("mode", "live").contains("receipt", { checkout_reference_hash: hash }).order("id").limit(2);
    let receipts = await readReceipts();
    if (receipts.error) throw new ReceiptError("Payment evidence unavailable", 503);
    if (!receipts.data?.length) {
      if (await recoverReviewedReceipt(db, order)) return await read();
      const recovered = await findMissingSuperProfileNotification(db, order, config);
      if (recovered) {
        await captureReceipt(db, recovered);
        receipts = await readReceipts();
        if (receipts.error) throw new ReceiptError("Recovered evidence unavailable", 503);
      } else if (verifiedOwner && await recoverOwnerReceipt(db, order, verifiedOwner)) {
        return await read();
      }
    }
    if ((receipts.data?.length || 0) > 1) throw new ReceiptError("Multiple payment receipts require review", 409);
    for (const row of receipts.data || []) {
      const receipt = row.receipt as SuperProfileNotification;
      if (await matchSuperProfileNotification(db, receipt) !== "order_matched_awaiting_verification") continue;
      const evidence = await verifySuperProfilePayment(receipt);
      if (!evidence) throw new ReceiptError("Provider payment confirmation is still pending", 503);
      const fulfilled = await db.rpc("fulfill_superprofile_payment", { p_receipt: row.id, p_evidence: evidence });
      if (fulfilled.error) throw new ReceiptError("Report access could not be saved; retry retained", 503);
      return await read();
    }
    return order;
  } finally {
    const saved = await db.from("payments").update({ gateway_checked_at: new Date().toISOString(), gateway_lease_owner: null,
      gateway_check_until: new Date(Date.now() + 15000).toISOString() }).eq("id", id).eq("gateway_lease_owner", owner);
    if (saved.error) console.warn("[superprofile] Verification lease awaits expiry");
  }
}

export async function fulfillSuperProfileNotification(receipt: SuperProfileNotification, freshNotification = false) {
  if (!receipt.checkout_reference_hash || process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true") return false;
  const db = getSupabaseAdmin({ fresh: true });
  const found = await db.from("superprofile_checkout_bindings").select("order_id")
    .eq("reference_hash", receipt.checkout_reference_hash).eq("account_id", receipt.account_id).eq("mode", receipt.mode).maybeSingle();
  if (found.error) throw new ReceiptError("Payment matching unavailable", 503);
  if (!found.data) return false;
  const order = await reconcileSuperProfileOrder(found.data.order_id, freshNotification);
  return !!order.fulfilled_at && order.gateway_transaction_id === receipt.payment_id;
}
