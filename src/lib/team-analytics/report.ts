import { permittedGoogleAccounts } from "./google-scope";
import { mapPlanName } from "@/lib/astro-map/catalog";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAdSourceFinance } from "@/lib/admin-source-finance";
import {
  acquisitionTags,
  acquisitionTouch,
  acquisitionChannel,
  isAcquisitionTest,
  type Attribution,
} from "@/lib/admin-acquisition";
import { mapChannel } from "@/lib/astro-map/admin-tracking";
import {
  trackingDayStartUtc,
  nextTrackingDayStartUtc,
} from "@/lib/tracking-dashboard";
import { AccessError, channels, type Grant, type Funnel } from "./policy";

export const groups = [
  "summary",
  "day",
  "hour",
  "campaign",
  "adset",
  "ad",
  "utm",
  "product",
];
export const reports = [
  "tracking",
  "campaigns",
  "conversions",
  "billing",
  "astro_map",
  "profit",
  "balances",
  "topups",
  "experiments",
  "comparison",
];
export const properties = {
  funnel: {
    type: "string",
    description:
      "One permitted funnel. Omit only for billing/balances/topups across all permitted accounts.",
  },
  start: { type: "string", description: "First date YYYY-MM-DD" },
  end: {
    type: "string",
    description: "Last date inclusive YYYY-MM-DD, maximum 31 days",
  },
  report: {
    type: "string",
    enum: reports,
    description:
      "Default tracking. comparison compares tracking to the prior equal period. campaigns requires meta or google. conversions requires google and reads native Google Ads actions in major currency units. billing reads Google Ads budget, daily costs in micros and verified statements. For Google funds and payments use balances/topups with source google. astro_map requires us-astro-map and all sources for plans, steps, tracking delivery and fulfillment. profit reads saved reports. balances reads remaining Meta ad account balances (omit dates for latest). topups reads saved Meta account additions and Shiprocket estimates (default last 30 days IST). experiments reads A/B metrics (default lifetime, all sources). Other reports require start and end.",
  },
  source: {
    type: "string",
    enum: ["all", ...channels],
    description: "all means all allowed sources for tracking",
  },
  group: {
    type: "string",
    enum: groups,
    description: "Tracking only. Default day. Product excludes traffic.",
  },
  offset: {
    type: "integer",
    minimum: 0,
    description: "Skip this many grouped rows. Page size 100.",
  },
};
export const schema = {
  type: "object",
  properties,
  additionalProperties: false,
};
export function capabilities(g: Grant) {
  const privileged = ["administrator", "analyst"].includes(g.role);
  const googleBilling = permittedGoogleAccounts(g).length > 0;
  const permitted = reports.filter((r) => {
    if (r === "tracking" || r === "comparison") return true;
    if (r === "conversions")
      return g.role !== "developer" && g.channels.includes("google");
    if (r === "campaigns")
      return g.role !== "developer" && g.channels.some((c) => c !== "other");
    if (!privileged) return false;
    if (r === "profit") return true;
    if (r === "billing") return googleBilling;
    if (r === "balances" || r === "topups")
      return googleBilling || g.channels.includes("meta");
    return (
      (r === "experiments" ||
        (r === "astro_map" && g.funnels.includes("us-astro-map"))) &&
      channels.every((c) => g.channels.includes(c))
    );
  });
  const permittedGroups = groups.filter(
    (x) => x !== "product" || g.role !== "developer",
  );
  return {
    ...g,
    reports: permitted,
    groups: permittedGroups,
    financialMetrics: g.role !== "developer",
    schema: {
      ...schema,
      properties: {
        ...properties,
        report: { ...properties.report, enum: permitted },
        funnel: { ...properties.funnel, enum: g.funnels },
        group: { ...properties.group, enum: permittedGroups },
        source: { ...properties.source, enum: ["all", ...g.channels] },
      },
    },
  };
}
export function parse(input: Attribution, g: Grant) {
  const {
    funnel,
    start,
    end,
    source = "all",
    group = "day",
    report = "tracking",
    offset = 0,
  } = input;
  const bad = new AccessError(
    400,
    "Use one funnel and valid inclusive dates up to 31 days. Check analytics_access for supported filters.",
  );
  if (
    Object.keys(input).some((k) => !Object.hasOwn(properties, k)) ||
    typeof start !== "string" ||
    typeof end !== "string" ||
    ![start, end].every(
      (d) =>
        /^20\d\d-\d\d-\d\d$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().slice(0, 10) === d,
    ) ||
    end < start ||
    Date.parse(end) - Date.parse(start) >= 31 * 86400000 ||
    typeof group !== "string" ||
    typeof report !== "string" ||
    typeof source !== "string" ||
    typeof offset !== "number" ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw bad;
  if (
    !groups.includes(group) ||
    ![
      "tracking",
      "comparison",
      "campaigns",
      "profit",
      "conversions",
      "astro_map",
    ].includes(report) ||
    (report !== "tracking" && input.group !== undefined) ||
    (report === "conversions" && source !== "google") ||
    (report === "astro_map" &&
      (source !== "all" || funnel !== "us-astro-map" || offset !== 0)) ||
    (report === "campaigns" && !["meta", "google"].includes(source))
  )
    throw bad;
  const allowed = g.channels.filter(
    (c) =>
      source === "all" ||
      source === c ||
      (report === "profit" && source === "meta" && c === "other"),
  );
  if (
    !g.funnels.includes(funnel as Funnel) ||
    !allowed.length ||
    !capabilities(g).reports.includes(report) ||
    !capabilities(g).groups.includes(group)
  )
    throw new AccessError(403, "Report, source or funnel not permitted.");
  const us = String(funnel).startsWith("us-");
  const mode = us ? ("business_1130_ist" as const) : ("calendar_ist" as const);
  return {
    funnel: funnel as Funnel,
    start,
    end,
    source,
    group,
    report,
    allowed,
    offset,
    mode,
    from: trackingDayStartUtc(start, mode),
    until: nextTrackingDayStartUtc(end, mode),
    currency: us ? "USD" : "INR",
    financial: g.role !== "developer",
  };
}
export type Query = ReturnType<typeof parse>;
const id = (v: unknown) =>
  typeof v === "string" && /^\d{5,25}$/.test(v) ? v : null;
export function label(v: unknown) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > 120 ||
    /[@<>{}\[\]\\%?=\r\n]|https?:|(?:\d[ .-]*){10}|(?:token|secret|bearer|password)|[a-zA-Z0-9_-]{45}/i.test(
      v,
    )
  )
    return null;
  return v.trim();
}
export function dimensions(row: Attribution, map: boolean) {
  const raw = acquisitionTouch(row),
    t = acquisitionTags(raw);
  const source = map ? mapChannel(t) : acquisitionChannel(t);
  let params = new URLSearchParams();
  try {
    params = new URL(
      String(raw.url || raw.landing_url || raw.landing_path || ""),
      "https://astrorekha.com",
    ).searchParams;
  } catch {}
  const tag = (k: string) => params.get(k) || t[k];
  const google = source === "google";
  const campaignId =
    id(
      google
        ? t.google_campaign_id ||
            tag("campaignid") ||
            tag("campaign_id") ||
            t.meta_campaign_id
        : t.meta_campaign_id || tag("campaignid") || tag("utm_campaign_id"),
    ) ||
    id(tag("utm_id")) ||
    id(t.utm_campaign);
  const adsetId = id(
    google
      ? tag("adgroupid") ||
          tag("adgroup_id") ||
          t.google_adgroup_id ||
          id(tag("utm_term"))
      : t.meta_adset_id || tag("adsetid"),
  );
  const adId = id(
    google
      ? tag("creative") ||
          tag("ad_id") ||
          t.google_ad_id ||
          id(tag("utm_content"))
      : t.meta_ad_id || tag("adid"),
  );
  return {
    source,
    campaignId,
    adsetId,
    adId,
    utm_source: label(t.utm_source),
    utm_medium: label(t.utm_medium),
    utm_campaign: label(t.utm_campaign) || id(t.utm_campaign),
    utm_term:
      label(tag("utm_term")) || (adsetId === tag("utm_term") ? adsetId : null),
    utm_content:
      label(tag("utm_content")) || (adId === tag("utm_content") ? adId : null),
    utm_id: id(tag("utm_id")) || label(tag("utm_id")),
  };
}
const counts = () => ({
  visits: 0,
  started: 0,
  completed: 0,
  checkout: 0,
  orders: 0,
  receivedMinor: 0,
  refundsMinor: 0,
});
type Stage =
  | "visits"
  | "started"
  | "completed"
  | "checkout"
  | "sale"
  | "refund";
