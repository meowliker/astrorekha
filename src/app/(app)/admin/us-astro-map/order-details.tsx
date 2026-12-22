"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, RefreshCw, Upload } from "lucide-react";
import {
  mapOrderStage,
  stageStyle,
  type Detail,
  awaitingBirthDetails,
  reportDue,
} from "@/lib/astro-map/admin-orders";
import { istDateTime as dateTime, scheduledReportTime } from "@/lib/astro-map/admin-metrics";
import { api, action, auth } from "./admin-client";
import {
  attachmentsForPlan,
  type AstroMapReportKind,
} from "@/lib/astro-map/report-delivery-template";
import { mapPlanName, money, quizSteps } from "@/lib/astro-map/catalog";
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-4 py-2.5 text-sm hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed";
const input =
  "rounded-lg border border-white/15 bg-[#111827] px-3 py-2 text-sm text-white [color-scheme:dark]";

export function AstroMapOrderDetail({ id }: { id: string }) {
  const router = useRouter();
  const request = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [notSent, setNotSent] = useState("");

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const result = await api(new URLSearchParams({ order: id }), controller.signal);
      if (!controller.signal.aborted) {
        setData(result);
        setError("");
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e && typeof e === "object" && "status" in e && (e.status === 401 || e.status === 403)) {
        setData(null);
        if (e.status === 401) router.replace("/admin/login");
      }
      setError(e instanceof Error ? e.message : "Unable to load order.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [id, router]);
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);
  useEffect(() => {
    if (busy || error) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    return () => clearInterval(timer);
  }, [load, busy, error]);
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

  async function openPdf(kind: AstroMapReportKind | "invoice", download = false) {
    setBusy(true);
    setError("");
    const preview = download ? null : window.open("about:blank", "_blank");
    if (preview) preview.opener = null;
    try {
      if (!download && !preview) throw new Error("Allow pop-ups to preview PDFs.");
      if (kind !== "invoice") {
        const result = await api(new URLSearchParams({ order: id, download: "report", kind }));
        preview?.location.replace(result.url);
        return;
      }
      const response = await fetch("/api/admin/us-astro-map?order=" + id + "&download=invoice", {
        headers: auth(),
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Unable to load invoice.");
      const url = URL.createObjectURL(await response.blob());
      if (preview) preview.location.replace(url);
      else {
        const link = document.createElement("a");
        link.href = url;
        link.download = (data?.invoice?.number || id) + ".pdf";
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      preview?.close();
      setError(e instanceof Error ? e.message : "Unable to open file.");
    } finally {
      setBusy(false);
    }
  }
  const order = data?.order;
  const purchased = attachmentsForPlan(order?.plan_id);
  const stage = order && data ? mapOrderStage(order, data) : null;
  const invoice = data?.invoice?.snapshot;
  const report = data?.deliveries.find((d) => d.kind === "report");
  const confirmation = data?.deliveries.find((d) => d.kind === "confirmation");
  const canUpload =
    order?.payment_status === "paid" &&
    order.payment_mode === "live" &&
    order.environment === "production" &&
    !order.refunded_cents &&
    !order.report_bundle_approved_at &&
    !awaitingBirthDetails(order);
  const scheduledAt =
    report?.scheduled_at ||
    (order && !order.refunded_cents && order.payment_mode === "live"
      ? scheduledReportTime(order.paid_at)
      : null);
  return (
    <main className="min-h-screen bg-[#0A0E1A] text-white [color-scheme:dark]">
      <header className="border-b border-white/10 bg-[#111827]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={"/admin/us-astro-map/orders"}
              aria-label="Back to Astro Map orders"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-white/15 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold">
                {order?.birth_details?.fullName || order?.customer_name || "Astro Map order"}
              </h1>
              <p className="truncate text-xs text-white/45">{id}</p>
            </div>
            {stage && (
              <span
                className={`hidden rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${stageStyle[stage.id]}`}
              >
                {stage.label}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-50"
            aria-label="Refresh order"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6">
        {loading && !order && (
          <div className="py-24 text-center text-white/50">
            <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-primary" />
            Loading order…
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/25 bg-red-500/10 px-5 py-4 text-red-200"
          >
            {error}
            <button type="button" className="ml-4 underline" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {data && order && (
          <div className="overflow-hidden rounded-xl border border-white/10 bg-[#141C2E]">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 px-5 py-5">
              <div>
                <h2 className="text-lg font-medium">Personalized Astro Map</h2>
                <p className="mt-1 text-sm text-white/50">
                  Reports, invoice and email delivery · All times in IST
                </p>
              </div>
              {stage && (
                <div className="text-right">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${stageStyle[stage.id]}`}
                  >
                    {stage.label}
                  </span>
                  <p className="mt-2 text-xs text-white/40">{stage.detail}</p>
                </div>
              )}
            </div>
            <div className="p-5">
              <section className="text-sm">
                <h2 className="font-medium">Invoice</h2>
                <article className="mt-4 rounded-xl border border-white/10 bg-[#1A2235] p-5">
                  <div className="flex flex-wrap justify-between gap-4">
                    <div>
                      <h3 className="font-medium">{data.invoice?.number || "Order summary"}</h3>
                      <p className="mt-2 break-all text-white/60">
                        {order.birth_details?.fullName || order.customer_name} · {order.customer_email}
                      </p>
                      {data.invoice && (
                        <p className="mt-1 text-xs text-white/60">
                          {dateTime(data.invoice.issued_at)} · {id}
                        </p>
                      )}
                    </div>
                    <div>
                      <p>{money(order.amount_cents)}</p>
                      {confirmation && (
                        <p className="mt-2 text-xs text-white/60">
                          Confirmation email · {confirmation.status.replaceAll("_", " ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <dl className="mt-5 grid gap-4 border-t border-white/10 pt-5 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ["Customer name", order.birth_details?.fullName || order.customer_name],
                      ["Email", order.customer_email],
                      ["Order reference", id],
                      ["Package", mapPlanName(order.plan_id)],
                      ["Ordered at", dateTime(order.created_at)],
                      [
                        "Payment",
                        order.environment + " · " + order.payment_mode + " · " + order.payment_status,
                      ],
                      ["Paid at", dateTime(order.paid_at)],
                      [
                        report?.scheduled_at ? "Scheduled delivery" : "Target delivery",
                        dateTime(scheduledAt),
                      ],
                      ["Submitted at", dateTime(report?.submitted_at)],
                      ["Delivered at", dateTime(report?.delivered_at)],
                      ["Delivery deadline", dateTime(reportDue(order))],
                      ["Reports approved", dateTime(order.report_bundle_approved_at)],
                      ["Refunds", money(order.refunded_cents)],
                    ].map(([key, value]) => (
                      <div key={key}>
                        <dt className="text-xs text-white/45">{key}</dt>
                        <dd className="mt-1 break-words text-white/80">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-5 border-t border-white/10 pt-4">
                    <h4 className="font-medium text-white/80">Price breakdown</h4>
                    <ul className="mt-2 divide-y divide-white/[0.07] text-white/65">
                      {purchased.map((item) => (
                        <li key={item.kind} className="flex justify-between gap-3 py-3">
                          <span>{item.title}</span>
                          <span>
                            {money(
                              item.kind === "astrocartography"
                                ? (invoice?.subtotal_cents ?? order.amount_cents)
                                : 0,
                            )}
                          </span>
                        </li>
                      ))}
                      {!!invoice?.discount_cents && (
                        <li className="flex justify-between py-3">
                          Discount {invoice.promotion_code}
                          <span>−{money(invoice.discount_cents)}</span>
                        </li>
                      )}
                      {!!invoice?.tax_cents && (
                        <li className="flex justify-between py-3">
                          Tax<span>{money(invoice.tax_cents)}</span>
                        </li>
                      )}
                    </ul>
                    <p className="mt-3 text-right font-semibold text-white/85">
                      Total paid {money(order.paid_at ? order.amount_cents : 0)}
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {data.invoice &&
                      [false, true].map((download) => (
                        <button
                          key={String(download)}
                          disabled={busy}
                          onClick={() => void openPdf("invoice", download)}
                          className="rounded border border-primary/40 px-3 py-2 text-primary disabled:opacity-40"
                        >
                          {download ? "Download PDF" : "View invoice"}
                        </button>
                      ))}
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() => void mutate({ action: "reconcile", order: id })}
                    >
                      Check Stripe payment
                    </button>
                  </div>
                </article>
              </section>
              <section className="mt-7 border-t border-white/10 py-7 text-sm">
                <h2 className="font-medium">Buyer&apos;s confirmed answers</h2>
                <p className="mt-1 text-xs text-white/45">
                  {order.birth_details_confirmed_at
                    ? "Confirmed " + dateTime(order.birth_details_confirmed_at)
                    : "Quiz responses"}
                </p>
                {awaitingBirthDetails(data.order) && (
                  <p className="mb-4 rounded-lg bg-amber-500/10 p-4 text-sm text-amber-200">
                    Waiting for the customer to confirm their birth details. Their payment confirmation email
                    includes a secure link to complete this step. Report generation and report delivery are
                    blocked until confirmation.
                  </p>
                )}

                {order.birth_details && (
                  <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                    {[
                      ["Full name", order.birth_details.fullName],
                      ["Place of birth", order.birth_details.birthPlace],
                      ["Date of birth", order.birth_details.birthDate],
                      [
                        "Time of birth",
                        order.birth_details.birthTime +
                          (order.birth_details.unknownTime ? " (default time)" : ""),
                      ],
                    ].map(([key, value]) => (
                      <div key={key}>
                        <dt className="text-xs text-white/45">{key}</dt>
                        <dd className="mt-1 text-white/80">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <details className="mt-5">
                  <summary className="cursor-pointer text-white/65 hover:text-white">
                    Original quiz answers
                  </summary>
                  <dl className="divide-y divide-white/10">
                    {quizSteps
                      .filter((s) => s.kind !== "info")
                      .map((s) => (
                        <div key={s.id} className="grid gap-2 py-3 sm:grid-cols-2">
                          <dt className="text-sm text-white/45">
                            {s.title}
                            {s.statement && <span className="block text-xs">{s.statement}</span>}
                          </dt>
                          <dd className="text-sm">
                            {Array.isArray(data.order.answers?.[s.id])
                              ? (data.order.answers![s.id] as string[]).join(", ")
                              : data.order.answers?.[s.id] || "—"}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </details>
              </section>
              <section className="border-t border-white/10 py-7 text-sm">
                <h2 className="mb-4 font-medium">Prepare &amp; review</h2>
                {data.generation && (
                  <div className="mb-4 rounded-lg bg-white/5 p-4 text-sm">
                    <p className="font-medium">
                      {data.generation.status === "ready"
                        ? "All purchased reports generated"
                        : `${data.generation.status} / ${data.generation.stage}`}
                    </p>
                    <p className="mt-1 text-white/50">
                      Attempt {data.generation.attempts} · Updated {dateTime(data.generation.updated_at)}
                    </p>
                    {data.generation.last_error && (
                      <p className="mt-2 text-amber-300">{data.generation.last_error}</p>
                    )}
                    {data.generation.status === "queued" && data.generation.attempts > 0 && (
                      <p className="mt-2 text-white/60">
                        Automatic retry: {dateTime(data.generation.next_attempt_at)}
                      </p>
                    )}
                    {data.generation.status === "failed" && canUpload && (
                      <button
                        className={`${button} mt-3`}
                        disabled={busy}
                        onClick={() => void mutate({ action: "retry-generation", order: id })}
                      >
                        <RefreshCw size={15} />
                        Retry automatic generation
                      </button>
                    )}
                  </div>
                )}

                <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
                  {purchased.map((item) => {
                    const file = data.files.find((f) => f.kind === item.kind);
                    return (
                      <div key={item.kind} className="flex flex-wrap items-center gap-3 py-4">
                        <span className="w-52">{item.title}</span>
                        <span className="flex-1 text-xs text-white/50">
                          {file
                            ? Math.ceil(file.size_bytes / 1024) + " KB · " + dateTime(file.uploaded_at)
                            : "Waiting"}
                        </span>
                        {file && (
                          <button className={button} disabled={busy} onClick={() => void openPdf(item.kind)}>
                            View PDF
                          </button>
                        )}
                        {canUpload && (
                          <label className={button + " cursor-pointer"}>
                            <Upload size={15} />
                            Upload PDF
                            <input
                              className="sr-only"
                              type="file"
                              accept="application/pdf,.pdf"
                              disabled={busy}
                              onChange={(event) => {
                                const file = event.target.files?.[0];
                                if (!file) return;
                                const body = new FormData();
                                body.set("order", id);
                                body.set("kind", item.kind);
                                body.set("file", file);
                                setReviewed(false);
                                void mutate(body);
                                event.target.value = "";
                              }}
                            />
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
                {canUpload && (
                  <div className="mt-4">
                    <p className="text-xs text-white/50">Maximum 3 MiB per file and 6 MiB combined.</p>
                    <label className="my-4 flex gap-2 text-white/70">
                      <input
                        type="checkbox"
                        checked={reviewed}
                        onChange={(e) => setReviewed(e.target.checked)}
                      />
                      I reviewed all purchased reports and confirmed they belong to this customer.
                    </label>
                    <textarea
                      className={input + " mb-4 w-full"}
                      placeholder="Review note (optional)"
                      aria-label="Review note"
                      maxLength={2000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <button
                      className={button + " bg-primary"}
                      disabled={
                        busy ||
                        !reviewed ||
                        data.files.length !== purchased.length ||
                        data.files.reduce((n, f) => n + f.size_bytes, 0) > 6 * 1024 * 1024
                      }
                      onClick={() => void mutate({ action: "approve", order: id, note })}
                    >
                      Approve collection &amp; queue email
                    </button>
                  </div>
                )}
              </section>
              <h3 className="mb-4 text-lg font-medium">Email delivery</h3>
              <div className="mb-7 grid gap-3">
                {data.deliveries.map((d) => (
                  <div key={d.id} className="rounded-xl border border-white/10 p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong className="capitalize">{d.kind}</strong>
                      <span
                        className={
                          ["failed", "needs_review"].includes(d.status) ? "text-amber-300" : "text-white/60"
                        }
                      >
                        {d.status}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-white/45">
                      Scheduled: {dateTime(d.scheduled_at)} · Submitted: {dateTime(d.submitted_at)} ·
                      Delivered: {dateTime(d.delivered_at)}
                    </p>
                    {d.last_error && <p className="mt-2 text-sm text-amber-200">{d.last_error}</p>}
                    {["accepted", "needs_review", "failed"].includes(d.status) && (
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
                    {d.status === "failed" && !d.submitted_at && (
                      <div className="mt-4">
                        <label className="mb-3 flex items-start gap-2 text-sm text-white/60">
                          <input
                            type="checkbox"
                            checked={notSent === d.id}
                            onChange={(e) => setNotSent(e.target.checked ? d.id : "")}
                          />
                          I corrected the preparation error. This email was never submitted.
                        </label>
                        <button
                          className={button}
                          disabled={busy || notSent !== d.id}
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
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
