import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { reportSessionUser } from "@/lib/report-session";
import { privateCustomerHeaders } from "@/lib/customer-email-auth";

export async function GET(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: privateCustomerHeaders });
  const userId = reportSessionUser(request);
  if (!userId) return reply({ error: "Sign in required" }, 401);
  const { data, error } = await getSupabaseAdmin().from("users").select("coins").eq("id", userId).maybeSingle();
  if (error) return reply({ error: "Unable to load your balance." }, 503);
  if (!data) return reply({ error: "Account not found" }, 404);
  return reply({ success: true, userId, coins: data.coins || 0 });
}
