import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "./supabase-admin";
import { localPaymentGateway } from "./local-payment-gateway";
import { paymentProvider } from "./payments/providers";
export type { PaymentGateway } from "./payments/types";
/** Selector applies only to NEW orders. Recovery uses the persisted gateway. */
export async function activePaymentGateway(purchase?: { type?: string; coupon?: string | null; productIds?: string[]; priceExperiment?: boolean; normalIndia?: (db: SupabaseClient) => Promise<boolean>; googleIndia?: boolean }) {
  const local = localPaymentGateway();
  const db = getSupabaseAdmin({ fresh: true });
  if (local) {
    const provider = paymentProvider(local);
    await provider.assertReady(db, false);
    return provider.id;
  }
  if (purchase?.googleIndia) {
    const scoped = await db.from("settings").select("value").eq("key", "india_google_payment_gateway").maybeSingle();
    if (scoped.error) throw new Error("Unable to read India Google payment configuration");
    if (scoped.data?.value?.active === "shiprocket") {
      const provider = paymentProvider("shiprocket");
      await provider.assertReady(db, true);
      return provider.id;
    }
  }
  const { data, error } = await db.from("settings").select("value").eq("key", "payment_gateway").maybeSingle();
  if (error) throw new Error("Unable to read payment configuration");
  const selected = data?.value?.active || "payu";
  const extended = process.env.SUPERPROFILE_EXTENDED_CATALOG_ENABLED === "true";
  const supported = purchase?.type === "bundle" || (extended && ["report","coins","chat_pass","upsell"].includes(purchase?.type || "")
    && (purchase?.type !== "upsell" || purchase.productIds?.length === 1 ||
      (process.env.SUPERPROFILE_COMBINED_ADDONS_ENABLED === "true" && (purchase.productIds?.length || 0) >= 2 && (purchase.productIds?.length || 0) <= 6)));
  const fallback = data?.value?.fallback;
  if (selected === "superprofile" && (!fallback || fallback === "superprofile")) throw new Error("Configure the existing gateway for unsupported selections first");
  const useFallback = selected === "superprofile" && (
    !supported || purchase?.coupon || purchase?.priceExperiment ||
    !purchase?.normalIndia || !(await purchase.normalIndia(db))
  );
  const provider = paymentProvider(useFallback ? fallback : selected);
  await provider.assertReady(db, selected === "superprofile");
  return provider.id;
}
