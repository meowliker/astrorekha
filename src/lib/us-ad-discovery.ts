import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SoulmateAdAccount } from './us-main-campaigns';
import { loadSoulmateProfitSettings as loadMain } from './us-main-profit-settings';
import { loadSoulmateProfitSettings as loadSoulmate } from './us-soulmate-profit-settings';
import { syncSoulmateProfitLedger as syncMain } from './us-main-profit-ledger';
import { syncSoulmateProfitLedger as syncSoulmate } from './us-soulmate-profit-ledger';
import { refreshUsAdCatalog } from './us-ad-catalog';
import { selectedIn, type UsAd, type UsFunnel } from './us-ad-destinations';
import { shiftProfitDate } from './us-main-profit';

const funnels: UsFunnel[] = ['us_main', 'us_soulmate'];
const sync = { us_main: syncMain, us_soulmate: syncSoulmate };
type Settings = Awaited<ReturnType<typeof loadMain>>;
export function planUsAdDiscovery(settings: Record<UsFunnel, Settings>, inventory: UsAd[], now = Date.now()) {
  const next = structuredClone(settings);
  const added: Record<UsFunnel, string[]> = { us_main: [], us_soulmate: [] };
  for (const ad of inventory) {
    if (!ad.destination) continue;
    // An existing manual/legacy assignment always wins, even after its creative changes.
    if (funnels.some(f => next[f].accounts.some(a => selectedIn(a, ad)))) continue;
    const account = next[ad.destination].accounts.find(a => a.accountId === ad.accountId);
    if (!account || !discoveryEnabled(account, now) || account.adIds === undefined ||
        account.excludedAdIds?.includes(ad.id) || account.adIds.length >= 500) continue;
    if (!account.campaignIds?.includes(ad.campaignId)) {
      if ((account.campaignIds?.length || 0) >= 100) continue;
      account.campaignIds = [...(account.campaignIds || []), ad.campaignId];
    }
    account.adIds = [...account.adIds, ad.id];
    added[ad.destination].push(ad.id);
  }
  return { next, added };
}
function discoveryEnabled(account: SoulmateAdAccount, now: number) {
  return account.active !== false && (!account.startDate || Date.parse(`${account.startDate}T${account.startTime || '11:30'}:00+05:30`) <= now);
}

/** Called only by the 30-minute cron, outside monitoring/alert collection. Never sends notifications. */
export async function runUsAdDiscovery(db: SupabaseClient) {
  const owner = randomUUID();
  const claim = await db.rpc('claim_us_ad_discovery', { p_owner: owner });
  if (claim.error) return { status: 'unavailable' };
  if (!claim.data) return { status: 'busy' };
  const result = { status: 'ok', scannedAccounts: 0, added: { us_main: 0, us_soulmate: 0 }, backfilledDays: 0, failures: 0 };
  const deadline = Date.now() + 230000;
  try {
    const initial = { us_main: await loadMain(db), us_soulmate: await loadSoulmate(db) };
    const accounts = new Map<string, SoulmateAdAccount>();
    for (const f of funnels) for (const account of initial[f].accounts) {
      if (discoveryEnabled(account, Date.now()) && account.accessToken) accounts.set(account.accountId, account);
    }
    for (const account of accounts.values()) {
      if (Date.now() > deadline - 60000) break;
      try {
        const inventory = await refreshUsAdCatalog(db, account.accountId, account.accessToken!, Math.min(deadline - 60000, Date.now() + 90000));
        result.scannedAccounts++;
        // Re-read after Meta calls. Concurrent manual saves fail revision validation instead of being overwritten.
        const current = { us_main: await loadMain(db), us_soulmate: await loadSoulmate(db) };
        const plan = planUsAdDiscovery(current, inventory);
        for (const f of funnels) if (plan.added[f].length) {
          const saved = await db.rpc(`save_${f}_profit_settings`, { p_revision: current[f].revision, p_accounts: plan.next[f].accounts, p_rate: 1 });
          if (saved.error) result.failures++;
          else result.added[f] += plan.added[f].length;
        }
      } catch { result.failures++; }
    }
    // Durable jobs survive API failures, function timeouts and subsequent configuration edits.
    for (const f of funnels) {
      for (let batch = 0; batch < 4 && Date.now() < deadline - 45000; batch++) {
        const job = await db.from('us_ad_backfill_jobs').select('*').eq('funnel', f).maybeSingle();
        if (job.error) { result.failures++; break; }
        if (!job.data) break;
        const { next_date: start, end_date: last, revision } = job.data;
        const end = [shiftProfitDate(start, 6), last].sort()[0];
        try {
          await sync[f](db, start, end);
          const guard = () => db.from('us_ad_backfill_jobs');
          const progress = end === last
            ? await guard().delete().eq('funnel', f).eq('revision', revision).eq('next_date', start)
            : await guard().update({ next_date: shiftProfitDate(end, 1), updated_at: new Date().toISOString() }).eq('funnel', f).eq('revision', revision).eq('next_date', start);
          if (progress.error) throw new Error('Unable to checkpoint backfill');
          result.backfilledDays += Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
        } catch { result.failures++; break; }
      }
    }
    if (result.failures) result.status = 'partial';
    return result;
  } catch { result.status = 'failed'; return result; }
  finally {
    await db.from('us_ad_discovery_state').update({ owner: null, lease_until: null, checked_at: new Date().toISOString(), result }).eq('id', true).eq('owner', owner);
  }
}
