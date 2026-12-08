import { createHmac, timingSafeEqual } from "node:crypto";

// Separate signing purpose: an unfinished lead's checkout cookie is not a
// report/login session and cannot be copied into ar_report_session.
function sign(payload: string) {
  const secret = process.env.REPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Checkout session signing is unavailable");
  return createHmac("sha256", secret).update(`astrorekha:checkout-session:v1:${payload}`).digest("base64url");
}
export function createCheckoutSession(userId: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(now / 1000) + 86400 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
export function verifyCheckoutSession(token?: string, now = Date.now()): string | null {
  if (!token || token.length > 2048) return null;
  try {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(sign(payload)), actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof value.sub === "string" && value.sub.trim() && Number.isSafeInteger(value.exp) && value.exp > Math.floor(now / 1000) ? value.sub : null;
  } catch { return null; }
}
