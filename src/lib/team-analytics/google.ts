import { scopes, permittedGoogleAccounts } from "./google-scope";
import {
  GOOGLE_ADS_CUSTOMERS,
  googleBillingEvidence,
  googleConversionEvidence,
  googleDestination,
  type GoogleBudget,
  type GoogleLimitChange,
} from "@/lib/google-ads-reporting";
import { AccessError, type Funnel, type Grant } from "./policy";
import { label, type Query } from "./report";

type Evidence = Awaited<ReturnType<typeof googleConversionEvidence>>;
const validDate = (s: string) =>
  /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
function finite(n: number) {
  if (!Number.isFinite(n)) throw Error("Missing Google metric");
  return n;
}
export function conversionRows(
  { raw, conversions }: Evidence,
  funnel: Funnel,
  start: string,
  end: string,
) {
  const {
    id: accountId,
    currencyCode: currency,
    timeZone: timezone,
  } = raw.customer;
  // A campaign can move between destinations. Don't use its current name or the
  // account's region to assign conversions from a different funnel.
  const destinations = new Map<string, Set<Funnel | null>>();
  function remember(id: string, url: string) {
    const set = destinations.get(id) ?? new Set();
    set.add(googleDestination(url));
    destinations.set(id, set);
  }
  for (const r of raw.landing)
    if (r.segments!.date! >= start && r.segments!.date! <= end)
      remember(r.campaign!.id, r.landingPageView!.unexpandedFinalUrl);
  for (const r of raw.destinations)
    for (const url of r.adGroupAd!.ad.finalUrls || [])
      remember(r.campaign!.id, url);
  const seen = new Set<string>();
  let incomplete = false;
  const rows = conversions.flatMap(({ campaign, segments: s, metrics: m }) => {
    const owners = destinations.get(campaign.id);
    if (owners?.size !== 1 || owners.has(null)) {
      if (!owners || owners.has(null) || owners.has(funnel)) incomplete = true;
      return [];
    }
    if (!owners.has(funnel)) return [];
    const actionId = s.conversionAction.split("/").at(-1);
    const key = JSON.stringify([campaign.id, s.date, s.conversionAction]);
    if (
      !actionId ||
      !/^\d+$/.test(actionId) ||
      !/^\d+$/.test(campaign.id) ||
      !validDate(s.date) ||
      s.date < start ||
      s.date > end ||
      seen.has(key)
    )
      throw Error("Invalid Google conversion evidence");
    seen.add(key);
    return [
      {
        accountId,
        currency,
        timezone,
        date: s.date,
        campaignId: campaign.id,
        campaignName: label(campaign.name),
        actionId,
        actionName: label(s.conversionActionName),
        category: label(s.conversionActionCategory),
        conversions: finite(m.conversions),
        conversionValue: finite(m.conversionsValue),
        allConversions: finite(m.allConversions),
        allConversionsValue: finite(m.allConversionsValue),
        conversionsByConversionDate: finite(m.conversionsByConversionDate),
        conversionValueByConversionDate: finite(
          m.conversionsValueByConversionDate,
        ),
        allConversionsByConversionDate: finite(
          m.allConversionsByConversionDate,
        ),
        allConversionsValueByConversionDate: finite(
          m.allConversionsValueByConversionDate,
        ),
      },
    ];
  });
  return { rows, incomplete };
}
export async function nativeConversions(q: Query) {
  const groups = await Promise.all(
    GOOGLE_ADS_CUSTOMERS.map(async (id) =>
      conversionRows(
        await googleConversionEvidence(id, q.start, q.end),
        q.funnel,
        q.start,
        q.end,
      ),
    ),
  );
  const rows = groups
    .flatMap((g) => g.rows)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.accountId.localeCompare(b.accountId) ||
        a.campaignId.localeCompare(b.campaignId) ||
        a.actionId.localeCompare(b.actionId),
    );
  return {
    report: "conversions",
    source: "google",
    funnel: q.funnel,
    start: q.start,
    end: q.end,
    complete: groups.every((g) => !g.incomplete),
    fetchedAt: new Date().toISOString(),
    note: "Native Google Ads by account calendar day and conversion action. Values in major account currency units. Counts can be fractional. Use category PURCHASE for purchases. Defaults use interaction date. ByConversionDate and allConversions are alternative views, never additive with each other or app orders. Mixed or unknown destinations excluded. No rows means no matched actions.",
    rows: rows.slice(q.offset, q.offset + 100),
    nextOffset: q.offset + 100 < rows.length ? q.offset + 100 : null,
  };
}

