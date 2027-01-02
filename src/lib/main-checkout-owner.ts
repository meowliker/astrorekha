import type { NextRequest, NextResponse } from "next/server";
import { createCheckoutSession, verifyCheckoutSession } from "./checkout-session";
import { reportSessionUser } from "./report-session";

const cookie = "ar_main_checkout_owner";
const orderCookie = "ar_main_checkout_order";

export function mainCheckoutOwner(request: NextRequest) {
  return reportSessionUser(request) || verifyCheckoutSession(request.cookies.get(cookie)?.value)
    || verifyCheckoutSession(request.cookies.get("ar_superprofile_owner")?.value);
}

export function setMainCheckoutOwner(response: NextResponse, userId: string) {
  response.cookies.set(cookie, createCheckoutSession(userId), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 86400,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function mainCheckoutOrder(request: NextRequest) {
  const subject = verifyCheckoutSession(request.cookies.get(orderCookie)?.value);
  return subject?.startsWith("order:") ? subject.slice(6) : null;
}

export function setMainCheckoutOrder(response: NextResponse, orderId: string) {
  response.cookies.set(orderCookie, createCheckoutSession("order:" + orderId), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 86400,
  });
  return response;
}
