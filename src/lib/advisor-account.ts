import type { NextRequest } from "next/server";
import { isAdvisorHost, usesRekhaForTouch } from "./advisor-brand";
import { getSupabaseAdmin } from "./supabase-admin";
import { customerMarket, type CustomerMarket } from "./customer-market";
import { reportSessionUser } from "./report-session";

/** Use the paid India bundle when the buyer returns on a different browser. */
export async function accountUsesRekha(userId: string, market: CustomerMarket) {
  if (market !== "IN") return false;
  try {
    const { data, error } = await getSupabaseAdmin().from("payments")
      .select("app_id,funnel_id,utm_source,utm_medium,fbclid,meta_campaign_id,landing_path,landing_url,last_touch")
      .eq("user_id", userId).is("account_reset_at", null).in("payment_status", ["paid", "success", "captured"])
      .in("type", ["bundle", "bundle_payment"])
      .or("currency.eq.INR,currency.is.null")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1)
      .abortSignal(AbortSignal.timeout(2000)).maybeSingle();
    return !error && !!data && (!data.app_id || data.app_id === "astrorekha") &&
      (!data.funnel_id || data.funnel_id === "main") && usesRekhaForTouch(data);
  } catch {
    // A presentation lookup must never interrupt chat, account prices or checkout.
    return false;
  }
}

export async function checkoutUsesRekha(request: NextRequest, userId: string | null) {
  if (!userId || !isAdvisorHost(request.nextUrl.hostname) || reportSessionUser(request) !== userId) return false;
  try {
    return await accountUsesRekha(userId, await customerMarket(userId));
  } catch {
    return false;
  }
}
