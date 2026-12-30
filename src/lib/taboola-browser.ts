export const TABOOLA_ACCOUNT_ID = 2162615;
export const GTM_READY_EVENT = "astrorekha:gtm-ready";
export const NORMAL_INDIA_PAYWALL = "/onboarding/bundle-pricing";

const pixelLibrary = `https://cdn.taboola.com/libtrc/unip/${TABOOLA_ACCOUNT_ID}/tfa.js`;
const normalIndiaPaths = /^\/(?:onboarding(?:\/[a-z0-9-]+)?|welcome(?:-b)?|soulmate-reading|career-reading|marriage-reading)?$/;
const prelanderPaths = new Set(["/soulmate-reading", "/career-reading", "/marriage-reading"]);
const paymentPath = "/payment/processing";
const CLICK_CONTROLS = 'a[href], button, input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], input[type="radio"], summary, [role="button"], [role="radio"], [role="checkbox"], [role="tab"], [role="switch"], [role="option"], [role="menuitem"], [data-taboola-control]';

type ClickEvent = "astrorekha_cta_click" | "astrorekha_next_click" | "astrorekha_button_click";
type PixelEvent = { name: "page_view" | ClickEvent; "item-url": string };
type TaboolaGtmEvent =
  | { name: "astrorekha_prelander_cta_click"; "item-url": string }
  | { name: "astrorekha_begin_checkout"; orderid: string }
  | { name: "astrorekha_purchase"; orderid: string; revenue: number; currency: "INR" };

type PixelWindow = Window & {
  dataLayer?: unknown[];
  _tfa?: Array<PixelEvent & { notify: "event"; id: number }>;
  astrorekhaGtmPage?: string;
};

export function canTrackTaboola() {
  return typeof window !== "undefined" && process.env.NODE_ENV === "production" &&
    ["astrorekha.com", "www.astrorekha.com"].includes(window.location.hostname);
}

export function queueTaboolaEvent(event: PixelEvent) {
  const target = window as PixelWindow;
  (target._tfa ??= []).push({ notify: "event", id: TABOOLA_ACCOUNT_ID, ...event });
}

function queueTaboolaGtmEvent(event: TaboolaGtmEvent) {
  const target = window as PixelWindow;
  (target.dataLayer ??= []).push({ event: event.name, arTaboola: event });
}

export async function queueTaboolaOrderEvent(event: Exclude<TaboolaGtmEvent, { name: "astrorekha_prelander_cta_click" }>) {
  if (!/^[A-Za-z0-9_-]{5,100}$/.test(event.orderid)) return;
  // Retain the existing purchase key so receipts tracked before this release
  // cannot send a second conversion when opened again.
  const prefix = event.name === "astrorekha_purchase" ? "ar_taboola_purchase_v1" : "ar_taboola_checkout_v1";
  const key = `${prefix}:${event.orderid}`;
  const queue = () => {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, "1");
    try {
      queueTaboolaGtmEvent(event);
    } catch {
      window.localStorage.removeItem(key);
    }
  };
  try {
    if (window.navigator.locks) await window.navigator.locks.request(key, queue);
    else queue();
  } catch { /* Measurement must never interrupt checkout. */ }
}

export function reportTaboolaCheckout(orderId: string) {
  if (!canTrackTaboola() || cleanPath(window.location.pathname) !== NORMAL_INDIA_PAYWALL) return;
  return queueTaboolaOrderEvent({ name: "astrorekha_begin_checkout", orderid: orderId });
}

export function taboolaGtmPage() {
  return (window as PixelWindow).astrorekhaGtmPage;
}

function cleanPath(path: string) {
  return path.replace(/\/+$/, "") || "/";
}

function isNormalIndiaPayment() {
  try {
    const pending = JSON.parse(window.localStorage.getItem("astrorekha_pending_payu_payment") || "null");
    const orderId = new URLSearchParams(window.location.search).get("txnid");
    return pending?.checkoutPath === NORMAL_INDIA_PAYWALL && (!orderId || pending.txnid === orderId);
  } catch {
    return false;
  }
}

function scopedPage(path: string) {
  return normalIndiaPaths.test(path) || (path === paymentPath && isNormalIndiaPayment());
}

function trackPageEvent(name: "page_view" | ClickEvent, path: string) {
  try {
    queueTaboolaEvent({ name, "item-url": new URL(path, window.location.origin).href });

    // If GTM started on an out-of-scope page, its base tag didn't install the
    // library. Load it only when the user enters this funnel in that document.
    const gtmPage = taboolaGtmPage();
    if (gtmPage && cleanPath(gtmPage) !== paymentPath && !normalIndiaPaths.test(cleanPath(gtmPage)) &&
        !document.querySelector(`script[src="${pixelLibrary}"]`)) {
      const script = document.createElement("script");
      script.src = pixelLibrary;
      script.async = true;
      document.head.appendChild(script);
    }
  } catch { /* Measurement must never interrupt navigation or checkout. */ }
}

export function createTaboolaPageTracker() {
  const pending: Array<{ path: string; tracked: boolean }> = [];
  let lastPath: string | undefined;
  let ready = false;

  function visit(rawPath: string) {
    const path = cleanPath(rawPath);
    if (path === lastPath) return;
    lastPath = path;
    const tracked = scopedPage(path);
    if (!ready) pending.push({ path, tracked });
    else if (tracked) trackPageEvent("page_view", path);
  }

  function start(gtmPage: string) {
    if (ready) return;
    // GTM owns the page it saw at startup. If it loaded after a route change,
    // fill in the earlier committed pages and suppress only its one page view.
    visit(gtmPage);
    pending.pop();
    ready = true;
    for (const page of pending.splice(0)) {
      if (page.tracked) trackPageEvent("page_view", page.path);
    }
  }

  return { visit, start };
}

export function trackTaboolaClick(event: MouseEvent) {
  if (!event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return;
  const control = event.target.closest(CLICK_CONTROLS);
  if (!control || control.matches(":disabled") || control.closest('[aria-disabled="true"], [inert]')) return;

  const path = cleanPath(window.location.pathname);
  if (!scopedPage(path)) return;
  // The label is used locally to classify the control. Never send DOM text,
  // chosen answers, destination URLs, or query strings to the pixel.
  const label = (control.getAttribute("aria-label") || control.textContent || "").trim();
  const purpose = control.getAttribute("data-taboola-control");
  if (purpose === "cta" && prelanderPaths.has(path)) {
    try {
      queueTaboolaGtmEvent({ name: "astrorekha_prelander_cta_click", "item-url": window.location.origin + path });
    } catch { /* The link should still navigate if tracking is unavailable. */ }
    return;
  }
  const name = purpose === "cta" || /^begin your journey\b/i.test(label) ? "astrorekha_cta_click"
    : /^(?:next|continue)\b/i.test(label) ? "astrorekha_next_click" : "astrorekha_button_click";
  trackPageEvent(name, path);
}
