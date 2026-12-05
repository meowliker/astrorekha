/** Optional ad selection for a campaign whose ads lead to different funnels. */
export type MetaAdScope = { adIds?: string[]; excludedAdIds?: string[] };

export function selectedAdIds(account: { adIds?: unknown }): string[] | undefined {
  if (account.adIds === undefined) return undefined;
  if (!Array.isArray(account.adIds) || account.adIds.length > 500 ||
      account.adIds.some(id => typeof id !== 'string' || !/^\d{5,30}$/.test(id))) {
    throw new Error('Choose valid ad IDs for this funnel. An empty selection excludes all ads.');
  }
  return [...new Set(account.adIds)] as string[];
}

export function scopedCampaignFilter(campaignIds: string[], scope: MetaAdScope): string {
  const adIds = selectedAdIds(scope);
  return JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: campaignIds },
    ...(adIds ? [{ field: 'ad.id', operator: 'IN', value: adIds.length ? adIds : ['0'] }] : [])]);
}

export function adInsightParams(scope: MetaAdScope): Record<string, string> {
  const adIds = selectedAdIds(scope);
  return adIds ? { filtering: JSON.stringify([{ field: 'ad.id', operator: 'IN', value: adIds.length ? adIds : ['0'] }]) } : {};
}

/** Full-campaign assignments conflict with every subset; disjoint ad subsets can share a campaign. */
export function claimCampaignScope(claims: Map<string, Set<string> | null>, account: MetaAdScope & { accountId: string; campaignIds: string[] }) {
  const adIds = selectedAdIds(account);
  for (const campaignId of account.campaignIds) {
    const key = `${account.accountId}:${campaignId}`;
    if (claims.has(key)) {
      const previous = claims.get(key);
      if (!previous || !adIds || adIds.some(id => previous.has(id))) throw new Error('Overlapping campaign or ad assignments.');
    }
  }
  for (const campaignId of account.campaignIds) {
    const key = `${account.accountId}:${campaignId}`;
    claims.set(key, adIds ? new Set([...(claims.get(key) || []), ...adIds]) : null);
  }
}

export function profitAdScope(accounts: MetaAdScope[]): string {
  return accounts.some(account => selectedAdIds(account)) ? 'selected_ads_v1' : 'selected_campaigns_v1';
}

export async function assertSelectedAds(account: MetaAdScope & { accountId: string; accessToken?: string; campaignIds?: string[] }) {
  const adIds = selectedAdIds(account);
  if (!adIds) return;
  for (let offset = 0; offset < adIds.length; offset += 50) {
    const ids = adIds.slice(offset, offset + 50);
    const url = new URL(`https://graph.facebook.com/v21.0/act_${account.accountId}/ads`);
    url.searchParams.set('filtering', JSON.stringify([{ field: 'id', operator: 'IN', value: ids }]));
    url.searchParams.set('limit', '100');
    url.searchParams.set('fields', 'id,account_id,campaign_id');
    const response = await fetch(url, { headers: { Authorization: `Bearer ${account.accessToken}` }, cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const data = await response.json();
    const ads = new Map<string, { account_id: string; campaign_id: string }>((data.data || []).map((ad: { id: string; account_id: string; campaign_id: string }) => [ad.id, ad]));
    if (!response.ok || data.error || data.paging?.next || ids.some(id => {
      const ad = ads.get(id);
      return !ad || String(ad.account_id) !== account.accountId || !account.campaignIds?.includes(ad.campaign_id);
    })) {
      throw new Error('A selected ad does not belong to this account and campaign selection.');
    }
  }
}
