import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ReceiptError, type ReceiptConfig } from "./superprofile-receipts";
import { isSuperProfileRekhaChat, SUPERPROFILE_REKHA_CHAT } from "./superprofile-chat-titles";

/** Versions 2 (manual) and 3 (automatic) describe notification evidence, not a verified gateway payment.
 * Account/mode come from the authenticated relay configuration, not buyer data.
 * Referrer/title/date are deliberately NOT treated as provider verification.
 */
export type SuperProfileNotification = {
  version: 2 | 3;
  event: "purchase.notification";
  account_id: string;
  mode: "test" | "live";
  page_id: string;
  payment_id: string;
  status: "Payment Completed";
  amount_minor: number;
  currency: null;
  provider_date: string | null;
  product_title: string;
  selected_product_titles: string[];
  checkout_reference_hash: string | null;
  recovery_reference_hash?: string;
};

const fields = ["version", "status", "payment_id", "amount_rupees", "provider_date", "page_url_hint",
  "product_title", "selected_product_titles", "checkout_reference"];
const referencePattern = /^arsp_[A-Za-z0-9_-]{43}$/;
const hashReference = (value: string) => createHash("sha256").update(value).digest("hex");
const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;

/** Decimal string conversion avoids binary floating point rounding and truncation. */
export function superProfileAmountMinor(value: unknown): number {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(value)) {
    throw new ReceiptError("Invalid payment amount", 400);
  }
  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (amount <= 0 || amount > 1_000_000_000) throw new ReceiptError("Invalid payment amount", 400);
  return amount;
}

function title(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value);
}

export function parseSuperProfileNotification(value: unknown, config: ReceiptConfig, now = Date.now()): SuperProfileNotification {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReceiptError("Invalid notification", 400);
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== fields.length || fields.some(k => !Object.hasOwn(v, k)) || ![2, 3].includes(Number(v.version)) || typeof v.version !== "number"
    || v.status !== "Payment Completed" || typeof v.payment_id !== "string" || !identifier.test(v.payment_id)
    || !title(v.product_title) || !Array.isArray(v.selected_product_titles) || !v.selected_product_titles.length
    || v.selected_product_titles.length > 20 || !v.selected_product_titles.every(title)
    || (v.checkout_reference !== null && (typeof v.checkout_reference !== "string" || !identifier.test(v.checkout_reference)))) {
    throw new ReceiptError("Invalid notification", 400);
  }
  if (v.version === 3 && (typeof v.checkout_reference !== "string" || !referencePattern.test(v.checkout_reference))) throw new ReceiptError("Missing automatic checkout reference", 400);
  // An allowlisted referrer limits capture noise; it does NOT establish purchase ownership.
  let page: URL;
  try { page = new URL(String(v.page_url_hint)); } catch { throw new ReceiptError("Invalid page hint", 400); }
  // The live relay preserves the referrer on notifications without a UTM.
  // Keep the separate order hint hashed, never upgrade it to v3 evidence.
  if (page.searchParams.getAll("checkout").length === 1 && page.searchParams.get("checkout") === "true") {
    page.searchParams.delete("checkout");
  }
  let recoveryHash: string | undefined;
  if (v.version === 2 && v.checkout_reference === null && (page.searchParams.has("ar_checkout")
    || page.searchParams.has("email") || page.searchParams.has("phone"))) {
    const hints = page.searchParams.getAll("ar_checkout");
    if (hints.length) {
      if (hints.length !== 1 || !referencePattern.test(hints[0])) throw new ReceiptError("Invalid checkout hint", 400);
      recoveryHash = hashReference(hints[0]);
      page.searchParams.delete("ar_checkout");
    }
    page.searchParams.delete("email");
    page.searchParams.delete("phone");
    for (const [key, expected] of [["utm_source", "astrorekha"], ["utm_medium", "checkout"], ["utm_campaign", "main_bundle"]]) {
      if (page.searchParams.getAll(key).length === 1 && page.searchParams.get(key) === expected) page.searchParams.delete(key);
    }
  }
  const path = /^\/vp\/([a-zA-Z0-9_-]{1,160})$/.exec(page.pathname);
  if (page.origin !== "https://superprofile.bio" || page.username || page.password || page.search || page.hash || !path) {
    throw new ReceiptError("Invalid page hint", 400);
  }
  if (!config.pageIds.includes(path[1])) throw new ReceiptError("Notification is outside the configured scope", 403);
  let providerDate: string | null = null;
  if (v.provider_date !== null) {
    if (typeof v.provider_date !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v.provider_date)) {
      throw new ReceiptError("Invalid provider date", 400);
    }
    const date = Date.parse(v.provider_date);
    if (!Number.isFinite(date) || date > now + 60_000 || new Date(date).toISOString().slice(0, 19) !== v.provider_date.slice(0, 19)) {
      throw new ReceiptError("Invalid provider date", 400);
    }
    providerDate = new Date(date).toISOString();
  }
  // Keep this pass's receipt names aligned with existing checkout bindings and SQL fulfillment.
  const renamedChat = isSuperProfileRekhaChat(path[1], v.product_title, v.selected_product_titles);
  return {
    version: v.version as 2 | 3, event: "purchase.notification", account_id: config.accountId, mode: config.mode,
    page_id: path[1], payment_id: v.payment_id, status: "Payment Completed",
    amount_minor: superProfileAmountMinor(v.amount_rupees), currency: null, provider_date: providerDate,
    product_title: renamedChat ? SUPERPROFILE_REKHA_CHAT.legacyPageTitle : v.product_title,
    selected_product_titles: renamedChat ? [SUPERPROFILE_REKHA_CHAT.legacyItemTitle] : [...v.selected_product_titles].sort(),
    checkout_reference_hash: v.checkout_reference === null ? null : hashReference(v.checkout_reference as string),
    ...(recoveryHash ? { recovery_reference_hash: recoveryHash } : {}),
  };
}

