import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isCustomerAccessRevoked } from "./customer-access-revocation";
import { isSuperProfileSetupPurchase } from "./superprofile-finance";
import { isSuperProfileOrderId } from "./superprofile-return";
import { orderProductDisplayName } from "./chat-unlimited-pass";

export const RECOVERY_COOKIE = "ar_superprofile_recovery";
export const RECOVERY_SECONDS = 10 * 60;
const recentPendingMs = 24 * 60 * 60 * 1000;

function sign(value: string) {
  const secret = process.env.REPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Checkout recovery is unavailable");
  return createHmac("sha256", secret).update(`astrorekha:superprofile:email-recovery:v1:${value}`).digest("hex");
}

export function recoveryEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export function createRecoveryCode(email: string, now = Date.now()) {
  const nonce = randomBytes(24).toString("hex");
  const expires = Math.floor(now / 1000) + RECOVERY_SECONDS;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  return { code, challenge: `${nonce}.${expires}.${sign(`${nonce}:${expires}:${email}:${code}`)}` };
}

export function verifyRecoveryCode(challenge: string, email: string, code: string, now = Date.now()) {
  if (challenge.length > 130 || !/^\d{6}$/.test(code)) return null;
  const [nonce, expires, signature, extra] = challenge.split(".");
  if (extra !== undefined || !/^[a-f0-9]{48}$/.test(nonce || "") || !/^\d{10}$/.test(expires || "")
    || !/^[a-f0-9]{64}$/.test(signature || "") || Number(expires) <= now / 1000) return null;
  const expected = sign(`${nonce}:${expires}:${email}:${code}`);
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex")) ? nonce : null;
}

type RecoveryPayment = {
  id: string; product_name?: string | null; receipt_items?: { name: string; amount_minor: number }[] | null; type: "bundle" | "upsell" | "report" | "coins" | "chat_pass"; amount: number;
  payment_status: string; payment_verified_at: string | null; fulfilled_at: string | null; created_at: string;
};

export function recoveryOrders(rows: RecoveryPayment[], now = Date.now()) {
  const eligible = rows.filter(row => (isSuperProfileOrderId(row.id)) && Number.isSafeInteger(row.amount) && row.amount > 0);
  const latestPaid = eligible.filter(row => row.payment_status === "paid" && row.fulfilled_at && row.payment_verified_at)
    .sort((left, right) => Date.parse(right.payment_verified_at!) - Date.parse(left.payment_verified_at!))[0];
  // A newer pending checkout could be the payment the buyer just made. Show
  // both choices until we can distinguish it from an abandoned checkout.
  const pendingAfter = Math.max(now - recentPendingMs, Date.parse(latestPaid?.payment_verified_at || "") || 0);
  const pending = eligible.filter(row => row.payment_status === "pending" && Date.parse(row.created_at) >= pendingAfter)
    .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)).slice(0, 4);
  return [...pending, ...(latestPaid ? [latestPaid] : [])].map(row => ({
    id: row.id, title: orderProductDisplayName(row) || ({ bundle: "Bundle", upsell: "Add-on", report: "Report", coins: "Coins", chat_pass: "Chat pass" })[row.type],
    amount: row.amount / 100, paid: row.payment_status === "paid", createdAt: row.created_at,
  }));
}

export async function findSuperProfileRecovery(db: SupabaseClient, email: string) {
  if (!process.env.SUPERPROFILE_ACCOUNT_ID) return null;
  const user = await db.from("users").select("id,password_hash").eq("email", email).maybeSingle();
  if (user.error) throw new Error("Checkout recovery is unavailable");
  const account = user.data;
  if (!account || await isCustomerAccessRevoked(db, { email, userId: account.id })) return null;
  const common = () => db.from("payments").select("id,product_name,receipt_items,type,amount,payment_status,payment_verified_at,fulfilled_at,created_at,app_id,gateway,funnel_id,payment_mode,currency")
    .eq("gateway", "superprofile").eq("app_id", "astrorekha").eq("funnel_id", "main")
    .eq("payment_mode", "live").eq("currency", "INR").eq("customer_email", email).eq("user_id", account.id)
    .eq("is_test", false).eq("is_internal_order", false).eq("gateway_merchant_id", process.env.SUPERPROFILE_ACCOUNT_ID)
    .in("type", ["bundle", "upsell", "report", "coins", "chat_pass"]);
  const [paid, pending] = await Promise.all([
    common().eq("payment_status", "paid").not("fulfilled_at", "is", null).not("payment_verified_at", "is", null)
      .order("payment_verified_at", { ascending: false }).limit(1),
    common().eq("payment_status", "pending").gte("created_at", new Date(Date.now() - recentPendingMs).toISOString())
      .order("created_at", { ascending: false }).limit(4),
  ]);
  if (paid.error || pending.error) throw new Error("Checkout recovery is unavailable");
  const orders = recoveryOrders([...(paid.data || []), ...(pending.data || [])].filter(row => !isSuperProfileSetupPurchase(row)) as RecoveryPayment[]);
  return orders.length ? { userId: account.id as string, hasPassword: Boolean(account.password_hash), orders } : null;
}
