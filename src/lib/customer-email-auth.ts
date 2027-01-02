import { createHmac, randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import { attemptIpHash } from "@/lib/purchase-access/security";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type Purpose = "signin" | "reset";
export const privateCustomerHeaders = { "Cache-Control": "private, no-store" };

export function normalizedCustomerEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function digest(purpose: string, value: string) {
  const key = process.env.REPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Customer email verification is unavailable");
  return createHmac("sha256", key).update(JSON.stringify(["customer-email", purpose, value])).digest("hex");
}

export async function allowEmailAuthAttempt(request: NextRequest, email: string, action: "send" | "verify" | "password") {
  const db = getSupabaseAdmin();
  const ip = await db.rpc("take_customer_auth_attempt", {
    p_scope: action + "_ip", p_subject: attemptIpHash(request), p_limit: action === "send" ? 35 : 100, p_seconds: 900,
  });
  if (ip.error) throw ip.error;
  if (!ip.data) return false;
  const account = await db.rpc("take_customer_auth_attempt", {
    p_scope: action + "_email", p_subject: digest("rate", email), p_limit: action === "send" ? 4 : 15, p_seconds: 900,
  });
  if (account.error) throw account.error;
  return account.data === true;
}

export function createEmailSignInCode() {
  return randomInt(100000, 1000000).toString();
}

export async function saveEmailChallenge(email: string, purpose: Purpose, code: string, lifetimeMinutes: number) {
  const { error } = await getSupabaseAdmin().from("customer_email_challenges").upsert({
    email, purpose, digest: digest(purpose, email + ":" + code),
    expires_at: new Date(Date.now() + lifetimeMinutes * 60000).toISOString(), failures: 0,
  }, { onConflict: "email,purpose" });
  if (error) throw error;
}

export async function consumeEmailChallenge(email: string, purpose: Purpose, code: string) {
  const result = await getSupabaseAdmin().rpc("consume_customer_email_challenge", {
    p_email: email, p_purpose: purpose, p_digest: digest(purpose, email + ":" + code),
  });
  if (result.error) throw result.error;
  return result.data === true;
}
