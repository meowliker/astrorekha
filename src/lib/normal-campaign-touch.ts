import { sanitizePaymentAttribution } from "./attribution";

type Touch = Record<string, unknown>;
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const obj = (value: unknown): Touch | null => value && typeof value === "object" && !Array.isArray(value) ? value as Touch : null;
const text = (value: unknown) => typeof value === "string" ? value : "";
function tags(raw: Touch) {
  return sanitizePaymentAttribution({ ...raw, meta_campaign_id: raw.meta_campaign_id || raw.campaign_id,
    meta_adset_id: raw.meta_adset_id || raw.adset_id, meta_ad_id: raw.meta_ad_id || raw.ad_id });
}
function normalPath(raw: Touch) {
  const path = text(raw.landing_path).split("?")[0];
  return path === "/" || /^\/(?:welcome(?:-b)?|onboarding)(?:\/|$)/.test(path);
}
export function isNormalMetaCampaignTouch(input: unknown) {
  const raw = obj(input);
  if (!raw || !normalPath(raw)) return false;
  const t = tags(raw);
  return !t.gclid && !t.gbraid && !t.wbraid && !t.google_campaign_id &&
    (!t.utm_source || /^(meta|facebook|instagram|fb|ig|(?:m\.|l\.)?facebook\.com|(?:l\.)?instagram\.com)$/i.test(t.utm_source)) &&
    (!t.utm_medium || /^(paid|paid_social|paid-social|paidsocial|paid social|cpc|cpm)$/i.test(t.utm_medium)) &&
    (/^\d+$/.test(t.meta_campaign_id || "") || !!t.utm_campaign && !!t.utm_source && !!t.utm_medium);
}
/** Keep a known normal-India campaign across a bio or untagged return visit.
 * New paid visits (even with missing/invalid tags), Google, email and other
 * funnels replace it as a whole. Never mix identifiers or revive expired history. */
export function retainNormalCampaignTouch(previous: unknown, incoming: unknown, now = Date.now()): unknown {
  const old = obj(previous), latest = obj(incoming);
  if (!old || !latest || !normalPath(latest) || !isNormalMetaCampaignTouch(old)) return incoming;
  const t = tags(latest);
  const bio = /^(ig|instagram)$/i.test(t.utm_source || "") && t.utm_medium === "social" && t.utm_content === "link_in_bio";
  const untagged = latest.tagged_arrival !== true && !Object.entries(latest).some(([key, value]) =>
    /^(utm_|meta_|campaign_id|adset_id|ad_id|fbclid|gclid|gbraid|wbraid|google_campaign_id|click_id)/.test(key) && !!value);
  if ((!bio && !untagged) || t.utm_campaign || t.meta_campaign_id ||
      t.meta_adset_id || t.meta_ad_id || t.fbclid || t.gclid || t.gbraid || t.wbraid || t.google_campaign_id) return incoming;
  const before = Date.parse(text(old.captured_at)), after = Date.parse(text(latest.captured_at));
  if (!Number.isFinite(before) || !Number.isFinite(after) || before > after || after > now || now - before > MAX_AGE) return incoming;
  return old;
}
