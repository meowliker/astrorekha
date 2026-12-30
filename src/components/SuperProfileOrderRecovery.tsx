"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { isSuperProfileOrderId } from "@/lib/superprofile-return";

type RecoveryOrder = { id: string; title: string; amount: number; paid: boolean; createdAt: string };

export function SuperProfileOrderRecovery({ onRecovered, contact }: { contact?: {txnId:string;email:string;missing:boolean}; onRecovered: (id: string, hasPassword: boolean) => void }) {
  const [email, setEmail] = useState(contact?.email || "");
  const [phone,setPhone] = useState("");
  const [code, setCode] = useState("");
  const [orders, setOrders] = useState<RecoveryOrder[]>([]);
  const [hasPassword, setHasPassword] = useState(false);
  const [verification, setVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(action: "send" | "verify", event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/superprofile/recover", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, email, code, ...(contact ? {contactOrder:contact.txnId,phone} : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json();
      if (!response.ok || data.ok !== true) throw new Error(data.error || "We couldn’t check your purchase. Please try again.");
      if (action === "send") {
        setVerification(true);
        setCode("");
      } else {
        const available: RecoveryOrder[] = Array.isArray(data.orders)
          ? data.orders.filter((order: RecoveryOrder) => order && typeof order.id === "string" && (isSuperProfileOrderId(order.id))) : [];
        if (!available.length) throw new Error("We couldn’t find your checkout. Please try again.");
        if (available.length === 1) onRecovered(available[0].id, data.hasPassword === true);
        else {
          setOrders(available);
          setHasPassword(data.hasPassword === true);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.name === "Error" ? cause.message : "We couldn’t check your purchase. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (orders.length) {
    return <div className="mt-5 space-y-3 text-left">
      <p className="text-sm text-muted-foreground">Choose the purchase you just made.</p>
      {orders.map(order => <Button key={order.id} type="button" variant="outline"
        className="h-auto w-full justify-between gap-3 whitespace-normal py-3 text-left"
        onClick={() => onRecovered(order.id, hasPassword)}>
        <span>{order.title}<br /><span className="text-xs text-muted-foreground">{order.paid ? "Payment confirmed" : "Checking payment"}</span></span>
        <span className="shrink-0">₹{order.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
      </Button>)}
    </div>;
  }

  return <form onSubmit={event => void submit(verification ? "verify" : "send", event)} className="mt-5 space-y-4 text-left">
    <label className="block text-sm font-medium">Checkout email
      <input type="email" autoComplete="email" required maxLength={254} value={email}
        onChange={event => setEmail(event.target.value)} disabled={verification || busy || !!contact?.email}
        className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2" />
    </label>
    {contact?.missing && <label className="block text-sm font-medium">Checkout mobile number
      <input type="tel" autoComplete="tel" required maxLength={18} value={phone} disabled={verification || busy}
        onChange={event => setPhone(event.target.value)} className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2" />
    </label>}
    {verification && <>
      <p className="text-sm text-muted-foreground" role="status">If this email matches your checkout, a code is on its way. Check your inbox and spam folder.</p>
      <label className="block text-sm font-medium">Email code
        <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code}
          onChange={event => setCode(event.target.value.replace(/\D/g, ""))} disabled={busy}
          className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2" />
      </label>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" disabled={busy || (verification && code.length !== 6)} className="w-full">
      {busy ? "Please wait…" : verification ? "Verify and continue" : "Email me a code"}
    </Button>
    {verification && <div className="flex justify-between gap-2 text-sm">
      {!contact?.email && <button type="button" disabled={busy} onClick={() => { setVerification(false); setError(""); setCode(""); }} className="text-primary underline">Use a different email</button>}
      <button type="button" disabled={busy} onClick={() => void submit("send")} className="text-primary underline">Resend code</button>
    </div>}
  </form>;
}
