import { NextRequest } from "next/server";
import {
  getOrder,
  reconcileOrder,
  validReceipt,
} from "@/lib/astro-map/payments";
import { database, json } from "@/lib/astro-map/server";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("order") || "";
  try {
    if (
      !validReceipt(id, request.cookies.get(`ar_am_receipt_${id}`)?.value || "")
    )
      return json(
        { error: "Open your receipt in the browser used for checkout." },
        403,
      );
    let order = await getOrder(id);
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.payment_status !== "paid") order = await reconcileOrder(order);
    const deliveries = await database()
      .from("us_astro_map_deliveries")
      .select("kind,status")
      .eq("order_id", id);
    if (deliveries.error) throw new Error("Delivery status unavailable");
    return json({
      orderId: id,
      status: order.payment_status,
      amount: order.amount_cents,
      deliveryDueAt: order.delivery_due_at,
      reportStatus:
        deliveries.data?.find((d) => d.kind === "report")?.status || "pending",
      refundedCents: order.refunded_cents,
    });
  } catch {
    return json(
      { error: "We’re checking your payment. Please try again shortly." },
      503,
    );
  }
}