// A budget is a spend ceiling, not the Billing Summary's tax-inclusive funds.
// Accept only reconciled, whole monthly statements from private server config.
type Statement = {
  month: string;
  through: string;
  observedAt: string;
  openingMinor: number;
  closingMinor: number;
  campaignsMinor: number;
  creditsMinor: number;
  taxMinor: number;
  paymentsMinor: number;
  payments: [string, number][];
};
export function statements(
  id: string,
  currency: string,
  raw = process.env.GOOGLE_ADS_BILLING_SNAPSHOTS,
) {
  if (!raw) return [];
  const ledger = JSON.parse(raw)[id];
  if (!ledger) return [];
  if (ledger.currency !== currency || !Array.isArray(ledger.months))
    throw Error("Invalid statement");
  const seen = new Set<string>();
  const money = (v: number) => Number.isSafeInteger(v) && v >= 0;
  return (ledger.months as Statement[])
    .map((s) => {
      if (
        !validDate(s.month + "-01") ||
        !validDate(s.through) ||
        s.through.slice(0, 7) !== s.month ||
        seen.has(s.month) ||
        !Number.isFinite(Date.parse(s.observedAt)) ||
        Date.parse(s.observedAt) > Date.now() + 60000 ||
        ![
          s.openingMinor,
          s.closingMinor,
          s.campaignsMinor,
          s.creditsMinor,
          s.taxMinor,
          s.paymentsMinor,
        ].every(money) ||
        !Array.isArray(s.payments) ||
        s.openingMinor +
          s.paymentsMinor -
          s.campaignsMinor +
          s.creditsMinor -
          s.taxMinor !==
          s.closingMinor
      )
        throw Error("Unreconciled statement");
      seen.add(s.month);
      const dates = new Set<string>();
      const payments = s.payments.map(([date, n]) => {
        if (
          !validDate(date) ||
          date.slice(0, 7) !== s.month ||
          date > s.through ||
          dates.has(date) ||
          !money(n) ||
          !n
        )
          throw Error("Invalid daily payment total");
        dates.add(date);
        return { date, amountMinor: n };
      });
      if (payments.reduce((t, p) => t + p.amountMinor, 0) !== s.paymentsMinor)
        throw Error("Unreconciled payments");
      return {
        month: s.month,
        through: s.through,
        observedAt: new Date(s.observedAt).toISOString(),
        openingMinor: s.openingMinor,
        closingMinor: s.closingMinor,
        campaignsMinor: s.campaignsMinor,
        creditsMinor: s.creditsMinor,
        taxMinor: s.taxMinor,
        paymentsMinor: s.paymentsMinor,
        payments,
        netCostMinor: s.campaignsMinor + s.taxMinor - s.creditsMinor,
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}
function micro(v?: string) {
  if (v === undefined) return null;
  if (!/^-?\d+$/.test(v) || !Number.isSafeInteger(Number(v)))
    throw Error("Invalid budget amount");
  return Number(v);
}
export function budgetSummary(b: GoogleBudget[], localNow: string) {
  const active = b.filter(
    (x) =>
      x.status === "APPROVED" &&
      x.approvedStartDateTime <= localNow &&
      (!x.approvedEndDateTime || x.approvedEndDateTime > localNow),
  );
  if (active.length !== 1) return null;
  const x = active[0],
    limit = micro(x.adjustedSpendingLimitMicros),
    served = micro(x.amountServedMicros);
  return {
    unlimited: x.approvedSpendingLimitType === "INFINITE",
    approvedLimitMicros: micro(x.approvedSpendingLimitMicros),
    adjustedLimitMicros: limit,
    amountServedMicros: served,
    adjustmentsMicros: micro(x.totalAdjustmentsMicros),
    remainingBudgetMinor:
      limit === null ||
      served === null ||
      x.approvedSpendingLimitType === "INFINITE"
        ? null
        : Math.max(0, Math.round((limit - served) / 10000)),
  };
}
// Approval dates can differ from payment posting dates. Net corrections within
// each account-local day. Never manufacture a payment by applying a tax rate.
export function budgetMovements(
  changes: GoogleLimitChange[],
  start: string,
  end: string,
) {
  const last = new Map<string, number>(),
    daily = new Map<string, number>(),
    seen = new Set<string>();
  const approved = changes
    .filter(
      (c) => c.status === "APPROVED" && c.approvalDateTime && c.accountBudget,
    )
    .sort(
      (a, b) =>
        a.approvalDateTime!.localeCompare(b.approvalDateTime!) ||
        a.id.localeCompare(b.id, "en", { numeric: true }),
    );
  for (const c of approved) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const value = micro(c.approvedSpendingLimitMicros),
      date = c.approvalDateTime!.slice(0, 10);
    if (value === null) {
      last.delete(c.accountBudget);
      continue;
    }
    const previous = last.get(c.accountBudget);
    last.set(c.accountBudget, value);
    if (
      previous === undefined ||
      !validDate(date) ||
      date < start ||
      date > end
    )
      continue;
    daily.set(date, (daily.get(date) ?? 0) + value - previous);
  }
  return [...daily]
    .filter(([, delta]) => delta !== 0)
    .map(([date, netLimitChangeMicros]) => ({ date, netLimitChangeMicros }));
}
export async function googleFinance(
  g: Grant,
  funnel: Funnel | undefined,
  kind: "balances" | "topups" | "billing",
  q: Query,
  latest: boolean,
) {
  const ids = permittedGoogleAccounts(g, funnel);
  if (!ids.length)
    throw new AccessError(
      403,
      "Google billing requires permission for every funnel sharing the account.",
    );
  const accounts = await Promise.all(
    ids.map(async (id) => {
      const { customer, budgets, setupStatuses, costs, fetchedAt, changes } =
        await googleBillingEvidence(id, q.start, q.end, kind);
      const { currencyCode: currency, timeZone: timezone } = customer;
      const local = new Intl.DateTimeFormat("sv-SE", {
        timeZone: timezone,
        dateStyle: "short",
        timeStyle: "medium",
      }).format(new Date(fetchedAt));
      const budget = budgetSummary(budgets, local);
      const ledger = statements(id, currency);
      const visible = ledger.filter(
        (s) => s.through >= q.start && s.month + "-01" <= q.end,
      );
      const ref = { accountId: id, currency, timezone };
      const latestStatement = ledger.at(-1);
      const balances = (
        latest
          ? latestStatement
            ? [latestStatement]
            : []
          : visible.filter((s) => s.through <= q.end)
      ).map((s) => ({
        ...ref,
        date: s.through,
        at: s.observedAt,
        remainingMinor: s.closingMinor,
        available: true,
      }));
      const payments = visible.flatMap((s) =>
        s.payments
          .filter((p) => p.date >= q.start && p.date <= q.end)
          .map((p) => ({ ...ref, ...p, at: s.observedAt })),
      );
      const coverage = visible.map((s) => ({
        from: s.month + "-01",
        through: s.through,
        observedAt: s.observedAt,
      }));
      const rows =
        kind === "billing"
          ? costs.map((c) => ({
              ...ref,
              date: c.date,
              campaignCostMicros: c.costMicros,
            }))
          : kind === "topups"
            ? payments
            : balances;
      return {
        meta: {
          ...ref,
          funnels: scopes[id],
          fetchedAt,
          budget,
          setupStatuses,
          ledgerThrough: latestStatement?.through ?? null,
          observedAt: latestStatement?.observedAt ?? null,
          ...(kind === "balances"
            ? { available: balances.length > 0 }
            : {
                coverage,
                budgetChanges: budgetMovements(changes, q.start, q.end),
                verifiedPaymentsInCoverageMinor: visible.length
                  ? payments.reduce((t, p) => t + p.amountMinor, 0)
                  : null,
              }),
          ...(kind === "billing"
            ? {
                monthlyStatements: visible
                  .filter(
                    (s) => s.month + "-01" >= q.start && s.through <= q.end,
                  )
                  .map(({ payments, ...s }) => ({
                    ...s,
                    paymentDays: payments.length,
                    provisional:
                      s.through.slice(0, 7) ===
                      new Intl.DateTimeFormat("sv-SE", { timeZone: timezone })
                        .format(new Date(s.observedAt))
                        .slice(0, 7),
                  })),
              }
            : {}),
        },
        rows,
      };
    }),
  );
  const rows = accounts.flatMap((a) => a.rows as Record<string, unknown>[]);
  return {
    report: kind,
    source: "google",
    funnel: funnel ?? "all permitted",
    ...(!latest ? { start: q.start, end: q.end } : {}),
    accounts: accounts.map((a) => a.meta),
    note: "Shared accounts counted once. Use account currency and local dates. Minor = 1/100, micros = 1/1,000,000. Live budget remaining is spending capacity, distinct from verified available funds. Campaign statistics may differ from billing. Live budgetChanges are daily net approved limit changes excluding setup, not payments. Do not add them to posted funds. Billing Summary snapshots and daily successful payment totals only through observedAt. Missing coverage is unknown. No outstanding balances. Only fully selected statement periods shown. Never add account figures across funnels or pages.",
    rows: rows.slice(q.offset, q.offset + 100),
    nextOffset: q.offset + 100 < rows.length ? q.offset + 100 : null,
  };
}
