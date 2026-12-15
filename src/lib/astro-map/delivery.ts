import crypto from "node:crypto";
import { jsPDF } from "jspdf";
import { ASTRO_MAP_BUCKET, money } from "./catalog";
import { database } from "./server";
import { needsBirthDetails } from "./birth-details";
import { receiptAccessUrl } from "./receipt-access";
import { getOrder } from "./payments";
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
export async function invoicePdf(orderId: string) {
  const result = await database()
    .from("us_astro_map_invoices")
    .select("*")
    .eq("order_id", orderId)
    .single();
  if (result.error || !result.data) throw new Error("Invoice unavailable");
  const i = result.data,
    s = i.snapshot,
    doc = new jsPDF();
  doc.setFillColor("#E11D48");
  doc.rect(0, 0, 210, 38, "F");
  doc.setTextColor("#ffffff");
  doc.setFontSize(24);
  doc.text("AstroRekha", 20, 25);
  doc.setTextColor("#17213a");
  doc.setFontSize(20);
  doc.text("Payment receipt", 20, 58);
  doc.setFontSize(11);
  doc.text(`Receipt: ${i.number}`, 20, 72);
  doc.text(
    `Issued: ${new Date(i.issued_at).toLocaleDateString("en-US", { timeZone: "UTC" })} (UTC)`,
    20,
    80,
  );
  doc.text(doc.splitTextToSize(`Customer: ${s.name}`, 170), 20, 96);
  doc.text(doc.splitTextToSize(s.email, 170), 20, 112);
  doc.setDrawColor("#d9dfeb");
  doc.line(20, 125, 190, 125);
  doc.text("Personalized Astro Map Report", 20, 140);
  doc.text(money(s.amount_cents), 190, 140, { align: "right" });
  doc.line(20, 151, 190, 151);
  doc.setFontSize(15);
  doc.text("Total paid (USD)", 20, 166);
  doc.text(money(s.amount_cents), 190, 166, { align: "right" });
  doc.setFontSize(10);
  doc.text("One-time purchase. No recurring subscription.", 20, 184);
  doc.text(
    "Delivery: within 24 hours of confirming your birth details.",
    20,
    193,
  );
  doc.text(doc.splitTextToSize(`Order: ${orderId}`, 170), 20, 210);
  doc.text("Questions? team@astrorekha.com", 20, 230);
  doc.setTextColor("#666666");
  doc.text("For entertainment and self-reflection.", 20, 267);
  return {
    buffer: Buffer.from(doc.output("arraybuffer")),
    filename: `${i.number}.pdf`,
  };
}
async function reportAttachment(orderId: string) {
  const db = database(),
    asset = await db
      .from("us_astro_map_assets")
      .select("*")
      .eq("order_id", orderId)
      .single();
  if (asset.error || !asset.data) throw new Error("Report unavailable");
  const file = await db.storage
    .from(ASTRO_MAP_BUCKET)
    .download(asset.data.storage_path);
  if (file.error || !file.data) throw new Error("Report unavailable");
  const buffer = Buffer.from(await file.data.arrayBuffer());
  if (
    buffer.length !== asset.data.size_bytes ||
    crypto.createHash("sha256").update(buffer).digest("hex") !==
      asset.data.sha256
  )
    throw new Error("Report checksum mismatch");
  return { buffer, filename: `AstroRekha-Astro-Map-${orderId}.pdf` };
}
async function patch(job: Delivery, data: Record<string, unknown>) {
  const r = await database()
    .from("us_astro_map_deliveries")
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq("id", job.id)
    .eq("lease_id", job.lease_id);
  if (r.error) throw new Error("Unable to checkpoint delivery");
}
/** Never retry an ambiguous POST. Recovery first reads provider events using a unique delivery tag. */
export async function reconcileDelivery(job: Delivery) {
  const url = new URL("https://api.brevo.com/v3/smtp/statistics/events");
  url.search = new URLSearchParams({
    tags: JSON.stringify([`am_${job.id}`]),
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
        (job.kind === "report" && (order.review_status !== "approved" || needsBirthDetails(order)))
      ) {
        await patch(job, { status: "cancelled" });
        continue;
      }
      const attachment =
        job.kind === "report"
          ? await reportAttachment(order.id)
          : await invoicePdf(order.id);
      const report = job.kind === "report";
      const awaitingDetails = needsBirthDetails(order);
      const orderLink = order.birth_details_required ? receiptAccessUrl(order.id) : null;
      const confirmation = `We’ve received your ${money(order.amount_cents)} payment for your personalized Astro Map report. Your payment receipt is attached. ${awaitingDetails ? "Please confirm your birth details using the secure link below so we can prepare your report. We’ll deliver your order within 24 hours after you confirm them." : "We’ll send your personalized report to this email address within 24 hours."}`;
      const payload = {
        sender: {
          email: process.env.BREVO_SENDER_EMAIL || "team@astrorekha.com",
          name: process.env.BREVO_SENDER_NAME || "AstroRekha",
        },
        to: [{ email: order.customer_email, name: order.customer_name }],
        subject: report
          ? "Your personalized Astro Map report is here"
          : "Your AstroRekha Astro Map order is confirmed",
        htmlContent: `<div style="font-family:Arial,sans-serif;color:#17213a;max-width:600px;margin:auto"><h1 style="color:#E11D48">AstroRekha</h1><h2>${report ? "Your world, through a new lens" : "Thank you for your order"}</h2><p>${report ? "Your personalized Astro Map report is attached as a PDF. Download it to explore your planetary lines and location insights." : confirmation}</p>${orderLink ? `<p><a href="${orderLink}" style="display:inline-block;background:#E11D48;color:#fff;padding:14px 22px;border-radius:12px;text-decoration:none">${awaitingDetails ? "Confirm your birth details" : "View your order"}</a></p><p style="font-size:12px;color:#666">This private order link is valid for 30 days. Please don’t share it.</p>` : ""}<p>Order reference: ${order.id}</p><p>Questions? Reply to this email.</p><p>With warmth,<br>AstroRekha</p><p style="font-size:12px;color:#666">For entertainment and self-reflection. Astrological insights are not a substitute for professional advice.</p></div>`,
        attachment: [
          {
            name: attachment.filename,
            content: attachment.buffer.toString("base64"),
          },
        ],
        batchId: job.id,
        headers: { idempotencyKey: job.id },
        tags: ["us_astro_map", `am_${job.id}`],
      };
      submitted = true;
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        await patch(job, {
          status: response.status >= 500 ? "needs_review" : "failed",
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
          : "Report or invoice could not be prepared. Review and retry.",
      });
    }
  }
  return { sent, reconciled, failures };
}