/** Called only by a future server-side SuperProfile checkout implementation, never by the relay.
 * Reads the saved server-priced order; callers cannot supply a price or a customer ID.
 * No gateway selection or live checkout is enabled by this helper.
 */
export async function createSuperProfileBinding(db: SupabaseClient, orderId: string, pageId: string,
  productTitle: string, productTitles: string[], config: ReceiptConfig, issued?: { reference: string; creatorId: string; returnVerified?: boolean; referenceTransport?: "manual" | "utm_content" }) {
  if (!config.pageIds.includes(pageId) || !title(productTitle) || !productTitles.length
    || productTitles.length > 20 || !productTitles.every(title)) throw new ReceiptError("Invalid checkout binding", 400);
  const { data: order, error } = await db.from("payments").select("id,gateway,app_id,funnel_id,payment_mode,gateway_merchant_id,amount,currency,payment_status")
    .eq("id", orderId).maybeSingle();
  if (error) throw new ReceiptError("Order storage unavailable", 503);
  if (!order || order.gateway !== "superprofile" || order.app_id !== "astrorekha" || order.funnel_id !== "main"
    || order.gateway_merchant_id !== config.accountId || order.payment_mode !== config.mode || order.currency !== "INR"
    || order.payment_status !== "pending" || !Number.isSafeInteger(order.amount) || order.amount <= 0 || order.amount > 1_000_000_000) {
    throw new ReceiptError("Order is not eligible for SuperProfile checkout", 409);
  }
  const reference = issued?.reference || `arsp_${randomBytes(32).toString("base64url")}`;
  if (!referencePattern.test(reference)) throw new Error("Unable to create reference");
  if (issued && !/^[a-f0-9]{24}$/.test(issued.creatorId)) throw new Error("Invalid provider creator");
  const { error: insertError } = await db.from("superprofile_checkout_bindings").insert({
    reference_hash: hashReference(reference), order_id: order.id, account_id: config.accountId,
    mode: config.mode, page_id: pageId, amount_minor: order.amount, currency: "INR",
    product_title: productTitle, selected_product_titles: [...productTitles].sort(),
    ...(issued?.returnVerified && issued.referenceTransport === "utm_content" ? { return_verified: true } : {}),
    ...(issued ? { creator_id: issued.creatorId, ...(issued.referenceTransport === "utm_content" ? { reference_transport: "utm_content" } : {}) } : {}),
  });
  // Never replace a binding on a retry: references must not silently change after checkout opens.
  if (insertError) throw new ReceiptError("Unable to save checkout binding", insertError.code === "23505" ? 409 : 503);
  return reference;
}

export type NotificationMatch = "unmatched" | "mismatch" | "order_matched_awaiting_verification";

/** Read-only matching. Even an exact match is not authority to call fulfillment. */
export async function matchSuperProfileNotification(db: SupabaseClient, receipt: SuperProfileNotification): Promise<NotificationMatch> {
  if (!receipt.checkout_reference_hash) return "unmatched";
  const { data: binding, error } = await db.from("superprofile_checkout_bindings")
    .select("order_id,account_id,mode,page_id,amount_minor,currency,product_title,selected_product_titles,reference_transport")
    .eq("reference_hash", receipt.checkout_reference_hash).maybeSingle();
  if (error) throw new ReceiptError("Order matching unavailable; retry delivery", 503);
  if (!binding) return "unmatched";
  if ((binding.reference_transport || "manual") !== (receipt.version === 3 ? "utm_content" : "manual")) return "mismatch";
  if (binding.account_id !== receipt.account_id || binding.mode !== receipt.mode || binding.page_id !== receipt.page_id
    || binding.amount_minor !== receipt.amount_minor || binding.currency !== "INR" || binding.product_title !== receipt.product_title
    || JSON.stringify(binding.selected_product_titles) !== JSON.stringify(receipt.selected_product_titles)) return "mismatch";
  const { data: order, error: orderError } = await db.from("payments")
    .select("id,gateway,app_id,funnel_id,payment_mode,gateway_merchant_id,amount,currency,payment_status")
    .eq("id", binding.order_id).maybeSingle();
  if (orderError) throw new ReceiptError("Order matching unavailable; retry delivery", 503);
  if (!order || order.gateway !== "superprofile" || order.app_id !== "astrorekha" || order.funnel_id !== "main"
    || order.gateway_merchant_id !== receipt.account_id || order.payment_mode !== receipt.mode
    || order.amount !== receipt.amount_minor || order.currency !== binding.currency || order.payment_status !== "pending") return "mismatch";
  return "order_matched_awaiting_verification";
}
