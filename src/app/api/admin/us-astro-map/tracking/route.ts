import { NextRequest, NextResponse } from "next/server";
import { withAdminAccess } from "@/lib/admin-access";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { mapPlanName } from "@/lib/astro-map/catalog";
import { ASTRO_MAP_ADMIN_START } from "@/lib/astro-map/admin-metrics";
import {
  joinMapTracking,
  mapSales,
  mapTags,
  mapTrackingCredentials,
  mapVisits,
} from "@/lib/astro-map/admin-tracking";
import { fetchMetaTrackingAccount, fetchMetaTrackingExactHourlySpend } from "@/lib/us-soulmate-tracking-meta";
import {
  trackingDate,
  trackingDayStartUtc,
  nextTrackingDayStartUtc,
  type TrackingSummary,
} from "@/lib/tracking-dashboard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

async function handleGET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("dayMode") || "business_1130_ist";
  if (mode !== "business_1130_ist" && mode !== "calendar_ist")
    return NextResponse.json({ error: "Choose a valid reporting window." }, { status: 400 });
  const db = getSupabaseAdmin({ fresh: true }),
    now = new Date(),
    today = trackingDate(now, mode);
  const live = params.get("mode") === "live",
    hourly = params.get("mode") === "hourly-spend";
  const start = live ? today : hourly ? params.get("day") || "" : params.get("start") || today;
  const end = live || hourly ? start : params.get("end") || today;
  if (
    !validDate(start) ||
    !validDate(end) ||
    start < ASTRO_MAP_ADMIN_START ||
    end < start ||
    end > today ||
    Date.parse(end) - Date.parse(start) > 30 * 86400000
  )
    return NextResponse.json(
      { error: "Choose up to 31 days starting December 16, 2026 or later." },
      { status: 400 },
    );
  const from = trackingDayStartUtc(start, mode),
    through = nextTrackingDayStartUtc(end, mode);
  if (live) {
    const orders = await mapSales(db, from, now.toISOString());
    return NextResponse.json({
      todayCount: orders.length,
      todayRevenue: orders.reduce((sum, o) => sum + o.amount_cents, 0) / 100,
      sales: orders.slice(0, 24).map((order) => {
        const tags = mapTags(order);
        return {
          id: order.id,
          email: order.customer_email,
          productType: order.plan_id === "map" ? "Report" : "Bundle",
          productName: mapPlanName(order.plan_id),
          amount: order.amount_cents / 100,
          at: order.paid_at,
          campaign: tags.name,
          accountId: tags.id,
        };
      }),
      fetchedAt: now.toISOString(),
    });
  }
  const credentials = mapTrackingCredentials(db, {
    startMillis: Date.parse(from),
    endMillis: Date.parse(through),
  });
  if (hourly) {
    const results = await Promise.all(
      (await credentials).map(async (account) => {
        try {
          return {
            id: account.accountId,
            data: await fetchMetaTrackingExactHourlySpend(account, start, 1, mode),
          };
        } catch {
          return { id: account.accountId, data: null };
        }
      }),
    );
    const failedAccountIds = results.filter((r) => !r.data).map((r) => r.id);
    return NextResponse.json({
      hourlySpendInr: Object.assign({}, ...results.map((r) => r.data?.hourlySpendInr)),
      failedAccountIds,
      warnings: failedAccountIds.length ? ["Hourly Meta spend is temporarily unavailable."] : [],
      fetchedAt: new Date().toISOString(),
    });
  }

  const [orders, visits, meta] = await Promise.all([
    mapSales(db, from, through),
    mapVisits(db, from, through).catch(() => null),
    credentials
      .then((accounts) =>
        Promise.all(accounts.map((account) => fetchMetaTrackingAccount(account, { start, end }, 1, mode))),
      )
      .catch(() => null),
  ]);
  const results = meta || [];
  const warnings = results.flatMap((result) => result.warnings);
  if (!meta) warnings.push("Unable to load selected Meta campaigns. Showing saved attribution.");
  if (!visits) warnings.push("Tagged visits and conversion rates are temporarily unavailable.");
  const campaigns = results.flatMap((result) => result.campaigns);
  const joined = joinMapTracking(campaigns, orders, visits, mode);
  // The shared tracking UI uses the historic spendInr field name for reporting currency. All amounts here are USD.
  const spendUnavailable =
    !results.length ||
    results.some((r) => r.account.error || r.account.currency !== "USD") ||
    campaigns.some((c) => c.spendInr === null);
  const spend = campaigns.reduce((sum, row) => sum + (row.spendInr || 0), 0);
  const summary: TrackingSummary = {
    ...joined,
    dates: { start, end },
    dayMode: mode,
    accounts: results.map((r) => r.account),
    totals: {
      ...joined.totals,
      spendInr: spend,
      indianSpendInr: 0,
      gst: 0,
      profit: spendUnavailable ? null : joined.totals.revenue - spend,
    },
    spendUnavailable,
    utmVisitsAvailable: !!visits,
    fxRate: 1,
    fxRateSource: "Astro Map USD",
    hourlySpendInr: Object.assign({}, ...results.map((r) => r.hourlySpendInr)),
    accountDailySpendInr: Object.fromEntries(results.map((r) => [r.account.id, r.dailySpendInr])),
    warnings,
    fetchedAt: new Date().toISOString(),
  };
  return NextResponse.json(summary);
}
export const GET = withAdminAccess(handleGET);
