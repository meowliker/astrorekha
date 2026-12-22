import crypto from "node:crypto";
import { ASTRO_MAP_BUCKET, reportsForPlan } from "./catalog";
import { database } from "./server";
import { needsBirthDetails } from "./birth-details";
import { receiptAccessUrl } from "./receipt-access";
import { getOrder, type MapOrder } from "./payments";
import { buildAstroMapConfirmation, generateAstroMapConfirmationInvoice, type AstroMapConfirmationInvoice } from "./confirmation-template";
import { buildAstroMapReportDelivery, type AstroMapReportKind } from "./report-delivery-template";
type Delivery = {
  id: string;
  order_id: string;
  kind: "confirmation" | "report";
  status: string;
  lease_id: string;
  submitted_at: string | null;
  provider_message_id: string | null;
};
function headers() {
  if (!process.env.BREVO_API_KEY) throw new Error("Email provider unavailable");
  return {
    "api-key": process.env.BREVO_API_KEY,
    "Content-Type": "application/json",
  };
}
/** Render only from the immutable paid invoice snapshot, never today's catalog price. */
async function confirmationInput(order: MapOrder): Promise<AstroMapConfirmationInvoice> {
  const result = await database().from("us_astro_map_invoices").select("*").eq("order_id", order.id).single();
  if (result.error || !result.data) throw new Error("Invoice unavailable");
  const i = result.data, s = i.snapshot;
  if (order.payment_status !== "paid" || (s.plan_id ?? null) !== (order.plan_id ?? null) || s.amount_cents !== order.amount_cents || s.currency !== order.currency || s.email !== order.customer_email)
    throw new Error("Invoice does not match the verified order");
  // Older issued invoices retain their number and original paid amount. Never invent a historic discount.
  return {
    planId: s.plan_id, number: i.number, orderId: order.id, customerName: s.name, customerEmail: s.email,
    paidAt: i.issued_at, detailsConfirmedAt: order.birth_details_confirmed_at || (order.birth_details_required ? null : order.paid_at),
    currency: s.currency, subtotalCents: s.subtotal_cents ?? s.amount_cents,
    discountCents: s.discount_cents ?? 0, taxCents: s.tax_cents ?? 0,
    totalCents: s.amount_cents, promotionCode: s.promotion_code ?? null, paymentStatus: "paid",
    orderUrl: needsBirthDetails(order) ? receiptAccessUrl(order.id) : `https://astrorekha.com/us/astro-map/payment?order=${order.id}`,
  };
}
export async function invoicePdf(orderId: string) {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Order unavailable");
  return generateAstroMapConfirmationInvoice(await confirmationInput(order));
}
/** Each attachment must belong to this order's immutable confirmed inputs and match its stored checksum. */
export async function reportAttachments(order: MapOrder) {
  const db = database();
  const assets = await db.from("us_astro_map_report_files").select("*").eq("order_id", order.id);
  const kinds = reportsForPlan(order.plan_id);
  if (assets.error || assets.data?.length !== kinds.length || !kinds.every(kind => assets.data.some(asset => asset.kind === kind))) throw new Error("Complete report collection unavailable");
  const confirmed = order.birth_details_confirmed_at || order.paid_at;
  if (!confirmed || assets.data.reduce((sum, a) => sum + a.size_bytes, 0) > 6 * 1024 * 1024)
    throw new Error("Invalid report collection");
  return Promise.all(assets.data.map(async (asset) => {
    if (asset.order_id !== order.id || !asset.storage_path.startsWith(`${order.id}/`) || asset.storage_path.includes("..") || Date.parse(asset.input_confirmed_at) !== Date.parse(confirmed))
      throw new Error("Report input or ownership mismatch");
    const file = await db.storage.from(ASTRO_MAP_BUCKET).download(asset.storage_path);
    if (file.error || !file.data) throw new Error("Report unavailable");
    const buffer = Buffer.from(await file.data.arrayBuffer());
    if (buffer.length !== asset.size_bytes || crypto.createHash("sha256").update(buffer).digest("hex") !== asset.sha256)
      throw new Error("Report checksum mismatch");
    return { kind: asset.kind as AstroMapReportKind, buffer };
  }));
}
async function patch(job: Delivery, data: Record<string, unknown>) {
  const r = await database()
    .from("us_astro_map_deliveries")
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq("id", job.id)
    .eq("lease_id", job.lease_id)
    .eq("status", job.status)
    .select("id");
  if (r.error || r.data?.length !== 1) throw new Error("Unable to checkpoint delivery");
}
/** Never retry an ambiguous POST. Recovery first reads provider events using a unique delivery tag. */
export async function reconcileDelivery(job: Delivery) {
  const url = new URL("https://api.brevo.com/v3/smtp/statistics/events");
  url.search = new URLSearchParams({
    tags: `am_${job.id}`,
    limit: "100",
    days: "30",
  }).toString();
  const response = await fetch(url, {
    headers: headers(),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Email status unavailable");
  const data = await response.json();
  const events = (data.events || []).filter(
    (e: { tag?: string; tags?: string[] }) =>
      e.tag?.split(",").includes(`am_${job.id}`) ||
      e.tags?.includes(`am_${job.id}`),
  );
  const delivered = events.find(
    (e: { event: string }) => e.event === "delivered",
  );
  const failure = events.find((e: { event: string }) =>
    ["hard_bounce", "blocked", "invalid_email", "error"].includes(e.event),
  );
  const sent = events.find((e: { messageId?: string }) => e.messageId);
  if (delivered)
    await patch(job, {
      status: "delivered",
      provider_message_id: delivered.messageId,
      delivered_at: delivered.date || new Date().toISOString(),
      last_error: null,
    });
  else if (failure)
    await patch(job, {
      status: "failed",
      last_error: `Provider reported ${failure.event}`,
      provider_message_id: failure.messageId || job.provider_message_id,
    });
  else if (sent)
    await patch(job, {
      status: "accepted",
      provider_message_id: sent.messageId,
      last_error: null,
    });
  // Absence of an event does not prove non-delivery. Leave needs_review unchanged.
}
export async function runDeliveries() {
  if (process.env.VERCEL_ENV !== "production")
    return { sent: 0, reconciled: 0, skipped: "Preview delivery disabled" };
  headers();
  const db = database();
  // Fail before claiming or changing a job if code arrives ahead of its migration.
  const schema = await db.rpc("us_astro_map_email_pipeline_version");
  if (schema.error || schema.data !== 2) throw new Error("Email pipeline migration is required");
  let sent = 0,
    reconciled = 0,
    failures = 0;
  const pending = await db
    .from("us_astro_map_deliveries")
    .select("*")
    .in("status", ["accepted", "needs_review"])
    .order("updated_at")
    .limit(3);
  if (pending.error) throw new Error("Delivery queue unavailable");
  await Promise.all(
    (pending.data || []).map(async (job) => {
      try {
        await reconcileDelivery(job);
        reconciled++;
      } catch {
        failures++;
      } finally {
        await db
          .from("us_astro_map_deliveries")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", job.id);
      }
    }),
  );
  for (let n = 0; n < 2; n++) {
    const claim = await db.rpc("claim_us_astro_map_delivery");
    if (claim.error) throw new Error("Unable to claim delivery");
    const job = claim.data?.[0] as Delivery | undefined;
    if (!job) break;
    let submitted = false;
    try {
      const order = await getOrder(job.order_id);
      if (
        !order ||
        order.payment_status !== "paid" ||
        order.environment !== "production" ||
        order.payment_mode !== "live" ||
        order.refunded_cents > 0 ||
        (job.kind === "report" && (!order.report_bundle_approved_at || needsBirthDetails(order)))
      ) {
        await patch(job, { status: "cancelled" });
        continue;
      }
      const report = job.kind === "report";
      const rendered = report
        ? buildAstroMapReportDelivery({
            planId: order.plan_id,
            customerName: order.birth_details?.fullName || order.customer_name,
            customerEmail: order.customer_email, orderId: order.id,
          }, await reportAttachments(order))
        : buildAstroMapConfirmation(await confirmationInput(order));
      const attachments = "attachments" in rendered ? rendered.attachments : [rendered.attachment];
      const payload = {
        sender: {
          email: process.env.BREVO_SENDER_EMAIL || "team@astrorekha.com",
          name: process.env.BREVO_SENDER_NAME || "AstroRekha",
        },
        to: [{ email: order.customer_email, name: order.birth_details?.fullName || order.customer_name }],
        subject: rendered.subject,
        htmlContent: rendered.html,
        textContent: rendered.text,
        attachment: attachments.map(a => ({ name: a.filename, content: a.buffer.toString("base64") })),
        batchId: job.id,
        headers: { idempotencyKey: job.id },
        tags: ["us_astro_map", `am_${job.id}`],
      };
      const body = JSON.stringify(payload);
      const barrier = await db.rpc("begin_us_astro_map_delivery", { p_id: job.id, p_lease: job.lease_id });
      // A failed/ambiguous barrier never permits a POST. Another worker or reconciliation owns recovery.
      if (barrier.error || barrier.data !== true) { failures++; continue; }
      submitted = true;
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: headers(),
        body,
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        await patch(job, {
          status: "needs_review",
          last_error: `Email provider returned ${response.status}`,
        });
        failures++;
        continue;
      }
      const result = await response.json();
      if (typeof result.messageId !== "string")
        throw new Error("Unknown send result");
      await patch(job, {
        status: "accepted",
        provider_message_id: result.messageId,
        last_error: null,
      });
      sent++;
    } catch {
      failures++;
      await patch(job, {
        status: submitted ? "needs_review" : "failed",
        last_error: submitted
          ? "Send outcome unknown. Reconcile before retrying."
          : "Report or invoice could not be prepared. Review files and invoice before retrying.",
      }).catch(() => { /* Leave the durable lease for reconciliation; do not send again. */ });
    }
  }
  return { sent, reconciled, failures };
}
