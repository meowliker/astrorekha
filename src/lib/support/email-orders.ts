import { checked, db } from "./auth";
import { identifier } from "./policy";

// Explicit allowlist: no checkout tokens, provider payloads, storage keys or signed links.
const FIELDS = "id,customer_name,customer_email,customer_phone,plan,catalog_version,line_items,add_ons,entitlements,base_amount,gst_amount,amount,currency,payment_status,payment_mode,gateway,gateway_transaction_id,gateway_order_id,payu_payment_id,paid_at,last_verified_at,fulfillment_status,delivered_at,created_at";
type RecordValue = Record<string, unknown> & { entitlements?: { sketch?: string } | null };
export function colourPurchase(order: RecordValue) {
  const result = (status: string, explanation: string) => ({ status, explanation });
  if (order.payment_status !== "paid" || order.payment_mode !== "live" || !order.paid_at)
    return result("unverified", "A completed live payment is not recorded. Do not claim a paid colour purchase.");
  const items = order.line_items;
  if (!Array.isArray(items) || !items.length || !Array.isArray(order.add_ons) ||
      items.some((item: RecordValue) => !item || !Array.isArray(item.includes) || !Number.isSafeInteger(item.amount_paise) || Number(item.amount_paise) < 0 || item.quantity !== 1))
    return result("needs_review", "The saved purchase breakdown is incomplete; do not infer colour from price or the current catalogue.");
  const sum = items.reduce((total: number, item: RecordValue) => total + Number(item.amount_paise), 0);
  if (sum !== order.base_amount || !Number.isSafeInteger(order.gst_amount) || Number(order.gst_amount) < 0 || sum + Number(order.gst_amount) !== order.amount)
    return result("needs_review", "The saved purchase items and payment total do not reconcile.");
  const included = items.flatMap((item: RecordValue) => item.includes);
  const colour = included.includes("colour_sketch") || included.includes("colour");
  const addon = items.some((item: RecordValue) => item.id === "colour");
  if (addon !== order.add_ons.includes("colour") ||
      !["colour", "black_and_white"].includes(order.entitlements?.sketch || "") ||
      colour !== (order.entitlements?.sketch === "colour") ||
      (!colour && !included.includes("black_and_white_sketch")))
    return result("needs_review", "Saved line items, add-ons and sketch entitlement conflict. Do not blame the customer or promise an upgrade.");
  return colour
    ? result("purchased", "The paid order includes colour in its saved line items and entitlement.")
    : result("not_purchased", "This paid order includes a black-and-white sketch, with no colour add-on. Check all matching orders before replying.");
}
export async function findEmailOrders(input: string) {
  const q = identifier(input);
  const exactEmail = q.toLowerCase().replaceAll("_", "\\_");
  const orders = checked(await db().from("soulmate_orders").select(FIELDS)
    .or(`customer_email.ilike.${exactEmail},customer_phone.eq.${q},id.eq.${q},payu_payment_id.eq.${q},gateway_transaction_id.eq.${q},gateway_order_id.eq.${q}`)
    .order("created_at", { ascending: false }).limit(51)) || [];
  const limited = orders.slice(0, 50);
  const ids = limited.map((order) => order.id);
  const [deliveries, assets] = ids.length ? await Promise.all([
    db().from("soulmate_email_deliveries").select("order_id,status,scheduled_at,submitted_at,sent_at,delivered_at").in("order_id", ids),
    db().from("soulmate_order_assets").select("order_id,kind,filename,uploaded_at").in("order_id", ids),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const emailRows = checked(deliveries) || [], assetRows = checked(assets) || [];
  return {
    emailOrders: limited.map((order) => ({ ...order,
      colourPurchase: colourPurchase(order),
      emailDelivery: emailRows.find((row) => row.order_id === order.id) || null,
      assets: assetRows.filter((row) => row.order_id === order.id),
      deliveryChannel: "email",
    })),
    emailOrdersTruncated: orders.length > 50,
    emailOrdersScope: "Indian standalone email-delivered sketches. Amounts are in paise. Payment, purchased items and email delivery are separate records; sent/delivered is not proof of opening. No app account is required. Search the email as well as the exact order ID to check other purchases.",
  };
}
