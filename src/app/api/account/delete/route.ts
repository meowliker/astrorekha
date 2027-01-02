import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { allowEmailAuthAttempt, privateCustomerHeaders } from "@/lib/customer-email-auth";
import { sameOrigin } from "@/lib/purchase-access/security";
import { reportSessionUser, REPORT_SESSION_COOKIE } from "@/lib/report-session";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: privateCustomerHeaders });
  const userId = reportSessionUser(request);
  if (!userId || !sameOrigin(request)) return reply({ error: "Sign in required" }, 401);
  try {
    const { password } = await request.json();
    if (typeof password !== "string" || !password || Buffer.byteLength(password) > 72) return reply({ error: "Enter your current password." }, 400);
    const db = getSupabaseAdmin();
    const { data, error } = await db.from("users").select("email,password_hash").eq("id", userId).maybeSingle();
    if (error) throw error;
    if (!data?.password_hash) return reply({ error: "Set a password before deleting your account." }, 400);
    if (!await allowEmailAuthAttempt(request, data.email || userId, "password")) return reply({ error: "Please wait before trying again." }, 429);
    if (!await bcrypt.compare(password, data.password_hash)) return reply({ error: "Incorrect password." }, 403);
    const result = await db.rpc("delete_customer_account", { p_user: userId, p_password_hash: data.password_hash });
    if (result.error) throw result.error;
    if (!result.data) return reply({ error: "Please sign in and try again." }, 409);
    const response = reply({ success: true });
    response.cookies.delete(REPORT_SESSION_COOKIE);
    response.cookies.delete("ar_access");
    response.cookies.delete("ar_main_checkout_owner");
    response.cookies.delete("ar_main_checkout_order");
    response.cookies.delete("ar_superprofile_owner");
    return response;
  } catch {
    return reply({ error: "Failed to delete account. Please try again." }, 503);
  }
}
