import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/** App-owned relay contract, NOT SuperProfile's native event schema.
 * Capture only: a relay receipt is never sufficient to fulfill an order.
 */
export type SuperProfileReceipt = {
  version: 1;
  event: "purchase.paid";
  account_id: string;
  page_id: string;
  payment_id: string;
  order_id: string;
  mode: "test" | "live";
  currency: "INR";
  amount_minor: number;
  paid_at: string;
  checkout_reference: string | null;
};

export class ReceiptError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export type ReceiptConfig = {
  secret: string; accountId: string; pageIds: string[]; mode: "test" | "live";
};
const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const fields = ["version", "event", "account_id", "page_id", "payment_id", "order_id", "mode", "currency", "amount_minor", "paid_at", "checkout_reference"];

export function receiptConfig(env: NodeJS.ProcessEnv = process.env): ReceiptConfig {
  if (env.SUPERPROFILE_RECEIPT_CAPTURE_ENABLED !== "true") throw new ReceiptError("Receipt capture is disabled", 503);
  const secret = env.SUPERPROFILE_RELAY_SECRET || "";
  const accountId = env.SUPERPROFILE_ACCOUNT_ID || "";
  const pageIds = (env.SUPERPROFILE_PAGE_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
  const mode = env.SUPERPROFILE_RECEIPT_MODE;
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(secret) || !identifier.test(accountId)
    || !pageIds.length || pageIds.some(id => !identifier.test(id)) || (mode !== "test" && mode !== "live")) {
    throw new ReceiptError("Receipt capture is not configured", 503);
  }
  return { secret, accountId, pageIds, mode };
}

export function authorizeReceipt(header: string | null, secret: string) {
  // Hash before comparison so arbitrary input lengths don't affect timingSafeEqual.
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (!header || header.length > 256 || !timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) {
    throw new ReceiptError("Unauthorized", 401);
  }
}

export function parseReceipt(value: unknown, config: ReceiptConfig, now = Date.now()): SuperProfileReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReceiptError("Invalid receipt", 400);
  const v = value as Record<string, unknown>;
  // Reject extra fields: never retain an entire provider payload, buyer PII or secrets.
  if (Object.keys(v).length !== fields.length || fields.some(k => !Object.hasOwn(v, k))
    || v.version !== 1 || v.event !== "purchase.paid" || v.currency !== "INR"
    || !Number.isSafeInteger(v.amount_minor) || Number(v.amount_minor) <= 0 || Number(v.amount_minor) > 1_000_000_000
    || ["account_id", "page_id", "payment_id", "order_id"].some(k => typeof v[k] !== "string" || !identifier.test(v[k] as string))
    || (v.checkout_reference !== null && (typeof v.checkout_reference !== "string" || !identifier.test(v.checkout_reference)))
    || typeof v.paid_at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v.paid_at)) {
    throw new ReceiptError("Invalid receipt", 400);
  }
  const paidAt = Date.parse(v.paid_at);
  // Reject dates silently normalized by JS (e.g. February 30). Never use received_at as paid_at.
  if (!Number.isFinite(paidAt) || new Date(paidAt).toISOString().slice(0, 19) !== v.paid_at.slice(0, 19)
    || paidAt > now + 60_000) throw new ReceiptError("Invalid payment timestamp", 400);
  if (v.account_id !== config.accountId || !config.pageIds.includes(v.page_id as string) || v.mode !== config.mode) {
    throw new ReceiptError("Receipt is outside the configured scope", 403);
  }
  // Stable order and canonical timestamp make reordered JSON / equivalent precision idempotent.
  return {
    version: 1, event: "purchase.paid", account_id: v.account_id as string, page_id: v.page_id as string,
    payment_id: v.payment_id as string, order_id: v.order_id as string, mode: config.mode,
    currency: "INR", amount_minor: v.amount_minor as number, paid_at: new Date(paidAt).toISOString(),
    checkout_reference: v.checkout_reference as string | null,
  };
}

/** Both contracts are append-only evidence. Neither is fulfillment authority. */
export async function captureReceipt(db: SupabaseClient, receipt: SuperProfileReceipt | import("./superprofile-notifications").SuperProfileNotification) {
  const hash = createHash("sha256").update(JSON.stringify(receipt)).digest("hex");
  const { error } = await db.from("superprofile_receipts").insert({
    app_id: "astrorekha", funnel_id: "main", account_id: receipt.account_id, mode: receipt.mode,
    payment_id: receipt.payment_id, payload_hash: hash, receipt,
  });
  if (!error) return { duplicate: false };
  if (error.code !== "23505") throw new ReceiptError("Receipt storage unavailable; retry delivery", 503);
  const { data, error: readError } = await db.from("superprofile_receipts")
    .select("payload_hash").eq("account_id", receipt.account_id).eq("mode", receipt.mode)
    .eq("payment_id", receipt.payment_id).eq("app_id", "astrorekha").eq("funnel_id", "main").maybeSingle();
  if (readError || !data) throw new ReceiptError("Receipt storage unavailable; retry delivery", 503);
  if (data.payload_hash !== hash) throw new ReceiptError("Conflicting receipt for this payment", 409);
  return { duplicate: true };
}

export async function readReceiptBody(request: Request): Promise<unknown> {
  const limit = 8192;
  if (Number(request.headers.get("content-length")) > limit) throw new ReceiptError("Receipt too large", 413);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ReceiptError("Expected application/json", 415);
  }
  if (!request.body) throw new ReceiptError("Invalid receipt", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new ReceiptError("Receipt too large", 413);
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch (error) {
    if (error instanceof ReceiptError) throw error;
    throw new ReceiptError("Invalid receipt JSON", 400);
  } finally { reader.releaseLock(); }
}
