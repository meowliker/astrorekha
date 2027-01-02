import type { ProfitSheetRow } from "@/components/admin/revenue/ProfitSheetTab";
import type { SoulmateProfitRow } from "./soulmate-profit";
import { sumKnown } from "./consolidated-profit";
import { platformFeeExplanation } from "./consolidated-profit-details";
import type { Balance, ConsolidatedRow, AccountSpend } from "./consolidated-profit";
import type { TopUpBreakdownEntry } from "./profit-fees";
import {
  indiaProfitDay,
  indiaProfitPaise,
  indiaProfitTotal,
  paise,
  type IndiaProfit,
} from "./india-normal-profit";

type Source = "meta" | "google";
type Part = {
  key: string;
  label: string;
  values: IndiaProfit;
  accounts?: AccountSpend[];
  note?: string;
  retainedAt?: string;
};
export type IndiaSheetRow = {
  date: string;
  day?: string;
  values: IndiaProfit;
  retainedAt?: string;
  stale?: boolean;
  topUps?: TopUpBreakdownEntry[];
  topUpNote?: string;
  platformFeeNote?: string;
  estimatedFeePayments?: number;
  knownMinor?: number;
  reportingTimeNote?: string;
  balance?: number | null;
  balanceCurrency?: "INR" | "USD";
  accountBalance?: ProfitSheetRow["accountBalance"];
  metaRow?: ProfitSheetRow;
  parts?: Part[];
  balances?: Balance[];
  accounts?: AccountSpend[];
};

export function normalIndiaRow(row: ProfitSheetRow, source: Source): IndiaSheetRow {
  const meta = source === "meta";
  return {
    date: row.date,
    day: row.day,
    values: indiaProfitDay(row, source),
    retainedAt: row.retainedAt,
    knownMinor: paise(row.knownPlatformFee) ?? undefined,
    reportingTimeNote: row.reportingTimeNote,
    platformFeeNote: row.platformFeeNote,
    estimatedFeePayments: row.estimatedFeePayments,
    ...(meta
      ? {
          metaRow: row,
          topUps: row.topUps,
          topUpNote: row.topUpNote,
          accountBalance: row.accountBalance,
          balance: row.accountBalance?.totalUSD,
        }
      : {
          accounts: row.gstBreakdown?.indianAdAccounts?.map((a) => ({
            id: a.accountId,
            name: a.accountName,
            adsInr: a.spendInr,
            adsUsd: null,
          })),
        }),
  };
}

// Soulmate stores money in paise, with a negative ad GST expense for a credit.
// These rows have no Shiprocket-owned recharges. Never use their old net GST or profit.
function credit(expense: number | null | undefined) {
  return expense == null || !Number.isFinite(expense) || expense > 0 ? null : Math.abs(expense);
}
export function soulmateIndiaRow(row: SoulmateProfitRow, source: Source, complete = true): IndiaSheetRow {
  const meta = source === "meta";
  const values = indiaProfitPaise({
    bundles: row.bundles ?? null,
    orders: row.orders,
    revenue: row.received,
    refund: row.refund,
    adCost: row.stale ? null : row.adsInr,
    platformFee: row.platformFee ?? null,
    platformFeeGst: row.platformFeeGst,
    directAdGst: credit(row.adGst),
    agencyFee: 0,
    rechargeTotal: 0,
    incomplete: !complete || row.revenue == null,
  });
  return {
    date: row.date,
    values,
    stale: row.stale,
    retainedAt: row.retainedAt,
    knownMinor: row.knownPlatformFee,
    platformFeeNote: row.platformFeeNote,
    estimatedFeePayments: row.estimatedFeePayments,
    balance: meta && row.balance != null ? row.balance / 100 : null,
    accounts: meta
      ? row.accounts?.map((a) => ({
          id: a.accountId,
          name: a.label,
          adsInr: a.adsInr / 100,
          adsUsd: a.adsUsd / 100,
        }))
      : undefined,
  };
}

// Input is the filtered, reconciled daily snapshot. Never add its overall
// revenue, fee or credit to the component amounts again.
export function consolidatedIndiaRow(row: ConsolidatedRow): IndiaSheetRow {
  const owner = "astrorekha:meta";
  const seen = new Set<string>();
  const parts = row.contributions.map((part) => {
    if (seen.has(part.key)) throw new Error("Duplicate profit source.");
    seen.add(part.key);
    const funding = part.key === owner;
    const saved = part.values;
    const fee = funding ? paise(saved.topUpCharge) : 0;
    const values = indiaProfitPaise({
      orders: saved.orders,
      bundles: saved.bundles,
      revenue: paise(saved.received),
      refund: paise(saved.refund),
      platformFee: paise(saved.platformFee),
      platformFeeGst: paise(part.platformFeeGst),
      adCost: paise(saved.adsInr),
      directAdGst: paise(credit(part.adTax)),
      agencyFee: fee,
      rechargeTotal:
        !funding || (part.topUpGstCredit === undefined && fee === 0) ? 0 : paise(part.topUpGstCredit),
      topUps: funding ? row.topUps : undefined,
    });
    return {
      key: part.key,
      label: part.label,
      accounts: part.accounts,
      retainedAt: part.retainedAt,
      note: platformFeeExplanation(part),
      values,
    };
  });
  return {
    date: row.date,
    parts,
    estimatedFeePayments: row.contributions.reduce((count, part) => count + (part.estimatedFeePayments ?? 0), 0),
    values: indiaProfitTotal(parts.map((p) => p.values)),
    topUps: seen.has(owner) ? row.topUps : [],
    topUpNote: seen.has(owner) ? row.topUpNote : undefined,
    balance: row.values.balance,
    balanceCurrency: "INR",
    balances: row.balances,
  };
}

function sumAccounts(parts: Part[]) {
  const accounts = new Map<string, AccountSpend[]>();
  for (const part of parts)
    for (const account of part.accounts ?? []) {
      const rows = accounts.get(account.id) ?? [];
      rows.push(account);
      accounts.set(account.id, rows);
    }
  return Array.from(accounts.values(), (items) => ({
    ...items[0],
    adsInr: sumKnown(items.map((a) => a.adsInr)),
    adsUsd: sumKnown(items.map((a) => a.adsUsd)),
  }));
}

export function consolidatedIndiaSummary(days: IndiaSheetRow[]): Partial<IndiaSheetRow> {
  const last = days.reduce<IndiaSheetRow | undefined>((a, b) => (!a || a.date < b.date ? b : a), undefined);
  const groups = new Map<string, Part[]>();
  for (const row of days)
    for (const part of row.parts ?? []) {
      const group = groups.get(part.key) ?? [];
      group.push(part);
      groups.set(part.key, group);
    }
  return {
    parts: Array.from(groups.values(), (group) => ({
      key: group[0].key,
      label: group[0].label,
      values: indiaProfitTotal(group.map((p) => p.values)),
      note:
        [
          ...new Set(
            group.filter((p) => p.values.orders !== 0 || p.values.platformFee !== 0).map((p) => p.note),
          ),
        ].join(" ") || group[0].note,
      accounts: sumAccounts(group),
      retainedAt: group.find((p) => p.retainedAt)?.retainedAt,
    })),
    balance: last?.balance,
    balanceCurrency: "INR",
    balances: last?.balances,
    topUps: days.flatMap((d) => d.topUps ?? []),
  };
}
