import { fetchShiprocketOrder, isShiprocketReference, shiprocketConfig, validateShiprocketOrder } from "./shiprocket-checkout-api";
import { shiprocketSession } from "./shiprocket-checkout";
import type { SavedPayment } from "./payments/reconcile";

/** Read-only provider verification shared by checkout recovery and support. */
export async function verifyShiprocketPayment(order: SavedPayment) {
  if (order.gateway !== "shiprocket" || !isShiprocketReference(order.id) || order.payment_mode !== shiprocketConfig().mode)
    throw new Error("Fastrr order environment or reference mismatch");
  const session = await shiprocketSession(order.id);
  if (!session?.provider_order_id) return { status: "pending" as const };
  if (order.gateway_order_id && order.gateway_order_id !== session.provider_order_id)
    throw new Error("Fastrr order binding mismatch");
  const result = validateShiprocketOrder(
    { ...order, gateway_order_id: session.provider_order_id },
    await fetchShiprocketOrder(session.provider_order_id, order.payment_mode),
    session.variant_id,
  );
  return { ...result, providerOrderId: session.provider_order_id };
}
