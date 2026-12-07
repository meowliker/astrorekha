import { shiprocketConfig, isShiprocketReference, isShiprocketReportId } from "./shiprocket-checkout-api";
import { verifyShiprocketPayment } from "./shiprocket-verification";
import { fulfillPayUPayment } from "./payu-fulfillment";
import { reconcileGatewayOrder } from "./payments/reconcile";
export async function reconcileShiprocketOrder(id: string, expectedCustomerId?: string) {
  return reconcileGatewayOrder(id, {
    id: "shiprocket", label: "Fastrr", leaseMs: 60000, validReference: isShiprocketReference,
    assertOrder(order) {
      if (order.payment_mode !== shiprocketConfig().mode) throw new Error("Fastrr order environment mismatch");
      if (expectedCustomerId !== undefined && (!isShiprocketReportId(id) ||
          order.user_id !== expectedCustomerId || ["refunded", "chargeback", "partially_refunded"].includes(order.payment_status)))
        throw new Error("Fastrr support payment ownership or status changed");
    },
    verify: verifyShiprocketPayment,
    async fulfillReports(order, result) {
      const fulfilled = await fulfillPayUPayment({ txnid: order.id, mihpayid: result.transactionId, status: "success", amount: (order.amount / 100).toFixed(2),
        email: order.customer_email, phone: order.customer_phone, firstname: order.customer_name, productinfo: order.product_name }, { verifiedByShiprocketApi: true, paidAt: result.paidAt });
      if (!fulfilled.success) throw new Error("Unable to save report access");
    },
  });
}
