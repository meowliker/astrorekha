import { pixelEvents } from "./pixel-events";
import type { PayUStatus } from "./payu-checkout-recovery";

/** Reopening an old receipt must not create another conversion after Meta's dedupe window. */
export function trackVerifiedPaymentPurchase(payment: PayUStatus, product: string, now = Date.now()) {
  const paidAt = Date.parse(payment.paidAt || "");
  if (payment.success !== true || !["paid", "success", "captured"].includes(payment.status || "") ||
      !payment.purchaseEventId || !Number.isFinite(paidAt) || paidAt > now || now - paidAt >= 48 * 3600000 ||
      !Number.isFinite(payment.amount) || (payment.amount || 0) <= 0) return;
  pixelEvents.purchase(payment.amount!, product, product, payment.purchaseEventId, payment.experiment_id && payment.experiment_variant ? {experiment_id:payment.experiment_id,experiment_variant:payment.experiment_variant} : {});
}
