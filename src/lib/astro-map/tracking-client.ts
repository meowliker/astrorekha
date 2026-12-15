"use client";
import { ATTRIBUTION_QUERY_KEYS, attributionQueryValue } from "@/lib/attribution";
import { astroMapGaId, astroMapPixelId, trackingProduction, ASTRO_MAP_GA_COOKIE_PREFIX } from "./tracking-config";
import { eventCommerce, eventMapping, type MapEvent } from "./tracking-events";

let saveQueue: Promise<unknown> = Promise.resolve();
const seen = new Set<string>();
let gaConfigured = false;
function analyticsUrl() {
  const query = new URLSearchParams();
  const incoming = new URLSearchParams(location.search);
  for (const key of ATTRIBUTION_QUERY_KEYS) {
    const value = attributionQueryValue(incoming, [key]);
    if (value) query.set(key, value);
  }
  return location.origin + location.pathname + (query.size ? `?${query}` : "");
}
export function configureMapGa() {
  const ga = astroMapGaId();
  if (!trackingProduction(location.hostname) || !/^G-[A-Z0-9]+$/.test(ga)) return;
  const target = window as Window & { dataLayer?: unknown[] };
  target.dataLayer ||= [];
  if (!target.gtag) target.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    target.dataLayer!.push(arguments);
  };
  if (!gaConfigured) {
    gaConfigured = true;
    const command = target.gtag as (...args: unknown[]) => void;
    command("js", new Date());
    command("config", ga, { cookie_prefix: ASTRO_MAP_GA_COOKIE_PREFIX, send_page_view: true, funnel: "us_astro_map", page_location: analyticsUrl() });
  }
}
const pageId = () => typeof crypto !== "undefined" ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
export function newMapEventId() { return pageId(); }

function emitBrowser(event: MapEvent, id: string, step: string, pagePath: string, environment: string) {
  if (environment !== "production" || !trackingProduction(location.hostname) || event === "purchase") return;
  const key = `ar_am_event_${id}`;
  if (seen.has(id)) return;
  try { if (sessionStorage.getItem(key)) return; } catch { /* Memory fallback. */ }
  seen.add(id);
  try { sessionStorage.setItem(key, "1"); } catch { /* Memory fallback. */ }
  const mapping = eventMapping[event];
  const commerce = eventCommerce(event);
  const ga = astroMapGaId();
  if (/^G-[A-Z0-9]+$/.test(ga)) {
    configureMapGa();
    window.gtag?.("event", mapping.ga, { ...commerce.ga, send_to: ga, event_id: id, page_location: analyticsUrl(),
      page_path: pagePath, ...(step ? { quiz_step: step } : {}), ...(event === "payment_info" ? { payment_type: "card" } : {}) });
  }
  const pixel = astroMapPixelId();
  if (/^\d+$/.test(pixel)) {
    const fire = (attempt: number) => {
      if (window.fbq) window.fbq(mapping.custom ? "trackSingleCustom" : "trackSingle", pixel, mapping.meta,
        { ...commerce.meta, ...(step ? { quiz_step: step } : {}) }, { eventID: id });
      else if (attempt < 20) setTimeout(() => fire(attempt + 1), 500);
    };
    fire(0);
  }
}

export function emitMapTrackingResult(value: unknown, pagePath = location.pathname) {
  if (!value || typeof value !== "object") return;
  const tracking = value as { event: MapEvent; eventId: string; step: string; environment: string };
  if (!eventMapping[tracking.event] || typeof tracking.eventId !== "string") return;
  try { emitBrowser(tracking.event, tracking.eventId, tracking.step, pagePath, tracking.environment); } catch { /* Tracking cannot block payment. */ }
}

/** One queue owns session creation, answer revisions, and event ingestion. */
export function saveMapProgress(body: Record<string, unknown>) {
  const requestBody = { ...body, eventKey: body.eventKey || pageId(), pagePath: location.pathname,
    context: { referrer: document.referrer } };
  const next = saveQueue.catch(() => {}).then(async () => {
    let result: Record<string, unknown> = {};
    for (let attempt = 0; attempt < 3; attempt++) {
      let response: Response;
      try {
        response = await fetch("/api/us/astro-map/session", { method: "POST", headers: { "Content-Type": "application/json" },
          keepalive: true, body: JSON.stringify(requestBody) });
      } catch (error) { if (attempt === 2) throw error; else continue; }
        result = await response.json();
        if (!response.ok) {
          if (response.status >= 500 && attempt < 2) continue;
          throw new Error(typeof result.error === "string" ? result.error : "Unable to save progress.");
        }
        emitMapTrackingResult(result.tracking, requestBody.pagePath);
        return result;
    }
    return result;
  });
  saveQueue = next;
  return next;
}
export function trackMapEvent(event: Exclude<MapEvent, "purchase">, options: { step?: string; eventKey?: string } = {}) {
  void saveMapProgress({ event, ...options }).catch(() => {});
}
