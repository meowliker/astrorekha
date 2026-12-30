import type { SupabaseClient } from "@supabase/supabase-js";

// Observe persisted work only. Unpaid carts, reports waiting for input, and
// consent/native tracking holds are expected and must not trigger incidents.
export async function superProfileWork(db: SupabaseClient, now: number, account: string) {
  if (!account) throw new Error("Missing Cosmofeed account");
  const ago = (minutes: number) => new Date(now - minutes * 60000).toISOString();
  const count = { count: "exact", head: true } as const;
  const results = await Promise.all([
    db.from("superprofile_receipts").select("id,superprofile_grants(order_id)", count)
      .eq("app_id", "astrorekha").eq("funnel_id", "main").eq("account_id", account).eq("mode", "live")
      .eq("receipt->>status", "Payment Completed").is("superprofile_grants", null)
      .gte("received_at", ago(7 * 24 * 60)).lt("received_at", ago(2)),
    db.from("payments").select("id", count).eq("gateway", "superprofile").eq("app_id", "astrorekha")
      .eq("funnel_id", "main").eq("gateway_merchant_id", account).eq("payment_mode", "live")
      .eq("is_internal_order", false).eq("is_test", false).eq("payment_status", "paid")
      .is("fulfilled_at", null).lt("payment_verified_at", ago(5)),
    db.from("superprofile_outbox").select("id,payments!inner(id)", count)
      .eq("payments.gateway", "superprofile").eq("payments.app_id", "astrorekha")
      .eq("payments.funnel_id", "main").eq("payments.gateway_merchant_id", account)
      .eq("payments.payment_mode", "live").eq("payments.is_test", false).eq("payments.is_internal_order", false)
      .in("state", ["pending", "running"]).lt("created_at", ago(15)),
  ]);
  if (results.some(r => r.error || r.count == null)) throw new Error("Unable to check Cosmofeed work");
  const [receipts, orders, jobs] = results.map(r => r.count!);
  return {
    status: receipts || orders || jobs ? "warning" as const : "ok" as const,
    message: `${receipts} completed Cosmofeed receipts unlinked after 2 minutes in the past week. ${orders} paid orders awaiting access after 5 minutes. ${jobs} jobs overdue after 15 minutes.`,
  };
}
