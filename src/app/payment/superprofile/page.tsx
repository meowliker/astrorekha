"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { rememberSuperProfileOrder } from "@/lib/superprofile-return";
import { Button } from "@/components/ui/button";
import { superProfileCheckoutRequest } from "@/lib/superprofile-checkout-request";

type Checkout = { hostedContact?:boolean; ready?: boolean; paid?: boolean; title?: string; amount?: number; reference?: string; checkoutUrl?: string; automaticReference?: boolean; directReturn?: boolean; consentFinalized?: boolean; analyticsConsent?: boolean };
function CheckoutContent() {
  const id = useSearchParams().get("txnid") || "";
  const [data, setData] = useState<Checkout | null>(null), [error, setError] = useState("");
  const [copied, setCopied] = useState(false), [loading, setLoading] = useState(true);
  const [whatsapp, setWhatsapp] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(false);
  async function load(prepare = false) {
    setLoading(true); setError("");
    try {
      if (!/^ARSP[a-f0-9]{32}$/.test(id)) throw new Error("Invalid checkout reference");
      const endpoint = `/api/superprofile/checkout?txnid=${encodeURIComponent(id)}`;
      if (prepare) await superProfileCheckoutRequest(endpoint, { method: "POST" });
      const result = await superProfileCheckoutRequest<Checkout>(endpoint);
      if (result.paid) { window.location.replace(`/payment/processing?txnid=${id}`); return; }
      setData(result); setAnalyticsConsent(result.analyticsConsent === true);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to open checkout"); }
    finally { setLoading(false); }
  }
  async function openCheckout() {
    if (!data?.checkoutUrl) return;
    // Open synchronously so mobile browsers can create the tab; fill it only after saving the choice.
    const direct = data.directReturn === true && data.automaticReference === true;
    const paymentTab = direct ? null : window.open("about:blank", "_blank");
    if (paymentTab) paymentTab.opener = null;
    setLoading(true); setError("");
    try {
      if (!data.consentFinalized) {
        await superProfileCheckoutRequest(`/api/superprofile/checkout?txnid=${encodeURIComponent(id)}&action=consent`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ analytics: analyticsConsent, ...(data.hostedContact ? {whatsapp} : {}) }),
        });
        setData({ ...data, consentFinalized: true });
      }
      rememberSuperProfileOrder(id);
      if (direct) window.location.assign(data.checkoutUrl);
      else if (paymentTab) {
        paymentTab.location.href = data.checkoutUrl;
        window.location.replace("/payment/processing?txnid=" + id);
      }
      else throw new Error("Allow pop-ups for AstroRekha, then open checkout again.");
    } catch (e) { paymentTab?.close(); setError(e instanceof Error ? e.message : "Unable to open checkout"); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <main className="min-h-screen bg-background px-5 py-12"><div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6">
    <h1 className="text-2xl font-semibold">Complete your payment</h1>
    {data?.ready && <>
      <p className="mt-4">{data.title}</p><p className="mt-2 text-2xl font-bold text-primary">₹{data.amount?.toFixed(2)}</p>
      {data.automaticReference ? <p className="mt-4 text-sm text-muted-foreground">Your order is linked automatically. Continue to secure checkout below.</p> : <>
      <p className="mt-4 text-sm text-muted-foreground">Copy your order reference below. Paste it into “AstroRekha order reference” on the SuperProfile checkout page so we can unlock your purchase.</p>
      <code className="my-4 block break-all rounded-lg bg-background p-3 text-sm">{data.reference}</code>
      <Button className="w-full" onClick={async () => { try { await navigator.clipboard.writeText(data.reference!); setCopied(true); } catch { setError("Select and copy the reference above."); } }}>{copied ? "Reference copied" : "Copy order reference"}</Button>
      </>}
      {data.hostedContact && !data.consentFinalized && <label className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={whatsapp} onChange={e => setWhatsapp(e.target.checked)} />
        Send my invoice and report updates on WhatsApp at the number I enter at checkout.
      </label>}
      {!data.consentFinalized && <label className="mt-4 flex items-start gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={analyticsConsent} onChange={e => setAnalyticsConsent(e.target.checked)} />Allow purchase analytics to help improve AstroRekha (optional).</label>}
      <Button className="mt-4 w-full" disabled={loading} onClick={() => void openCheckout()}>Open SuperProfile checkout</Button>
      <p className="mt-4 text-sm text-muted-foreground">{data.directReturn ? "After payment, you’ll return to AstroRekha automatically." : "After payment, return to this tab to check your payment."} Do not pay again while confirmation is pending.</p>
    </>}
    {loading && <p className="mt-4">Loading your checkout…</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-400">{error}</p>}
    {!loading && !data?.ready && <Button className="mt-4 w-full" onClick={() => void load(true)}>Retry checkout setup</Button>}
    {/^ARSP[a-f0-9]{32}$/.test(id) && <a className="mt-5 block text-center text-primary underline" href={`/payment/processing?txnid=${id}`}>Check payment and open reports</a>}
  </div></main>;
}
export default function SuperProfileCheckoutPage() { return <Suspense fallback={<p>Loading checkout…</p>}><CheckoutContent /></Suspense>; }
