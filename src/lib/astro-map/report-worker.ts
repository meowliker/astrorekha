import crypto from "node:crypto";
import { database } from "./server";
import { confirmedReportAnswers } from "./birth-details";
import { getOrder } from "./payments";
import { ASTRO_MAP_BUCKET, reportsForPlan, completeAnswers, reportBirthTime } from "./catalog";
import { buildMapReport, type MapReport } from "./report";
import { renderBundleFile, REPORT_GENERATOR_VERSION, reportInputHash, type ReportKind } from "./report-bundle";
import {validateChartContext, type ChartContext, type PersonalizedMapReport} from "./report-personalization";
import cities from "./report-cities.json";
type StoredFile={kind:ReportKind;path:string;sha:string;size:number};
import type { AstrocartographyBirthData } from "../astrocartography-report";
type Job = {
  order_id: string;
  lease_id: string;
  stage: string;
  attempts: number;
  checkpoint: { input?:{version:string;confirmedAt:string|null;details:unknown;answers:unknown}; inputHash?:string; birth?: AstrocartographyBirthData; report?: MapReport; context?:ChartContext; files?:Partial<Record<ReportKind,StoredFile>> };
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
  const db = database();
  const version=await db.rpc("us_astro_map_generation_version");
  if(version.error||version.data!==1)throw new Error("Report bundle migration is required");
  const claim = await db.rpc("claim_us_astro_map_report");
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
    const answers = confirmedReportAnswers(order);
    if (!completeAnswers(answers))
      throw new Error("Birth information is incomplete");
    if(typeof answers.name!=="string"||answers.name.trim().length<2||answers.name.length>120)
      throw new Error("Birth details need a confirmed full name before report generation");
    const kinds = reportsForPlan(order.plan_id);
    const input={...(order.plan_id ? {plan:order.plan_id} : {}),version:REPORT_GENERATOR_VERSION,confirmedAt:order.birth_details_confirmed_at||null,details:order.birth_details||null,answers:order.answers};
    const inputHash=reportInputHash(input);
    // A previous single-map checkpoint is deliberately recalculated once. Never mix generations.
    if(!job.checkpoint.input){job.checkpoint={};await checkpoint(job,"birth",{input,inputHash});}
    if(job.checkpoint.inputHash!==inputHash||reportInputHash(job.checkpoint.input)!==inputHash)throw new Error("Report inputs changed; manual review required");
    if (!job.checkpoint.birth) {
      const engine = process.env.ASTRO_ENGINE_URL;
      if (!engine) throw new Error("Birth calculation service not configured");
      const [year, month, day] = String(answers.birthDate)
        .split("-")
        .map(Number);
      const { hour, minute } = reportBirthTime(answers);
      const response = await fetch(`${engine.replace(/\/$/, "")}/astro-map/birth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year,
          month,
          day,
          hour,
          minute,
          second: 0,
          place: answers.birthPlace,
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
            1000,
        ) / 3600;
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
          place: String(answers.birthPlace),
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
        report: buildMapReport(await response.json(), b, answers),
      });
    }
    const report=job.checkpoint.report!;
    const expectedTime=reportBirthTime(answers);
    if(report.name!==answers.name||report.birthData.place!==answers.birthPlace||`${report.birthData.year}-${String(report.birthData.month).padStart(2,"0")}-${String(report.birthData.day).padStart(2,"0")}`!==answers.birthDate||report.birthData.hour!==expectedTime.hour||report.birthData.minute!==expectedTime.minute||report.approximate!==expectedTime.approximate)
      throw new Error("Report calculation does not match the confirmed details");
    // Fix document dates to the confirmed snapshot so retries describe the same order.
    report.generatedAt=order.birth_details_confirmed_at||order.paid_at!;
    if(!job.checkpoint.context){
      const engine=process.env.ASTRO_ENGINE_URL;
      if(!engine)throw new Error("Birth calculation service not configured");
      const response=await fetch(`${engine.replace(/\/$/, "")}/astro-map/context`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({birth:report.birthData,approximate:report.approximate,
          mc:Object.fromEntries(report.lines.filter(l=>l.angle==='MC').map(l=>[l.planet,l.points[0].lng])),
          cities:cities.cities.map(({city,country,latitude,longitude})=>({city,country,latitude,longitude}))}),
        signal:AbortSignal.timeout(45000),cache:"no-store"
      });
      if(!response.ok)throw new Error(`Report chart service returned ${response.status}`);
      const context=await response.json() as ChartContext;
      validateChartContext({...report,personalization:context});
      await checkpoint(job,"pdf",{context});
    }
    const personalized:PersonalizedMapReport={...report,personalization:job.checkpoint.context};
    validateChartContext(personalized);
    const bucket=db.storage.from(ASTRO_MAP_BUCKET);
    async function verify(file:StoredFile){
      if(file.path!==`${order!.id}/${inputHash}/${file.kind}-${file.sha}.pdf`||!/^([a-f0-9]{64})$/.test(file.sha)||file.size<5000||file.size>3145728)throw new Error("Stored report manifest mismatch");
      const stored=await bucket.download(file.path);
      if(stored.error||!stored.data)throw new Error("Stored report could not be verified");
      const bytes=Buffer.from(await stored.data.arrayBuffer());
      if(bytes.length!==file.size||bytes.subarray(0,5).toString()!=='%PDF-'||crypto.createHash('sha256').update(bytes).digest('hex')!==file.sha)throw new Error("Stored report checksum mismatch");
    }
    for(const kind of kinds){
      const saved=job.checkpoint.files?.[kind];
      if(saved){if(saved.kind!==kind)throw new Error("Stored report kind mismatch");await verify(saved);continue;}
      const pdf=await renderBundleFile(kind,personalized);
      const sha=crypto.createHash('sha256').update(pdf).digest('hex');
      const file:StoredFile={kind,path:`${order.id}/${inputHash}/${kind}-${sha}.pdf`,sha,size:pdf.length};
      const existing=await bucket.download(file.path);
      if(existing.error){
        const upload=await bucket.upload(file.path,pdf,{contentType:'application/pdf',upsert:false});
        if(upload.error)throw new Error("Private report storage unavailable");
      }
      await verify(file);
      await checkpoint(job,"pdf",{files:{...job.checkpoint.files,[kind]:file}});
    }
    const files=kinds.map(kind=>job.checkpoint.files![kind]!);
    if(files.reduce((sum,f)=>sum+f.size,0)>6*1024*1024)throw new Error("Report bundle exceeds the email attachment limit");
    const finish=await db.rpc("finish_us_astro_map_report_bundle",{
      p_order:job.order_id,p_lease:job.lease_id,p_input:job.checkpoint.input,p_files:files,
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
