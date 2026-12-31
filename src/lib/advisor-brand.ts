import { acquisitionChannel, acquisitionTags, acquisitionTouch, type Attribution } from "./admin-acquisition";
import { isGoogleAdsFunnelPath } from "./google-ads-funnel";
import { isNormalMetaCampaignTouch } from "./normal-campaign-touch";
import { ASTROREKHA_ASSETS } from "./assets";

const normalIndiaPath = /^\/(?:welcome(?:-b)?|onboarding)(?:\/|$)/;
const sketchEntry = "/onboarding/sketch-funnel";
const advisorHosts = new Set(["astrorekha.com", "www.astrorekha.com", "localhost", "127.0.0.1"]);

export function isAdvisorHost(hostname: string) {
  return advisorHosts.has(hostname);
}

export function isNormalIndiaAdvisorPath(path: string) {
  return path !== sketchEntry && (path === "/" || normalIndiaPath.test(path) || isGoogleAdsFunnelPath(path));
}

export function advisorBrand(rekha: boolean) {
  return rekha
    ? { name: "Rekha", avatar: "/rekha-avatar.webp" }
    : { name: "Elysia", avatar: ASTROREKHA_ASSETS.elysia };
}

export function advisorText(text: string, rekha: boolean) {
  return rekha ? text.replace(/\bElysia\b/g, "Rekha") : text;
}

export function advisorLegalHref(document: "privacy-policy" | "terms-of-service", rekha: boolean) {
  return `/Terms/${document}.html${rekha ? "?advisor=rekha" : ""}`;
}

function landing(row: Attribution) {
  const candidate = row.landing_url || row.url || row.landing_path;
  if (typeof candidate !== "string" || !candidate) return null;
  try {
    return new URL(candidate, "https://astrorekha.com");
  } catch {
    return null;
  }
}

/** Presentation only. Reuse the saved acquisition evidence without changing attribution. */
export function usesRekhaForTouch(row: Attribution, allowGoogleRoute = false) {
  const touch = acquisitionTouch(row);
  const url = landing(touch) ?? landing(row);
  if (url && !isAdvisorHost(url.hostname)) return false;
  const path = url?.pathname.replace(/\/+$/, "") || (url ? "/" : "");
  const googlePath = isGoogleAdsFunnelPath(path);
  if (path && !isNormalIndiaAdvisorPath(path)) return false;

  const tags = acquisitionTags(touch);
  const source = typeof tags.utm_source === "string" ? tags.utm_source.trim().toLowerCase() : "";
  const medium = typeof tags.utm_medium === "string" ? tags.utm_medium.trim().toLowerCase() : "";
  const metaSource = /^(meta|facebook|instagram|fb|ig|(?:m\.|l\.)?facebook\.com|(?:l\.)?instagram\.com)$/.test(source);
  const googleSource = /^(google|google_ads|googleads)$/.test(source);
  if (url?.searchParams.has("tblci") || url?.searchParams.has("tbclid") ||
      (source && !metaSource && !googleSource) || /^(organic|social|referral|email)$/.test(medium)) return false;

  const tagged = source || medium || tags.gclid || tags.gbraid || tags.wbraid || tags.google_campaign_id ||
    tags.fbclid || tags.meta_campaign_id || tags.meta_adset_id || tags.meta_ad_id;
  if (!tagged) return googlePath || allowGoogleRoute;
  const channel = acquisitionChannel(tags);
  return channel === "google" || (channel === "meta" && Boolean(tagged)) ||
    (Boolean(tags.fbclid) && (!source || metaSource)) ||
    (googleSource && (/^\d+$/.test(String(tags.google_campaign_id || "")) || googlePath)) ||
    isNormalMetaCampaignTouch({ ...tags, landing_path: path });
}
