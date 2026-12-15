import { NextRequest } from "next/server";
import { json, limitedJson, sameOrigin } from "@/lib/astro-map/server";
import { getOrder, receiptCookie } from "@/lib/astro-map/payments";
import { validReceiptAccess } from "@/lib/astro-map/receipt-access";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  try {
    const body = await limitedJson(request);
    const id = typeof body.order === "string" ? body.order : "";
    if (!validReceiptAccess(id, body.token)) return json({ error: "This order link is invalid or expired. Contact team@astrorekha.com for help." }, 403);
    const order = await getOrder(id);
    if (!order || order.payment_status !== "paid") return json({ error: "Confirmed order not found." }, 404);
    const response = json({ ok: true });
    response.cookies.set(receiptCookie(id));
    return response;
  } catch {
    return json({ error: "We couldn’t open your order yet. Please try again." }, 503);
  }
}
