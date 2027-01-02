import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { normalizedCustomerEmail, privateCustomerHeaders } from "@/lib/customer-email-auth";
import { mainCheckoutOrder, mainCheckoutOwner } from "@/lib/main-checkout-owner";
import { sameOrigin } from "@/lib/purchase-access/security";
import { reportSessionUser, setReportSession } from "@/lib/report-session";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: privateCustomerHeaders });
  if (!sameOrigin(request)) return reply({ error: "Invalid origin" }, 403);
  try {
    const { email, password, anonId } = await request.json();
    const normalized = normalizedCustomerEmail(email);
    if (!normalized || typeof password !== "string") return reply({ error: "Email and password are required" }, 400);
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72 || !/[A-Z]/.test(password)
      || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
      return reply({ error: "auth/weak-password", message: "Use at least 8 characters with an uppercase letter, lowercase letter, number and special character." }, 400);
    }
    const db = getSupabaseAdmin();
    const { data: existing, error } = await db.from("users").select("id,email,password_hash").eq("email", normalized).maybeSingle();
    if (error) throw error;
    if (existing?.password_hash) return reply({ error: "auth/email-already-in-use", message: "An account with this email already exists. Please sign in." }, 409);

    const proofRequired = () => reply({ error: "auth/proof-required", message: "Sign in with an email code to finish setting up your account." }, 403);
    if (existing) {
      if (reportSessionUser(request) !== existing.id) {
        const orderId = mainCheckoutOrder(request);
        if (!orderId || mainCheckoutOwner(request) !== existing.id) return proofRequired();
        const order = await db.from("payments").select("id").eq("id", orderId).eq("user_id", existing.id)
          .eq("customer_email", normalized).in("payment_status", ["paid", "success", "captured"])
          .is("account_reset_at", null).not("fulfilled_at", "is", null).limit(1).maybeSingle();
        if (order.error) throw order.error;
        if (!order.data) return proofRequired();
      }
    } else {
      // A fresh account is only available to standalone signup (including coupon signup).
      // A checkout account must resolve to the already verified buyer.
      if (anonId || reportSessionUser(request)) return proofRequired();
      const order = await db.from("payments").select("id").eq("customer_email", normalized)
        .in("payment_status", ["paid", "success", "captured"]).is("account_reset_at", null).limit(1).maybeSingle();
      if (order.error) throw order.error;
      if (order.data) return proofRequired();
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const fields = "id,email,name,coins,onboarding_flow,purchase_type,bundle_purchased,unlocked_features";
    const update = existing ? db.from("users").update({ password_hash: passwordHash, updated_at: new Date().toISOString() })
      .eq("id", existing.id).eq("email", normalized) : null;
    const result = update
      ? await (existing?.password_hash === "" ? update.eq("password_hash", "") : update.is("password_hash", null))
        .select(fields).maybeSingle()
      : await db.from("users").insert({ id: randomUUID(), email: normalized, password_hash: passwordHash }).select(fields).single();
    if (result.error?.code === "23505" || (!result.error && !result.data)) {
      return reply({ error: "auth/email-already-in-use", message: "Please sign in to your account." }, 409);
    }
    if (result.error) throw result.error;
    if (!result.data) return reply({ error: "Registration unavailable" }, 503);
    const user = result.data;
    return setReportSession(reply({
      success: true, user: {
        id: user.id, email: user.email, name: user.name, coins: user.coins,
        onboardingFlow: user.onboarding_flow, purchaseType: user.purchase_type,
        bundlePurchased: user.bundle_purchased, unlockedFeatures: user.unlocked_features,
      },
    }), user.id);
  } catch (error) {
    console.error("[register] Unable to finish account setup", error);
    return reply({ error: "Registration unavailable", message: "Unable to finish setup. Please retry or sign in with a code." }, 503);
  }
}
