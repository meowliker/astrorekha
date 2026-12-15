import { NextRequest } from "next/server";
import { database, json, limitedJson, sameOrigin } from "@/lib/astro-map/server";
import { getOrder, validReceipt } from "@/lib/astro-map/payments";
import { parseBirthDetails } from "@/lib/astro-map/birth-details";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request);
    const id = typeof body.order === "string" ? body.order : "";
    if (!validReceipt(id, request.cookies.get(`ar_am_receipt_${id}`)?.value || "")) {
      return json({ error: "Open the secure order link in your confirmation email to save your details." }, 403);
    }
    const details = parseBirthDetails(body.details);
    if (!details) return json({ error: "Enter your full name and check your birthplace, birth date and time. If you don’t know the time, choose the 12:30 AM option." }, 400);
    const order = await getOrder(id);
    if (!order) return json({ error: "Order not found." }, 404);
    if (order.payment_status !== "paid" || order.refunded_cents > 0) return json({ error: "A confirmed, nonrefunded payment is required." }, 409);
    const saved = await database().rpc("confirm_us_astro_map_birth_details", { p_order: id, p_details: details });
    if (saved.error?.code === "23505") return json({ error: "This order’s details were already confirmed in another window. Reload to view the saved details.", code: "already_confirmed" }, 409);
    if (saved.error?.code === "22023") return json({ error: "Please check your birth details and try again." }, 400);
    if (saved.error || !saved.data?.confirmedAt) throw new Error("Save unavailable");
    // The RPC commits the details and report queue together. Identical retries return the same result.
    return json({ ok: true, ...saved.data });
  } catch {
    return json({ error: "We couldn’t confirm your details yet. Your entries are still here. Please try again." }, 503);
  }
}
