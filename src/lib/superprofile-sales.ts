import { ReceiptError } from "./superprofile-receipts";
import { createHash } from "node:crypto";
import { superProfileAmountMinor, type SuperProfileNotification } from "./superprofile-notifications";

export type SuperProfileSaleEvidence = {
  saleId: string; orderId: string; pageId: string; creatorId: string;
  amountMinor: number; currency: "INR"; providerCreatedAt: string;
  // The provider returns order creation time only. Never manufacture paid_at.
  paidAt: null; refundMinor: 0; checkoutReferenceHash?: string;
};

/** Input is the authenticated get_product_sales response for the requested page,
 * not JSON supplied by a checkout browser or the notification relay. */
export function verifySuperProfileSale(value: unknown, receipt: SuperProfileNotification,
  creatorId: string, pageId: string): SuperProfileSaleEvidence | null {
  const result = value as { amountUnit?: unknown; items?: unknown; nextCursor?: unknown } | null;
  if (!result || result.amountUnit !== "major_units" || !Array.isArray(result.items)
    || !/^[a-f0-9]{24}$/.test(creatorId) || pageId !== receipt.page_id) {
    throw new ReceiptError("Payment verification response is invalid", 503);
  }
  const matches = result.items.filter(item => item && typeof item === "object" && item.orderId === receipt.payment_id);
  if (!matches.length) return null;
  if (matches.length !== 1) throw new ReceiptError("Ambiguous provider payment", 409);
  const sale = matches[0];
  // The redirect/relay is not authority for automatic correlation. The exact
  // opaque reference must also be present on the independently read paid sale.
  let checkoutReferenceHash: string | undefined;
  if (receipt.version === 2 && receipt.checkout_reference_hash === null && sale.utm?.utm_content != null) {
    throw new ReceiptError("Tagged sales require their original checkout reference", 409);
  }
  if (receipt.version === 3) {
    const reference = sale.utm?.utm_content;
    if (typeof reference !== "string" || !/^arsp_[A-Za-z0-9_-]{43}$/.test(reference)) throw new ReceiptError("Provider checkout reference is missing", 409);
    checkoutReferenceHash = createHash("sha256").update(reference).digest("hex");
    if (checkoutReferenceHash !== receipt.checkout_reference_hash) throw new ReceiptError("Provider checkout reference does not match", 409);
  }
  if (!/^[a-f0-9]{24}$/.test(sale.saleId) || sale.currency !== "INR"
    || superProfileAmountMinor(sale.grossCollected) !== receipt.amount_minor
    || sale.refundCoverageComplete !== true || typeof sale.processedRefunds !== "string" || !/^0(?:\.0{1,2})?$/.test(sale.processedRefunds)
    || typeof sale.createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(sale.createdAt)
    || !Number.isFinite(Date.parse(sale.createdAt)) || new Date(sale.createdAt).toISOString() !== receipt.provider_date) {
    throw new ReceiptError("Provider payment does not match the order", 409);
  }
  return { saleId: sale.saleId, orderId: sale.orderId, pageId, creatorId,
    amountMinor: receipt.amount_minor, currency: "INR", providerCreatedAt: new Date(sale.createdAt).toISOString(),
    paidAt: null, refundMinor: 0, ...(checkoutReferenceHash ? { checkoutReferenceHash } : {}) };
}
