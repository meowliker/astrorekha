import { listSlackAccounts } from "./slack-balance-accounts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { collectAdBalanceChecks, buildDailyBalanceAlert, dailyBalanceSlot } from "./monitoring-ad-balances";
import { readMonitoringAlertsPaused } from "./monitoring-delivery";
import { deliverMonitoringMessage } from "./system-monitoring";

export async function runDailyBalanceDigest(db: SupabaseClient, now = new Date()) {
  const slot = dailyBalanceSlot(now);
  if (!slot) return { skipped: true, reason: "Outside the midnight / 6 PM IST delivery windows" };
  const paused = await readMonitoringAlertsPaused(db);
  // Keep linked accounts flowing if the additional account list is temporarily unavailable.
  const extras = await listSlackAccounts(db).catch(() => null);
  if (paused && extras === null) throw new Error("Unable to load additional balance accounts");
  if (paused && !extras?.some(account => account.enabled)) {
    return { skipped: true, reason: "No additional balance accounts are enabled while Monitoring is paused" };
  }
  const [date, deliverySlot] = slot.slice("ad-balances:".length).split(":");
  const { error } = await db.from("monitoring_balance_digests").insert({ date, delivery_slot: deliverySlot });
  if (error?.code === "23505") return { skipped: true, reason: "This balance summary slot was already started" };
  if (error) throw new Error("Unable to reserve the daily balance summary");
  try {
    const checks = await collectAdBalanceChecks(db, now.getTime(), extras ?? [], { includeLinked: !paused });
    const delivered = paused && checks.length === 0 ? 0 : await deliverMonitoringMessage(
      db, null, [{ key: "meta_balance_daily", event: "summary" }], buildDailyBalanceAlert(checks, now, extras === null),
      false, paused ? "additional-balance-summary" : "slack",
    );
    const { error: saveError } = await db.from("monitoring_balance_digests").update({
      status: delivered > 0 ? "sent" : "not_delivered", checks, delivered, finished_at: new Date().toISOString(),
    }).eq("date", date).eq("delivery_slot", deliverySlot);
    if (saveError) throw new Error("Unable to save daily balance summary result");
    return { date, deliverySlot, delivered, accounts: checks.length };
  } catch {
    await db.from("monitoring_balance_digests").update({ status: "failed", finished_at: new Date().toISOString() }).eq("date", date).eq("delivery_slot", deliverySlot);
    throw new Error("Daily balance summary failed");
  }
}
