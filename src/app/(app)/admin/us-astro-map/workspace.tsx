"use client";
import { MapRevenueOverview } from "./revenue-overview";
import { ASTRO_MAP_REPORT_ATTACHMENTS } from "@/lib/astro-map/report-delivery-template";
import { MapTrackingPanel } from "./tracking-panel";
import TrackingDateRangePicker from "../us-soulmate/tracking/TrackingDateRangePicker";
import ProfitSheetTab, { type ProfitSheetDayMode } from "@/components/admin/revenue/ProfitSheetTab";
import { api, action } from "./admin-client";
import { AstroMapAdminReadError } from "@/lib/astro-map/admin-fetch";
import { mapProfitSheetRows } from "@/lib/astro-map/profit-sheet";
import { AstroMapAdAccountsDialog } from "./ad-accounts-dialog";
import { ASTRO_MAP_ADMIN_START, istDay, businessDay, shiftDay } from "@/lib/astro-map/admin-metrics";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  LayoutDashboard,
  FileSpreadsheet,
  Settings,
  BarChart3,
  Compass,
  RefreshCw,
} from "lucide-react";
import { money, quizSteps } from "@/lib/astro-map/catalog";

type Daily = {
  day: string;
  orders: number;
  gross: number;
  refunds: number;
  fees: number | null;
  ad_spend: number | null;
  fulfillment: number | null;
  profit: number | null;
  note: string | null;
  spendSource?: string;
  syncedAt?: string;
};
export type Dashboard = {
  accountCount?: number;
  spendUnavailable?: boolean;
  generated: number;
  bundlesReady: number;
  delivered: number;
  plans: { plan_id: string | null; orders: number; gross: number; refunds: number }[];
  products: { kind: string; purchased: number; generated: number }[];
  tracking: {
    event: string;
    provider: string;
    status: string;
    events: number;
    accepted_at: string | null;
    last_error: string | null;
  }[];
  visits: number;
  stages: Record<string, number>;
  steps: { step: string; completed: number }[];
  paidOrders: number;
  cohortPurchases: number;
  gross: number;
  refunds: number;
  awaitingReview: number;
  deliveryIssues: number;
  daily: Daily[];
  campaigns: {
    source: string;
    campaign: string;
    campaign_id: string;
    visits: number;
    leads: number;
    orders: number;
    revenue: number;
    refunds: number;
  }[];
};
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-4 py-2.5 text-sm hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed";
const tabs = [
  { id: "revenue", name: "Revenue Dashboard" },
  { id: "orders", name: "Orders & delivery" },
  { id: "reports", name: "Generated reports" },
  { id: "tracking", name: "Tracking" },
];
export default function AstroMapAdmin({ tab }: { tab: string }) {
  const [start, setStart] = useState(ASTRO_MAP_ADMIN_START),
    [end, setEnd] = useState(tab === "profit" ? businessDay() : istDay()),
    [report, setReport] = useState<Dashboard | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0),
    [syncError, setSyncError] = useState("");
  const [accountsOpen, setAccountsOpen] = useState(false),
    [days, setDays] = useState<string[]>([]),
    [syncing, setSyncing] = useState(false),
    [analyticsTab, setAnalyticsTab] = useState("overview");
  const [dayMode, setDayMode] = useState<ProfitSheetDayMode>("business_1130_ist"),
    [period, setPeriod] = useState("thisMonth"),
    [roasFilter, setRoasFilter] = useState("all");
  const [loadedQuery, setLoadedQuery] = useState(""),
    [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const queryKey = JSON.stringify([tab, start, end, dayMode]);
  const hasCurrentReport = Boolean(report && loadedQuery === queryKey);
  const today = tab === "profit" && dayMode === "business_1130_ist" ? businessDay() : istDay();
  const syncRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setSyncError("");
    setSyncing(false);
    return () => {
      syncRequest.current?.abort();
      syncRequest.current = null;
    };
  }, [queryKey]);

  async function refreshProfit() {
    if (syncRequest.current || loading) return;
    setSyncError("");
    // Read sales immediately, even when Meta is slow or unavailable.
    setRefresh((n) => n + 1);
    if (!hasCurrentReport || !report?.accountCount) return;

    const controller = new AbortController();
    syncRequest.current = controller;
    setSyncing(true);
    let updated = false;
    try {
      const chosen = days.length ? [...days].sort() : [start, end];
      const through = chosen.at(-1)!;
      for (let first = chosen[0]; first <= through; first = shiftDay(first, 7)) {
        const last = [through, shiftDay(first, 6)].sort()[0];
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
        const result = await action({ action: "sync-spend", start: first, end: last, dayMode }, signal);
        if (result.synced > 0) updated = true;
      }
    } catch {
      if (!controller.signal.aborted) {
        setSyncError("Ad spend couldn’t be fully refreshed. Figures may reflect previously saved spend.");
      }
    } finally {
      if (syncRequest.current === controller) {
        syncRequest.current = null;
        setSyncing(false);
        if (updated) setRefresh((n) => n + 1);
      }
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setRefresh((n) => n + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const result = await api(
          new URLSearchParams({
            view: tab === "meta-details" ? "tracking" : tab,
            start,
            end,
            dayMode,
          }),
          controller.signal,
        );
        if (!active) return;
        setReport(result);
        setLoadedQuery(queryKey);
        setFetchedAt(new Date().toISOString());
      } catch (e) {
        if (active) {
          if (e instanceof AstroMapAdminReadError && (e.status === 401 || e.status === 403)) setReport(null);
          setError(e instanceof Error ? e.message : "Unable to load.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 0);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [tab, start, end, refresh, dayMode, queryKey]);
  return (
    <main className="min-h-screen bg-[#0A0E1A] text-white [color-scheme:dark]">
      <div className="bg-gradient-to-b from-[#1A1F2E] to-transparent">
        <div className="mx-auto px-4 max-w-6xl pb-6 pt-10">
          <header className="flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/admin"
              aria-label="Back to admin"
              className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-white/20"
            >
              <ArrowLeft size={16} />
            </Link>
            <div className="text-center">
              <h1 className="text-2xl font-semibold tracking-tight">Revenue Dashboard</h1>
              <p className="mt-1 text-xs text-white/45">Astro Map · Verified live payments · USD</p>
            </div>
            <div className="flex items-center gap-2">
              {tab !== "revenue" && (
                <button
                  onClick={() => setAccountsOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/20"
                >
                  <Settings size={15} />
                  Ad Accounts
                </button>
              )}
              <button
                aria-label={"Refresh dashboard"}
                className="rounded-lg bg-white/10 p-2 hover:bg-white/20 disabled:opacity-40"
                disabled={loading || syncing}
                onClick={() => (tab === "profit" ? void refreshProfit() : setRefresh((n) => n + 1))}
              >
                <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
              </button>
            </div>
          </header>
          <nav
            aria-label="Revenue dashboard tabs"
            className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-white/5 p-1"
          >
            {[
              { id: "revenue", name: "Dashboard", Icon: LayoutDashboard },
              { id: "profit", name: "Profit Sheet", Icon: FileSpreadsheet },
              { id: "meta-details", name: "Meta Details", Icon: Compass },
              { id: "analytics", name: "Analytics", Icon: BarChart3 },
            ].map(({ id, name, Icon }) => (
              <Link
                key={id}
                href={`/admin/us-astro-map/${id}`}
                aria-current={id === tab ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all ${id === tab ? "bg-primary text-white shadow-lg" : "text-white/60 hover:bg-white/10 hover:text-white"}`}
              >
                <Icon size={16} />
                {name}
              </Link>
            ))}
          </nav>
        </div>
      </div>
      <div className={`mx-auto px-4 py-5 ${tab === "profit" ? "max-w-6xl" : "max-w-[1500px]"}`}>
        {tab !== "profit" && (
          <nav className="mb-5 flex flex-wrap gap-5 text-xs text-white/45" aria-label="Astro Map workspace">
            {tabs.map(({ id, name }) => (
              <Link
                key={id}
                href={`/admin/us-astro-map/${id}`}
                className="transition-colors hover:text-white"
                aria-current={tab === id ? "page" : undefined}
              >
                {name}
              </Link>
            ))}
          </nav>
        )}
        <div>
          {tab !== "profit" && (
            <div className="flex flex-wrap items-end gap-3 mb-6">
              <div>
                <p className="mb-2 text-xs text-white/60">
                  Date range · {tab === "profit" ? "11:30 AM IST business day" : "IST"}
                </p>
                <TrackingDateRangePicker
                  value={{ start, end }}
                  minDate={ASTRO_MAP_ADMIN_START}
                  maxDate={today}
                  maxDays={366}
                  align="left"
                  onChange={(v) => {
                    setStart(v.start);
                    setEnd(v.end);
                    setDays([]);
                  }}
                />
              </div>
            </div>
          )}
          {accountsOpen && (
            <AstroMapAdAccountsDialog
              close={() => setAccountsOpen(false)}
              saved={() => {
                setAccountsOpen(false);
                setRefresh((n) => n + 1);
              }}
            />
          )}
          {error && (
            <p
              role="alert"
              className="mb-6 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200"
            >
              {error}
              {hasCurrentReport ? " Showing the last loaded figures below." : ""}{" "}
              <button className="ml-3 underline" onClick={() => setRefresh((n) => n + 1)}>
                Retry
              </button>
            </p>
          )}
          {tab === "profit" && hasCurrentReport && (report?.spendUnavailable || syncError) && (
            <p role="status" className="mb-5 text-sm text-amber-300">
              {report?.spendUnavailable
                ? "Ad spend is temporarily unavailable. Profit and ROAS will update when spend is available."
                : syncError}
            </p>
          )}
          {tab === "profit" ? (
            <ProfitSheetTab
              scope="astro-map"
              currency="USD"
              minimumDate={ASTRO_MAP_ADMIN_START}
              dayMode={dayMode}
              setDayMode={(mode) => {
                setDayMode(mode);
                const maxDate = mode === "calendar_ist" ? istDay() : businessDay();
                setStart((previous) => (previous > maxDate ? maxDate : previous));
                setEnd((previous) => (previous === today || previous > maxDate ? maxDate : previous));
                setDays([]);
              }}
              refreshing={hasCurrentReport && (syncing || loading)}
              syncProgress={syncing ? "Refreshing…" : loading ? "Updating figures…" : ""}
              fetchedAt={hasCurrentReport ? fetchedAt : null}
              data={mapProfitSheetRows(hasCurrentReport && report ? report.daily : [])}
              loading={!hasCurrentReport && !error}
              hideTable={!hasCurrentReport && !!error}
              error={null}
              startDate={start}
              endDate={end}
              setStartDate={setStart}
              setEndDate={setEnd}
              periodFilter={period}
              setPeriodFilter={setPeriod}
              roasFilter={roasFilter}
              setRoasFilter={setRoasFilter}
              selectedDates={days}
              setSelectedDates={setDays}
              exchangeRate="1"
              setExchangeRate={() => {}}
              onRefresh={refreshProfit}
              onRefreshWithRate={refreshProfit}
            />
          ) : loading && !hasCurrentReport ? (
            <p className="py-16 text-center text-white/50" role="status">
              Loading Astro Map data…
            </p>
          ) : (
            hasCurrentReport &&
            report && (
              <>
                {tab === "revenue" && <MapRevenueOverview data={report} />}
                {tab !== "revenue" && tab !== "profit" && (
                  <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {[
                      ["Visitors", report.visits.toLocaleString()],
                      ["Paid orders", report.paidOrders.toLocaleString()],
                      ["Gross sales", money(report.gross)],
                      [
                        "Visitor conversion",
                        report.visits
                          ? `${((report.cohortPurchases / report.visits) * 100).toFixed(2)}%`
                          : "—",
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-xl border border-white/10 bg-[#141b2b] p-4">
                        <dt className="text-sm text-white/50">{label}</dt>
                        <dd className="mt-2 text-2xl font-semibold tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {tab === "analytics" && (
                  <div className="mb-6 flex gap-2 border-b border-white/10 pb-3">
                    {["overview", "reports"].map((t) => (
                      <button
                        key={t}
                        onClick={() => setAnalyticsTab(t)}
                        className={`${button} capitalize ${analyticsTab === t ? "bg-primary" : ""}`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}
                {tab === "analytics" && analyticsTab === "reports" && (
                  <section>
                    <h2 className="mb-4 text-lg">Reports & fulfillment</h2>
                    <div className="mb-5 grid grid-cols-3 gap-4">
                      {[
                        ["PDFs generated", report.generated],
                        ["Orders ready", report.bundlesReady],
                        ["Delivered bundles", report.delivered],
                      ].map(([label, v]) => (
                        <div key={label} className="rounded-xl border border-white/10 bg-[#1A2235] p-5">
                          <p className="text-sm text-white/50">{label}</p>
                          <strong className="mt-2 block text-2xl">{v}</strong>
                        </div>
                      ))}
                    </div>
                    <table className="w-full text-left text-sm">
                      <thead className="text-white/50">
                        <tr>
                          <th className="py-3">Report</th>
                          <th>Paid bundles</th>
                          <th>Generated PDFs</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ASTRO_MAP_REPORT_ATTACHMENTS.map((a) => (
                          <tr key={a.kind} className="border-t border-white/10">
                            <td className="py-4">{a.title}</td>
                            <td>{report.products.find((p) => p.kind === a.kind)?.purchased || 0}</td>
                            <td>{report.products.find((p) => p.kind === a.kind)?.generated || 0}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-xs text-white/50">
                      Included PDFs are not counted as additional paid orders or revenue. Counts follow the
                      verified payment dates selected above.
                    </p>
                  </section>
                )}
                {tab === "analytics" && analyticsTab === "overview" && (
                  <>
                    <section className="mb-6 rounded-xl border border-white/10 bg-[#141b2b] p-5">
                      <h2 className="mb-5 text-lg font-medium">Funnel progression</h2>
                      <div className="grid gap-3">
                        {[
                          ["Landing visitors", report.visits],
                          ["Started quiz", report.stages.quiz_started || 0],
                          ["Completed quiz", report.stages.quiz_completed || 0],
                          ["Saved email", report.stages.email_saved || 0],
                          ["Viewed offer", report.stages.offer || 0],
                          ["Started checkout", report.stages.checkout || 0],
                          ["Purchased (visitor cohort)", report.cohortPurchases],
                        ].map(([label, n]) => (
                          <div
                            className="grid grid-cols-[170px_1fr_60px] items-center gap-4 text-sm"
                            key={label}
                          >
                            <span className="text-white/65">{label}</span>
                            <div className="h-3 overflow-hidden rounded bg-white/5">
                              <div
                                className="h-full rounded bg-primary"
                                style={{
                                  width: `${report.visits ? Math.min(100, (Number(n) / report.visits) * 100) : 0}%`,
                                }}
                              />
                            </div>
                            <strong className="text-right">{n}</strong>
                          </div>
                        ))}
                      </div>
                      <p className="mt-4 text-xs text-white/45">
                        Progression follows visitors whose first visit falls in this range, with purchases
                        limited to this period. Sales totals use payment date. Each visitor counts once per
                        stage.
                      </p>
                    </section>
                    <section className="rounded-xl border border-white/10 bg-[#141b2b] p-5">
                      <h2 className="mb-4 text-lg font-medium">Question completion</h2>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {quizSteps.map((s, i) => (
                          <div
                            key={s.id}
                            className="flex justify-between gap-4 border-b border-white/10 py-3 text-sm"
                          >
                            <span className="text-white/55">
                              {i + 1}. {s.title}
                            </span>
                            <strong>{report.steps.find((x) => x.step === s.id)?.completed || 0}</strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  </>
                )}
                {tab === "meta-details" && (
                  <MapTrackingPanel data={report} accounts={() => setAccountsOpen(true)} />
                )}
              </>
            )
          )}
        </div>
      </div>
    </main>
  );
}
