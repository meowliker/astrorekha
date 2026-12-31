import { openShiprocketCheckout, type ShiprocketBrowserCheckout } from "./shiprocket-checkout-browser";
import { pineLabsCheckoutUrl } from "./pinelabs-checkout-url";
import { isSuperProfileOrderId, rememberSuperProfileOrder } from "./superprofile-return";

function verifiedSuperProfileCart(action?: string): string | null {
  if (!action) return null;
  try {
    const url = new URL(action);
    if (url.origin !== "https://superprofile.bio" || !/^\/vp\/[a-f0-9]{24}$/.test(url.pathname)
      || url.username || url.password || url.hash) return null;
    const reference = url.searchParams.get("utm_content") || "";
    if (!/^arsp_[A-Za-z0-9_-]{43}$/.test(reference)) return null;
    const expected = {
      utm_source: "astrorekha", utm_medium: "checkout", utm_campaign: "main_bundle",
      utm_content: reference, ar_checkout: reference, checkout: "true",
    };
    if (url.searchParams.size !== Object.keys(expected).length || Object.entries(expected).some(([key, value]) =>
      url.searchParams.getAll(key).length !== 1 || url.searchParams.get(key) !== value
    )) return null;
    return url.toString();
  } catch {
    return null;
  }
}
/** Hosted backup checkout; preserves the existing recovery state saved by each caller. */
export function openPaytmCheckout(data: { txnId?: string; gateway?: string; action?: string; pending?: boolean; checkPaymentStatus?: boolean; fields?: Record<string, string>; shiprocket?: ShiprocketBrowserCheckout }): boolean | Promise<boolean> {
  if (data.gateway === "superprofile") {
    const orderId = data.txnId || "";
    if (!isSuperProfileOrderId(orderId)) throw new Error("Invalid checkout reference");
    if (data.checkPaymentStatus) {
      window.location.assign(`/payment/processing?txnid=${orderId}`);
      return true;
    }
    const cart = data.pending ? null : verifiedSuperProfileCart(data.action);
    if (cart) {
      rememberSuperProfileOrder(orderId);
      try {
        window.location.assign(cart);
        return true;
      } catch { /* Keep the same order available on the recovery page. */ }
    }
    window.location.assign(`/payment/superprofile?txnid=${orderId}`);
    return true;
  }
  if (data.gateway === "shiprocket") {
    const url = new URL(data.action || "", window.location.origin);
    if (url.origin !== window.location.origin || url.pathname !== "/api/shiprocket/checkout" || url.username || url.password || !url.searchParams.get("state")) throw new Error("Invalid checkout destination");
    if (data.shiprocket) return openShiprocketCheckout(data.shiprocket).then(() => true);
    window.location.assign(url.toString()); // Previously created checkout links remain recoverable.
    return true;
  }
  if (data.gateway === "pinelabs") { window.location.assign(pineLabsCheckoutUrl(data.action || "")); return true; }
  if (data.gateway !== "paytm" && data.gateway !== "airpay") return false;
  const url = new URL(data.action || "");
  if (data.gateway === "airpay") {
    if (url.origin !== "https://payments.airpay.co.in" || url.pathname !== "/pay/v4/" || url.username || url.password || !url.searchParams.get("token") || !data.fields?.encdata || !data.fields?.privatekey || !data.fields?.checksum || !data.fields?.merchant_id) throw new Error("Invalid checkout destination");
  } else if (!["https://secure.paytmpayments.com", "https://securestage.paytmpayments.com"].includes(url.origin) || url.pathname !== "/theia/api/v1/showPaymentPage" || !data.fields?.txnToken) throw new Error("Invalid checkout destination");
  const form = document.createElement("form");
  form.method = "POST"; form.action = url.toString();
  for (const [name, value] of Object.entries(data.fields)) {
    const input = document.createElement("input"); input.type = "hidden"; input.name = name; input.value = value; form.appendChild(input);
  }
  document.body.appendChild(form); form.submit();
  return true;
}
