import type { SupabaseClient } from "@supabase/supabase-js";
import { AccessError, type Funnel } from "./policy";
import { label } from "./report";

function count(v: unknown) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    throw new Error("Experiment data incomplete");
  return v;
}
function variant(v: unknown) {
  if (v !== "A" && v !== "B") throw new Error("Invalid experiment variant");
  return v;
}
async function india(
  db: SupabaseClient,
  key: "gateway_test" | "bundle_price_test",
  range?: { p_start: string; p_end: string },
) {
  const [config, stats] = await Promise.all([
    db
      .from(key + "_config")
      .select("status,b_percent,winner")
      .single(),
    db.rpc(key + "_analytics", range ?? {}),
  ]);
  if (
    config.error ||
    !config.data ||
    stats.error ||
    !Array.isArray(stats.data?.variants)
  )
    throw new Error("Experiment unavailable");
  const { status, winner, b_percent } = config.data;
  function paid(v: Record<string, unknown>) {
    return {
      variant: variant(v.variant),
      buyers: count(v.buyers),
      paidOrders: count(v.paid_orders),
      revenueMinor: count(v.revenue_minor),
    };
  }
  return {
    experiment: key,
    status: label(status),
    winner: winner ? variant(winner) : null,
    bPercent: count(b_percent),
    variants: stats.data.variants.map((v: Record<string, unknown>) => ({
      ...paid(v),
      assigned: count(v.assigned),
      exposures: count(v.exposures),
      checkoutVisitors: count(v.checkout_visitors),
      checkoutAttempts: count(v.checkout_attempts),
      ...(key === "gateway_test"
        ? {
            gatewayVisitors: count(v.gateway_visitors),
            failed: count(v.failed),
            pending: count(v.pending),
            unconfirmed: count(v.unconfirmed),
            fulfilling: count(v.fulfilling),
            excluded: count(v.excluded),
          }
        : {}),
    })),
    ...(key === "bundle_price_test"
      ? {
          bundles: stats.data.bundles?.map((b: Record<string, unknown>) => ({
            ...paid(b),
            bundle: label(b.bundle_id),
          })),
        }
      : {}),
  };
}
async function legacy(db: SupabaseClient) {
  const tests = await db
    .from("ab_tests")
    .select("id,name,status")
    .order("id")
    .limit(101);
  if (tests.error || tests.data.length > 100)
    throw new Error("Legacy tests unavailable");
  const rows = [];
  for (const t of tests.data) {
    const variants = await Promise.all(
      ["A", "B"].map(async (v) => {
        const [stats, assignments] = await Promise.all([
          db
            .from("ab_test_stats")
            .select("impressions,conversions")
            .eq("id", t.id + "_" + v)
            .maybeSingle(),
          db
            .from("ab_test_assignments")
            .select("*", { count: "exact", head: true })
            .eq("test_id", t.id)
            .eq("variant", v),
        ]);
        if (stats.error || assignments.error)
          throw new Error("Legacy results unavailable");
        return {
          variant: v,
          impressions: Math.max(
            count(assignments.count),
            count(stats.data?.impressions ?? 0),
          ),
          conversions: stats.data ? count(stats.data.conversions) : null,
        };
      }),
    );
    rows.push({
      experiment: "legacy",
      id: label(t.id),
      name: label(t.name),
      status: label(t.status),
      variants,
    });
  }
  return rows;
}
async function us(db: SupabaseClient) {
  const tests = await db
    .from("us_main_experiments")
    .select("id,name,status")
    .order("id")
    .limit(101);
  if (tests.error || tests.data.length > 100)
    throw new Error("US experiments unavailable");
  const rows = [];
  for (const t of tests.data) {
    const variants = await Promise.all(
      ["A", "B"].map(async (v) => {
        const n = await db
          .from("us_main_experiment_assignments")
          .select("*", { count: "exact", head: true })
          .eq("experiment_id", t.id)
          .eq("variant", v)
          .eq("environment", "production");
        if (n.error) throw new Error("US assignments unavailable");
        const buyers = new Set<string>();
        let paidOrders = 0,
          revenueMinor = 0;
        for (let i = 0; ; i += 500) {
          if (i >= 100000) throw new Error("Too much history");
          const r = await db
            .from("us_main_orders")
            .select("owner_hash,amount_cents,paid_amount_cents")
            .eq("type", "bundle")
            .eq("payment_status", "paid")
            .eq("payment_mode", "live")
            .eq("attribution->>trackingEnvironment", "production")
            .eq("attribution->experiment->>experimentId", t.id)
            .eq("attribution->experiment->>variant", v)
            .is("attribution->>testPromotion", null)
            .order("id")
            .range(i, i + 499);
          if (r.error) throw new Error("US results unavailable");
          for (const o of r.data) {
            if (!o.owner_hash) throw new Error("Incomplete evidence");
            buyers.add(o.owner_hash);
            paidOrders++;
            revenueMinor += count(o.paid_amount_cents ?? o.amount_cents);
          }
          if (r.data.length < 500) break;
        }
        return {
          variant: v,
          assigned: count(n.count),
          buyers: buyers.size,
          paidOrders,
          revenueMinor,
        };
      }),
    );
    rows.push({
      experiment: "us_main",
      id: label(t.id),
      name: label(t.name),
      status: label(t.status),
      variants,
    });
  }
  return rows;
}
export async function experiments(
  db: SupabaseClient,
  funnel: Funnel,
  range?: { p_start: string; p_end: string },
) {
  const unit = "minor (100 per currency unit)";
  if (funnel === "astrorekha") {
    const [price, gateway, old] = await Promise.all([
      india(db, "bundle_price_test", range),
      india(db, "gateway_test", range),
      range ? [] : legacy(db),
    ]);
    return {
      rows: [price, gateway, ...old],
      unit,
      currency: "INR",
      note: "India price and gateway assignment cohorts in IST. Verified outcomes through now. Legacy summaries only for lifetime. Never sum across experiments or add bundle rows to variant totals.",
    };
  }
  if (funnel === "us-main") {
    if (range)
      throw new AccessError(
        422,
        "US experiments use lifetime results. Omit dates.",
      );
    return {
      rows: await us(db),
      unit,
      currency: "USD",
      note: "Lifetime US bundle tests. Live orders only.",
    };
  }
  return {
    rows: [],
    available: false,
    note: "No A/B reporting configured for this funnel.",
  };
}
