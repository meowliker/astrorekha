import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { acquisitionChannel, acquisitionTags, landingRouteChannel } from "./admin-acquisition";
import { parseTouch } from "./order-attribution";
import { reportSessionUser } from "./report-session";
import { isSuperProfileOrderId } from "./superprofile-return";

export function isGoogleTouch(raw: unknown) {
  if (!raw || typeof raw !== "object") return false;
  const tags = acquisitionTags(raw as Record<string, unknown>);
  return Boolean(tags.gclid || tags.gbraid || tags.wbraid || tags.google_campaign_id ||
    /^google(?:[ ._-]?ads?)?(?:\.com)?$/i.test(String(tags.utm_source || "").trim()) ||
    landingRouteChannel(tags) === "google" ||
    landingRouteChannel({landing_path: tags.landing_path}) === "google");
}

// Use the current visit. A historical first visit must not override a newer landing.
export function googleCheckout(request: NextRequest, ...touches: unknown[]) {
  const latest = parseTouch(request.cookies.get("ar_utm_last")?.value)
    ?? parseTouch(request.cookies.get("ar_utm_first")?.value);
  return [latest, {landing_url: request.headers.get("referer")}, ...touches].some(isGoogleTouch);
}

/** The two INR checkout entry points call this. Dedicated Google landing pages
 * still work without ad cookies, as does auto-tagged traffic to older URLs. */
export function indiaGoogleAdsCheckout(request: NextRequest, ...touches: unknown[]) {
  return [{ landing_url: request.headers.get("referer") }, ...touches].some(raw => {
    if (!raw || typeof raw !== "object") return false;
    const tags = acquisitionTags(raw as Record<string, unknown>);
    const source = String(tags.utm_source || "").trim();
    if (acquisitionChannel(tags) === "google"
      || (typeof tags.google_campaign_id === "string" && /^\d+$/.test(tags.google_campaign_id))) return true;
    return !tags.utm_medium && (!source || /^google(?:[ ._-]?ads?)?$/i.test(source))
      && landingRouteChannel(tags) === "google";
  });
}

type Purchase = { type?: string; hostedContact?: boolean; receiptParentOrderId?: string };

// This guard is only for selecting a provider for NEW orders. Never reroute callbacks.
export async function normalIndiaCheckout(db: SupabaseClient, request: NextRequest, body: Purchase, ...touches: unknown[]) {
  if (googleCheckout(request, ...touches)) return false;
  // Only the normal paywall can request hosted contact. Its signed guest cookie
  // is validated again in initiateSuperProfile before an order can be inserted.
  if (body.type === "bundle") return body.hostedContact === true;
  // The shared post-payment page follows the original bundle. Ownership, payment
  // and fulfillment are still checked by the receiving gateway's order handler.
  if (body.type === "upsell") return isSuperProfileOrderId(body.receiptParentOrderId || "");
  // Dashboard purchases may happen after the acquisition cookies expire.
  const userId = reportSessionUser(request);
  if (!userId) return false;
  const {data, error} = await db.from("payments")
    .select("utm_source,landing_url,landing_path,last_touch")
    .eq("user_id", userId).eq("payment_status", "paid").in("type", ["bundle", "bundle_payment"])
    .order("created_at", {ascending:false}).limit(1).maybeSingle();
  return !error && !!data && !isGoogleTouch(data) && !isGoogleTouch(data.last_touch);
}
