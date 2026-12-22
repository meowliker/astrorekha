import type { SupabaseClient } from "@supabase/supabase-js";
import { EXCLUDED_BALANCE_ACCOUNTS } from "@/lib/account-balances";
import {
  BALANCE_FUNNELS,
  type BalanceReading,
  type BalanceHistory,
} from "@/lib/account-balances-types";
import {
  normalizeMetaAdAccountsSettings,
  getMetaAccountWindowForRequest,
} from "@/lib/meta-ad-accounts";
import {
  balanceAdditionsForWindow,
  SHIPROCKET_TOPUP_ACCOUNTS,
} from "@/lib/profit-topups";
import { reconstructAgencyTopUp } from "@/lib/profit-fees";
import { AccessError, funnels, type Grant, type Funnel } from "./policy";
import { label } from "./report";

type Account = {
  accountId: string;
  accountName: string | null;
  funnels: Funnel[];
};
type Window = { funnel: Funnel; startMillis: number; endMillis: number };
const settings = {
  astrorekha: "settings",
  soulmate: "soulmate_admin_settings",
  "us-main": "us_main_admin_settings",
  "us-soulmate": "us_soulmate_admin_settings",
  "us-astro-map": "us_astro_map_admin_settings",
};
const owners: Record<(typeof BALANCE_FUNNELS)[number], Funnel> = {
  AstroRekha: "astrorekha",
  Soulmate: "soulmate",
  "US AstroRekha": "us-main",
  "US Soulmate": "us-soulmate",
};
const currency = (c: unknown) => (c === "INR" || c === "USD" ? c : null);
const timestamp = (at: unknown) =>
  typeof at === "string" && Number.isFinite(Date.parse(at))
    ? new Date(at).toISOString()
    : null;