export function aggregate(q: Query) {
  const rows = new Map<
    string,
    { key: Attribution; values: ReturnType<typeof counts> }
  >();
  const seen = new Set<string>();
  const total = counts();
  // Only intersect stages seen in the same authorized source scope and day.
  const stages = new Map<string, number>();
  const bits = { visits: 1, started: 2, completed: 4, checkout: 8 };
  function dropOffs() {
    const missing = {
      visitsToStart: 0,
      startedToCompletion: 0,
      completedToCheckout: 0,
    };
    for (const mask of stages.values()) {
      if (mask & bits.visits && !(mask & bits.started)) missing.visitsToStart++;
      if (mask & bits.started && !(mask & bits.completed))
        missing.startedToCompletion++;
      if (mask & bits.completed && !(mask & bits.checkout))
        missing.completedToCheckout++;
    }
    return missing;
  }
  function add(
    row: Attribution,
    at: string,
    stage: Stage,
    identity: string,
    amount = 0,
  ) {
    if (
      !identity ||
      isAcquisitionTest(row) ||
      row.is_internal_order === true ||
      row.is_test === true
    )
      return;
    const stamp = Date.parse(at);
    if (
      !Number.isFinite(stamp) ||
      stamp < Date.parse(q.from) ||
      stamp >= Date.parse(q.until)
    )
      return;
    const date = new Date(
      stamp + (q.mode === "calendar_ist" ? 330 : -360) * 60000,
    )
      .toISOString()
      .slice(0, 10);
    const unique = JSON.stringify([
      stage,
      stage === "sale" || stage === "refund" ? "" : date,
      identity,
    ]);
    if (seen.has(unique)) return;
    seen.add(unique);
    const dims = dimensions(row, q.funnel === "us-astro-map");
    const { source, campaignId, adsetId, adId, utm_campaign } = dims;
    if (!q.allowed.includes(source)) return;
    if (
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      ((stage === "sale" || stage === "refund") &&
        row.currency &&
        String(row.currency).toUpperCase() !== q.currency)
    )
      throw new AccessError(
        422,
        "Incompatible order currency or amount in range.",
      );
    if (stage !== "sale" && stage !== "refund") {
      const key = date + ":" + identity;
      stages.set(key, (stages.get(key) || 0) | bits[stage]);
    }
    const campaign = {
      source,
      campaignId,
      ...(campaignId ? {} : { utm_campaign }),
    };
    const key: Attribution =
      q.group === "day"
        ? { date }
        : q.group === "hour"
          ? {
              date,
              hourStartUtc: new Date(
                Math.floor(
                  (stamp - (q.mode === "calendar_ist" ? 1800000 : 0)) / 3600000,
                ) *
                  3600000 +
                  (q.mode === "calendar_ist" ? 1800000 : 0),
              ).toISOString(),
            }
          : q.group === "utm"
            ? dims
            : q.group === "campaign"
              ? campaign
              : q.group === "adset"
                ? { ...campaign, adsetId }
                : q.group === "ad"
                  ? { ...campaign, adsetId, adId }
                  : q.group === "product"
                    ? {
                        product:
                          label(
                            row.bundle_id ||
                              row.feature ||
                              row.plan ||
                              row.type,
                          ) ||
                          (q.funnel === "us-astro-map"
                            ? mapPlanName(row.plan_id as string | null)
                            : "unclassified"),
                      }
                    : {};
    const k = JSON.stringify(key);
    if (!rows.has(k)) rows.set(k, { key, values: counts() });
    for (const v of [rows.get(k)!.values, total]) {
      if (stage === "sale") {
        v.orders++;
        v.receivedMinor += amount;
      } else if (stage === "refund") v.refundsMinor += amount;
      else v[stage]++;
    }
  }
  function format(v: ReturnType<typeof counts>) {
    const traffic =
      q.group !== "product"
        ? {
            visits: v.visits,
            started: v.started,
            completed: v.completed,
            checkout: v.checkout,
          }
        : {};
    return {
      ...traffic,
      ...(q.financial
        ? {
            orders: v.orders,
            receivedMinor: v.receivedMinor,
            refundsMinor: v.refundsMinor,
            netMinor: v.receivedMinor - v.refundsMinor,
            ordersPerVisit:
              q.group !== "product" && v.visits ? v.orders / v.visits : null,
          }
        : {}),
    };
  }
  return {
    add,
    result: () => ({
      totals: format(total),
      ...(q.group !== "product" ? { dropOffs: dropOffs() } : {}),
      rows: [...rows.keys()].sort().map((k) => {
        const r = rows.get(k)!;
        return { ...r.key, ...format(r.values) };
      }),
    }),
  };
}
type Add = ReturnType<typeof aggregate>["add"];
async function collect(
  db: SupabaseClient,
  q: Query,
  table: string,
  fields: string,
  add: Add,
  sales = false,
) {
  const map = q.funnel === "us-astro-map",
    us = q.funnel === "us-main",
    main = q.funnel === "astrorekha";
  const time = sales ? "paid_at" : "created_at";
  for (let i = 0; i < 250000; i += 1000) {
    let query = db
      .from(table)
      .select(fields)
      .gte(time, q.from)
      .lt(time, q.until);
    if (map || us) query = query.eq("environment", "production");
    if (sales)
      query = query.eq("payment_mode", "live").eq("payment_status", "paid");
    else if (us)
      query = query.or(
        "and(event_name.eq.page_view,path.in.(/us,/us/discover)),event_name.in.(quiz_start,quiz_complete,begin_checkout)",
      );
    else if (main)
      query = query.or(
        "and(event_name.eq.page_view,path.in.(/,/discover,/onboarding,/onboarding/bundle-pricing,/bundle-pricing)),event_name.eq.checkout_started",
      );
    else if (!map)
      query = query
        .eq(
          "product_type",
          q.funnel === "soulmate"
            ? "soulmate_standalone"
            : "us_soulmate_standalone",
        )
        .in(
          "event_name",
          ["landing_view", "chat_start", "chat_complete", "checkout_view"].map(
            (e) => (q.funnel === "soulmate" ? "" : "us_") + "soulmate_" + e,
          ),
        );
    const { data, error } = await query
      .order(time)
      .order("id")
      .range(i, i + 999);
    if (error || !data) throw new Error("Traffic unavailable");
    const sessions = new Map<string, Attribution>();
    for (const row of data as unknown as Attribution[]) {
      const at = String(row[time]),
        key = String(row.session_id || row.id);
      if (sales) {
        add(row, at, "sale", key, Number(row.amount_cents));
        if (row.refunded_cents)
          add(row, at, "refund", key, Number(row.refunded_cents));
      } else if (map) {
        sessions.set(key, row);
        add(row, at, "visits", key);
      } else {
        if (
          main &&
          (/soulmate_standalone/.test(String(row.product_type)) ||
            /^\/(us|soulmate)(\/|$)/.test(String(row.path)))
        )
          continue;
        const event = String(row.event_name);
        const stage =
          event === "page_view"
            ? row.path === "/onboarding"
              ? "started"
              : String(row.path).endsWith("bundle-pricing")
                ? "completed"
                : "visits"
            : event.endsWith("landing_view")
              ? "visits"
              : event.endsWith("_start")
                ? "started"
                : event.endsWith("_complete")
                  ? "completed"
                  : "checkout";
        add(
          us ? { ...row, ...(row.attribution as Attribution) } : row,
          at,
          stage,
          key,
        );
      }
    }
    if (sessions.size) {
      const ids = [...sessions.keys()];
      for (let j = 0; j < ids.length; j += 100) {
        const res = await db
          .from("us_astro_map_events")
          .select("session_id,event,created_at")
          .in("session_id", ids.slice(j, j + 100))
          .in("event", ["quiz_started", "quiz_completed", "checkout"])
          .lt("created_at", q.until)
          .order("created_at")
          .limit(1000);
        if (res.error || !res.data || res.data.length === 1000)
          throw new Error("Incomplete map steps");
        for (const e of res.data) {
          const parent = sessions.get(e.session_id)!;
          add(
            parent,
            String(parent.created_at),
            e.event === "quiz_started"
              ? "started"
              : e.event === "quiz_completed"
                ? "completed"
                : "checkout",
            e.session_id,
          );
        }
      }
    }
    if (data.length < 1000) return;
  }
  throw new AccessError(422, "Choose fewer days.");
}
export async function tracking(db: SupabaseClient, q: Query) {
  const { add, result } = aggregate(q);
  const map = q.funnel === "us-astro-map";
  const jobs: Promise<unknown>[] = [];
  if (q.group !== "product") {
    const table = map
      ? "us_astro_map_sessions"
      : q.funnel === "us-main"
        ? "us_main_events"
        : q.funnel === "us-soulmate"
          ? "us_soulmate_marketing_events"
          : "marketing_events";
    jobs.push(
      collect(
        db,
        q,
        table,
        map
          ? "id,created_at,attribution"
          : q.funnel === "us-main"
            ? "id,session_id,path,created_at,event_name,attribution"
            : "id,session_id,created_at,event_name,path,product_type,utm_id,utm_source,utm_campaign,utm_medium,utm_term,utm_content,meta_campaign_id,meta_adset_id,meta_ad_id,url,landing_url,landing_path,metadata",
        add,
      ),
    );
  }
  if (q.financial) {
    if (q.funnel === "us-astro-map")
      jobs.push(
        collect(
          db,
          q,
          "us_astro_map_orders",
          "id,paid_at,amount_cents,refunded_cents,currency,attribution,plan_id",
          add,
          true,
        ),
      );
    else
      jobs.push(
        readAdSourceFinance(
          db,
          q.funnel,
          "all",
          q.start,
          q.end,
          q.mode,
          {
            timezone: "Asia/Kolkata",
            reportingMode: q.mode,
            include: (r) =>
              !isAcquisitionTest(r) &&
              !r.is_test &&
              !r.is_internal_order &&
              (q.funnel === "astrorekha" || r.payment_mode === "live"),
            unknownRefundTime() {
              throw new AccessError(
                422,
                "One or more refunds have no verified timestamp.",
              );
            },
            analytics: {
              refund(r, date, at, n, id) {
                add(r, at, "refund", id, n);
              },
            },
          },
          (row, date, at, n) =>
            add(
              row,
              at,
              "sale",
              String(
                row.gateway === "superprofile"
                  ? row.id
                  : row.payu_txn_id || row.id,
              ),
              n,
            ),
        ),
      );
  }
  await Promise.all(jobs);
  return result();
}
