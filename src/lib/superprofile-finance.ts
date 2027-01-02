import type { SupabaseClient } from "@supabase/supabase-js";

export const SUPERPROFILE_REPORTING_NOTE = "Cosmofeed sales use the first verified-payment observation time. The provider does not supply an exact payment time.";
export const SUPERPROFILE_LINK_FIELDS = "gateway_transaction_id,superprofile_grants(order_id,creator_id,provider_order_id),superprofile_checkout_bindings(account_id,creator_id,order_id)";
export const SUPERPROFILE_FINANCE_FIELDS = `id,amount,gst_amount,gst_rate,tax_mode,currency,type,gateway,payment_status,payment_mode,app_id,funnel_id,gateway_merchant_id,payment_verified_at,fulfilled_at,is_internal_order,is_test,${SUPERPROFILE_LINK_FIELDS}` as const;

// The 9 December production checkout
// acceptance test was a real ₹659.62 payment, not a customer sale. Keep its
// payment, fulfillment, invoice and provider evidence intact. Never exclude a
// gateway's customer sales merely because that gateway is currently a backup.
export function isSuperProfileSetupPurchase(row: Record<string, unknown>): boolean {
  const acceptancePurchase = (row.id === "ARSPcced9187dccd58f6f5b7783baa302ae8" && row.amount === 65962)
    || (row.id === "ARSPd0251ce61f7a08829f896292e09f52bb" && row.amount === 100);
  return acceptancePurchase && row.gateway === "superprofile" && row.app_id === "astrorekha"
    && row.funnel_id === "main" && row.payment_mode === "live"
    && row.currency === "INR";
}

export function excludedIndiaOrder(row: Record<string, unknown>): boolean {
  return row.is_test === true || row.is_internal_order === true || row.payment_mode === "test" || isSuperProfileSetupPurchase(row);
}

/** A verified grant is required; pending, test and unowned records never become revenue. */
export function superProfileFinanceTime(row: Record<string, unknown>): string | null {
  if (isSuperProfileSetupPurchase(row)) return null;
  const evidence = row.superprofile_grants;
  const grants = Array.isArray(evidence) ? evidence : evidence && typeof evidence === "object" ? [evidence as Record<string, unknown>] : [];
  const link = row.superprofile_checkout_bindings;
  const bindings = Array.isArray(link) ? link : link && typeof link === "object" ? [link as Record<string, unknown>] : [];
  const at = typeof row.payment_verified_at === "string" ? row.payment_verified_at : "";
  if (row.gateway !== "superprofile" || !/^ARSP[a-f0-9]{32}$/.test(String(row.id))
    || row.app_id !== "astrorekha" || row.funnel_id !== "main" || row.payment_mode !== "live"
    || row.currency !== "INR" || row.payment_status !== "paid" || row.is_internal_order !== false || row.is_test !== false
    || !Number.isSafeInteger(row.amount) || Number(row.amount) <= 0 || !Number.isFinite(Date.parse(at))
    || !Number.isFinite(Date.parse(String(row.fulfilled_at))) || Date.parse(String(row.fulfilled_at)) < Date.parse(at)
    || grants.length !== 1 || grants[0].order_id !== row.id
    || bindings.length !== 1 || bindings[0].order_id !== row.id
    || !row.gateway_merchant_id || bindings[0].account_id !== row.gateway_merchant_id
    || !grants[0].creator_id || grants[0].creator_id !== bindings[0].creator_id
    || !row.gateway_transaction_id || grants[0].provider_order_id !== row.gateway_transaction_id) return null;
  return at;
}

/** Database grant uniqueness also protects separate date windows. Fail closed
 * if a reporting join ever attributes a capture to two orders. */
export function recordSuperProfileCapture(seen: Map<string,string>, row: Record<string, unknown>) {
  const key = String(row.gateway_transaction_id);
  const prior = seen.get(key);
  if (prior && prior !== row.id) throw new Error("Conflicting Cosmofeed capture references");
  seen.set(key, String(row.id));
}

export async function readSuperProfileFinance(db: SupabaseClient, from: string, to: string) {
  const rows: {id:string; amount:number; gst_amount?:number|null; gst_rate?:number|null; tax_mode?:string|null; type:string; occurredAt:string}[] = [];
  const seen = new Set<string>();
  const captures = new Map<string,string>();
  for (let offset = 0; ; offset += 1000) {
    if (offset >= 100000) throw new Error("Choose fewer dates for Cosmofeed reporting.");
    const result = await db.from("payments").select(SUPERPROFILE_FINANCE_FIELDS)
      .eq("gateway", "superprofile").eq("app_id", "astrorekha").eq("funnel_id", "main")
      .eq("payment_mode", "live").eq("payment_status", "paid").eq("is_internal_order", false).eq("is_test", false)
      .gte("payment_verified_at", from).lt("payment_verified_at", to).order("id").range(offset, offset + 999);
    if (result.error) throw new Error("Unable to read verified Cosmofeed sales.");
    for (const row of result.data) {
      const at = superProfileFinanceTime(row);
      if (!at || seen.has(row.id)) continue;
      recordSuperProfileCapture(captures, row);
      seen.add(row.id);
      rows.push({id:row.id, amount:row.amount, gst_amount:row.gst_amount, gst_rate:row.gst_rate, tax_mode:row.tax_mode, type:row.type, occurredAt:at});
    }
    if (result.data.length < 1000) break;
  }
  return rows;
}
