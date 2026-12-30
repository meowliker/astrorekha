import type { SupabaseClient } from "@supabase/supabase-js";
import { superProfileOffers, superProfileReference } from "./superprofile-checkout";
import { receiptConfig } from "./superprofile-receipts";
import { existingPaymentProvider } from "./payments/existing-providers";
import { normalizePricing } from "./pricing";
import { superProfileCatalog } from "./superprofile-catalog";

/** Operational readiness only. No provider calls, customer reads or configuration writes. */
export async function superProfileReadiness(db: SupabaseClient) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const extended = process.env.SUPERPROFILE_EXTENDED_CATALOG_ENABLED === "true";
  const combinations = process.env.SUPERPROFILE_COMBINED_ADDONS_ENABLED === "true";
  if (combinations && !extended) blockers.push("Combined add-ons require the extended catalog.");
  if (process.env.SUPERPROFILE_CUSTOMER_ROLLOUT_READY !== "true") blockers.push("Customer rollout has not been approved after testing.");
  if (process.env.SUPERPROFILE_ENABLED !== "true") blockers.push("Checkout is disabled.");
  if (process.env.SUPERPROFILE_FULFILLMENT_ENABLED !== "true") blockers.push("Verified report fulfillment is disabled.");
  if (process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED !== "true") blockers.push("Customer invoice emails are disabled.");
  if (process.env.SUPERPROFILE_GA4_ENABLED !== "true") blockers.push("App-owned GA4 verified-purchase reporting is disabled.");
  if (process.env.SUPERPROFILE_NATIVE_META_VERIFIED !== "true") {
    // An explicit operational deferral must never be recorded as verification.
    // This affects advertising readiness only; payment/access checks still block.
    if (process.env.SUPERPROFILE_NATIVE_META_VERIFICATION_DEFERRED === "true") {
      warnings.push("Meta Purchase verification is deferred. Native SuperProfile browser/server deduplication has not been confirmed for an individual order.");
    } else blockers.push("Native SuperProfile Meta Purchase delivery and deduplication await verification.");
  }
  if (process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_VERIFIED !== "true" || process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED !== "true") blockers.push("Automatic order-reference delivery has not passed the live test.");
  let customerOffers = 0, testOffers = 0;
  try {
    const config = receiptConfig();
    if (config.mode !== "live") blockers.push("Receipt capture must use live mode.");
    superProfileReference(`ARSP${"0".repeat(32)}`);
    const offers = superProfileOffers();
    customerOffers = offers.filter(o => !o.coupon).length;
    testOffers = offers.length - customerOffers;
    if (!customerOffers) blockers.push("Only test offers are configured; normal-price payment pages are missing.");
    if (offers.some(o => !o.coupon && ((!extended && o.type !== "bundle") || o.referenceTransport !== "utm_content"))) blockers.push("Customer offers must use automatic references and an enabled catalog type.");
    if (offers.some(o => !config.pageIds.includes(o.pageId))) blockers.push("Some checkout pages are not in the notification allowlist.");
    if (customerOffers) {
      const savedPricing = await db.from("settings").select("value").eq("key", "pricing").maybeSingle();
      if (savedPricing.error) blockers.push("Current catalog prices could not be verified.");
      else {
        const pricing = normalizePricing(savedPricing.data?.value);
        for (const quote of superProfileCatalog(pricing, extended, combinations)) {
          const matching = offers.filter(o => !o.coupon && o.type === quote.type
            && [...o.productIds].sort().join(",") === [...quote.productIds].sort().join(",")
            && o.amountMinor === quote.amount && o.referenceTransport === "utm_content");
          if (matching.length !== 1) blockers.push(`${quote.type} ${quote.productIds.join(",")} needs exactly one automatic checkout page at its current total.`);
          else if (quote.productIds.length > 1 && matching[0].items?.some(item => {
            const plan = pricing.upsells.find(p => p.id === item.productId);
            return !plan || item.title !== plan.name || item.amountMinor !== Math.round(plan.price * 100);
          })) blockers.push(`Combined checkout ${quote.productIds.join(",")} has stale item prices or names.`);
        }
      }
    }
  } catch { blockers.push("Receipt, signing or offer configuration is incomplete."); }
  const astroSchema = await db.rpc("superprofile_astro_schema_version");
  if (astroSchema.error || astroSchema.data !== 1) blockers.push("Apply the complete AstroRekha receipt and checkout migrations before activation.");
  const creator = process.env.SUPERPROFILE_CREATOR_ID || "";
  if (extended) {
    const catalogSchema = await db.rpc("superprofile_catalog_schema_version");
    if (catalogSchema.error || catalogSchema.data !== 1) blockers.push("Apply the extended-catalog migration before enabling these payment pages.");
  }
  if (!/^[a-f0-9]{24}$/.test(creator) || !/^[a-f0-9]{64}$/.test(process.env.SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY || "")) {
    blockers.push("Provider verification credentials are not configured.");
  } else {
    const [schema, automaticSchema, recoverySchema, connection] = await Promise.all([
      db.rpc("superprofile_checkout_schema_version"),
      db.rpc("superprofile_automatic_reference_schema_version"),
      db.rpc("superprofile_recovery_schema_version"),
      db.from("superprofile_api_credentials").select("needs_reconnect").eq("creator_id", creator).maybeSingle(),
    ]);
    if (schema.error || schema.data !== 1) blockers.push("The checkout migration is unavailable.");
    if (automaticSchema.error || automaticSchema.data !== 1) blockers.push("The automatic-reference migration is unavailable.");
    if (recoverySchema.error || recoverySchema.data !== 1) blockers.push("The payment recovery migration is unavailable.");
    if (connection.error || !connection.data) blockers.push("The read-only provider connection is unavailable.");
    else if (connection.data.needs_reconnect) blockers.push("Reconnect the read-only SuperProfile account.");
  }
  try {
    const setting = await db.from("settings").select("value").eq("key", "payment_gateway").maybeSingle();
    const fallback = setting.data?.value?.active === "superprofile" ? setting.data.value.fallback : setting.data?.value?.active;
    if (setting.error) throw new Error();
    await existingPaymentProvider(fallback).assertReady(db, true);
  } catch { blockers.push("The existing gateway must remain ready for unsupported purchases."); }
  return { ready: blockers.length === 0, blockers, warnings, customerOffers, testOffers };
}
