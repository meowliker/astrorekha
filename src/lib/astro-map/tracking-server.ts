import { soulmateGaIdentity } from "@/lib/us-soulmate-ga-identity";
import crypto from "node:crypto";
import { after } from "next/server";
import { database, digest, type MapSession } from "./server";
import { eventCommerce, eventMapping, type MapEvent } from "./tracking-events";
import { ASTRO_MAP_PRICE, getMapPlan } from "./catalog";
import { astroMapPixelId, astroMapGaId } from "./tracking-config";
import type { MapAttribution } from "./attribution";

export async function recordMapEvent(session: MapSession, event: Exclude<MapEvent, "purchase">, step: string, path: string, key?: string, amountCents: number = ASTRO_MAP_PRICE) {
  const repeatable = event === "page_view" || event === "checkout_error";
  // A checkout retry for the same package keeps its ID. Switching packages
  // must not reuse a Meta event carrying a different checkout value.
  const scope = ["checkout_view", "payment_info", "checkout"].includes(event) ? amountCents : "";
  const eventId = `am_${digest(`${session.id}:${event}:${step}:${repeatable ? key || crypto.randomUUID() : scope}`)}`;
  const result = await database().rpc("record_us_astro_map_tracking", {
    p_event_id: eventId, p_session: session.id, p_event: event, p_step: step,
    p_path: path, p_amount: ["landing","offer","promo_view","checkout_view","payment_info","checkout"].includes(event) ? amountCents : null,
  });
  if (result.error) throw new Error("Unable to record tracking event");
  return result.data && { ...result.data, amountCents };
}
export type TrackingJob = {
  plan_id: string | null;
  order_amount_cents: number | null;
  event_id: string; provider: "meta" | "ga"; lease_id: string; attempts: number; email?: string | null;
  event: { event_id: string; event: MapEvent; step: string; page_path: string; created_at: string; order_id: string | null; environment: string; amount_cents: number | null; attribution: MapAttribution };
};
const hash = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
function validPurchase(job: TrackingJob) {
  const e = job.event;
  return !!e.order_id && e.order_id === job.event_id && e.event_id === job.event_id &&
    Number.isSafeInteger(e.amount_cents) && e.amount_cents !== null && e.amount_cents > 0 &&
    e.amount_cents === job.order_amount_cents &&
    (job.plan_id === null || getMapPlan(job.plan_id)?.price === e.amount_cents);
}

export function mapTrackingPayload(job: TrackingJob) {
  if (job.event.event === "purchase" && !validPurchase(job)) throw new Error("Purchase does not match order");
  const e = job.event, a = e.attribution, mapping = eventMapping[e.event], commerce = eventCommerce(e.event, e.amount_cents ?? undefined, job.plan_id);
  const touch = a.lastTouch;
  const ga = soulmateGaIdentity(a);
  return {
    meta: {
      event_name: mapping.meta, event_id: e.event_id, event_time: Math.floor(Date.parse(e.created_at)/1000),
      action_source: "website", event_source_url: `https://astrorekha.com${e.page_path}`,
      user_data: { ...(job.email ? { em: [hash(job.email.trim().toLowerCase())] } : {}), ...(a.fbp ? { fbp: a.fbp } : {}), ...(a.fbc ? { fbc: a.fbc } : {}), ...(a.userAgent ? { client_user_agent: a.userAgent } : {}) },
      custom_data: { ...commerce.meta, ...(e.order_id ? { order_id: e.order_id } : {}), ...(e.step ? { quiz_step: e.step } : {}) },
    },
    ga: {
      client_id: ga.gaClientId, timestamp_micros: Date.parse(e.created_at)*1000,
      events: [{ name: mapping.ga, params: { ...commerce.ga, transaction_id: e.order_id,
        ...(ga.gaSessionId ? { session_id: ga.gaSessionId } : {}), engagement_time_msec: 1,
        ...(touch?.utm_source ? { source: touch.utm_source } : {}), ...(touch?.utm_medium ? { medium: touch.utm_medium } : {}),
        ...(touch?.utm_campaign ? { campaign: touch.utm_campaign } : {}),
      } }],
    },
  };
}
export async function flushMapTracking(limit = 10) {
  if (process.env.VERCEL_ENV !== "production") return { accepted: 0, deferred: 0 };
  let accepted = 0, deferred = 0;
  const db = database();
  await Promise.all((["meta", "ga"] as const).map(async provider => {
    const destination = provider === "meta" ? astroMapPixelId() : astroMapGaId();
    const credential = provider === "meta" ? process.env.ASTRO_MAP_META_CAPI_ACCESS_TOKEN : process.env.US_MAIN_GA4_API_SECRET;
    // Missing pixel configuration is intentional until the new pixel is supplied.
    if (!destination || !credential) return;
    const result = await db.rpc("claim_us_astro_map_tracking", { p_provider: provider, p_limit: limit });
    if (result.error) throw new Error("Tracking queue unavailable");
    await Promise.all((result.data || []).map(async (job: TrackingJob) => {
      let status = "retry", reason: string | null = null;
      const e = job.event, age = Date.now() - Date.parse(e.created_at);
      try {
        if (!Number.isFinite(age) || age < -60000 || age > (provider === "ga" ? 72 : 168)*3600000) { status = "expired"; reason = "Outside provider event window"; }
        else if (e.environment !== "production") { status = "expired"; reason = "Non-production event"; }
        else if (e.event === "purchase" && !validPurchase(job)) { status = "blocked"; reason = "Purchase does not match order"; }
        else if (provider === "ga" && e.event !== "purchase") { status = "blocked"; reason = "Invalid GA purchase"; }
        else if (provider === "ga" && !soulmateGaIdentity(e.attribution).gaClientId) { status = "blocked"; reason = "Missing GA browser identity"; }
        else if (provider === "meta" && !job.email && !e.attribution.fbp && !e.attribution.fbc) { status = "blocked"; reason = "Missing Meta matching identity"; }
        else {
          const payload = mapTrackingPayload(job);
          const response = await fetch(provider === "meta" ? `https://graph.facebook.com/v26.0/${encodeURIComponent(destination)}/events` : `https://www.google-analytics.com/mp/collect?${new URLSearchParams({ measurement_id: destination, api_secret: credential })}`, {
            method: "POST", headers: { "Content-Type": "application/json", ...(provider === "meta" ? { Authorization: `Bearer ${credential}` } : {}) },
            body: JSON.stringify(provider === "meta" ? { data: [payload.meta] } : payload.ga), signal: AbortSignal.timeout(5000),
          });
          if (!response.ok || (provider === "meta" && (await response.json()).events_received !== 1)) throw new Error("Provider rejected event");
          status = "accepted";
          accepted++;
        }
      } catch { reason = "Provider delivery failed; retry scheduled"; }
      if (status !== "accepted") deferred++;
      const stamp = await db.rpc("finish_us_astro_map_tracking", { p_event: job.event_id, p_provider: provider, p_lease: job.lease_id, p_status: status, p_error: reason });
      if (stamp.error) throw new Error("Unable to save delivery acknowledgement");
    }));
  }));
  return { accepted, deferred };
}
export function scheduleMapTracking() {
  try { after(async () => { try { await flushMapTracking(5); } catch { console.warn("[astro-map] Tracking queue will retry"); } }); } catch { /* Cron owns durable retries when no response lifecycle is available. */ }
}
