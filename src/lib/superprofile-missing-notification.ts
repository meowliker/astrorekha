import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { superProfileRead } from "./superprofile-api";
import { superProfileReference } from "./superprofile-checkout";
import { parseSuperProfileNotification, type SuperProfileNotification } from "./superprofile-notifications";
import { ReceiptError, type ReceiptConfig } from "./superprofile-receipts";
import { verifySuperProfileSale } from "./superprofile-sales";

/** Recover only a saved automatic checkout from independently read paid sales.
 * Never search by buyer contact details or infer a purchase from amount/time.
 * The provider's creation date bounds the lookup; it is not a payment date.
 */
export async function findMissingSuperProfileNotification(db: SupabaseClient, order: {
  id: string; created_at: string; amount: number; currency: string; payment_status: string;
}, config: ReceiptConfig, now = Date.now()): Promise<SuperProfileNotification | null> {
  if (process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED !== "true" || order.payment_status !== "pending") return null;
  const reference = superProfileReference(order.id);
  const hash = createHash("sha256").update(reference).digest("hex");
  const result = await db.from("superprofile_checkout_bindings").select("*").eq("order_id", order.id).maybeSingle();
  if (result.error) throw new ReceiptError("Saved checkout binding unavailable", 503);
  const binding = result.data;
  if (!binding || binding.reference_transport !== "utm_content") return null;
  if (binding.reference_hash !== hash || binding.account_id !== config.accountId || binding.mode !== "live"
    || config.mode !== "live" || !config.pageIds.includes(binding.page_id) || binding.amount_minor !== order.amount
    || binding.currency !== "INR" || order.currency !== "INR" || binding.creator_id !== process.env.SUPERPROFILE_CREATOR_ID) {
    throw new ReceiptError("Saved checkout binding does not match", 409);
  }
  const created = Date.parse(order.created_at);
  if (!Number.isFinite(created) || created > now || now - created > 7 * 86400000) {
    throw new ReceiptError("Missing notification requires a scoped operator lookup", 409);
  }
  const context = await superProfileRead("get_product_context", {});
  if (context.creatorId !== binding.creator_id) throw new ReceiptError("SuperProfile account mismatch", 409);
  let cursor: string | undefined;
  const cursors = new Set<string>();
  let matched: SuperProfileNotification | null = null;
  // Scan the complete bounded result before accepting a match: two paid orders
  // using the same reference require review, not an arbitrary first-row choice.
  for (let page = 0; page < 3; page++) {
    const sales = await superProfileRead("get_product_sales", {
      productId: binding.page_id, start: new Date(created - 1000).toISOString(),
      end: new Date(now + 1000).toISOString(), timezone: "Asia/Kolkata", limit: 50,
      ...(cursor ? { cursor } : {}),
    });
    if (sales.amountUnit !== "major_units" || !Array.isArray(sales.items)) throw new ReceiptError("Invalid provider sales response", 503);
    for (const sale of sales.items) {
      if (sale?.utm?.utm_content !== reference) continue;
      if (matched) throw new ReceiptError("Multiple payments use this checkout reference; review required", 409);
      const receipt = parseSuperProfileNotification({ version: 3, status: "Payment Completed",
        payment_id: sale.orderId, amount_rupees: sale.grossCollected, provider_date: sale.createdAt,
        page_url_hint: `https://superprofile.bio/vp/${binding.page_id}`,
        product_title: binding.product_title, selected_product_titles: binding.selected_product_titles,
        checkout_reference: reference,
      }, config, now);
      if (receipt.amount_minor !== order.amount || !verifySuperProfileSale(sales, receipt, binding.creator_id, binding.page_id)) {
        throw new ReceiptError("Recovered payment does not match saved checkout", 409);
      }
      matched = receipt;
    }
    if (!sales.nextCursor) return matched;
    if (typeof sales.nextCursor !== "string" || cursors.has(sales.nextCursor)) throw new ReceiptError("Invalid provider sales cursor", 503);
    cursor = sales.nextCursor;
    cursors.add(cursor);
  }
  throw new ReceiptError("Sales lookup exceeded its safe bound; operator review required", 503);
}
