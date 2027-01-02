import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { reportSessionUser } from "./report-session";
import { createCheckoutSession, verifyCheckoutSession } from "./checkout-session";
import { getSupabaseAdmin } from "./supabase-admin";
import { ReceiptError } from "./superprofile-receipts";
const COOKIE = "ar_superprofile_owner";
export function canReadSuperProfileOrder(request: NextRequest, order: {user_id: string}) {
  return reportSessionUser(request) === order.user_id || verifyCheckoutSession(request.cookies.get(COOKIE)?.value) === order.user_id;
}
export function superProfileOwnerResponse(response: NextResponse, user: string) {
  response.cookies.set(COOKIE, createCheckoutSession(user), {httpOnly:true,secure:process.env.NODE_ENV === "production",sameSite:"lax",path:"/",maxAge:86400});
  response.headers.set("Cache-Control", "private, no-store"); return response;
}
/** Email/body IDs are not account credentials. Never attach a typed email to an existing paid account. */
export async function superProfileCustomer(request: NextRequest, email: string) {
  const db = getSupabaseAdmin({fresh:true});
  const owner = reportSessionUser(request) || verifyCheckoutSession(request.cookies.get(COOKIE)?.value);
  if (owner) {
    const found = await db.from("users").select("id,email").eq("id",owner).single();
    if (found.error) throw new ReceiptError("Unable to verify checkout identity",503);
    if (found.data.email?.trim().toLowerCase() === email) return owner;
    if (reportSessionUser(request)) throw new ReceiptError("Sign in with your checkout email to continue",401);
  }
  const existing = await db.from("users").select("id,password_hash,payment_status,coins,unlocked_features,bundle_purchased").eq("email",email).maybeSingle();
  const payments = await db.from("payments").select("id").eq("customer_email",email).is("account_reset_at", null).in("payment_status",["paid","success","captured","refunded","partially_refunded"]).limit(1).maybeSingle();
  if (existing.error || payments.error) throw new ReceiptError("Unable to verify checkout identity",503);
  const u = existing.data;
  if (payments.data || u && (u.password_hash || u.bundle_purchased || u.coins > 0 || ["paid","success","captured"].includes(u.payment_status)
    || Object.values(u.unlocked_features || {}).some(v=>v===true))) throw new ReceiptError("Sign in to your AstroRekha account before purchasing",401);
  if (u) throw new ReceiptError("Sign in using your email code to continue checkout.", 401);
  const id = `anon_${randomUUID()}`;
  const saved = await db.from("users").insert({id,email,payment_status:"pending",coins:0,unlocked_features:{}});
  if (saved.error) throw new ReceiptError("Please retry checkout or sign in",503);
  return id;
}
