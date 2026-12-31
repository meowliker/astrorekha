import type { PaymentProvider } from "../types";
import { receiptConfig, ReceiptError } from "../../superprofile-receipts";
import { createSuperProfileOrderId, prepareSuperProfileCheckout, readSuperProfileBinding, selectSuperProfileOffer, superProfileCheckoutResponse, superProfileReference } from "../../superprofile-checkout";
import { getSupabaseAdmin } from "../../supabase-admin";
import type { PaymentQuote } from "../../payment-quote";
import { superProfileReadiness } from "../../superprofile-readiness";

export const superProfileProvider: PaymentProvider = {
  id: "superprofile", mode: () => "live", createReportId: createSuperProfileOrderId,
  async assertReady(db, production) {
    if (process.env.SUPERPROFILE_ENABLED !== "true" || receiptConfig().mode !== "live") throw new Error("SuperProfile checkout is disabled");
    if (production) {
      const readiness = await superProfileReadiness(db);
      if (!readiness.ready) throw new Error(`SuperProfile customer rollout is not verified: ${readiness.blockers.join(" ")}`);
    }
    if (!/^[a-f0-9]{24}$/.test(process.env.SUPERPROFILE_CREATOR_ID || "")) throw new Error("SuperProfile creator is not configured");
    superProfileReference(`ARSP${"0".repeat(32)}`);
    const schema = await db.rpc("superprofile_checkout_schema_version");
    if (schema.error || schema.data !== 1) throw new Error("Apply the SuperProfile checkout migration first");
  },
  async createCheckout(request) {
    if (request.kind !== "reports") throw new ReceiptError("SuperProfile supports the main India funnel only", 400);
    const db = getSupabaseAdmin({ fresh: true });
    const found = await db.from("payments").select("*").eq("id", request.order.id).eq("gateway", "superprofile").single();
    if (found.error || !found.data) throw new ReceiptError("Saved checkout unavailable", 503);
    const order = found.data;
    if (order.app_id !== "astrorekha" || order.funnel_id !== "main" || order.payment_mode !== "live"
      || order.gateway_merchant_id !== receiptConfig().accountId || order.currency !== "INR"
      || order.amount !== request.order.amount || order.payment_status !== "pending") throw new ReceiptError("Invalid saved checkout", 409);
    const binding = await db.from("superprofile_checkout_bindings").select("page_id,reference_hash,reference_transport,return_verified,creator_id,account_id,mode,amount_minor").eq("order_id", order.id).maybeSingle();
    if (binding.error) throw new ReceiptError("Saved checkout unavailable", 503);
    if (binding.data) {
      if (binding.data.account_id !== order.gateway_merchant_id || binding.data.mode !== "live") {
        throw new ReceiptError("Invalid saved checkout", 409);
      }
      const { reference, transport } = readSuperProfileBinding(order, binding.data);
      return superProfileCheckoutResponse(order.id, binding.data.page_id, reference, transport, binding.data.return_verified === true);
    }
    const offer = selectSuperProfileOffer({ type: order.type, productIds: order.bundle_id.split(","), amount: order.amount, currency: order.currency } as PaymentQuote, order.coupon_code || null);
    return prepareSuperProfileCheckout(order.id, offer);
  },
};
