import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getSoulmateSketchJobStatusFromKie, KieMissingJobError } from "@/lib/soulmate-sketch";
import { persistSoulmateSketchImage } from "@/lib/soulmate-sketch-storage";
import { ImageDownloadError } from "@/lib/soulmate-fulfillment";

export const SKETCH_POLL_INTERVAL_MS = 12_000;
export const SKETCH_STATUS_FIELDS = "id, user_id, status, provider_job_id, sketch_image_url, question_answers, generated_at, generation_count, created_at, updated_at, support_recovery_action_id, provider_missing_since, provider_missing_count, next_poll_at, last_provider_error";
export interface SavedSketch {
  user_id: string;
  status: string;
  provider_job_id?: string | null;
  sketch_image_url?: string | null;
  updated_at?: string | null;
  support_recovery_action_id?: string | null;
  generation_count?: number | null;
  provider_missing_since?: string | null;
  provider_missing_count?: number;
  next_poll_at?: string | null;
  last_provider_error?: string | null;
  [key: string]: unknown;
}

/** Collect only. Never enqueue replacement jobs, grant access or send purchase events. */
export async function reconcileSoulmateSketch(row: SavedSketch) {
  const result = { sketch: row, providerState: null as string | null, providerDelayed: false, checked: false };
  if (row.support_recovery_action_id || row.status !== "generating") return result;
  const now = Date.now();
  if (row.next_poll_at && Date.parse(row.next_poll_at) > now) return result;
  if (row.updated_at && now - Date.parse(row.updated_at) < SKETCH_POLL_INTERVAL_MS) return result;
  const nowIso = new Date(now).toISOString();
  const patch: Record<string, unknown> = { updated_at: nowIso };
  let transientError = false;
  try {
    if (row.sketch_image_url) {
      // Legacy rows can have a finished image but a stale generating status.
      patch.sketch_image_url = await persistSoulmateSketchImage(row.sketch_image_url, row.user_id, row.provider_job_id || null);
      Object.assign(patch, { status: "complete", generation_count: Math.max(1, row.generation_count || 0), next_poll_at: null, last_provider_error: null });
    } else if (!row.provider_job_id) {
      // Submission may have succeeded before its checkpoint was lost. Never auto-resubmit it.
      if (!row.updated_at || now - Date.parse(row.updated_at) < 15 * 60_000) return result;
      Object.assign(patch, { last_provider_error: "submission_unconfirmed", next_poll_at: new Date(now + 86400_000).toISOString() });
    } else {
      const job = await getSoulmateSketchJobStatusFromKie(row.provider_job_id);
      result.checked = true;
      result.providerState = job.state;
      const created = Number((job.raw as {data?: {createTime?: number}})?.data?.createTime);
      result.providerDelayed = Number.isFinite(created) && created > 0 && now - created > 120_000;
      Object.assign(patch, { provider_missing_since: null, provider_missing_count: 0, last_provider_error: null, next_poll_at: null });
      if (job.state === "success" && job.imageUrl) {
        const image = await persistSoulmateSketchImage(job.imageUrl, row.user_id, row.provider_job_id);
        Object.assign(patch, { status: "complete", sketch_image_url: image,
          generated_at: nowIso, generation_count: Math.max(1, row.generation_count || 0) });
      } else if (job.state === "fail" || job.state === "failed") {
        Object.assign(patch, { status: "failed", last_provider_error: "generation_failed" });
      }
    }
  } catch (error) {
    if (error instanceof KieMissingJobError) {
      const first = row.provider_missing_since || nowIso;
      const count = (row.provider_missing_count || 0) + 1;
      // Allow for brief provider inconsistency. Only repeated explicit missing-record responses
      // over at least 15 minutes become retryable; network/auth/credit errors never do.
      const unavailable = count >= 3 && now - Date.parse(first) >= 15 * 60_000;
      Object.assign(patch, { provider_missing_since: first, provider_missing_count: count,
        last_provider_error: unavailable ? "provider_job_unavailable" : "provider_job_not_found",
        next_poll_at: unavailable ? null : new Date(now + 5 * 60_000).toISOString(),
        ...(unavailable ? { status: "failed" } : {}) });
      result.checked = true;
      result.providerState = "unavailable";
    } else if (error instanceof ImageDownloadError && [404, 410].includes(error.status)) {
      // Preserve the old URL and consumed generation slot for explicit recovery, not silent regeneration.
      Object.assign(patch, { status: "failed", last_provider_error: "image_unavailable", next_poll_at: null });
    } else {
      transientError = true;
      Object.assign(patch, { last_provider_error: "status_check_unavailable", next_poll_at: new Date(now + 60_000).toISOString() });
    }
  }
  const db = getSupabaseAdmin();
  let update = db.from("soulmate_sketches").update(patch)
    .eq("user_id", row.user_id).eq("status", "generating").is("support_recovery_action_id", null);
  update = row.provider_job_id ? update.eq("provider_job_id", row.provider_job_id) : update.is("provider_job_id", null);
  if (row.updated_at) update = update.eq("updated_at", row.updated_at);
  const { data, error } = await update.select(SKETCH_STATUS_FIELDS).maybeSingle();
  if (error) throw new Error("Unable to save sketch progress");
  if (transientError) throw new Error("Sketch status temporarily unavailable");
  if (data) return { ...result, sketch: data as SavedSketch };
  const latest = await db.from("soulmate_sketches").select(SKETCH_STATUS_FIELDS).eq("user_id", row.user_id).maybeSingle();
  if (latest.error) throw new Error("Unable to load sketch progress");
  return { ...result, sketch: (latest.data || row) as SavedSketch };
}

export async function collectPendingSoulmateSketches() {
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("soulmate_sketches").select(SKETCH_STATUS_FIELDS)
    .eq("status", "generating").is("support_recovery_action_id", null)
    .or(`next_poll_at.is.null,next_poll_at.lte.${new Date().toISOString()}`)
    .lt("updated_at", new Date(Date.now() - SKETCH_POLL_INTERVAL_MS).toISOString())
    .order("updated_at", { ascending: true }).limit(20);
  if (error) throw new Error("Unable to load pending sketches");
  const totals = { checked: 0, complete: 0, failed: 0, pending: 0, errors: 0 };
  for (const row of data || []) {
    try {
      const result = await reconcileSoulmateSketch(row);
      if (result.checked) totals.checked++;
      if (result.sketch.status === "complete") totals.complete++;
      else if (result.sketch.status === "failed") totals.failed++;
      else totals.pending++;
    } catch {
      totals.errors++;
      let retry = db.from("soulmate_sketches")
        .update({ updated_at: new Date().toISOString(), next_poll_at: new Date(Date.now() + 60_000).toISOString() })
        .eq("user_id", row.user_id).eq("status", "generating").is("support_recovery_action_id", null);
      retry = row.provider_job_id ? retry.eq("provider_job_id", row.provider_job_id) : retry.is("provider_job_id", null);
      if (row.updated_at) retry = retry.eq("updated_at", row.updated_at);
      await retry;
    }
  }
  return totals;
}
