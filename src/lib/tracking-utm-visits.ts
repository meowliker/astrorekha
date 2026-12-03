import { attributionFromQuery } from "./attribution";
import { acquisitionChannel } from "./admin-acquisition";
import { trackingHourBucket, isMetaSource, type TrackingDayMode } from "./tracking-dashboard";
import type { getSupabaseAdmin } from "./supabase-admin";

type LandingRow = { created_at: string; url: string | null };

export type TrackingUtmVisit = {
  channel?: "meta" | "google" | "other";
  at: string;
  campaignId: string | null;
  campaignName: string | null;
  googleCampaignId?: string | null;
  source: string | null;
  adsetId: string | null;
  adId: string | null;
  term: string | null;
  content: string | null;
};

/** Count tagged arrivals and configured untagged entry pages; never later untagged checkout steps. */
export function parseTrackedUtmVisit(row: LandingRow): TrackingUtmVisit | null {
  if (!row.url || !Number.isFinite(Date.parse(row.created_at))) return null;
  let url: URL;
  try { url = new URL(row.url); } catch { return null; }
  const params = url.searchParams;
  const tags = attributionFromQuery(params);
  const campaignId = tags.meta_campaign_id || null;
  const campaignName = tags.utm_campaign || null;
  const source = tags.utm_source || null;
  const channel = acquisitionChannel({ url: row.url });
  const mappedEntry = ["/", "/us", "/us/discover", "/discover", "/soulmate", "/soulmate/discover", "/us/soulmate", "/us/soulmate/discover"].includes(url.pathname.replace(/\/+$/, "") || "/");
  if (channel === "other" || (!params.size && !mappedEntry)) return null;
  if (!mappedEntry && channel !== "google" && !campaignId && !/^\d{8,24}$/.test(campaignName || "") && (!campaignName || !isMetaSource(source))) return null;
  return {
    channel, at: row.created_at, campaignId, googleCampaignId: tags.google_campaign_id || null, campaignName: campaignName || (channel === "google" ? "Google Ads · campaign not provided" : channel === "meta" ? "Meta Ads · campaign not provided" : null), source,
    adsetId: tags.meta_adset_id || null,
    adId: tags.meta_ad_id || null,
    term: tags.utm_term || null, content: tags.utm_content || null,
  };
}

export async function readTrackedUtmVisits(
  supabase: ReturnType<typeof getSupabaseAdmin>, start: string, end: string,
): Promise<TrackingUtmVisit[]> {
  const visits: TrackingUtmVisit[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from("marketing_events")
      .select("created_at,url").eq("event_name", "page_view")
      .or("url.ilike.%utm_campaign=%,url.ilike.%campaign_id=%,url.ilike.%campaignid=%,url.ilike.%cid=%,url.ilike.%gclid=%,url.ilike.%gbraid=%,url.ilike.%wbraid=%,path.in.(/,/discover,/discover/),route.in.(/,/discover,/discover/)")
      .gte("created_at", start).lt("created_at", end)
      .order("created_at", { ascending: true }).range(offset, offset + 999);
    if (error) throw new Error(`Unable to read UTM arrivals: ${error.message}`);
    for (const row of (data || []) as LandingRow[]) {
      let entryPath = "";
      try { entryPath = new URL(row.url || "").pathname; } catch { continue; }
      if (/^\/(?:soulmate|us)(?:\/|$)/.test(entryPath)) continue;
      const visit = parseTrackedUtmVisit(row);
      if (visit) visits.push(visit);
    }
    if (!data || data.length < 1000) break;
    if (offset >= 99_000) throw new Error("Too many UTM arrivals for this range. Choose fewer days.");
  }
  return visits;
}

export function visitHour(visit: TrackingUtmVisit, dayMode: TrackingDayMode = "business_1130_ist") {
  return trackingHourBucket(new Date(visit.at), dayMode);
}
