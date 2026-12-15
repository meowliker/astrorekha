"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  Compass,
  Download,
  ExternalLink,
  PackageCheck,
  RefreshCw,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import { money, quizSteps } from "@/lib/astro-map/catalog";

type Order = {
  id: string;
  customer_name: string;
  customer_email: string;
  amount_cents: number;
  payment_status: string;
  review_status: string;
  created_at: string;
  paid_at: string | null;
  delivery_due_at: string | null;
  refunded_cents: number;
  birth_details_required?: boolean;
  birth_details_confirmed_at?: string | null;
  birth_details?: { fullName?: string; birthDate: string; birthPlace: string; birthTime: string; unknownTime: boolean } | null;
  us_astro_map_report_jobs?: {
    status: string;
    stage: string;
    last_error: string | null;
  } | null;
  answers?: Record<string, string | string[]>;
};
const awaitingBirthDetails = (order: Order) => order.birth_details_required && !order.birth_details_confirmed_at;
const reportDue = (order: Order) => awaitingBirthDetails(order) ? null : order.birth_details_confirmed_at ? new Date(Date.parse(order.birth_details_confirmed_at) + 24 * 3600000).toISOString() : order.delivery_due_at;
type Delivery = {
  id: string;
  kind: string;
  status: string;
  submitted_at: string | null;
  delivered_at: string | null;
  last_error: string | null;
};
type Detail = {
  order: Order;
  asset: { size_bytes: number; uploaded_at: string } | null;
  invoice: { number: string; issued_at: string } | null;
  deliveries: Delivery[];
  generation: {
    status: string;
    stage: string;
    attempts: number;
    last_error: string | null;
    updated_at: string;
    next_attempt_at: string;
  } | null;
};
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
};
type Dashboard = {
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
const input =
  "rounded-lg border border-white/15 bg-[#111827] px-3 py-2 text-sm text-white [color-scheme:dark]";
const tabs = [
  { id: "profit", name: "Revenue", Icon: Wallet },
  { id: "orders", name: "Orders & delivery", Icon: PackageCheck },
  { id: "tracking", name: "Tracking", Icon: Compass },
  { id: "analytics", name: "Analytics", Icon: BarChart3 },
];
function auth() {
  return {
    "x-admin-session": localStorage.getItem("admin_session_token") || "",
  };
}
async function api(params: URLSearchParams) {
  const response = await fetch(`/api/admin/us-astro-map?${params}`, {
    headers: auth(),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Unable to load Astro Map data.");
  return data;
}
async function action(body: Record<string, unknown> | FormData) {
  const form = body instanceof FormData;
  const r = await fetch("/api/admin/us-astro-map", {
    method: "POST",
    headers: {
      ...auth(),
      ...(!form ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Unable to save changes.");
  return data;
}
const dateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-US", { timeZone: "UTC" }) + " UTC"
    : "—";
const amount = (value: number | null | undefined) =>
  value == null ? "—" : money(value);
export default function AstroMapAdmin({ tab }: { tab: string }) {
  const [start, setStart] = useState(
      new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
    ),
    [end, setEnd] = useState(new Date().toISOString().slice(0, 10)),
    [page, setPage] = useState(0),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [orders, setOrders] = useState<Order[]>([]),
    [total, setTotal] = useState(0),
    [report, setReport] = useState<Dashboard | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [costDay, setCostDay] = useState(new Date().toISOString().slice(0, 10)),
    [spend, setSpend] = useState(""),
    [fulfillment, setFulfillment] = useState(""),
    [note, setNote] = useState(""),
    [saving, setSaving] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    setPage(0);
  }, [search, status, start, end]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      async () => {
        setLoading(true);
        setError("");
        try {
          const result = await api(
            new URLSearchParams({
              view: tab,
              start,
              end,
              page: String(page),
              search,
              status,
            }),
          );
          if (!active) return;
          if (tab === "orders") {
            setOrders(result.orders);
            setTotal(result.total);
          } else setReport(result);
        } catch (e) {
          if (active)
            setError(e instanceof Error ? e.message : "Unable to load.");
        } finally {
          if (active) setLoading(false);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tab, start, end, page, search, status, refresh]);
  const revenue = report ? report.gross - report.refunds : 0,
    allCosts = report?.daily.every((d) => d.profit !== null),
    net = allCosts
      ? report!.daily.reduce((sum, d) => sum + (d.profit || 0), 0)
      : null,
    adSpend = report?.daily.every((d) => d.ad_spend !== null)
      ? report.daily.reduce((sum, d) => sum + (d.ad_spend || 0), 0)
      : null;
  async function saveCosts(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await action({
        action: "costs",
        day: costDay,
        adSpend: Math.round(Number(spend) * 100),
        fulfillment: Math.round(Number(fulfillment) * 100),
        note,
      });
      setNotice("Astro Map costs saved.");
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <main className="min-h-screen bg-[#0A0E1A] p-4 text-white sm:p-8 [color-scheme:dark]">
      <div className="mx-auto max-w-7xl">
        <Link
          href="/admin"
          className="mb-7 inline-flex items-center gap-2 text-sm text-white/60"
        >
          <ArrowLeft size={16} />
          Admin dashboard
        </Link>
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs uppercase tracking-[.18em] text-rose-300">
              US Astro Map workspace
            </p>
            <h1 className="text-3xl font-semibold">
              {tabs.find((t) => t.id === tab)?.name}
            </h1>
            <p className="mt-2 text-sm text-white/55">
              Astro Map only · USD · UTC reporting days · Production traffic and
              verified live payments
            </p>
          </div>
          <a
            href="/us/astro-map"
            target="_blank"
            rel="noreferrer"
            className={button}
          >
            Open funnel <ExternalLink size={15} />
          </a>
        </header>
        <nav
          className="mb-7 flex flex-wrap gap-2 border-b border-white/10 pb-5"
          aria-label="Astro Map workspace"
        >
          {tabs.map(({ id, name, Icon }) => (
            <Link
              key={id}
              href={`/admin/us-astro-map/${id}`}
              aria-current={tab === id ? "page" : undefined}
              className={`${button} ${tab === id ? "border-rose-500 bg-rose-600 text-white" : "text-white/60"}`}
            >
              <Icon size={16} />
              {name}
            </Link>
          ))}
        </nav>
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs text-white/60">
            From (UTC)
            <input
              type="date"
              className={input}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs text-white/60">
            Through (UTC)
            <input
              type="date"
              className={input}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button
            className={button}
            disabled={loading}
            onClick={() => setRefresh((n) => n + 1)}
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          {tab === "orders" && (
            <>
              <input
                aria-label="Search orders"
                placeholder="Name, email, or order ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${input} min-w-64`}
              />
              <select
                aria-label="Payment status"
                className={input}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All payments</option>
                {["created", "pending", "paid", "failed"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </>
          )}
        </div>
        {error && (
          <p
            role="alert"
            className="mb-6 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200"
          >
            {error}{" "}
            <button
              className="ml-3 underline"
              onClick={() => setRefresh((n) => n + 1)}
            >
              Retry
            </button>
          </p>
        )}
        {notice && (
          <p role="status" className="mb-5 text-sm text-emerald-300">
            {notice}
          </p>
        )}
        {loading ? (
          <p className="py-16 text-center text-white/50" role="status">
            Loading Astro Map data…
          </p>
        ) : !error && tab === "orders" ? (
          <>
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-white/5 text-xs text-white/50">
                  <tr>
                    {[
                      "Order / customer",
                      "Created (UTC)",
                      "Total",
                      "Payment",
                      "Report generation",
                      "Delivery due",
                      "",
                    ].map((h) => (
                      <th key={h} className="px-4 py-4 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} className="border-t border-white/10">
                      <td className="px-4 py-4">
                        <strong>{o.customer_name}</strong>
                        <p className="mt-1 text-xs text-white/55">
                          {o.customer_email}
                        </p>
                        <p className="mt-1 font-mono text-[10px] text-white/40">
                          {o.id}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-xs text-white/60">
                        {dateTime(o.created_at)}
                      </td>
                      <td className="px-4 py-4">
                        {money(o.amount_cents)}
                        {o.refunded_cents > 0 && (
                          <p className="text-xs text-amber-300">
                            {money(o.refunded_cents)} refunded
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={
                            o.payment_status === "paid"
                              ? "text-emerald-300"
                              : "text-white/60"
                          }
                        >
                          {o.payment_status}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        {o.payment_status === "paid" && awaitingBirthDetails(o) ? "Awaiting birth details" : o.us_astro_map_report_jobs?.status ||
                          (o.review_status === "approved" ? "ready" : "Awaiting payment")}
                      </td>
                      <td className="px-4 py-4 text-xs text-white/60">
                        {dateTime(reportDue(o))}
                      </td>
                      <td className="px-4 py-4">
                        <button
                          className={button}
                          onClick={() => setSelected(o.id)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!orders.length && (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-16 text-center text-white/50"
                      >
                        No Astro Map orders in this range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-between text-sm text-white/50">
              <span>
                {total} orders · Page {page + 1}
              </span>
              <div className="flex gap-2">
                <button
                  className={button}
                  disabled={!page}
                  onClick={() => setPage((n) => n - 1)}
                >
                  Previous
                </button>
                <button
                  className={button}
                  disabled={(page + 1) * 25 >= total}
                  onClick={() => setPage((n) => n + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          !error &&
          report && (
            <>
              <dl className="mb-8 grid grid-cols-2 gap-6 border-b border-white/10 pb-8 lg:grid-cols-4">
                {(tab === "profit"
                  ? [
                      ["Net sales", money(revenue)],
                      ["Ad spend", amount(adSpend)],
                      ["Net profit", amount(net)],
                      [
                        "ROAS",
                        adSpend ? `${(revenue / adSpend).toFixed(2)}×` : "—",
                      ],
                    ]
                  : [
                      ["Visitors", report.visits.toLocaleString()],
                      ["Paid orders", report.paidOrders.toLocaleString()],
                      ["Gross sales", money(report.gross)],
                      [
                        "Visitor conversion",
                        report.visits
                          ? `${((report.cohortPurchases / report.visits) * 100).toFixed(2)}%`
                          : "—",
                      ],
                    ]
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-white/50">{label}</dt>
                    <dd className="mt-3 text-3xl font-light">{value}</dd>
                  </div>
                ))}
              </dl>
              {tab === "analytics" && (
                <>
                  <section className="mb-8">
                    <h2 className="mb-5 text-lg font-medium">
                      Funnel progression
                    </h2>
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
                              className="h-full rounded bg-rose-500"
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
                      Progression follows visitors whose first visit falls in
                      this range, including their later activity. Sales totals
                      use payment date. Each visitor counts once per stage.
                    </p>
                  </section>
                  <section>
                    <h2 className="mb-4 text-lg font-medium">
                      Question completion
                    </h2>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {quizSteps.map((s, i) => (
                        <div
                          key={s.id}
                          className="flex justify-between gap-4 border-b border-white/10 py-3 text-sm"
                        >
                          <span className="text-white/55">
                            {i + 1}. {s.title}
                          </span>
                          <strong>
                            {report.steps.find((x) => x.step === s.id)
                              ?.completed || 0}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}
              {tab === "tracking" && (
                <>
                  <h2 className="mb-4 text-lg font-medium">
                    Campaign and UTM performance
                  </h2>
                  <p className="mb-5 text-sm text-white/55">
                    Last-touch attribution captured on Astro Map pages.
                    Campaigns from other workspaces are never imported.
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full min-w-[750px] text-left text-sm">
                      <thead className="bg-white/5 text-white/50">
                        <tr>
                          {[
                            "Source",
                            "Campaign / ID",
                            "Visitors",
                            "Emails",
                            "Orders",
                            "Gross sales",
                            "Refunds",
                          ].map((h) => (
                            <th key={h} className="p-4 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.campaigns.map((c, i) => (
                          <tr key={i} className="border-t border-white/10">
                            <td className="p-4">{c.source}</td>
                            <td className="p-4">
                              {c.campaign}
                              <small className="block text-white/40">
                                {c.campaign_id}
                              </small>
                            </td>
                            <td className="p-4">{c.visits}</td>
                            <td className="p-4">{c.leads}</td>
                            <td className="p-4">{c.orders}</td>
                            <td className="p-4">{money(c.revenue)}</td>
                            <td className="p-4">{money(c.refunds)}</td>
                          </tr>
                        ))}
                        {!report.campaigns.length && (
                          <tr>
                            <td
                              colSpan={7}
                              className="p-14 text-center text-white/40"
                            >
                              No Astro Map campaign traffic yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-5 text-xs text-white/45">
                    Campaign spend is entered in Revenue. No external ad account
                    is connected to this workspace.
                  </p>
                </>
              )}
              {tab === "profit" && (
                <>
                  <h2 className="mb-4 text-lg font-medium">
                    Daily profit sheet
                  </h2>
                  <p className="mb-5 text-sm text-white/55">
                    Refunds are attributed to the original sale date. Stripe
                    fees use actual USD balance transactions. Missing costs stay
                    blank until entered.
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full min-w-[1000px] text-left text-sm">
                      <thead className="bg-white/5 text-white/50">
                        <tr>
                          {[
                            "Date (UTC)",
                            "Orders",
                            "Gross sales",
                            "Refunds",
                            "Stripe fees",
                            "Ad spend",
                            "Fulfillment",
                            "Net profit",
                          ].map((h) => (
                            <th key={h} className="p-4 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.daily.map((d) => (
                          <tr key={d.day} className="border-t border-white/10">
                            <td className="p-4">
                              <button
                                className="underline decoration-white/25 underline-offset-4"
                                onClick={() => {
                                  setCostDay(d.day);
                                  setSpend(
                                    d.ad_spend == null
                                      ? ""
                                      : String(d.ad_spend / 100),
                                  );
                                  setFulfillment(
                                    d.fulfillment == null
                                      ? ""
                                      : String(d.fulfillment / 100),
                                  );
                                  setNote(d.note || "");
                                }}
                              >
                                {d.day}
                              </button>
                            </td>
                            <td className="p-4">{d.orders}</td>
                            {[
                              d.gross,
                              d.refunds,
                              d.fees,
                              d.ad_spend,
                              d.fulfillment,
                              d.profit,
                            ].map((v, i) => (
                              <td
                                key={i}
                                className={`p-4 ${v == null ? "text-white/30" : ""}`}
                              >
                                {amount(v)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <form
                    onSubmit={saveCosts}
                    className="mt-7 rounded-xl border border-white/10 bg-white/[.03] p-5"
                  >
                    <h3 className="mb-4 font-medium">Record Astro Map costs</h3>
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="grid gap-2 text-xs text-white/60">
                        Date (UTC)
                        <input
                          required
                          type="date"
                          value={costDay}
                          onChange={(e) => setCostDay(e.target.value)}
                          className={input}
                        />
                      </label>
                      <label className="grid gap-2 text-xs text-white/60">
                        Ad spend (USD)
                        <input
                          required
                          type="number"
                          min="0"
                          step="0.01"
                          value={spend}
                          onChange={(e) => setSpend(e.target.value)}
                          className={`${input} w-36`}
                        />
                      </label>
                      <label className="grid gap-2 text-xs text-white/60">
                        Fulfillment costs (USD)
                        <input
                          required
                          type="number"
                          min="0"
                          step="0.01"
                          value={fulfillment}
                          onChange={(e) => setFulfillment(e.target.value)}
                          className={`${input} w-36`}
                        />
                      </label>
                      <label className="grid gap-2 text-xs text-white/60">
                        Note
                        <input
                          maxLength={1000}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          className={input}
                        />
                      </label>
                      <button
                        disabled={saving}
                        className={`${button} bg-rose-600`}
                      >
                        {saving ? "Saving…" : "Save costs"}
                      </button>
                    </div>
                    <p className="mt-3 text-xs text-white/40">
                      Enter only costs belonging to Astro Map. Enter 0
                      explicitly for days with no costs.
                    </p>
                  </form>
                </>
              )}
              <div className="mt-8 flex flex-wrap gap-8 border-t border-white/10 pt-5 text-sm text-white/50">
                <span>{report.awaitingReview} paid reports in preparation</span>
                <span className={report.deliveryIssues ? "text-amber-300" : ""}>
                  {report.deliveryIssues} email issues requiring attention
                </span>
              </div>
            </>
          )
        )}
        <p className="mt-8 text-xs text-white/35">
          Astro Map data is excluded from all other workspaces and consolidated
          totals. A dash means unavailable, not zero.
        </p>
        {selected && (
          <OrderDetail
            id={selected}
            close={() => {
              setSelected(null);
              setRefresh((n) => n + 1);
            }}
          />
        )}
      </div>
    </main>
  );
}
function OrderDetail({ id, close }: { id: string; close: () => void }) {
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [notSent, setNotSent] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api(new URLSearchParams({ order: id })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load order.");
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  async function mutate(body: Record<string, unknown> | FormData) {
    setBusy(true);
    setError("");
    try {
      await action(body);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  }
  async function download(kind: "invoice" | "report") {
    setBusy(true);
    setError("");
    try {
      if (kind === "report") {
        const r = await api(
          new URLSearchParams({ order: id, download: "report" }),
        );
        window.open(r.url, "_blank", "noopener,noreferrer");
      } else {
        const r = await fetch(
          `/api/admin/us-astro-map?order=${id}&download=invoice`,
          { headers: auth() },
        );
        if (!r.ok) throw new Error("Unable to download receipt.");
        const url = URL.createObjectURL(await r.blob()),
          link = document.createElement("a");
        link.href = url;
        link.download = `${data?.invoice?.number || id}.pdf`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to open file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Astro Map order"
    >
      <div className="mx-auto max-w-4xl rounded-2xl border border-white/15 bg-[#101827] p-5 sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Astro Map order</h2>
            <p className="mt-1 font-mono text-xs text-white/45">{id}</p>
          </div>
          <button className={button} aria-label="Close order" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {error && (
          <p role="alert" className="mb-5 text-sm text-red-300">
            {error}
          </p>
        )}
        {!data ? (
          <p className="py-12 text-white/50">Loading order…</p>
        ) : (
          <>
            <div className="mb-7 grid gap-5 sm:grid-cols-2">
              <div>
                <p className="font-semibold">{data.order.customer_name}</p>
                <p className="text-sm text-white/65">
                  {data.order.customer_email}
                </p>
                <p className="mt-2 text-sm">
                  {money(data.order.amount_cents)} · {data.order.payment_status}
                  {data.order.refunded_cents > 0
                    ? ` · ${money(data.order.refunded_cents)} refunded`
                    : ""}
                </p>
              </div>
              <div className="text-sm text-white/55">
                <p>Created: {dateTime(data.order.created_at)}</p>
                <p>Paid: {dateTime(data.order.paid_at)}</p>
                <p>Report due: {dateTime(reportDue(data.order))}</p>
              </div>
            </div>
            <div className="mb-7 flex flex-wrap gap-2">
              <button
                className={button}
                disabled={busy}
                onClick={() => void mutate({ action: "reconcile", order: id })}
              >
                <RefreshCw size={15} />
                Check Stripe payment
              </button>
              {data.invoice && (
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void download("invoice")}
                >
                  <Download size={15} />
                  Receipt {data.invoice.number}
                </button>
              )}
            </div>
            <h3 className="mb-4 text-lg font-medium">
              Automatic report generation
            </h3>
            <div className="mb-7 rounded-xl border border-white/10 p-5">
              <p className="mb-4 text-sm text-white/60">
                Generation starts after verified payment and confirmed birth details.
                It calculates the planetary map and creates the PDF. A validated report is emailed
                automatically. Files and jobs stay private in this workspace.
              </p>
              {awaitingBirthDetails(data.order) && <p className="mb-4 rounded-lg bg-amber-500/10 p-4 text-sm text-amber-200">Waiting for the customer to confirm their birth details. Their payment confirmation email includes a secure link to complete this step. Report generation and report delivery are blocked until confirmation.</p>}
              {data.order.birth_details && <div className="mb-4 rounded-lg bg-white/5 p-4 text-sm"><p className="mb-2 font-medium">Confirmed report inputs · {dateTime(data.order.birth_details_confirmed_at || null)}</p>{data.order.birth_details.fullName && <p>Full name: {data.order.birth_details.fullName}</p>}<p>{data.order.birth_details.birthPlace}</p><p>{data.order.birth_details.birthDate} · {data.order.birth_details.birthTime}{data.order.birth_details.unknownTime ? " (time unknown; default used)" : ""}</p></div>}
              {data.generation && (
                <div className="mb-4 rounded-lg bg-white/5 p-4 text-sm">
                  <p className="font-medium">
                    {data.generation.status === "ready"
                      ? "Report generated and email queued"
                      : `${data.generation.status} / ${data.generation.stage}`}
                  </p>
                  <p className="mt-1 text-white/50">
                    Attempt {data.generation.attempts} · Updated{" "}
                    {dateTime(data.generation.updated_at)}
                  </p>
                  {data.generation.last_error && (
                    <p className="mt-2 text-amber-300">
                      {data.generation.last_error}
                    </p>
                  )}
                  {data.generation.status === "queued" &&
                    data.generation.attempts > 0 && (
                      <p className="mt-2 text-white/60">
                        Automatic retry:{" "}
                        {dateTime(data.generation.next_attempt_at)}
                      </p>
                    )}
                  {data.generation.status === "failed" && (
                    <button
                      className={`${button} mt-3`}
                      disabled={busy}
                      onClick={() =>
                        void mutate({ action: "retry-generation", order: id })
                      }
                    >
                      <RefreshCw size={15} />
                      Retry automatic generation
                    </button>
                  )}
                </div>
              )}
              {data.asset && (
                <div className="mb-4">
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => void download("report")}
                  >
                    <ExternalLink size={15} />
                    View generated PDF
                  </button>
                </div>
              )}
              {data.order.review_status === "approved" && (
                <p className="mb-4 text-sm text-emerald-300">
                  Report ready. Delivery status is shown below.
                </p>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-white/50">
                  Manual recovery tools (optional)
                </summary>
                <div className="mt-4">
                  {data.order.payment_status === "paid" &&
                    data.order.review_status === "pending" &&
                    !data.order.refunded_cents && (
                      <label className={`${button} cursor-pointer`}>
                        <Upload size={15} />
                        Upload PDF (max 3 MiB)
                        <input
                          className="sr-only"
                          type="file"
                          accept="application/pdf,.pdf"
                          disabled={busy}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const form = new FormData();
                            form.set("order", id);
                            form.set("file", file);
                            setReviewed(false);
                            void mutate(form);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  {data.asset && (
                    <div className="mt-4">
                      <p className="mb-3 text-xs text-white/45">
                        PDF · {(data.asset.size_bytes / 1024).toFixed(0)} KB ·
                        Saved {dateTime(data.asset.uploaded_at)}
                      </p>
                      <button
                        className={button}
                        disabled={busy}
                        onClick={() => void download("report")}
                      >
                        <ExternalLink size={15} />
                        View saved report
                      </button>
                    </div>
                  )}
                  {data.order.review_status === "approved" ? (
                    <p className="mt-4 text-sm text-emerald-300">
                      Report approved. The email worker will send the approved
                      PDF.
                    </p>
                  ) : (
                    data.asset && (
                      <>
                        <label className="my-4 flex items-start gap-2 text-sm text-white/60">
                          <input
                            type="checkbox"
                            checked={reviewed}
                            onChange={(e) => setReviewed(e.target.checked)}
                          />
                          I reviewed this report and confirmed it belongs to
                          this customer.
                        </label>
                        <textarea
                          aria-label="Review note"
                          placeholder="Review note (optional)"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          maxLength={2000}
                          className={`${input} mb-4 w-full`}
                        />
                        <button
                          disabled={
                            busy || !reviewed || !!data.order.refunded_cents
                          }
                          className={`${button} bg-rose-600`}
                          onClick={() =>
                            void mutate({ action: "approve", order: id, note })
                          }
                        >
                          Approve report & queue email
                        </button>
                      </>
                    )
                  )}
                </div>
              </details>
            </div>
            <h3 className="mb-4 text-lg font-medium">Email delivery</h3>
            <div className="mb-7 grid gap-3">
              {data.deliveries.map((d) => (
                <div
                  key={d.id}
                  className="rounded-xl border border-white/10 p-4"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong className="capitalize">{d.kind}</strong>
                    <span
                      className={
                        ["failed", "needs_review"].includes(d.status)
                          ? "text-amber-300"
                          : "text-white/60"
                      }
                    >
                      {d.status}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-white/45">
                    Submitted: {dateTime(d.submitted_at)} · Delivered:{" "}
                    {dateTime(d.delivered_at)}
                  </p>
                  {d.last_error && (
                    <p className="mt-2 text-sm text-amber-200">
                      {d.last_error}
                    </p>
                  )}
                  {["accepted", "needs_review", "failed"].includes(
                    d.status,
                  ) && (
                    <button
                      disabled={busy}
                      className={`${button} mt-3`}
                      onClick={() =>
                        void mutate({
                          action: "email-status",
                          order: id,
                          delivery: d.id,
                        })
                      }
                    >
                      Check provider status
                    </button>
                  )}
                  {["needs_review", "failed"].includes(d.status) && (
                    <div className="mt-4">
                      <label className="mb-3 flex items-start gap-2 text-sm text-white/60">
                        <input
                          type="checkbox"
                          checked={notSent}
                          onChange={(e) => setNotSent(e.target.checked)}
                        />
                        I checked Brevo and confirmed this message was not sent.
                      </label>
                      <button
                        className={button}
                        disabled={busy || !notSent}
                        onClick={() =>
                          void mutate({
                            action: "retry-email",
                            order: id,
                            delivery: d.id,
                            confirmedNotSent: true,
                          })
                        }
                      >
                        Queue email retry
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {!data.deliveries.length && (
                <p className="text-sm text-white/40">
                  Delivery is queued only after Stripe confirms payment.
                </p>
              )}
            </div>
            <h3 className="mb-4 text-lg font-medium">Customer quiz answers</h3>
            <dl className="divide-y divide-white/10">
              {quizSteps
                .filter((s) => s.kind !== "info")
                .map((s) => (
                  <div key={s.id} className="grid gap-2 py-3 sm:grid-cols-2">
                    <dt className="text-sm text-white/45">
                      {s.title}
                      {s.statement && (
                        <span className="block text-xs">{s.statement}</span>
                      )}
                    </dt>
                    <dd className="text-sm">
                      {Array.isArray(data.order.answers?.[s.id])
                        ? (data.order.answers![s.id] as string[]).join(", ")
                        : data.order.answers?.[s.id] || "—"}
                    </dd>
                  </div>
                ))}
            </dl>
          </>
        )}
      </div>
    </div>
  );
}
