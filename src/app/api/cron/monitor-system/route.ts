import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { runUsAdDiscovery } from "@/lib/us-ad-discovery";
import { runMonitoring } from "@/lib/system-monitoring";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const db = getSupabaseAdmin();
    // Discovery is silent maintenance, not a monitor check or alert/recovery event.
    const [monitoring, discovery] = await Promise.allSettled([runMonitoring(db, "cron"), runUsAdDiscovery(db)]);
    if (monitoring.status === 'rejected') throw monitoring.reason;
    const result = { ...monitoring.value, usAdDiscovery: discovery.status === 'fulfilled' ? discovery.value : { status: 'failed' } };
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("System monitoring run failed", error);
    return NextResponse.json({ error: "Monitoring run failed" }, { status: 500 });
  }
}
