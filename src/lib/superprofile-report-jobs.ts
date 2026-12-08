import { loadPaidReportProfile } from "./paid-report-profile";
import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "./supabase-admin";
import { createReportSession } from "./report-session";
import { getBirthDateIso, type BirthDetailsInput } from "./birth-details";
import { calculateNumerologyReport } from "./numerology-report";
import { extractStoredSignName } from "./zodiac-utils";
import predictions from "../../data/predictions-2026.json";
import { isUsablePalmReading } from "./superprofile-palm-evidence";

type Order = { id: string; user_id: string; report_inputs?: { palmImage?: string; birth?: BirthDetailsInput }; birth_details_snapshot?: BirthDetailsInput };
export class ReportInputRequired extends Error {}
/** Reuse saved inputs and existing generators. No default quiz answers or force-regeneration. */
export async function runSuperProfileReport(order: Order, feature: string): Promise<void> {
  const db = getSupabaseAdmin({ fresh: true });
  const [userResult, profile] = await Promise.all([
    db.from("users").select("*").eq("id", order.user_id).single(),
    loadPaidReportProfile(order.user_id, feature === "palmReading"),
  ]);
  if (userResult.error || !userResult.data) throw new Error("Unable to read saved report inputs");
  const user = userResult.data;
  const request = (body: object = {}) => new NextRequest("http://localhost/internal/report-job", { method: "POST", headers: {
    "content-type": "application/json", "x-user-id": order.user_id,
    // Legacy report handlers still use ar_access; signed session is used by newer handlers.
    cookie: `ar_access=1; ar_report_session=${createReportSession(order.user_id)}`,
  }, body: JSON.stringify({ ...body, userId: order.user_id }) });
  if (feature === "palmReading") {
    const previous = await db.from("palm_readings").select("reading,palm_image_url").eq("id", order.user_id).maybeSingle();
    if (previous.error) throw new Error("Unable to read palm report");
    if (isUsablePalmReading(previous.data?.reading) || isUsablePalmReading(profile.palm_reading_result)) return;
    const image = order.report_inputs?.palmImage || profile.palm_image || previous.data?.palm_image_url;
    // Data URLs are durable data; blob URLs and arbitrary remote URLs are never fetched by the worker.
    if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) throw new ReportInputRequired("A saved palm photo is required");
    const birthDate = getBirthDateIso({ birthYear: profile.birth_year || user.birth_year, birthMonth: profile.birth_month || user.birth_month, birthDay: profile.birth_day || user.birth_day });
    const zodiacSign = extractStoredSignName(user.sun_sign || profile.sun_sign);
    if (!birthDate || !zodiacSign) throw new ReportInputRequired("Complete birth details and zodiac calculation");
    const { POST } = await import("@/app/api/palm-reading/route");
    const response = await POST(request({ imageData: image, birthDate, zodiacSign, gender: profile.gender || user.gender }));
    const result = await response.json();
    if (!response.ok || !isUsablePalmReading(result.reading)) throw new Error("Palm generator did not produce a complete report");
    const saved = await db.from("palm_readings").upsert({ id: order.user_id, reading: result.reading, palm_image_url: image, birth_date: birthDate, zodiac_sign: zodiacSign, created_at: new Date().toISOString() }, { onConflict: "id" });
    if (saved.error) throw new Error("Unable to save generated palm report");
    return;
  }
  if (feature === "numerologyReport") {
    const birthDate = getBirthDateIso({ birthYear: profile.birth_year || user.birth_year, birthMonth: profile.birth_month || user.birth_month, birthDay: profile.birth_day || user.birth_day });
    if (!birthDate || !user.name?.trim()) throw new ReportInputRequired("Complete your name and date of birth");
    const [birthYear, birthMonth, birthDay] = birthDate.split("-").map(Number);
    calculateNumerologyReport({ name: user.name, birthYear, birthMonth, birthDay });
    return; // Existing customer page calculates this deterministic report from these same saved inputs.
  }
  if (feature === "prediction2026") {
    const sign = extractStoredSignName(user.sun_sign || profile.sun_sign)?.toLowerCase();
    if (!sign || !predictions[sign as keyof typeof predictions]?.prediction) throw new ReportInputRequired("Complete your zodiac calculation");
    return; // Existing app uses this pre-generated library; do not invent a new generation timestamp.
  }
  const generators = {
    birthChart: () => import("@/app/api/birth-chart-report/generate/route"),
    pastLifeReport: () => import("@/app/api/past-life-report/generate/route"),
    futurePartnerReport: () => import("@/app/api/future-partner-report/generate/route"),
    astrocartographyReport: () => import("@/app/api/astrocartography/generate/route"),
  };
  const generator = generators[feature as keyof typeof generators];
  if (generator) {
    if (!profile.birth_year || !profile.birth_place) throw new ReportInputRequired("Complete saved birth details");
    const response = await (await generator()).POST(request());
    const result = await response.json();
    if ([400, 409, 422].includes(response.status)) throw new ReportInputRequired("Complete the report inputs in your account");
    if (!response.ok || result.error || result.status === "generating") throw new Error("Report generation remains pending");
    return;
  }
  // Quiz results and on-demand calculated reports are completed by their existing customer flows.
  // Keep the durable job visible until real report evidence exists; never label an access grant a generated report.
  const quizTables: Record<string,string> = { soulmateSketch: "soulmate_sketches", auraColorReport: "aura_color_reports", spiritAnimalReport: "spirit_animal_reports", witchArchetypeReport: "witch_archetype_results" };
  const table = quizTables[feature];
  if (table) {
    const result = await db.from(table).select("*").eq("user_id", order.user_id).maybeSingle();
    if (result.error) throw new Error("Unable to read quiz report");
    if ((result.data?.status === "complete" && (result.data?.report_data || result.data?.result_data || result.data?.sketch_image_url)) || (feature === "witchArchetypeReport" && result.data?.result) || (feature === "spiritAnimalReport" && result.data?.report_snapshot)) return;
  }
  throw new ReportInputRequired("Complete this report's inputs in your account");
}
