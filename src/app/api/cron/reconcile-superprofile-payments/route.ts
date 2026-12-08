import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { receiptConfig } from "@/lib/superprofile-receipts";
import { reconcileSuperProfileOrder } from "@/lib/superprofile-reconciliation";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  if (process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true") {
    return NextResponse.json({ skipped: "SuperProfile fulfillment disabled" }, { headers });
  }
  try {
    const config = receiptConfig();
    const orders = await getSupabaseAdmin({ fresh: true }).from("payments").select("id")
      .eq("gateway", "superprofile").eq("app_id", "astrorekha").eq("funnel_id", "main")
      .eq("gateway_merchant_id", config.accountId).eq("payment_mode", "live")
      .eq("payment_status", "pending").is("fulfilled_at", null)
      .order("gateway_checked_at", { ascending: true, nullsFirst: true }).limit(12);
    if (orders.error) throw orders.error;
    let scanned = 0, fulfilled = 0, errors = 0;
    const deadline = Date.now() + 45000;
    // Sequential lookups also avoid simultaneous rotating OAuth token refreshes.
    for (const row of orders.data || []) {
      if (Date.now() >= deadline) break;
      scanned++;
      try { if ((await reconcileSuperProfileOrder(row.id)).fulfilled_at) fulfilled++; }
      catch { errors++; }
    }
    return NextResponse.json({ scanned, fulfilled, errors, deferred: (orders.data?.length || 0) - scanned },
      { status: errors ? 503 : 200, headers });
  } catch {
    return NextResponse.json({ error: "SuperProfile reconciliation needs attention" }, { status: 503, headers });
  }
}
