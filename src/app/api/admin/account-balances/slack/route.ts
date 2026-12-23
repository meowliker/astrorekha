import { NextRequest, NextResponse } from 'next/server';
import { withAdminAccess } from '@/lib/admin-access';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { localBalancePreview } from '@/lib/account-balances-store';
import { loadBalanceAccounts, readSlackBalance, reservedBalanceAccount } from '@/lib/monitoring-ad-balances';
import { listSlackAccounts, removeSlackAccount, saveSlackAccount, slackAccountId } from '@/lib/slack-balance-accounts';
import { readMonitoringAlertsPaused } from '@/lib/monitoring-delivery';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export const GET = withAdminAccess(async () => {
  const db = getSupabaseAdmin({ fresh: true });
  const [saved, paused] = await Promise.all([listSlackAccounts(db), readMonitoringAlertsPaused(db)]);
  const linked = saved.some(a => a.enabled) ? await loadBalanceAccounts(db) : [];
  const accounts = await Promise.all(saved.map(async account => {
    if (!account.enabled) return account;
    if (reservedBalanceAccount(account.accountId, linked)) return { ...account, detail: 'Managed in the funnel settings. Skipped here.' };
    const { accountName, remaining, currency, detail } = await readSlackBalance(account, linked);
    return { ...account, accountName, remaining, currency, detail: remaining === undefined ? detail : undefined };
  }));
  return NextResponse.json({ accounts, paused, checkedAt: new Date().toISOString(), preview: localBalancePreview() });
}, 'administrator');

async function mutate(request: NextRequest) {
  if (localBalancePreview()) return fail('Editing is disabled in local preview.', 403);
  const body = await request.json().catch(() => null);
  const accountId = slackAccountId(body?.accountId);
  if (!accountId) return fail('Enter a numeric Meta ad account ID.');
  const db = getSupabaseAdmin({ fresh: true });
  if (request.method === 'DELETE') {
    const { error } = await removeSlackAccount(db, accountId);
    return error ? fail('Could not remove the account.', 503) : NextResponse.json({ success: true });
  }
  const create = request.method === 'POST';
  if (!create && typeof body.enabled !== 'boolean') return fail('Choose pause or resume.');
  const saved = await listSlackAccounts(db);
  const current = saved.find(a => a.accountId === accountId);
  if (create && current) return fail('This account is already listed.', 409);
  if (!create && !current) return fail('Account was removed. Refresh and try again.', 404);
  const account = { accountId, accountName: current?.accountName ?? accountId, enabled: create || body.enabled };
  if (account.enabled) {
    const linked = await loadBalanceAccounts(db);
    if (reservedBalanceAccount(accountId, linked)) return fail('This account is already managed by a funnel.', 409);
    const verified = await readSlackBalance(account, linked);
    if (verified.state !== 'available') return fail(verified.detail, 422);
    account.accountName = verified.accountName;
  }
  const { error } = await saveSlackAccount(db, account, create);
  if (error?.code === '23505') return fail('This account is already listed.', 409);
  if (error) return fail('Could not save the account. Refresh and try again.', 503);
  return NextResponse.json({ success: true }, { status: create ? 201 : 200 });
}

export const POST = withAdminAccess(mutate, 'administrator');
export const PATCH = withAdminAccess(mutate, 'administrator');
export const DELETE = withAdminAccess(mutate, 'administrator');
