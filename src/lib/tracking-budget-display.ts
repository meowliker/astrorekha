import type { MetaBudget } from './tracking-meta-budget';
import type { TrackingSummary } from './tracking-dashboard';

/** Only replace the verified budget fields; sales, attribution and insight metrics are untouched. */
export function applyVerifiedTrackingBudget(summary: TrackingSummary, budget: MetaBudget): TrackingSummary {
  if (budget.level !== 'campaign') return summary;
  return { ...summary, campaigns: summary.campaigns.map(row =>
    row.network !== 'google' && row.accountId === budget.accountId && row.campaignId === budget.id
      ? { ...row, dailyBudget: budget.type === 'daily' ? budget.amountMinor / 10 ** budget.fractionDigits : null,
        lifetimeBudget: budget.type === 'lifetime' ? budget.amountMinor / 10 ** budget.fractionDigits : null }
      : row) };
}
