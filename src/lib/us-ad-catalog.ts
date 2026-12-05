import type { SupabaseClient } from '@supabase/supabase-js';
import { classifyCreative, type UsAd } from './us-ad-destinations';

/** Read all statuses, including ads paused by a parent. Partial pagination never changes assignments. */
export async function fetchUsAds(accountId: string, token: string, deadline = Date.now() + 90000): Promise<UsAd[]> {
  if (!/^\d{3,30}$/.test(accountId) || !token || token.length > 4096 || /\s/.test(token)) throw new Error('Enter a valid ad account and access token.');
  const ads = new Map<string, UsAd>();
  const cursors = new Set<string>();
  let after = '';
  for (let page = 0; page < 100 && Date.now() < deadline; page++) {
    const url = new URL(`https://graph.facebook.com/v21.0/act_${accountId}/ads`);
    url.searchParams.set('fields', 'id,name,account_id,campaign_id,adset_id,created_time,effective_status,campaign{id,name},adset{id,name},creative{object_url,object_story_spec,asset_feed_spec,product_set_id,template_url,template_url_spec}');
    url.searchParams.set('limit', '100');
    if (after) url.searchParams.set('after', after);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(Math.max(1, Math.min(20000, deadline - Date.now()))) });
    const data = await response.json();
    if (!response.ok || data.error || !Array.isArray(data.data)) throw new Error('Unable to read Meta ads. Saved selections were retained.');
    for (const ad of data.data) {
      if (String(ad.account_id) !== accountId || !/^\d+$/.test(ad.id) || !/^\d+$/.test(ad.campaign_id) || !/^\d+$/.test(ad.adset_id)) throw new Error('Meta returned incomplete ad ownership.');
      const created = Date.parse(ad.created_time);
      ads.set(ad.id, { id: ad.id, accountId, name: String(ad.name || ad.id), campaignId: ad.campaign_id,
        campaignName: String(ad.campaign?.name || ad.campaign_id), adsetId: ad.adset_id,
        adsetName: String(ad.adset?.name || ad.adset_id), status: String(ad.effective_status || 'UNKNOWN'),
        createdAt: Number.isFinite(created) ? new Date(created).toISOString() : null, ...classifyCreative(ad.creative) });
    }
    if (!data.paging?.next) return [...ads.values()];
    after = data.paging?.cursors?.after;
    if (!after || cursors.has(after)) break;
    cursors.add(after);
  }
  throw new Error('Meta ad list was incomplete. Saved selections were retained; retry later.');
}

export async function refreshUsAdCatalog(db: SupabaseClient, accountId: string, token: string, deadline?: number) {
  const ads = await fetchUsAds(accountId, token, deadline);
  const scannedAt = new Date().toISOString();
  for (let i = 0; i < ads.length; i += 200) {
    const result = await db.from('us_meta_ad_catalog').upsert(ads.slice(i, i + 200).map(ad => ({
      account_id: accountId, ad_id: ad.id, created_at: ad.createdAt, data: ad, scanned_at: scannedAt,
    })), { onConflict: 'account_id,ad_id' });
    if (result.error) throw new Error('Unable to save the ad inventory.');
  }
  return ads;
}
