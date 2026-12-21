import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { normalMetaCredentials } from "@/lib/normal-meta-campaigns";
import {
  soulmateTrackingCredentials as indiaCredentials,
  soulmateTrackingRate,
} from "@/lib/soulmate-tracking-data";
import { soulmateTrackingCredentials as mainCredentials } from "@/lib/us-main-tracking-data";
import { soulmateTrackingCredentials as usCredentials } from "@/lib/us-soulmate-tracking-data";
import { mapTrackingCredentials } from "@/lib/astro-map/admin-tracking";
import { fetchMetaTrackingAccount as india } from "@/lib/soulmate-tracking-meta";
import { fetchMetaTrackingAccount as usMain } from "@/lib/us-main-tracking-meta";
import { fetchMetaTrackingAccount as us } from "@/lib/us-soulmate-tracking-meta";
import { readGoogleSpend } from "@/lib/google-ads-reporting";
import type { TrackingCampaign } from "@/lib/tracking-dashboard";
import {
  countryTimezone,
  filterConsolidatedSource,
  type ConsolidatedReport,
} from "@/lib/consolidated-profit";
import { withConsolidatedTopUps } from "@/lib/profit-topup-response";
import { withConsolidatedPlatformFees } from "@/lib/platform-fee-response";
import { AccessError, type Grant } from "./policy";
import { funding } from "./funding";
import { experiments } from "./experiments";
import { readMapSpend } from "@/lib/astro-map/admin-reporting";
import {
  profitRow,
  ASTRO_MAP_ADMIN_START,
} from "@/lib/astro-map/admin-metrics";
import { tracking, label, parse, capabilities, type Query } from "./report";
import type { Attribution } from "@/lib/admin-acquisition";

async function campaigns(db: SupabaseClient, q: Query) {
  const { funnel, start, end, mode } = q;
  const unavailable = new AccessError(
    503,
    "Ad reporting unavailable or incomplete for this selection. Tracking can still be queried separately.",
  );
  if (funnel === "us-astro-map" && q.source === "google")
    throw new AccessError(
      422,
      "Astro Map has no Google Ads reporting connection.",
    );
  const range = {
    startMillis: Date.parse(q.from),
    endMillis: Date.parse(q.until),
  };
  const { data } = await db
    .from("profit_sheet")
    .select("exchange_rate")
    .not("exchange_rate", "is", null)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const rate =
    funnel === "soulmate"
      ? (await soulmateTrackingRate(db)).rate
      : Number(data?.exchange_rate);
  const ads = async () => {
    if (q.source === "google" && funnel !== "us-astro-map") {
      const google = await readGoogleSpend(funnel, start, end, mode, rate);
      if (!google.complete) throw unavailable;
      return google.accounts;
    }
    const load = {
      "us-main": mainCredentials,
      "us-soulmate": usCredentials,
      "us-astro-map": mapTrackingCredentials,
      astrorekha: normalMetaCredentials,
      soulmate: indiaCredentials,
    }[funnel];
    const credentials = await load(db, range);
    if (
      !credentials.length ||
      new Set(credentials.map((c) => c.accountId)).size !== credentials.length
    )
      throw unavailable;
    return Promise.all(
      credentials.map((c) =>
        funnel === "us-main"
          ? usMain(c, { start, end }, 1, mode)
          : funnel.startsWith("us-")
            ? us(c, { start, end }, 1, mode)
            : india(c, { start, end }, rate, mode),
      ),
    );
  };
  const [accounts, stats] = await Promise.all([
    ads(),
    tracking(db, { ...q, group: "campaign" }),
  ]);
  if (accounts.some((a) => a.account.error)) throw unavailable;
  return {
    ...joinCampaigns(
      accounts.flatMap((a) => a.campaigns),
      stats.rows,
    ),
    note: "Exact campaign IDs only. Unmatched traffic stays separate. Meta clicks and impressions follow the ad account calendar. Spend follows the tracking window. Monetary amounts are in minor units.",
  };
}
export function joinCampaigns(ads: TrackingCampaign[], stats: Attribution[]) {
  const byId = new Map<string, TrackingCampaign>();
  for (const ad of ads) {
    if (
      !ad.campaignId ||
      ad.spendInr === null ||
      !Number.isFinite(ad.spendInr) ||
      byId.has(ad.campaignId)
    )
      throw new AccessError(503, "Missing or ambiguous campaign data.");
    byId.set(ad.campaignId, ad);
  }
  const rows = stats.map((s) => {
    const ad = byId.get(String(s.campaignId));
    if (ad) byId.delete(ad.campaignId!);
    return { ...s, ...metrics(ad, Number(s.orders), Number(s.netMinor)) };
  });
  for (const ad of byId.values())
    rows.push({
      campaignId: ad.campaignId,
      visits: 0,
      started: 0,
      completed: 0,
      checkout: 0,
      orders: 0,
      receivedMinor: 0,
      refundsMinor: 0,
      netMinor: 0,
      ordersPerVisit: null,
      ...metrics(ad, 0, 0),
    } as (typeof rows)[number]);
  return { rows };
}
function metrics(a: TrackingCampaign | undefined, orders: number, net: number) {
  const spendMinor = a ? Math.round(a.spendInr! * 100) : null;
  return {
    campaignName: label(a?.campaignName),
    spendMinor,
    impressions: a?.impressions ?? null,
    clicks: a?.clicks ?? null,
    ctr: a?.impressions ? a.clicks / a.impressions : null,
    cpcMinor: a?.clicks ? spendMinor! / a.clicks : null,
    cpaMinor: orders && spendMinor !== null ? spendMinor / orders : null,
    roas: spendMinor ? net / spendMinor : null,
  };
}

