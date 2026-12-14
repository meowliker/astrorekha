import crypto from "node:crypto";
import { database } from "./server";
import { getOrder } from "./payments";
import { ASTRO_MAP_BUCKET, completeAnswers } from "./catalog";
import { buildMapReport, type MapReport } from "./report";
import { renderMapReport } from "./report-pdf";
import type { AstrocartographyBirthData } from "../astrocartography-report";
type Job = {
  order_id: string;
  lease_id: string;
  stage: string;
  attempts: number;
  checkpoint: { birth?: AstrocartographyBirthData; report?: MapReport };
};
async function checkpoint(job: Job, stage: string, values: Job["checkpoint"]) {
  const next = { ...job.checkpoint, ...values };
  const r = await database()
    .from("us_astro_map_report_jobs")
    .update({ stage, checkpoint: next, updated_at: new Date().toISOString() })
    .eq("order_id", job.order_id)
    .eq("lease_id", job.lease_id)
    .eq("status", "running")
    .gt("lease_until", new Date().toISOString())
    .select("order_id")
    .single();
  if (r.error || !r.data) throw new Error("Report lease expired");
  job.stage = stage;
  job.checkpoint = next;
}
/** Computation requests are read-only. Their completed results are checkpointed before subsequent work. */
export async function runReportGeneration() {
  if (process.env.VERCEL_ENV !== "production")
    return { generated: 0, skipped: "Preview generation disabled" };
  const db = database(),
    claim = await db.rpc("claim_us_astro_map_report");
  if (claim.error) throw new Error("Report queue unavailable");
  const job = claim.data?.[0] as Job | undefined;
  if (!job) return { generated: 0 };
  try {
    const order = await getOrder(job.order_id);
    if (
      !order ||
      order.environment !== "production" ||
      order.payment_mode !== "live" ||
      order.payment_status !== "paid" ||
      order.refunded_cents > 0 ||
      order.review_status !== "pending"
    )
      throw new Error("Order no longer eligible");
    if (!completeAnswers(order.answers))
      throw new Error("Birth information is incomplete");
    if (!job.checkpoint.birth) {
      const engine = process.env.ASTRO_ENGINE_URL;
      if (!engine) throw new Error("Birth calculation service not configured");
      const [year, month, day] = String(order.answers.birthDate)
        .split("-")
        .map(Number);
      const [hour, minute] = (
        order.answers.birthTime === "unknown"
          ? "12:00"
          : String(order.answers.birthTime)
      )
        .split(":")
        .map(Number);
      const response = await fetch(`${engine.replace(/\/$/, "")}/calculate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year,
          month,
          day,
          hour,
          minute,
          second: 0,
          place: order.answers.birthPlace,
        }),
        signal: AbortSignal.timeout(45000),
        cache: "no-store",
      });
      if (!response.ok)
        throw new Error(
          `Birth calculation service returned ${response.status}`,
        );
      const data = await response.json(),
        b = data.chart?.birth_data;
      if (
        !data.success ||
        !b ||
        !Number.isFinite(b.latitude) ||
        !Number.isFinite(b.longitude) ||
        !Number.isFinite(b.julian_day)
      )
        throw new Error("Birthplace or timezone could not be resolved");
      const timezone =
        Math.round(
          (Date.UTC(year, month - 1, day, hour, minute) -
            (b.julian_day - 2440587.5) * 86400000) /
            60000,
        ) / 60;
      if (
        Math.abs(timezone) > 14 ||
        Math.abs(b.latitude) > 90 ||
        Math.abs(b.longitude) > 180
      )
        throw new Error("Invalid birth coordinates or timezone");
      await checkpoint(job, "map", {
        birth: {
          year,
          month,
          day,
          hour,
          minute,
          place: String(order.answers.birthPlace),
          latitude: b.latitude,
          longitude: b.longitude,
          timezone,
        },
      });
    }
    if (!job.checkpoint.report) {
      const key = process.env.ASTROLOGY_API;
      if (!key) throw new Error("Planetary map service not configured");
      const b = job.checkpoint.birth!;
      const response = await fetch(
        "https://json.astrologyapi.com/v1/acg/travel",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-astrologyapi-key": key,
          },
          body: JSON.stringify({
            year: b.year,
            month: b.month,
            day: b.day,
            hour: b.hour,
            min: b.minute,
            second: 0,
            tzone: b.timezone,
            lat: b.latitude,
            lon: b.longitude,
            include_parans: false,
          }),
          signal: AbortSignal.timeout(45000),
          cache: "no-store",
        },
      );
      if (!response.ok)
        throw new Error(`Planetary map service returned ${response.status}`);
      await checkpoint(job, "pdf", {
        report: buildMapReport(await response.json(), b, order.answers),
      });
    }
    const pdf = await renderMapReport(job.checkpoint.report!, order.id);
    const sha = crypto.createHash("sha256").update(pdf).digest("hex"),
      path = `${order.id}/generated-${sha}.pdf`;
    const existing = await db.storage.from(ASTRO_MAP_BUCKET).download(path);
    if (existing.error) {
      const upload = await db.storage
        .from(ASTRO_MAP_BUCKET)
        .upload(path, pdf, { contentType: "application/pdf", upsert: false });
      if (upload.error) throw new Error("Private report storage unavailable");
    }
    const stored = await db.storage.from(ASTRO_MAP_BUCKET).download(path);
    if (stored.error || !stored.data)
      throw new Error("Stored report could not be verified");
    const bytes = Buffer.from(await stored.data.arrayBuffer());
    if (
      bytes.length !== pdf.length ||
      crypto.createHash("sha256").update(bytes).digest("hex") !== sha
    )
      throw new Error("Stored report checksum mismatch");
    const finish = await db.rpc("finish_us_astro_map_report", {
      p_order: job.order_id,
      p_lease: job.lease_id,
      p_path: path,
      p_sha: sha,
      p_size: bytes.length,
    });
    if (finish.error)
      throw new Error("Report finalization could not acquire eligible order");
    return { generated: 1 };
  } catch (error) {
    // No raw provider response, birth details or credentials in logs/admin errors.
    const safe =
      error instanceof Error ? error.message : "Report generation failed";
    const lastError =
      /^(Birth |Planetary |Private |Stored |Incomplete |Invalid birth|Report |Order )/.test(
        safe,
      )
        ? safe.slice(0, 200)
        : "Report generation failed; retrying from saved progress";
    const failure = await db
      .from("us_astro_map_report_jobs")
      .update({
        status: job.attempts >= 4 ? "failed" : "queued",
        lease_id: null,
        lease_until: null,
        last_error: lastError,
        next_attempt_at: new Date(
          Date.now() + Math.min(30, job.attempts * 5) * 60000,
        ).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", job.order_id)
      .eq("lease_id", job.lease_id)
      .eq("status", "running");
    if (failure.error) throw new Error("Unable to record generation failure");
    return { generated: 0, failures: 1 };
  }
}
