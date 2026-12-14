import { NextRequest } from "next/server";
import { json } from "@/lib/astro-map/server";
import { runReportGeneration } from "@/lib/astro-map/report-worker";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(request: NextRequest) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return json({ error: "Unauthorized" }, 401);
  try {
    const result = await runReportGeneration();
    return json(result, result.failures ? 503 : 200);
  } catch {
    return json({ error: "Astro Map report worker unavailable" }, 503);
  }
}