// A whole-account figure cannot be attributed to just one campaign or funnel.
async function permittedAccounts(
  db: SupabaseClient,
  g: Grant,
  funnel: Funnel | undefined,
  start: string,
  end: string,
  now?: number,
) {
  const configured = await Promise.all(
    funnels.map(async (f) => {
      const r =
        f === "astrorekha"
          ? await db
              .from(settings[f])
              .select("value")
              .eq("key", "meta_ad_accounts")
              .maybeSingle()
          : await db
              .from(settings[f])
              .select("accounts")
              .eq("id", true)
              .maybeSingle();
      if (r.error || !r.data) throw new Error("Account scope unavailable");
      const raw = "value" in r.data ? r.data.value : r.data;
      if (!Array.isArray(raw) && !Array.isArray(raw?.accounts))
        throw new Error("Missing account configuration");
      return { f, accounts: normalizeMetaAdAccountsSettings(raw).accounts };
    }),
  );
  const all = new Map<string, Account & { windows: Window[] }>();
  for (const { f, accounts } of configured)
    for (const a of accounts) {
      if (
        EXCLUDED_BALANCE_ACCOUNTS.has(a.accountId) ||
        !/^\d+$/.test(a.accountId)
      )
        continue;
      const item: Account & { windows: Window[] } = all.get(a.accountId) ?? {
        accountId: a.accountId,
        accountName: label(a.label?.replace(/<>/g, "·")),
        funnels: [],
        windows: [],
      };
      if (!item.funnels.includes(f)) item.funnels.push(f);
      const w = getMetaAccountWindowForRequest(a, start, end, "calendar_ist");
      if (
        w &&
        (now === undefined ||
          (a.active !== false && w.startMillis <= now && now < w.endMillis))
      )
        item.windows.push({
          funnel: f,
          startMillis: w.startMillis,
          endMillis: w.endMillis,
        });
      all.set(a.accountId, item);
    }
  const permitted = new Map<string, Account & { windows: Window[] }>();
  for (const [id, a] of all) {
    const agency = SHIPROCKET_TOPUP_ACCOUNTS[id];
    if (agency && !a.funnels.includes(agency)) continue;
    if (!a.funnels.every((f) => g.funnels.includes(f))) continue;
    if (a.windows.some((w) => !funnel || funnel === w.funnel))
      permitted.set(id, a);
  }
  return permitted;
}
function visible(a: Account) {
  return {
    accountId: a.accountId,
    accountName: a.accountName,
    funnels: a.funnels,
    balanceSyncSupported: a.funnels.some((f) => f !== "us-astro-map"),
  };
}
function reading(a: Account, r: BalanceReading | null, g: Grant) {
  if (
    r &&
    (r.accountId !== a.accountId ||
      !Array.isArray(r.funnels) ||
      !r.funnels.length ||
      !r.funnels.every(
        (f) => Object.hasOwn(owners, f) && g.funnels.includes(owners[f]),
      ))
  )
    throw new AccessError(403, "Snapshot outside account permissions.");
  const at = timestamp(r?.at),
    unit = currency(r?.currency);
  const amount = r?.remaining;
  const remainingMinor =
    r?.status === "ok" &&
    at &&
    unit &&
    typeof amount === "number" &&
    amount >= 0 &&
    Number.isSafeInteger(Math.round(amount * 100))
      ? Math.round(amount * 100)
      : null;
  return {
    ...visible(a),
    at,
    currency: unit,
    remainingMinor,
    available: remainingMinor !== null,
  };
}
function totals(
  rows: { currency: string | null; remainingMinor: number | null }[],
) {
  const sums: Record<string, number> = {};
  for (const r of rows)
    if (r.currency && r.remainingMinor !== null)
      sums[r.currency] = (sums[r.currency] ?? 0) + r.remainingMinor;
  return sums;
}
export async function funding(
  db: SupabaseClient,
  g: Grant,
  funnel: Funnel | undefined,
  kind: "balances" | "topups",
  start: string,
  end: string,
  latest: boolean,
  now: number,
) {
  const accounts = await permittedAccounts(
    db,
    g,
    funnel,
    start,
    end,
    latest ? now : undefined,
  );
  const ids = [...accounts.keys()];
  const base = {
    source: "meta",
    timezone: "Asia/Kolkata",
    accounts: Array.from(accounts.values(), visible),
    unit: "minor (100 per currency unit)",
    scope:
      "Saved Meta ad accounts only. Request source google separately for permitted Google Ads accounts. Shared accounts are counted once. Do not sum across funnels or pages. Missing data is unavailable.",
  };
  if (latest) {
    const result = ids.length
      ? await db
          .from("admin_balance_current")
          .select("account_id,last_verified,last_attempt")
          .in("account_id", ids)
      : { data: [], error: null };
    if (result.error || !result.data) throw new Error("Balances unavailable");
    const current = new Map(result.data.map((r) => [r.account_id, r]));
    const rows = Array.from(accounts.values(), (a) => {
      const c = current.get(a.accountId);
      if (c?.last_attempt) reading(a, c.last_attempt, g);
      return {
        ...reading(a, c?.last_verified ?? null, g),
        lastAttemptAt: timestamp(c?.last_attempt?.at),
        lastAttemptFailed: c?.last_attempt?.status === "error",
      };
    });
    return {
      ...base,
      rows,
      remainingMinorByCurrency: totals(rows),
      unavailableAccounts: rows.filter((r) => !r.available).length,
      note: "Latest verified remaining balances only. Check individual timestamps and failed attempts. Totals cover available accounts only.",
    };
  }
  const from = Date.parse(start + "T00:00:00+05:30"),
    until = Date.parse(end + "T00:00:00+05:30") + 86400000;
  const additions = kind === "topups";
  const time = additions ? "occurred_at" : "captured_at";
  const events: BalanceHistory[] = [];
  const snapshots: ReturnType<typeof reading>[] = [];
  for (let offset = 0; ids.length; offset += 500) {
    if (offset > 20000) throw new AccessError(422, "Choose fewer days.");
    const page = await db
      .from(additions ? "admin_balance_history" : "admin_balance_snapshots")
      .select("account_id,payload," + time)
      .in("account_id", ids)
      .gte(time, new Date(from).toISOString())
      .lt(time, new Date(until).toISOString())
      .order(time)
      .order("account_id")
      .order(additions ? "id" : "run_id")
      .range(offset, offset + 499);
    if (page.error || !page.data)
      throw new Error("Funding history unavailable");
    for (const row of page.data as unknown as {
      account_id: string;
      payload: BalanceReading | BalanceHistory;
      occurred_at?: string;
      captured_at?: string;
    }[]) {
      const a = accounts.get(row.account_id),
        r = row.payload;
      if (
        !a ||
        !r ||
        r.accountId !== a.accountId ||
        !timestamp(r.at) ||
        timestamp(row[time]) !== timestamp(r.at)
      )
        throw new Error("Invalid funding record");
      const at = Date.parse(r.at);
      if (
        !a.windows.some(
          (w) =>
            (!funnel || funnel === w.funnel) &&
            w.startMillis <= at &&
            at < w.endMillis,
        )
      )
        continue;
      if (additions) events.push(r as BalanceHistory);
      else snapshots.push(reading(a, r as BalanceReading, g));
    }
    if (page.data.length < 500) break;
  }
  if (!additions)
    return {
      ...base,
      rows: snapshots,
      note: "Individual saved readings within these IST dates. Never sum snapshots over time.",
    };
  const coverage = await Promise.all(
    [true, false].map((ascending) =>
      db
        .from("admin_balance_runs")
        .select("started_at")
        .not("completed_at", "is", null)
        .is("history_note", null)
        .order("started_at", { ascending })
        .limit(1)
        .maybeSingle(),
    ),
  );
  const first = Date.parse(coverage[0].data?.started_at) - 90 * 86400000,
    last = Date.parse(coverage[1].data?.started_at);
  const rows = balanceAdditionsForWindow(events, ids, from, until).map(
    ([, e]) => {
      const creditedMinor = Math.round(e.amount * 100);
      if (!Number.isSafeInteger(creditedMinor) || creditedMinor <= 0)
        throw new Error("Invalid amount");
      const owner = SHIPROCKET_TOPUP_ACCOUNTS[e.accountId];
      return {
        ...visible(accounts.get(e.accountId)!),
        at: timestamp(e.at),
        currency: e.currency,
        creditedMinor,
        estimatedShiprocket: owner
          ? { owner, ...reconstructAgencyTopUp(creditedMinor) }
          : null,
      };
    },
  );
  const creditedMinorByCurrency: Record<string, number> = {};
  for (const r of rows)
    creditedMinorByCurrency[r.currency] =
      (creditedMinorByCurrency[r.currency] ?? 0) + r.creditedMinor;
  return {
    ...base,
    rows,
    creditedMinorByCurrency,
    observedAdditions: rows.length,
    syncWindowCoversRange:
      ids.length > 0 &&
      Array.from(accounts.values()).every(
        (a) => visible(a).balanceSyncSupported,
      ) &&
      !coverage.some((x) => x.error) &&
      first <= from &&
      last >= until,
    lastSuccessfulSyncAt: Number.isFinite(last)
      ? new Date(last).toISOString()
      : null,
    note: "Positive spend-limit changes, excluding initial setup. Observed events only. An empty result may mean missing history. Shiprocket gross includes credited amount, agency fee and GST. Never add it to credited funds or deduct fees again.",
  };
}
