import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { refreshNormalProfit } from "@/lib/profit-refresh-jobs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const mode=request.nextUrl.searchParams.get("dayMode");
  if(mode!=="calendar_ist"&&mode!=="business_1130_ist")return NextResponse.json({error:"Invalid reporting timing"},{status:400});
  const result=await refreshNormalProfit(getSupabaseAdmin({fresh:true}),mode);
  return NextResponse.json(result,{status:result.failed.length?503:200});
}
