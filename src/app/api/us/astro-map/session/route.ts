import { NextRequest } from "next/server";
import {
  completeAnswers,
  quizSteps,
  sanitizeAnswers,
} from "@/lib/astro-map/catalog";
import {
  database,
  json,
  limitedJson,
  sameOrigin,
  startSession,
  validEmail,
} from "@/lib/astro-map/server";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request);
    const { session, cookie } = await startSession(request);
    const db = database();
    if (body.answers !== undefined) {
      const answers = sanitizeAnswers(body.answers);
      if (
        !Number.isSafeInteger(body.revision) ||
        body.revision < 0 ||
        body.revision > Date.now() + 60000
      )
        return json({ error: "Invalid revision" }, 400);
      const patch: Record<string, unknown> = {
        answers,
        revision: body.revision,
        updated_at: new Date().toISOString(),
      };
      if (body.email !== undefined) {
        const email =
          typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (
          !validEmail(email) ||
          !completeAnswers(answers) ||
          body.consent !== true
        )
          return json(
            {
              error: "Complete your details and accept the terms to continue.",
            },
            400,
          );
        patch.customer_email = email;
      }
      const saved = await db
        .from("us_astro_map_sessions")
        .update(patch)
        .eq("id", session.id)
        .lte("revision", body.revision);
      if (saved.error) throw new Error("Unable to save answers");
    }
    const events = [
      "landing",
      "quiz_started",
      "quiz_step",
      "quiz_completed",
      "email_saved",
      "offer",
    ];
    if (events.includes(body.event)) {
      const step =
        typeof body.step === "string" &&
        quizSteps.some((s) => s.id === body.step)
          ? body.step
          : "";
      const saved = await db
        .from("us_astro_map_events")
        .upsert(
          { session_id: session.id, event: body.event, step },
          { onConflict: "session_id,event,step", ignoreDuplicates: true },
        );
      if (saved.error) throw new Error("Unable to save progress");
    }
    const response = json({ ok: true });
    if (cookie) response.cookies.set(cookie);
    return response;
  } catch {
    return json(
      { error: "We couldn’t save your progress. Please try again." },
      503,
    );
  }
}
