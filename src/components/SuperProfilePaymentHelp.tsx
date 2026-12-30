"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

type Props = { txnId: string; onConfirmed: () => void; onOwnerRequired: () => void };

export function SuperProfilePaymentHelp({ txnId, onConfirmed, onOwnerRequired }: Props) {
  const [paymentId, setPaymentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/superprofile/payment-id", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txnId, paymentId: paymentId.trim() }),
        signal: AbortSignal.timeout(35_000), cache: "no-store",
      });
      if (response.status === 401) return onOwnerRequired();
      if (response.ok && (await response.json()).confirmed === true) return onConfirmed();
      if (response.status === 429) setError("Too many attempts. Contact support or try again in 15 minutes.");
      else if (response.status === 400) setError("Enter the Cosmofeed payment ID, not your bank reference or AstroRekha order number.");
      else setError("We couldn’t match this ID yet. Check the ID or contact support. Do not pay again.");
    } catch {
      setError("We couldn’t reach the payment service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-5 space-y-3 border-t border-border pt-4 text-left text-sm">
    <p className="text-muted-foreground">Need help?{" "}
      <a className="text-primary underline" href={`mailto:team.astrorekha@gmail.com?subject=${encodeURIComponent("Payment help for " + txnId)}`}>Contact support</a>.
      {" "}Your order number is included automatically.
    </p>
    <details>
      <summary className="cursor-pointer font-semibold text-primary">Other ways to verify your payment</summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <label className="block font-medium">Cosmofeed payment ID
          <input className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-base"
            required maxLength={40} autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
            value={paymentId} disabled={busy} onChange={event => setPaymentId(event.target.value)} />
        </label>
        <p className="text-muted-foreground">Use the payment ID from your SuperProfile or Cosmofeed receipt. Leave out your bank details.</p>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !paymentId.trim()}>
          {busy ? "Verifying…" : "Verify payment"}
        </Button>
      </form>
    </details>
  </section>;
}
