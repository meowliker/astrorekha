import { parseTouch, type AttributionTouch } from "@/lib/order-attribution";
import { gaSessionCookieName, parseGaClientId, parseGaSessionId } from "@/lib/ga-cookie-parsers";
import { astroMapGaId } from "./tracking-config";
import type { NextRequest } from "next/server";

export type MapAttribution = {
  firstTouch?: AttributionTouch | null;
  lastTouch?: AttributionTouch | null;
  gaClientId?: string;
  gaSessionId?: string;
  fbp?: string;
  fbc?: string;
  userAgent?: string;
  landingReferrer?: string;
};
function ownTouch(raw?: string) {
  const touch = parseTouch(raw);
  if (!touch || !/^\/us\/astro-map(?:\/|$)/.test(touch.landing_path || "")) return null;
  const at = Date.parse(touch.captured_at || "");
  return Number.isFinite(at) && at <= Date.now() + 60000 && at >= Date.now() - 31 * 86400000 ? touch : null;
}
export function readMapAttribution(request: NextRequest, context?: unknown): MapAttribution {
  const firstTouch = ownTouch(request.cookies.get("ar_us_astro_map_utm_first")?.value);
  const lastTouch = ownTouch(request.cookies.get("ar_us_astro_map_utm_last")?.value);
  const gaCookie = gaSessionCookieName(astroMapGaId())?.replace(/^_ga/, "astro_map_ga");
  const gaClientId = parseGaClientId(request.cookies.get("astro_map_ga")?.value);
  const gaSessionId = gaCookie ? parseGaSessionId(request.cookies.get(gaCookie)?.value) : null;
  const fbp = request.cookies.get("_fbp")?.value;
  // Build fbc from this funnel's captured click, never a stale click from another product.
  const fbc = lastTouch?.fbclid && /^[A-Za-z0-9._-]+$/.test(lastTouch.fbclid)
    ? `fb.1.${Date.parse(lastTouch.captured_at!)}.${lastTouch.fbclid}` : undefined;
  const result: MapAttribution = { firstTouch, lastTouch, ...(gaClientId ? { gaClientId } : {}), ...(gaSessionId ? { gaSessionId } : {}),
    ...(fbp && /^fb\.\d+\.\d+\.[A-Za-z0-9_-]+$/.test(fbp) ? { fbp } : {}), ...(fbc ? { fbc } : {}),
    userAgent: (request.headers.get("user-agent") || "").slice(0, 512),
  };
  if (context && typeof context === "object" && "referrer" in context && typeof context.referrer === "string") {
    try {
      const url = new URL(context.referrer);
      if (["https:", "http:"].includes(url.protocol) && url.host !== request.nextUrl.host) result.landingReferrer = url.origin;
    } catch { /* Referrer is optional; never forward query parameters or fragments. */ }
  }
  return result;
}
