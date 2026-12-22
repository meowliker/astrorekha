import { persistSoulmateSketchImage } from "@/lib/soulmate-sketch-storage";
import { resolveSketchImage } from "@/lib/sketch-image";
import { reportSessionUser } from "@/lib/report-session";

import { getErrorMessage } from "@/lib/error-message";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { DEFAULT_LAYOUT_B_CONFIG, normalizeLayoutBConfig } from "@/lib/layout-b-funnel";
import {
  buildSoulmateSketchPrompt,
  generateSoulmateSketchFromKie,
  KieTimeoutError,
  type SketchAnswers,
} from "@/lib/soulmate-sketch";

export const maxDuration = 60;

function normalizeAnswers(raw: Record<string, unknown> | null | undefined): SketchAnswers {
  if (!raw || typeof raw !== "object") return {};
  const normalized: SketchAnswers = {};

  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    normalized[key] = trimmed;
  }

  return normalized;
}


async function loadLayoutConfig() {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "funnel_layout_b_config")
    .maybeSingle();

  return normalizeLayoutBConfig(data?.value || DEFAULT_LAYOUT_B_CONFIG);
}

export async function POST(request: NextRequest) {
  const userId = reportSessionUser(request);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const incomingAnswers = normalizeAnswers(body?.answers || {});

  const supabase = getSupabaseAdmin();
  const config = await loadLayoutConfig();

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, name, gender, sun_sign, unlocked_features")
    .eq("id", userId)
    .maybeSingle();

  if (userError || !user) {
    return NextResponse.json({ error: "user_not_found" }, { status: 404 });
  }

  const unlocked = user.unlocked_features || {};
  if (!unlocked.soulmateSketch) {
    return NextResponse.json({ error: "feature_locked" }, { status: 403 });
  }

  const { data: existingRow, error: existingError } = await supabase
    .from("soulmate_sketches")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (existingError) {
    console.error("[soulmate-sketch/generate] existing row error", existingError);
    return NextResponse.json({ error: "generation_failed" }, { status: 500 });
  }

  if (existingRow?.support_recovery_action_id) {
    return NextResponse.json({ error: "support_recovery_managed", sketch: existingRow }, { status: 409 });
  }
  if ((existingRow?.generation_count || 0) >= config.maxSketchPerUser) {
    return NextResponse.json(
      {
        error: "generation_limit_reached",
        message: "Only one sketch can be generated per user.",
        sketch: existingRow,
      },
      { status: 409 }
    );
  }

  if (existingRow?.sketch_image_url) {
    return NextResponse.json({
      success: true,
      sketch: existingRow,
      cached: true,
    });
  }

  // Resume the saved job. Refreshes, repeat clicks and retries must never enqueue it again.
  if (existingRow?.status === "generating") {
    return NextResponse.json({ success: true, sketch: existingRow, pending: true }, { status: 202 });
  }

  const storedAnswers = normalizeAnswers(existingRow?.question_answers || {});
  const answers = { ...storedAnswers, ...incomingAnswers };
  const prompt = buildSoulmateSketchPrompt(answers, user);
  const nowIso = new Date().toISOString();

  const upsertPayload = {
    user_id: userId,
    status: "generating",
    provider_job_id: null,
    provider_missing_since: null, provider_missing_count: 0, next_poll_at: null, last_provider_error: null,
    question_answers: answers,
    prompt,
    provider: "kie-nano-banana-2",
    updated_at: nowIso,
    created_at: existingRow?.created_at || nowIso,
  };

  const starting = existingRow
    ? supabase.from("soulmate_sketches").update(upsertPayload).eq("user_id", userId).is("support_recovery_action_id", null).eq("updated_at", existingRow.updated_at)
    : supabase.from("soulmate_sketches").upsert(upsertPayload, { onConflict: "user_id", ignoreDuplicates: true });
  const { data: started, error: upsertError } = await starting.select("user_id").maybeSingle();
  if (upsertError || !started) return NextResponse.json({ error: "sketch_changed_reload" }, { status: 409 });

  let createdJobId: string | null = null;
  try {
    const generated = await generateSoulmateSketchFromKie({ prompt, config, deferPolling: true,
      onJobCreated: async (jobId) => {
        createdJobId = jobId;
        const saved = await supabase.from("soulmate_sketches")
          .update({ provider_job_id: jobId, updated_at: new Date().toISOString() })
          .eq("user_id", userId).eq("status", "generating")
          .is("support_recovery_action_id", null).eq("updated_at", nowIso)
          .select("user_id").maybeSingle();
        if (saved.error || !saved.data) throw new Error("Unable to save sketch job. Please contact support before trying again.");
      },
    });

    const durableImage = await persistSoulmateSketchImage(generated.imageUrl, userId, generated.providerJobId || null);
    const { data: completed, error: completeError } = await supabase
      .from("soulmate_sketches")
      .update({
        status: "complete",
        sketch_image_url: durableImage,
        provider_job_id: generated.providerJobId || null,
        generated_at: new Date().toISOString(),
        generation_count: 1,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("status", "generating").eq("updated_at", nowIso)
      .is("support_recovery_action_id", null)
      .select("*")
      .maybeSingle();

    if (completeError || !completed) {
      console.error("[soulmate-sketch/generate] complete update error", completeError);
      return NextResponse.json({ error: "generation_failed" }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      sketch: { ...completed, sketch_image_url: await resolveSketchImage(durableImage, userId) },
    });
  } catch (error) {
    if (error instanceof KieTimeoutError) {
      // Job ID was saved before returning. Read the latest row because a concurrent
      // collector may already have completed it; never move it back to generating.
      const { data: pendingRow } = await supabase.from("soulmate_sketches")
        .select("*").eq("user_id", userId).maybeSingle();

      console.warn("[soulmate-sketch/generate] still generating, handing off to status polling", {
        userId,
        jobId: error.jobId,
      });

      return NextResponse.json({
        success: true,
        sketch: pendingRow || {
          user_id: userId,
          status: "generating",
          provider_job_id: error.jobId,
        },
        pending: pendingRow?.status !== "complete",
        message: "Sketch is still generating. Please wait...",
      });
    }

    if (createdJobId) {
      // Provider accepted the job: a database failure must not make it retryable
      // as a fresh generation. Preserve the reservation for support recovery.
      return NextResponse.json({ error: "sketch_job_save_failed", message: "Your sketch was queued but its progress could not be saved. Please contact support; do not start another sketch." }, { status: 503 });
    }
    const rawMessage = getErrorMessage(error)?.trim() || "";
    const safeMessage =
      rawMessage && rawMessage.toLowerCase() !== "no message available"
        ? rawMessage
        : "Sketch generation failed at provider. Please try again in a minute.";

    console.error("[soulmate-sketch/generate] provider error", {
      name: error instanceof Error ? error.name : undefined,
      message: rawMessage || null,
      stack: error instanceof Error ? error.stack || null : null,
      cause: error instanceof Error ? error.cause || null : null,
    });
    await supabase
      .from("soulmate_sketches")
      .update({
        status: "failed",
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId).eq("status", "generating")
      .eq("updated_at", nowIso).is("support_recovery_action_id", null);

    return NextResponse.json(
      {
        error: "generation_failed",
        message: safeMessage,
      },
      { status: 500 }
    );
  }
}
