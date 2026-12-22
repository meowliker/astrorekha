import { NextRequest } from "next/server";
import {
  getOrder,
  reconcileOrder,
  validReceipt,
} from "@/lib/astro-map/payments";
import { birthDetailsDraft, needsBirthDetails } from "@/lib/astro-map/birth-details";
import { database, json } from "@/lib/astro-map/server";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("order") || "";
  try {
    if (
      !validReceipt(id, request.cookies.get(`ar_am_receipt_${id}`)?.value || "")
    )
      return json(
        { error: "Open the secure order link in your confirmation email, or return to the browser used for checkout." },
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
      planId: order.plan_id ?? null,
      deliveryDueAt: order.birth_details_confirmed_at
        ? new Date(Date.parse(order.birth_details_confirmed_at) + 24 * 3600000).toISOString()
        : order.delivery_due_at,
      needsBirthDetails: order.payment_status === "paid" && needsBirthDetails(order),
      birthDetails: order.payment_status === "paid" ? birthDetailsDraft(order) : null,
      detailsConfirmedAt: order.birth_details_confirmed_at || null,
      customerEmail: order.payment_status === "paid" ? order.customer_email : null,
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