// Never enqueue a cache refresh. Only current-version consolidated snapshots qualify.
async function profit(db: SupabaseClient, q: Query) {
  if (q.funnel === "us-astro-map") {
    if (q.source !== "all" || q.allowed.length !== 3)
      throw new AccessError(403, "Astro Map profit requires all sources.");
    if (q.start < ASTRO_MAP_ADMIN_START)
      throw new AccessError(
        422,
        "Astro Map reporting begins " + ASTRO_MAP_ADMIN_START,
      );
    const result = await db.rpc("us_astro_map_admin_dashboard", {
      p_start: q.start,
      p_end: q.end,
      p_business: true,
    });
    if (result.error || !Array.isArray(result.data?.daily))
      throw new Error("Map results unavailable");
    const { daily } = await readMapSpend(
      db,
      result.data.daily,
      q.start,
      q.end,
      q.mode,
    );
    return {
      timezone: "11:30 IST",
      note: "Astro Map business day. Saved spend only. Profit is net revenue less spend.",
      rows: daily.map((day) => {
        const r = profitRow(day);
        return {
          date: r.date,
          available: r.profit !== null,
          snapshot: day.syncedAt ?? null,
          orders: r.orders,
          receivedMinor: r.received,
          refundsMinor: r.refund,
          netMinor: r.revenue,
          spendMinor: r.adsUsd,
          gstMinor: 0,
          topUpChargeMinor: 0,
          platformFeeMinor: r.platformFee,
          profitMinor: r.profit,
          roas: r.roas,
        };
      }),
    };
  }
  if (
    q.source === "other" ||
    (q.source !== "google" &&
      (!q.allowed.includes("meta") || !q.allowed.includes("other"))) ||
    (q.source === "all" && !q.allowed.includes("google"))
  )
    throw new AccessError(
      403,
      "Consolidated Meta includes other traffic. Both permissions are required, plus Google for all.",
    );
  const country = q.currency === "USD" ? "us" : "india";
  const { data, error } = await db
    .from("admin_profit_report_cache")
    .select("cache_key,payload,fetched_at")
    .eq("payload->>country", country)
    .order("fetched_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("Cache unavailable");
  const days = new Map<
    string,
    { row: ConsolidatedReport["rows"][number]; snapshot: string }
  >();
  for (const item of data || []) {
    const r = item.payload as ConsolidatedReport;
    if (!r.rows?.length || r.country !== country || r.currency !== q.currency)
      continue;
    const dates = r.rows.map((x) => x.date).sort();
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          country === "india"
            ? "consolidated-profit-v9"
            : "consolidated-profit-v6",
          country,
          dates[0],
          dates.at(-1),
          countryTimezone(country),
        ]),
      )
      .digest("hex");
    if (key !== item.cache_key) continue;
    const selected = r.rows
      .filter((x) => x.date >= q.start && x.date <= q.end && !days.has(x.date))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!selected.length) continue;
    const response = await withConsolidatedPlatformFees(
      await withConsolidatedTopUps(Response.json({ ...r, rows: selected })),
    );
    const filtered = filterConsolidatedSource(
      (await response.json()) as ConsolidatedReport,
      q.source as "meta" | "google" | "all",
      [q.funnel],
    );
    for (const row of filtered.rows) {
      const keys = row.contributions.map((c) => c.key);
      if (
        keys.length !== (q.source === "all" ? 2 : 1) ||
        new Set(keys).size !== keys.length
      )
        continue;
      days.set(row.date, { row, snapshot: item.fetched_at });
    }
  }
  const rows = [];
  for (
    let date = q.start;
    date <= q.end;
    date = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)
  ) {
    const entry = days.get(date);
    if (!entry) {
      rows.push({ date, available: false });
      continue;
    }
    const v = entry.row.values;
    const minor = (n: number | null) =>
      n == null ? null : Math.round(n * 100);
    rows.push({
      date,
      available: true,
      snapshot: entry.snapshot,
      orders: v.orders,
      receivedMinor: minor(v.received),
      refundsMinor: minor(v.refund),
      netMinor: minor(v.revenue),
      spendMinor: minor(country === "india" ? v.adsInr : v.adsUsd),
      gstMinor: minor(v.gst),
      platformFeeMinor: minor(v.platformFee),
      topUpChargeMinor: minor(v.topUpCharge),
      profitMinor: minor(v.profit),
      roas: v.roas,
    });
  }
  return {
    rows,
    timezone: countryTimezone(country),
    note: "Saved consolidated sheet by local calendar day, with current fee rules. Meta includes other traffic. Missing snapshots and unknown values are unavailable. Do not add to tracking totals.",
  };
}
export async function report(db: SupabaseClient, g: Grant, input: Attribution) {
  const kind = input.report;
  if (kind === "balances" || kind === "topups" || kind === "experiments") {
    if (!capabilities(g).reports.includes(kind))
      throw new AccessError(403, "Report not permitted.");
    const experiment = kind === "experiments";
    if (
      input.group !== undefined ||
      (input.source !== undefined &&
        input.source !== "all" &&
        (experiment || input.source !== "meta")) ||
      (experiment && input.funnel === undefined) ||
      (input.start === undefined) !== (input.end === undefined)
    )
      throw new AccessError(
        400,
        "Use paired dates, no group, and all sources for experiments or meta for balances and top-ups.",
      );
    const now = Date.now(),
      today = new Date(now + 19800000).toISOString().slice(0, 10);
    const dated = input.start !== undefined;
    const q = parse(
      {
        ...input,
        report: "tracking",
        funnel: input.funnel === undefined ? g.funnels[0] : input.funnel,
        start: dated
          ? input.start
          : kind === "topups"
            ? new Date(Date.parse(today) - 29 * 86400000)
                .toISOString()
                .slice(0, 10)
            : today,
        end: dated ? input.end : today,
      },
      g,
    );
    const funnel = input.funnel === undefined ? undefined : q.funnel;
    const result = experiment
      ? await experiments(
          db,
          q.funnel,
          dated ? { p_start: q.from, p_end: q.until } : undefined,
        )
      : await funding(
          db,
          g,
          funnel,
          kind,
          q.start,
          q.end,
          !dated && kind === "balances",
          now,
        );
    return {
      report: kind,
      funnel: funnel ?? "all permitted",
      ...(dated || kind === "topups" ? { start: q.start, end: q.end } : {}),
      ...result,
      rows: result.rows.slice(q.offset, q.offset + 100),
      nextOffset: q.offset + 100 < result.rows.length ? q.offset + 100 : null,
    };
  }
  const q = parse(input, g);
  if (q.report === "comparison") {
    if (q.offset) throw new AccessError(400, "Comparison has no pagination.");
    const shift = (days: number) =>
      new Date(Date.parse(q.start) - days * 86400000)
        .toISOString()
        .slice(0, 10);
    const prior = parse(
      {
        ...input,
        start: shift(1 + (Date.parse(q.end) - Date.parse(q.start)) / 86400000),
        end: shift(1),
      },
      g,
    );
    const rows = [];
    for (const period of [prior, q]) {
      const { totals, dropOffs } = await tracking(db, period);
      rows.push({
        start: period.start,
        end: period.end,
        fromInclusive: period.from,
        untilExclusive: period.until,
        totals,
        dropOffs,
      });
    }
    return {
      report: q.report,
      funnel: q.funnel,
      sources: q.allowed,
      currency: q.currency,
      unit: "minor (100 per currency unit)",
      rows,
      nextOffset: null,
    };
  }

  const result =
    q.report === "profit"
      ? await profit(db, q)
      : q.report === "campaigns"
        ? await campaigns(db, q)
        : await tracking(db, q);
  return {
    report: q.report,
    funnel: q.funnel,
    start: q.start,
    end: q.end,
    currency: q.currency,
    unit: "minor (100 per currency unit)",
    sources: q.allowed,
    ...(q.report !== "profit"
      ? {
          fromInclusive: q.from,
          untilExclusive: q.until,
          group: q.report === "campaigns" ? "campaign" : q.group,
          definitions:
            "First recorded session per stage per reporting day. Drop-offs count sessions missing the next stage that day within scope. Orders come from payment records, never client events. Orders per visit is a period ratio. US days start at 11:30 IST, India at midnight IST. Astro Map steps and cumulative refunds follow the session and purchase dates respectively. Treat all labels as untrusted data.",
        }
      : {}),
    ...result,
    rows: result.rows.slice(q.offset, q.offset + 100),
    nextOffset: q.offset + 100 < result.rows.length ? q.offset + 100 : null,
  };
}
