import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeMetaAdAccountId } from './meta-ad-accounts';

// Each account has its own unique key, so simultaneous edits cannot overwrite
// other accounts. Only store the verified name and switch, never a Meta token.
const prefix = 'slack-balance:';
export type SlackBalanceAccount = { accountId: string; accountName: string; enabled: boolean };

export function slackAccountId(input: unknown) {
  const id = typeof input === 'string' ? normalizeMetaAdAccountId(input.trim()) : '';
  return /^[1-9]\d{4,23}$/.test(id) ? id : '';
}

export async function listSlackAccounts(db: SupabaseClient): Promise<SlackBalanceAccount[]> {
  const { data, error } = await db.from('settings').select('key,value')
    .like('key', prefix + '%').order('key').abortSignal(AbortSignal.timeout(5000));
  if (error) throw new Error('Unable to load Slack balance accounts');
  return (data || []).flatMap(({ key, value }) => {
    const accountId = slackAccountId(key.slice(prefix.length));
    if (!accountId || key !== prefix + accountId || typeof value?.accountName !== 'string' || typeof value.enabled !== 'boolean') return [];
    return [{ accountId, accountName: value.accountName, enabled: value.enabled }];
  });
}

export async function saveSlackAccount(db: SupabaseClient, account: SlackBalanceAccount, create: boolean) {
  const key = prefix + account.accountId;
  const row = { value: { accountName: account.accountName, enabled: account.enabled }, updated_at: new Date().toISOString() };
  return create ? db.from('settings').insert({ key, ...row }) : db.from('settings').update(row).eq('key', key).select('key').single();
}

export async function removeSlackAccount(db: SupabaseClient, accountId: string) {
  return db.from('settings').delete().eq('key', prefix + accountId);
}
