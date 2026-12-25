const TABOOLA_ACCOUNT_ID = 2162615;
const TABOOLA_EVENT = "astrorekha_purchase";
const NORMAL_INDIA_PAYWALL = "/onboarding/bundle-pricing";
const MAX_PURCHASE_AGE = 48 * 60 * 60 * 1000;

export type TaboolaPurchase = {
  orderId: string;
  amountPaise: number;
  paidAt: string;
};

type BundleOrder = {
  id: string;
  type?: string | null;
  amount: number;
  currency?: string | null;
  app_id?: string | null;
  funnel_id?: string | null;
  is_internal_order?: boolean | null;
  is_test?: boolean | null;
  payment_mode?: string | null;
  payment_status?: string | null;
  fulfilled_at?: string | null;
  paid_at?: string | null;
};

/** Only saved, fulfilled India bundle orders can supply the purchase payload. */
export function taboolaPurchaseForOrder(order: BundleOrder, legacyPayULive = false): TaboolaPurchase | undefined {
  const live = order.payment_mode === "live" || (order.payment_mode == null && legacyPayULive);
  const paidAt = order.paid_at || order.fulfilled_at;
  if (!live || order.is_test !== false || order.is_internal_order !== false ||
      !["paid", "success", "captured"].includes(order.payment_status ?? "") ||
      !order.fulfilled_at || !paidAt || !Number.isFinite(Date.parse(paidAt)) ||
      (order.type !== "bundle" && order.type !== "bundle_payment") ||
      order.currency !== "INR" || !Number.isSafeInteger(order.amount) || order.amount <= 0 ||
      (order.app_id != null && order.app_id !== "astrorekha") ||
      (order.funnel_id != null && order.funnel_id !== "main")) return;
  return { orderId: order.id, amountPaise: order.amount, paidAt };
}

type TaboolaPixelEvent = {
  notify: "event";
  name: typeof TABOOLA_EVENT;
  id: number;
  orderid: string;
  revenue: number;
  currency: "INR";
};

/** Queue an event for the base pixel installed in GTM. Checkout remains independent of tracking. */
export async function reportTaboolaPurchase(
  purchase: TaboolaPurchase | undefined,
  checkout: { txnid: string; checkoutPath?: string } | null,
  now = Date.now(),
) {
  if (typeof window === "undefined" || process.env.NODE_ENV !== "production" ||
      !["astrorekha.com", "www.astrorekha.com"].includes(window.location.hostname) ||
      window.location.pathname !== "/payment/processing" ||
      !purchase || checkout?.checkoutPath !== NORMAL_INDIA_PAYWALL ||
      checkout.txnid !== purchase.orderId || !/^[A-Za-z0-9_-]{5,100}$/.test(purchase.orderId) ||
      !Number.isSafeInteger(purchase.amountPaise) || purchase.amountPaise <= 0) return;
  const paidAt = Date.parse(purchase.paidAt);
  if (!Number.isFinite(paidAt) || paidAt > now || now - paidAt >= MAX_PURCHASE_AGE) return;

  const target = window as Window & { _tfa?: TaboolaPixelEvent[] };
  const key = `ar_taboola_purchase_v1:${purchase.orderId}`;
  const queue = () => {
    // Reserve the ID before queueing. A browser without storage skips the conversion
    // because it cannot safely deduplicate a refresh.
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, "1");
    try {
      (target._tfa ??= []).push({
        notify: "event",
        name: TABOOLA_EVENT,
        id: TABOOLA_ACCOUNT_ID,
        orderid: purchase.orderId,
        revenue: purchase.amountPaise / 100,
        currency: "INR",
      });
    } catch {
      window.localStorage.removeItem(key);
    }
  };
  try {
    if (window.navigator.locks) await window.navigator.locks.request(key, queue);
    else queue();
  } catch { /* An unavailable ad pixel or storage must not affect the receipt. */ }
}
