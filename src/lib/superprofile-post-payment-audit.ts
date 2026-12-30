import type { SupabaseClient } from "@supabase/supabase-js";
import { superProfileRead } from "./superprofile-api";
import { ReceiptError, type ReceiptConfig } from "./superprofile-receipts";
import { superProfileAmountMinor } from "./superprofile-notifications";
import { createHash } from "node:crypto";

type GrantEvidence = {
  saleId: string; orderId: string; pageId: string; creatorId: string;
  amountMinor: number; currency: string; providerCreatedAt: string;
  checkoutReferenceHash?: string;
  recoveryMethod?: "merchant_review" | "buyer_payment_id";
  savedReferenceHash?: string; appOrderId?: string;
};
type SavedGrant = { creator_id: string; provider_order_id: string; sale_id: string; evidence: GrantEvidence };
type SavedBinding = { page_id: string; creator_id: string; reference_hash: string; reference_transport: string };
export type RefundObservation = {
  amountMinor: number; refundedMinor: number; refundState: "none" | "partial" | "full";
  // The API exposes a cumulative amount, not individual refund IDs/dates.
  refundOccurredAt: null; paymentOccurredAt: null;
};

/** A read-only observation, never an instruction to grant/revoke access or post
 * a dated refund to finance. The saved grant anchors every provider identity. */
export function inspectSuperProfileRefund(value: unknown, evidence: GrantEvidence): RefundObservation | null {
  const result = value as { amountUnit?: unknown; items?: unknown } | null;
  if (!result || result.amountUnit !== "major_units" || !Array.isArray(result.items)) {
    throw new ReceiptError("Invalid provider sales response", 503);
  }
  const matches = result.items.filter(item => item && typeof item === "object" && item.orderId === evidence.orderId);
  if (!matches.length) return null;
  if (matches.length !== 1) throw new ReceiptError("Ambiguous provider sale", 409);
  const sale = matches[0];
  if (sale.saleId !== evidence.saleId || sale.currency !== "INR" || evidence.currency !== "INR"
    || superProfileAmountMinor(sale.grossCollected) !== evidence.amountMinor
    || sale.refundCoverageComplete !== true || sale.createdAt !== evidence.providerCreatedAt) {
    throw new ReceiptError("Provider sale does not match verified purchase", 409);
  }
  if (evidence.recoveryMethod && sale.utm?.utm_content != null) {
    throw new ReceiptError("Recovered payment now has conflicting reference evidence", 409);
  }
  if (evidence.checkoutReferenceHash) {
    const reference = sale.utm?.utm_content;
    if (typeof reference !== "string" || !/^arsp_[A-Za-z0-9_-]{43}$/.test(reference)
      || createHash("sha256").update(reference).digest("hex") !== evidence.checkoutReferenceHash) {
      throw new ReceiptError("Provider checkout reference does not match", 409);
    }
  }
  const refund = sale.processedRefunds;
  const refundedMinor = typeof refund === "string" && /^0(?:\.0{1,2})?$/.test(refund)
    ? 0 : superProfileAmountMinor(refund);
  if (refundedMinor > evidence.amountMinor) throw new ReceiptError("Refund exceeds original purchase", 409);
  return { amountMinor: evidence.amountMinor, refundedMinor,
    refundState: refundedMinor === 0 ? "none" : refundedMinor === evidence.amountMinor ? "full" : "partial",
    refundOccurredAt: null, paymentOccurredAt: null };
}

/** Explicit operator audit; bounded, read-only, no customer contact data. A cap,
 * incomplete page or failed read is reported as incomplete, never healthy zero. */
