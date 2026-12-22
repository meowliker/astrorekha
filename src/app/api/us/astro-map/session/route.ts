import { NextRequest } from "next/server";
import {
  completeAnswers,
  getMapPlan,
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
import { eventNames, type MapEvent } from "@/lib/astro-map/tracking-events";
import { recordMapEvent, scheduleMapTracking } from "@/lib/astro-map/tracking-server";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request);
    const { session, cookie } = await startSession(request, body.context);
    const db = database();
    let currentAnswers = session.answers;
    let currentEmail = session.customer_email;
    let currentRevision = true;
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
        .lte("revision", body.revision)
        .select("id");
      if (saved.error) throw new Error("Unable to save answers");
      currentRevision = Boolean(saved.data?.length);
      if (currentRevision) {
        currentAnswers = answers;
        currentEmail = typeof patch.customer_email === "string" ? patch.customer_email : currentEmail;
      }
    }
    const event = body.event as MapEvent;
    const step = typeof body.step === "string" && quizSteps.some(s => s.id === body.step) ? body.step : "";
    let tracking;
    if (eventNames.includes(event) && event !== "purchase" && event !== "checkout" && currentRevision) {
      if (event === "quiz_step" && !step) return json({ error: "Invalid quiz step" }, 400);
      if (event === "quiz_step" && quizSteps.find(s => s.id === step)?.kind !== "info" && !sanitizeAnswers(currentAnswers)[step]) return json({ error: "Complete this quiz step first." }, 400);
      if (["quiz_completed", "email_saved", "promo_view", "offer", "checkout_view", "payment_info"].includes(event) && !completeAnswers(currentAnswers)) return json({ error: "Complete your quiz first." }, 400);
      if (["email_saved", "promo_view", "offer", "checkout_view", "payment_info"].includes(event) && !validEmail(currentEmail)) return json({ error: "Save your email first." }, 400);
      if (["landing", "quiz_started", "quiz_step", "quiz_completed", "email_saved", "offer"].includes(event)) {
        const saved = await db.rpc("record_us_astro_map_stage", { p_session: session.id, p_event: event, p_step: step });
        if (saved.error) throw new Error("Unable to save progress");
      }
      const path = typeof body.pagePath === "string" && /^\/us\/astro-map(?:\/(?:welcome|review|quiz|email|promo-code|offer|checkout|payment))?$/.test(body.pagePath) ? body.pagePath : "/us/astro-map";
      const key = typeof body.eventKey === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(body.eventKey) ? body.eventKey : undefined;
      const plan = ["checkout_view", "payment_info"].includes(event) ? getMapPlan(body.plan) : undefined;
      tracking = await recordMapEvent(session, event, step, path, key, plan?.price);
      scheduleMapTracking();
    }
    const response = json({ ok: true, tracking });
    if (cookie) response.cookies.set(cookie);
    return response;
  } catch {
    return json(
      { error: "We couldn’t save your progress. Please try again." },
      503,
    );
  }
}
