/** Stable across retries; storage restrictions must not break other gateways. */
const memory = new Map<string, string>();
function read(key: string) {
  try { return sessionStorage.getItem(key) || memory.get(key); } catch { return memory.get(key); }
}
function write(key: string, value: string) {
  memory.set(key, value);
  try { sessionStorage.setItem(key, value); } catch { /* Tab memory remains available. */ }
}
function remove(key: string) {
  memory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
}
export async function initiatePaymentFetch(input: string, init: RequestInit) {
  const body = JSON.parse(String(init.body));
  const key = "astrorekha_checkout_attempt:" + JSON.stringify([body.email?.trim().toLowerCase(), body.type,
    body.bundleId, body.packageId, body.receiptParentOrderId]);
  const attempt = read(key) || crypto.randomUUID();
  write(key, attempt);
  const headers = new Headers(init.headers);
  headers.set("X-Checkout-Attempt", attempt);
  const response = await fetch(input, { ...init, headers });
  if (response.ok) {
    try {
      const data = await response.clone().json();
      if (typeof data.txnId === "string") write("astrorekha_attempt_order:" + data.txnId, key);
    } catch { /* Leave response handling to the checkout. */ }
  }
  return response;
}
export function clearCompletedPaymentAttempts(orderId: string) {
  const mapping = "astrorekha_attempt_order:" + orderId;
  const key = read(mapping);
  if (key) remove(key);
  remove(mapping);
}
