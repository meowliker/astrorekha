/** SuperProfile owns its Meta Purchase pair. Its payment-success timestamp is
 * not available to us. GA4 records our first verified-purchase observation,
 * explicitly labelled as such; this must never be written into paid_at.
 */
export type SuperProfileTrackingOrder = {
  id: string; gateway?: string; app_id?: string; funnel_id?: string;
  payment_status?: string; payment_mode?: string; created_at?: string | null;
  payment_verified_at?: string | null; fulfilled_at?: string | null;
  gateway_transaction_id?: string | null;
};

export const isSuperProfileTrackingOrder = (order: { id: string; gateway?: string }) =>
  order.gateway === "superprofile" || order.id.startsWith("ARSP");

export function superProfileGa4Time(order: SuperProfileTrackingOrder, now = Date.now()): number | null {
  if (order.gateway !== "superprofile" || !/^ARSP[a-f0-9]{32}$/.test(order.id)
    || order.app_id !== "astrorekha" || order.funnel_id !== "main" || order.payment_mode !== "live"
    || order.payment_status !== "paid" || !order.gateway_transaction_id) return null;
  const created = Date.parse(order.created_at || "");
  const verified = Date.parse(order.payment_verified_at || "");
  const fulfilled = Date.parse(order.fulfilled_at || "");
  // Late discovery is not a new purchase. Old or inconsistent evidence stays
  // held for review; retries never replace the original verification time.
  if (![created, verified, fulfilled].every(Number.isFinite) || created > verified || verified > fulfilled
    || fulfilled > now + 60_000 || verified > now + 60_000
    || created < now - 72 * 60 * 60 * 1000) return null;
  return verified;
}
