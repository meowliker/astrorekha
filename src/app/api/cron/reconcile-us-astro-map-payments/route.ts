import { NextRequest } from "next/server";
import { database, json } from "@/lib/astro-map/server";
import { reconcileOrder } from "@/lib/astro-map/payments";
import { flushMapTracking } from "@/lib/astro-map/tracking-server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return json({ error: "Unauthorized" }, 401);
  try {
    const db = database();
    const result = await db
      .from("us_astro_map_orders")
      .select("*")
      .eq("payment_mode", "live")
      .eq("environment", "production")
      .not("stripe_session_id", "is", null)
      .or(
        `payment_status.eq.paid,created_at.gte.${new Date(Date.now() - 14 * 86400000).toISOString()}`,
      )
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(6);
    if (result.error) throw new Error("Queue unavailable");
    let checked = 0,
      failures = 0;
    await Promise.all(
      (result.data || []).map(async (order) => {
        try {
          await reconcileOrder(order);
          checked++;
        } catch {
          failures++;
          await db
            .from("us_astro_map_orders")
            .update({ last_verified_at: new Date().toISOString() })
            .eq("id", order.id);
        }
      }),
    );
    const tracking = await flushMapTracking();
    return json({ checked, failures, tracking }, failures ? 503 : 200);
  } catch {
    return json({ error: "Astro Map reconciliation unavailable" }, 503);
  }
}
