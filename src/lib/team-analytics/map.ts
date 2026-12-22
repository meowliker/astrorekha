import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ASTRO_MAP_ADMIN_START,
  type MapDaily,
} from "@/lib/astro-map/admin-metrics";
import {
  ASTRO_MAP_PLANS,
  mapPlanName,
  reportsForPlan,
} from "@/lib/astro-map/catalog";
import { AccessError } from "./policy";
import { label, type Query } from "./report";

type Dashboard = {
  daily: MapDaily[];
  plans: {
    plan_id: string | null;
    orders: number;
    gross: number;
    refunds: number;
  }[];
  products: { kind: string; purchased: number; generated: number }[];
  steps: { step: string; completed: number }[];
  tracking: {
    event: string;
    provider: string;
    status: string;
    events: number;
  }[];
  stages: Record<string, number>;
  visits: number;
  paidOrders: number;
  cohortPurchases: number;
  gross: number;
  refunds: number;
  generated: number;
  delivered: number;
  bundlesReady: number;
  awaitingReview: number;
  deliveryIssues: number;
};
export async function mapDashboard(
  db: SupabaseClient,
  q: Query,
): Promise<Dashboard> {
  if (
    q.funnel !== "us-astro-map" ||
    q.source !== "all" ||
    q.allowed.length !== 3
  )
    throw new AccessError(403, "Astro Map dashboard requires all sources.");
  if (q.start < ASTRO_MAP_ADMIN_START)
    throw new AccessError(
      422,
      "Astro Map reporting begins " + ASTRO_MAP_ADMIN_START,
    );
  const { error, data } = await db.rpc("us_astro_map_admin_dashboard", {
    p_start: q.start,
    p_end: q.end,
    p_business: true,
  });
  if (error || !Array.isArray(data?.daily))
    throw Error("Map results unavailable");
  return data;
}
// Only project aggregate metrics. Do not forward customer records, notes, or provider errors.
export function mapOverview(d: Dashboard, q: Query) {
  for (const field of ["orders", "gross", "refunds"] as const) {
    const total = field === "orders" ? d.paidOrders : d[field];
    if (
      !Number.isSafeInteger(total) ||
      d.plans.reduce((n, p) => n + p[field], 0) !== total ||
      d.daily.reduce((n, p) => n + p[field], 0) !== total
    )
      throw Error("Inconsistent Astro Map totals");
  }
  return {
    report: "astro_map",
    funnel: q.funnel,
    start: q.start,
    end: q.end,
    fromInclusive: q.from,
    untilExclusive: q.until,
    currency: "USD",
    unit: "cents",
    note: "Business days start at 11:30 IST. Plans and days describe the same paid orders. Report counts, visitor cohort purchases and event deliveries are separate metrics. Current queue covers all dates. For acquisition, costs and margins use tracking, campaigns and profit.",
    totals: {
      visits: d.visits,
      orders: d.paidOrders,
      receivedMinor: d.gross,
      refundsMinor: d.refunds,
      netMinor: d.gross - d.refunds,
      cohortPurchases: d.cohortPurchases,
    },
    catalog: ASTRO_MAP_PLANS.map((p) => ({
      plan: p.id,
      name: p.name,
      priceMinor: p.price,
      reports: p.reports,
    })),
    plans: d.plans.map((p) => ({
      plan: p.plan_id === null ? "legacy" : label(p.plan_id),
      name: mapPlanName(p.plan_id),
      reports: reportsForPlan(p.plan_id),
      orders: p.orders,
      receivedMinor: p.gross,
      refundsMinor: p.refunds,
      netMinor: p.gross - p.refunds,
    })),
    stages: Object.fromEntries(
      [
        "landing",
        "quiz_started",
        "quiz_step",
        "quiz_completed",
        "email_saved",
        "offer",
        "checkout",
      ].map((k) => [k, d.stages[k] ?? 0]),
    ),
    steps: d.steps.map((s) => ({
      step: label(s.step),
      completed: s.completed,
    })),
    reports: d.products.map((p) => ({
      kind: label(p.kind),
      purchased: p.purchased,
      generated: p.generated,
    })),
    fulfillment: {
      generated: d.generated,
      bundlesReady: d.bundlesReady,
      delivered: d.delivered,
    },
    currentQueueAllDates: {
      awaitingReview: d.awaitingReview,
      deliveryIssues: d.deliveryIssues,
    },
    eventDelivery: d.tracking.map((t) => ({
      provider: label(t.provider),
      event: label(t.event),
      status: label(t.status),
      events: t.events,
    })),
    rows: d.daily.map((x) => ({
      date: x.day,
      orders: x.orders,
      receivedMinor: x.gross,
      refundsMinor: x.refunds,
      netMinor: x.gross - x.refunds,
    })),
    nextOffset: null,
  };
}
