import { attachmentsForPlan, type AstroMapReportKind } from "./report-delivery-template";
import { scheduledReportTime } from "./admin-metrics";

export type Order = {
  id: string;
  environment: string;
  payment_mode: string;
  ad_source?: string;
  customer_name: string;
  customer_email: string;
  amount_cents: number;
  plan_id?: string | null;
  payment_status: string;
  review_status: string;
  report_bundle_approved_at?: string | null;
  created_at: string;
  paid_at: string | null;
  delivery_due_at: string | null;
  refunded_cents: number;
  birth_details_required?: boolean;
  birth_details_confirmed_at?: string | null;
  birth_details?: {
    fullName?: string;
    birthDate: string;
    birthPlace: string;
    birthTime: string;
    unknownTime: boolean;
  } | null;
  us_astro_map_deliveries?: Delivery[];
  us_astro_map_report_files?: Detail["files"];
  us_astro_map_report_jobs?: {
    status: string;
    stage: string;
    last_error: string | null;
  } | null;
  answers?: Record<string, string | string[]>;
};
export const awaitingBirthDetails = (order: Order) =>
  order.birth_details_required && !order.birth_details_confirmed_at;
export const reportDue = (order: Order) =>
  awaitingBirthDetails(order)
    ? null
    : order.birth_details_confirmed_at
      ? new Date(Date.parse(order.birth_details_confirmed_at) + 24 * 3600000).toISOString()
      : order.delivery_due_at;
type Delivery = {
  id: string;
  kind: string;
  status: string;
  scheduled_at: string;
  submitted_at: string | null;
  delivered_at: string | null;
  last_error: string | null;
};
export type Detail = {
  files: { kind: AstroMapReportKind; size_bytes: number; uploaded_at: string }[];
  order: Order;
  asset: { size_bytes: number; uploaded_at: string } | null;
  invoice: {
    number: string;
    issued_at: string;
    snapshot?: {
      subtotal_cents?: number;
      discount_cents?: number;
      tax_cents?: number;
      promotion_code?: string;
    };
  } | null;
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

export const stageStyle = {
  ordered: "border-blue-400/25 bg-blue-400/10 text-blue-300",
  generated: "border-violet-400/25 bg-violet-400/10 text-violet-300",
  scheduled: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  delivered: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  failed: "border-red-400/25 bg-red-400/10 text-red-300",
  refunded: "border-slate-400/25 bg-slate-400/10 text-slate-300",
};

export function mapOrderStage(order: Order, details?: Detail) {
  const deliveries = details?.deliveries ?? order.us_astro_map_deliveries ?? [];
  const report = deliveries.find((d) => d.kind === "report");
  const confirmation = deliveries.find((d) => d.kind === "confirmation");
  const job = details?.generation ?? order.us_astro_map_report_jobs;
  const files = details?.files ?? order.us_astro_map_report_files ?? [];
  const stage = (id: keyof typeof stageStyle, label: string, detail: string, timestamp?: string | null) => ({
    id,
    label,
    detail,
    timestamp,
  });
  if (order.refunded_cents > 0)
    return stage(
      "refunded",
      order.refunded_cents === order.amount_cents ? "Refunded" : "Partially refunded",
      report?.status === "delivered" ? "Reports delivered" : "Delivery on hold",
      report?.delivered_at,
    );
  if (order.payment_status === "failed") return stage("failed", "Failed", "Payment failed");
  if (order.payment_status !== "paid")
    return stage("ordered", "Pending", "Awaiting payment", order.created_at);
  if (report?.status === "delivered")
    return stage("delivered", "Delivered", "Delivery confirmed", report.delivered_at);
  if (report && ["failed", "needs_review", "cancelled"].includes(report.status))
    return stage("failed", "Failed", report.last_error || "Report delivery needs attention");
  if (report?.status === "accepted" || report?.status === "sending")
    return stage(
      "scheduled",
      report.status === "accepted" ? "Sent" : "Sending",
      "Awaiting delivery confirmation",
      report.submitted_at,
    );
  if (job?.status === "failed" || job?.status === "cancelled")
    return stage("failed", "Failed", job.last_error || "Report generation stopped");
  if (confirmation && ["failed", "needs_review", "cancelled"].includes(confirmation.status))
    return stage("failed", "Failed", "Confirmation email needs attention");
  if (awaitingBirthDetails(order))
    return stage("ordered", "Ordered", "Awaiting birth details", order.paid_at);
  const ready = attachmentsForPlan(order.plan_id).every((r) => files.some((f) => f.kind === r.kind));
  if (ready && order.report_bundle_approved_at && report?.status === "queued")
    return stage(
      "scheduled",
      "Scheduled",
      "Automatic delivery",
      report.scheduled_at || scheduledReportTime(order.paid_at),
    );
  if (ready)
    return stage(
      "generated",
      "Generated",
      order.report_bundle_approved_at ? "Reports approved" : "Ready for review",
      order.report_bundle_approved_at,
    );
  return stage(
    "ordered",
    "Ordered",
    job?.status === "running" ? "Preparing reports" : "Payment confirmed",
    order.paid_at,
  );
}
