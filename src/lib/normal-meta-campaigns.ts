import { MetaReportingRateLimitError } from "./meta-reporting-fetch";
import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeMetaAdAccountsSettings, getMetaAccountCredentialsFromSettings, type MetaAccountCredential, type MetaAdAccountCredentialRange } from './meta-ad-accounts';
import { listSoulmateCampaigns } from './soulmate-campaigns';

export type NormalMetaCredential = MetaAccountCredential & { campaignIds: string[] };
const otherWorkspaces = ['soulmate_admin_settings', 'us_main_admin_settings', 'us_soulmate_admin_settings'];
/** Campaign assignments are exclusive, including historical/inactive assignments. */
export function normalCampaignIds(accountId: string, campaigns: {id: string}[], assignments: {accountId: string; campaignIds?: string[]}[][]) {
  const reserved = new Set(assignments.flat().filter(a => a.accountId === accountId).flatMap(a => a.campaignIds || []));
  return [...new Set(campaigns.map(c => c.id))].filter(id => !reserved.has(id));
}
export function normalCampaignFilter(credential: NormalMetaCredential) {
  if (!credential.campaignIds.length) throw new Error('No campaigns belong to this workspace.');
  return JSON.stringify([{field: 'campaign.id', operator: 'IN', value: credential.campaignIds}]);
}
export async function readOtherWorkspaceAssignments(db: SupabaseClient) {
  const assignments = await Promise.all(otherWorkspaces.map(async table => {
    const {data, error} = await db.from(table).select('accounts').eq('id', true).single();
    if (error || !data || !Array.isArray(data.accounts)) throw new Error('Unable to verify funnel campaign assignments. Please retry.');
    for (const account of data.accounts) if (!Array.isArray(account.campaignIds) || !account.campaignIds.every((id: unknown) => typeof id === 'string' && /^\d+$/.test(id))) throw new Error('Invalid funnel campaign assignments.');
    return data.accounts as {accountId: string; campaignIds: string[]}[];
  }));
  return assignments;
}

/** Resolve once for all normal-funnel readers; never fall back to whole-account spend. */
export async function scopeNormalMetaCredentials(db: SupabaseClient, credentials: MetaAccountCredential[], onUnavailable?: (account: MetaAccountCredential) => void): Promise<NormalMetaCredential[]> {
  if (!credentials.length) return [];
  const assignments = await readOtherWorkspaceAssignments(db);
  const scoped = await Promise.all(credentials.map(async credential => {
    try {
      return {...credential, campaignIds: normalCampaignIds(credential.accountId, await listSoulmateCampaigns(credential), assignments)};
    } catch (error) {
      if (!onUnavailable && error instanceof MetaReportingRateLimitError) throw error;
      if (!onUnavailable) throw new Error(`${credential.label || credential.accountId} (${credential.accountId}): ${error instanceof Error ? error.message : 'Meta reporting is unavailable.'}`);
      onUnavailable(credential);
      return null;
    }
  }));
  return scoped.filter((c): c is NormalMetaCredential => c !== null && c.campaignIds.length > 0);
}
export async function normalMetaCredentials(db: SupabaseClient, range?: MetaAdAccountCredentialRange, accountId?: string, onUnavailable?: (account: MetaAccountCredential) => void) {
  const {data, error} = await db.from('settings').select('value').eq('key', 'meta_ad_accounts').maybeSingle();
  if (error || !data) throw new Error('Unable to verify normal funnel ad accounts. Please retry.');
  const settings = normalizeMetaAdAccountsSettings(data.value);
  const credentials = getMetaAccountCredentialsFromSettings(settings, range);
  return scopeNormalMetaCredentials(db, accountId ? credentials.filter(account => account.accountId === accountId) : credentials, onUnavailable);
}

export async function assertNormalMetaObject(credential: NormalMetaCredential, level: 'campaign' | 'adset', id: string) {
  if (level === 'campaign' && !credential.campaignIds.includes(id)) throw new Error('Campaign unavailable in this workspace.');
  const url = new URL(`https://graph.facebook.com/v21.0/${id}`);
  url.searchParams.set('fields', level === 'campaign' ? 'id,account_id' : 'id,account_id,campaign_id');
  const response = await fetch(url, {headers: {Authorization: `Bearer ${credential.accessToken}`}, cache: 'no-store', signal: AbortSignal.timeout(20000)});
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error || data?.id !== id || String(data?.account_id) !== credential.accountId || !credential.campaignIds.includes(level === 'campaign' ? id : data?.campaign_id)) throw new Error('Campaign unavailable in this workspace.');
}

/** Fresh edit authorization; reporting caches/cooldowns and unrelated accounts never gate an edit. */
export async function authorizeNormalMetaEdit(db: SupabaseClient, accountId: string, level: 'campaign' | 'adset', id: string): Promise<MetaAccountCredential> {
  const [{data, error}, assignments] = await Promise.all([
    db.from('settings').select('value').eq('key', 'meta_ad_accounts').maybeSingle(),
    readOtherWorkspaceAssignments(db),
  ]);
  if (error || !data) throw new Error('Unable to verify normal funnel ad accounts. Please retry.');
  const now = Date.now();
  const credential = getMetaAccountCredentialsFromSettings(normalizeMetaAdAccountsSettings(data.value), {startMillis: now, endMillis: now + 1})
    .find(account => account.accountId === accountId && account.active !== false);
  if (!credential) throw new Error('This ad account is not currently connected for edits.');
  const reserved = new Set(assignments.flat().filter(account => account.accountId === accountId).flatMap(account => account.campaignIds));
  if (level === 'campaign' && reserved.has(id)) throw new Error('Campaign unavailable in this workspace.');
  const url = new URL(`https://graph.facebook.com/v21.0/${id}`);
  url.searchParams.set('fields', level === 'campaign' ? 'id,account_id,objective' : 'id,account_id,campaign_id');
  const response = await fetch(url, {headers: {Authorization: `Bearer ${credential.accessToken}`}, cache: 'no-store', signal: AbortSignal.timeout(20000)});
  const object = await response.json().catch(() => null);
  const campaignId = level === 'campaign' ? id : object?.campaign_id;
  if (!response.ok || object?.error || object?.id !== id || String(object?.account_id) !== accountId ||
      (level === 'campaign' && typeof object?.objective !== 'string') || typeof campaignId !== 'string' || !/^\d+$/.test(campaignId) || reserved.has(campaignId)) {
    throw new Error('Campaign unavailable in this workspace.');
  }
  return credential;
}
