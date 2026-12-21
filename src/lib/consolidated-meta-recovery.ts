import type { SupabaseClient } from '@supabase/supabase-js';
import { combineRow, financialValues, roundMoney, totalRows, type ConsolidatedReport, type Contribution } from './consolidated-profit';
import { readOtherWorkspaceAssignments } from './normal-meta-campaigns';
import { incompleteProfitSnapshot } from './profit-completion';
import { calculateProfitSheetGst, directIndianSpend } from './profit-sheet-gst';

type CalendarSpend = {
  date: string; synced_at: string; source: string; ads_cost_inr: number;
  indian_ad_spend_inr: number; indian_ad_accounts: {accountId: string; spendInr: number}[];
};

// The normal calendar ledger stores campaign-scoped Meta only, before Google, fees and top-ups.
// It has per-account evidence only for INR. Never infer the scope of a shared or foreign account.
export function recoverCalendarSpend(part: Contribution, saved: CalendarSpend, rate: number, shared: Set<string>, configuredAt: number): Contribution {
  if (part.key !== 'astrorekha:meta' || !part.accounts?.length || !Number.isFinite(rate) || rate <= 0 ||
      // Two valid snapshots can differ after Meta settles a day. Only replace
      // a known cost with a strictly newer observation of the same accounts.
      (part.values.adsInr !== null && !(Date.parse(saved.synced_at) > Date.parse(part.retainedAt || part.fetchedAt || ''))) ||
      !['payu_live_and_verified_backups','payu_live_and_verified_backups_superprofile_observed'].includes(saved.source) ||
      incompleteProfitSnapshot(saved, 'calendar_ist') || !(Date.parse(saved.synced_at) >= configuredAt) ||
      (part.retainedAt && Date.parse(part.retainedAt) >= Date.parse(saved.synced_at))) return part;

  const items = saved.indian_ad_accounts;
  const ids = new Set(part.accounts.map(a=>a.id));
  const amount = saved.ads_cost_inr;
  if (!Array.isArray(items) || items.length !== ids.size || ids.size !== part.accounts.length ||
      !Number.isFinite(amount) || amount <= 0 || saved.indian_ad_spend_inr !== amount ||
      items.some(a=>!a || !ids.has(a.accountId) || shared.has(a.accountId) || !Number.isFinite(a.spendInr) || a.spendInr < 0) ||
      new Set(items.map(a=>a.accountId)).size !== ids.size ||
      roundMoney(items.reduce((sum,a)=>sum+a.spendInr,0)) !== roundMoney(amount)) return part;

  const replacing = part.values.adsInr !== null && !part.retainedAt;
  if (replacing && roundMoney(amount) === part.values.adsInr &&
      part.accounts.every(a => a.adsInr === roundMoney(items.find(i=>i.accountId===a.id)!.spendInr))) return part;

  const accounts = part.accounts.map(a=>{
    const spend = items.find(i=>i.accountId===a.id)!.spendInr;
    return {...a, adsInr:roundMoney(spend), adsUsd:roundMoney(spend/rate)};
  });
  const adsInr = roundMoney(amount), adsUsd = roundMoney(amount/rate);
  const largest = accounts.reduce((a,b)=>a.adsInr>=b.adsInr?a:b);
  for (const key of ['adsInr','adsUsd'] as const) {
    const target = key === 'adsInr' ? adsInr : adsUsd;
    largest[key] = roundMoney(largest[key]+target-accounts.reduce((sum,a)=>sum+a[key],0));
  }
  const adTax = -calculateProfitSheetGst(0,0,directIndianSpend(items)).adGstCredit;
  const gst = part.values.refund === null || part.salesTax == null ? null : roundMoney(part.salesTax + adTax);
  return {...part, accounts, adTax,
    ...(replacing ? {fetchedAt:saved.synced_at} : {retainedAt:saved.synced_at}),
    values:financialValues({...part.values, adsInr, adsUsd, gst}, 'INR')};
}

export async function recoverConsolidatedMeta(db: SupabaseClient, report: ConsolidatedReport) {
  if (report.country !== 'india' || report.dayMode !== 'calendar_ist' || report.currency !== 'INR') return report;
  const dates = report.rows.filter(row=>row.contributions.some(p=>p.key==='astrorekha:meta' &&
    p.accounts?.length && (p.values.adsInr === null || p.retainedAt || p.fetchedAt))).map(row=>row.date);
  if (!dates.length) return report;
  try {
    const [history, settings, assignments] = await Promise.all([
      db.from('profit_sheet_calendar').select('date,synced_at,source,ads_cost_inr,indian_ad_spend_inr,indian_ad_accounts')
        .gte('date',dates[0]).lte('date',dates[dates.length-1]),
      db.from('settings').select('updated_at').eq('key','meta_ad_accounts').single(),
      readOtherWorkspaceAssignments(db),
    ]);
    if (history.error || settings.error || !settings.data?.updated_at) return report;
    const configuredAt = Date.parse(settings.data.updated_at);
    const shared = new Set(assignments.flat().map(a=>a.accountId));
    const days = new Map(history.data.map(row=>[row.date,row]));
    const rows = report.rows.map(row=>{
      const saved = days.get(row.date);
      if (!saved) return row;
      const parts = row.contributions.map(p=>recoverCalendarSpend(p,saved,report.exchangeRate,shared,configuredAt));
      if (parts.every((part,index)=>part===row.contributions[index])) return row;
      return {...row,...combineRow(row.date,parts,row.balances,report.currency)};
    });
    if (rows.every((row,index)=>row===report.rows[index])) return report;
    return {...report,rows,total:totalRows(rows,report.currency),complete:rows.every(row=>row.values.profit!==null)};
  } catch {
    console.warn('[consolidated-profit] Unable to verify saved India Meta spend');
    return report;
  }
}
