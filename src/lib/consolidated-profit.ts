import type { TopUpBreakdownEntry } from "./profit-fees";
/** Monetary values in this view are major units; payment rows remain untouched. */
export type Country = 'india' | 'us';
export type ProfitSource = 'all' | 'meta' | 'google';
export const profitSourceLabels: Record<ProfitSource, string> = { all: 'All', meta: 'Meta', google: 'Google' };
export const countryFunnels = {
  india: [{id:'astrorekha',label:'AstroRekha'}, {id:'soulmate',label:'Soulmate'}],
  us: [{id:'us-main',label:'US AstroRekha'}, {id:'us-soulmate',label:'US Soulmate'}],
} as const;
export const countryMode = (country: Country) => country === 'india' ? 'calendar_ist' as const : 'business_1130_ist' as const;
export const countryTimezone = (country: Country) => country === 'india' ? 'Asia/Kolkata' : 'America/New_York';
export const countryDate = (date: Date, country: Country) => new Intl.DateTimeFormat('en-CA', {timeZone:countryTimezone(country),year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const countryWindow = (country: Country) => country === 'india' ? '12:00 AM–11:59 PM IST' : '12:00 AM–11:59 PM New York time';
/** Display actual New York midnight boundaries, including 23/25-hour DST days. */
export function reportingWindowLabel(country: Country, start: string, end = start): string {
  if (country === 'india') return countryWindow(country);
  const first = Date.parse(`${start}T00:00:00Z`), last = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return countryWindow(country);
  const ny = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const midnight = (day: number) => {
    let instant = day;
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(ny.formatToParts(instant).map(p => [p.type, p.value]));
      const wallTime = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
      instant += day - wallTime;
    }
    return instant;
  };
  const ist = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
  const windows = new Set<string>();
  for (let day = first; day <= last; day += 86400000) {
    windows.add(`${ist.format(midnight(day))}–${ist.format(midnight(day + 86400000) - 60000)} next day IST`);
  }
  return `${countryWindow(country)} · ${[...windows].join(' / ')}${windows.size > 1 ? ' (varies by date with daylight saving)' : ''}`;
}
export const metrics = ['received', 'refund', 'revenue', 'adsUsd', 'adsInr', 'gst', 'topUpCharge', 'platformFee', 'balance', 'profit', 'margin', 'roas', 'bundles', 'orders'] as const;
export type Metric = typeof metrics[number];
export type Values = Record<Metric, number | null>;
export type AccountSpend = { id: string; name: string; adsUsd: number | null; adsInr: number | null };
export type Contribution = { topUpGstCredit?: number | null; accounts?: AccountSpend[]; key: string; label: string; values: Values; note?: string; platformFeeGst?: number | null; platformFeeNote?: string; estimatedFeePayments?: number; fetchedAt?: string; retainedAt?: string; approximate?: boolean; scopeKey?: string; retainAllowed?: boolean; salesTax?: number | null; adTax?: number | null };
export type Balance = { sources?: string[]; id: string; name: string; value: number | null; capturedAt: string; note?: string };
export type ConsolidatedRow = { topUps?: TopUpBreakdownEntry[]; topUpNote?: string; topUpSourceKey?: string; date: string; values: Values; contributions: Contribution[]; balances: Balance[] };
export type ConsolidatedReport = { country: Country; currency: 'INR' | 'USD'; dayMode: ReturnType<typeof countryMode> | 'calendar_new_york'; window: string; rows: ConsolidatedRow[]; total: ConsolidatedRow; fetchedAt: string; exchangeRate: number; unassignedOrders: number; unassignedOrdersByFunnel?: Record<string,number>; complete: boolean };
export const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export function sumKnown(values: (number | null)[]): number | null {
  return values.some(value => value === null || !Number.isFinite(value)) ? null : roundMoney((values as number[]).reduce((a, b) => a + b, 0));
}
/** Available balances are useful even when another account has no snapshot. */
export function availableBalance(accounts: Balance[]): number | null {
  const known = accounts.filter(a => a.value !== null && Number.isFinite(a.value));
  return known.length ? sumKnown(known.map(a => a.value)) : null;
}
export function totalAccountSpend(parts: Contribution[]): AccountSpend[] {
  const ids = [...new Set(parts.flatMap(p => (p.accounts || []).map(a => a.id)))];
  return ids.map(id => {
    const accounts = parts.flatMap(p => (p.accounts || []).filter(a => a.id === id));
    return {...accounts[0], adsUsd:sumKnown(accounts.map(a => a.adsUsd)), adsInr:sumKnown(accounts.map(a => a.adsInr))};
  });
}
export function financialValues(input: Partial<Values>, currency: 'INR' | 'USD'): Values {
  const values = Object.fromEntries(metrics.map(key => [key, input[key] ?? (["topUpCharge","platformFee"].includes(key) && input[key] === undefined ? 0 : null)])) as Values;
  if (currency === 'USD') { values.gst = 0; values.topUpCharge = 0; values.platformFee = 0; }
  values.revenue = values.received === null || values.refund === null ? null : roundMoney(values.received - values.refund);
  const spend = currency === 'USD' ? values.adsUsd : values.adsInr;
  values.profit = values.revenue === null || spend === null || values.gst === null || values.topUpCharge === null || values.platformFee === null ? null : roundMoney(values.revenue - spend - values.gst - values.topUpCharge - values.platformFee);
  values.margin = values.profit === null || !values.revenue ? null : values.profit / values.revenue * 100;
  values.roas = values.revenue === null || spend === null || spend <= 0 ? null : values.revenue / spend;
  return values;
}
export function combineRow(date: string, contributions: Contribution[], balances: Balance[], currency: 'INR' | 'USD'): ConsolidatedRow {
  if (new Set(contributions.map(part => part.key)).size !== contributions.length) throw new Error('Duplicate profit source.');
  // A balance is a stock, not a sale. Shared accounts count once, never once per funnel.
  const unique = new Map<string, Balance>();
  for (const balance of balances) {
    const previous = unique.get(balance.id);
    if (!previous || balance.capturedAt > previous.capturedAt) unique.set(balance.id, balance);
    else if (balance.capturedAt === previous.capturedAt && balance.value !== previous.value) unique.set(balance.id, { ...balance, value: null, note: 'Conflicting snapshots.' });
  }
  const values = financialValues(Object.fromEntries(metrics.map(key => [key, sumKnown(contributions.map(part => key === "platformFee" && part.values[key] === undefined ? 0 : part.values[key]))])), currency);
  values.balance = availableBalance([...unique.values()]);
  return { date, values, contributions, balances: [...unique.values()] };
}
export function totalRows(rows: ConsolidatedRow[], currency: 'INR' | 'USD'): ConsolidatedRow {
  const keys = [...new Set(rows.flatMap(row => row.contributions.map(part => part.key)))];
  const contributions = keys.map(key => {
    const parts = rows.flatMap(row => row.contributions.filter(part => part.key === key));
    return { ...parts[0], accounts:totalAccountSpend(parts), topUpGstCredit:sumKnown(parts.map(p=>p.topUpGstCredit === undefined ? 0 : p.topUpGstCredit)), salesTax:sumKnown(parts.map(p=>p.salesTax ?? null)), adTax:sumKnown(parts.map(p=>p.adTax ?? null)), platformFeeGst:sumKnown(parts.map(p=>p.platformFeeGst ?? (p.values.platformFee === 0 ? 0 : null))), platformFeeNote:[...new Set(parts.map(p=>p.platformFeeNote).filter(Boolean))].join(' ') || undefined, approximate: parts.some(p => p.approximate), retainedAt: parts.find(p => p.retainedAt)?.retainedAt,
      estimatedFeePayments: parts.reduce((total, part) => total + (part.estimatedFeePayments ?? 0), 0),
      values: financialValues(Object.fromEntries(metrics.map(metric => [metric, sumKnown(parts.map(part => metric === "platformFee" && part.values[metric] === undefined ? 0 : part.values[metric]))])), currency) };
  });
  // Show the final selected day's snapshot; daily balances must never be added together.
  return combineRow('Total', contributions, rows.at(-1)?.balances || [], currency);
}

/** Project the already reconciled snapshot; never reallocate sales or apply fees a second time. */
export function filterConsolidatedSource<T extends ConsolidatedReport>(report: T, source: ProfitSource, funnels?: readonly string[]): T {
  const available = [...new Set(report.rows.flatMap(row=>row.contributions.map(part=>part.key.split(':')[0])))];
  const selected = new Set(funnels ?? available);
  const allFunnels = available.every(funnel=>selected.has(funnel));
  if (source === 'all' && allFunnels) return report;
  const rows = report.rows.map(row => {
    const contributions = row.contributions.filter(part => selected.has(part.key.split(':')[0]) && (source === 'all' || part.key.endsWith(`:${source}`)));
    const keys = new Set(contributions.map(part => part.key));
    const balances = row.balances.filter(balance => balance.sources?.some(key => keys.has(key)));
    // The fee belongs to its existing reporting contribution, not every funnel sharing an ad account.
    const includeTopUps = source !== 'google' && (allFunnels || keys.has(row.topUpSourceKey ?? 'astrorekha:meta'));
    return { ...combineRow(row.date, contributions, balances, report.currency),
      topUpSourceKey: row.topUpSourceKey, topUps: includeTopUps ? row.topUps : [], topUpNote: includeTopUps ? row.topUpNote : undefined };
  });
  const total = { ...totalRows(rows, report.currency),
    topUps: rows.flatMap(row=>row.topUps || []), topUpNote: rows.some(row=>row.topUpNote) ? report.total.topUpNote : undefined };
  const unassignedOrders = source === 'meta' ? 0 : allFunnels ? report.unassignedOrders
    : [...selected].reduce((sum,funnel)=>sum+(report.unassignedOrdersByFunnel?.[funnel] ?? 0),0);
  return { ...report, rows, total, unassignedOrders,
    complete: rows.every(row => row.values.profit !== null) };
}

/** Retain only a previously verified cost, never replace new sales with an older row. */
export function retainConsolidatedSpend(fresh: ConsolidatedReport, previous: ConsolidatedReport | null): ConsolidatedReport {
  if (!previous || previous.country !== fresh.country || previous.dayMode !== fresh.dayMode || previous.exchangeRate !== fresh.exchangeRate) return fresh;
  const rows = fresh.rows.map(row => combineRow(row.date, row.contributions.map(part => {
    if (part.values.adsUsd !== null && part.values.adsInr !== null) return part;
    const old = previous.rows.find(r => r.date === row.date)?.contributions.find(p => p.key === part.key);
    if (!part.retainAllowed || !part.scopeKey || part.scopeKey !== old?.scopeKey || !old || old.values.adsUsd === null || old.values.adsInr === null || old.adTax == null) return part;
    const retainedAt = old.retainedAt || old.fetchedAt || previous.fetchedAt;
    return {...part, accounts:old.accounts, retainedAt, adTax:old.adTax, approximate:old.approximate,
      values:financialValues({...part.values, adsUsd:old.values.adsUsd, adsInr:old.values.adsInr,
        gst:part.values.refund===null || part.salesTax==null ? null : roundMoney(part.salesTax+old.adTax)}, fresh.currency)};
  }), row.balances, fresh.currency));
  return {...fresh,rows,total:totalRows(rows,fresh.currency),complete:rows.every(row=>row.values.profit!==null)};
}