export async function auditSuperProfilePostPayments(db: SupabaseClient, config: ReceiptConfig,
  read = superProfileRead, limit = 20) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid audit bound");
  const context = await read("get_product_context", {});
  const creator = process.env.SUPERPROFILE_CREATOR_ID;
  if (!creator || context.creatorId !== creator || config.mode !== "live") throw new ReceiptError("Provider account mismatch", 409);
  const orders = await db.from("payments").select("id,amount,currency,gateway_transaction_id,paid_at,fulfilled_at,is_internal_order")
    .eq("gateway", "superprofile").eq("app_id", "astrorekha").eq("funnel_id", "main")
    .eq("gateway_merchant_id", config.accountId).eq("payment_mode", "live").eq("payment_status", "paid")
    .order("id", { ascending: true }).limit(limit + 1);
  if (orders.error || !Array.isArray(orders.data)) throw new ReceiptError("Paid purchase audit unavailable", 503);
  const results: Array<{ orderId: string; internal: boolean; status: "verified" | "needs_review";
    observation?: RefundObservation; issue?: string }> = [];
  let missingPaymentTimes = 0;
  for (const order of orders.data.slice(0, limit)) {
    if (!order.paid_at) missingPaymentTimes++;
    try {
      const lookups = await Promise.all([
        db.from("superprofile_grants").select("creator_id,provider_order_id,sale_id,evidence")
          .eq("order_id", order.id).eq("creator_id", creator).single(),
        db.from("superprofile_checkout_bindings").select("page_id,creator_id,account_id,mode,reference_hash,reference_transport")
          .eq("order_id", order.id).eq("account_id", config.accountId).eq("mode", "live").single(),
      ]);
      const saved: { data: SavedGrant | null; error: unknown } = lookups[0];
      const binding: { data: SavedBinding | null; error: unknown } = lookups[1];
      const grant: SavedGrant | null = saved.data;
      const b: SavedBinding | null = binding.data;
      const e = grant?.evidence;
      // A reviewed or buyer-proven untagged sale has no provider UTM. The
      // grant carries the binding separately so no receipt is rewritten.
      const recovered = e && b && (e.recoveryMethod === "merchant_review" || e.recoveryMethod === "buyer_payment_id")
        && e.appOrderId === order.id && !e.checkoutReferenceHash && e.savedReferenceHash === b.reference_hash
        && b.reference_transport === "utm_content";
      if (saved.error || binding.error || !grant || !b || !e || !order.fulfilled_at
        || !/^ARSP[a-f0-9]{32}$/.test(order.id) || !/^[a-f0-9]{24}$/.test(e.saleId)
        || e.creatorId !== creator || b.creator_id !== creator || e.pageId !== b.page_id
        || !config.pageIds.includes(e.pageId) || e.orderId !== order.gateway_transaction_id
        || grant.provider_order_id !== e.orderId || grant.sale_id !== e.saleId
        || order.amount !== e.amountMinor || order.currency !== e.currency
        || (e.recoveryMethod && !recovered)
        || (!recovered && b.reference_transport === "utm_content" && (!e.checkoutReferenceHash || e.checkoutReferenceHash !== b.reference_hash))) {
        throw new Error("Saved evidence mismatch");
      }
      const created = Date.parse(e.providerCreatedAt);
      if (!Number.isFinite(created)) throw new Error("Missing creation bound");
      let cursor: string | undefined, complete = false, observation: RefundObservation | null = null;
      const cursors = new Set<string>();
      for (let page = 0; page < 3; page++) {
        const sales = await read("get_product_sales", { productId: e.pageId,
          start: new Date(created - 1000).toISOString(), end: new Date(created + 1000).toISOString(),
          timezone: "Asia/Kolkata", limit: 50, ...(cursor ? { cursor } : {}) });
        const found = inspectSuperProfileRefund(sales, e);
        if (found && observation) throw new Error("Duplicate provider sale across pages");
        if (found) observation = found;
        if (!sales.nextCursor) { complete = true; break; }
        if (typeof sales.nextCursor !== "string" || cursors.has(sales.nextCursor)) throw new Error("Invalid cursor");
        cursor = sales.nextCursor; cursors.add(cursor);
      }
      if (!complete || !observation) throw new Error("Incomplete provider lookup");
      results.push({ orderId: order.id, internal: !!order.is_internal_order,
        status: observation.refundedMinor ? "needs_review" : "verified", observation,
        ...(observation.refundedMinor ? { issue: "Confirmed cumulative refund needs provider refund IDs and dates before finance reconciliation." } : {}) });
    } catch {
      results.push({ orderId: order.id, internal: !!order.is_internal_order, status: "needs_review",
        issue: "Could not independently verify current sale/refund evidence; no records changed." });
    }
  }
  return { readOnly: true, checkedAt: new Date().toISOString(),
    complete: orders.data.length <= limit && results.every(r => !!r.observation),
    needsReview: results.filter(r => r.status === "needs_review").length,
    missingPaymentTimes, truncated: orders.data.length > limit, results,
    limitations: ["Cumulative refunds are observations, not dated financial entries or access revocations.",
      "No authoritative successful-payment timestamp or refund event ID/time is exposed by the current sales contract."] };
}
