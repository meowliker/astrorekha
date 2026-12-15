import crypto from "node:crypto";
import { validOrderId } from "./catalog";
const MAX_AGE = 30 * 86400;
function signature(id: string, expires: number) {
  const secret = process.env.US_SOULMATE_RECEIPT_SECRET;
  if (!secret || secret.length < 32) throw new Error("Receipt access unavailable");
  return crypto.createHmac("sha256", secret).update(`astro-map-access:v1:${id}:${expires}`).digest("hex");
}
export function createReceiptAccess(id: string, now = Date.now()) {
  if (!validOrderId(id)) throw new Error("Invalid order");
  const expires = Math.floor(now / 1000) + MAX_AGE;
  return `${expires}.${signature(id, expires)}`;
}
export function validReceiptAccess(id: string, token: unknown, now = Date.now()) {
  if (!validOrderId(id) || typeof token !== "string") return false;
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return false;
  const expires = Number(match[1]), seconds = Math.floor(now / 1000);
  if (expires <= seconds || expires > seconds + MAX_AGE + 60) return false;
  return crypto.timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(signature(id, expires), "hex"));
}
export function receiptAccessUrl(id: string) {
  // A fragment is not sent in HTTP requests/referrers; the client exchanges it for an HttpOnly cookie.
  return `https://astrorekha.com/us/astro-map/payment?order=${id}#access=${createReceiptAccess(id)}`;
}
