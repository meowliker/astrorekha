"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Check, CheckCheck, Clock3, Copy, LoaderCircle, Mail, MapPin, ShieldCheck, X } from "lucide-react";
import { ASTRO_MAP_PATH, money, validOrderId } from "@/lib/astro-map/catalog";
import { parseBirthDetails, type BirthDetails } from "@/lib/astro-map/birth-details";
import { BirthDateInput } from "./birth-date-input";
import { PlaceInput } from "./place-input";
import shared from "./astro-map.module.css";
import styles from "./order-receipt.module.css";

type OrderStatus = {
  orderId: string;
  status: string;
  amount: number;
  deliveryDueAt: string | null;
  reportStatus: string;
  refundedCents: number;
  needsBirthDetails: boolean;
  detailsConfirmedAt: string | null;
  customerEmail: string | null;
  birthDetails: BirthDetails | null;
};
const draftKey = (id: string) => `ar_am_birth_confirmation_${id}`;
const dateLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
function timeLabel(details: BirthDetails) {
  if (details.unknownTime) return "12:00 PM · birth time unknown";
  const [h, m] = details.birthTime.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

export function OrderReceipt() {
  const id = useSearchParams().get("order") || "";
  const [data, setData] = useState<OrderStatus | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);
  const [retry, setRetry] = useState(0);
  const [modal, setModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const access = useRef<string | null>(null);
  const opened = useRef("");

  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined, tries = 0;
    const controller = new AbortController();
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has("access")) {
      access.current = fragment.get("access");
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    async function check() {
      setChecking(true);
      try {
        if (!validOrderId(id)) throw new Error("Open the secure order link in your confirmation email.");
        if (access.current) {
          const response = await fetch("/api/us/astro-map/payment/access", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order: id, token: access.current }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Unable to open your order. Please try again.");
          access.current = null;
        }
        const response = await fetch(`/api/us/astro-map/payment/status?order=${encodeURIComponent(id)}`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "Unable to check payment. Please try again.");
        if (!active) return;
        setData(value); setError("");
        if (value.status === "paid" && value.needsBirthDetails && value.refundedCents === 0 && opened.current !== id) {
          opened.current = id; setModal(true);
        }
        if (!value.needsBirthDetails) {
          setModal(false);
          try { sessionStorage.removeItem(draftKey(id)); } catch { /* Optional browser storage. */ }
        }
        if (value.status !== "paid" && value.status !== "failed" && ++tries < 12) timer = setTimeout(check, 5000);
      } catch (e) {
        if (active) setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "The connection timed out. Please check your order again.");
      } finally { if (active) setChecking(false); }
    }
    void check();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [id, retry]);

  const paid = data?.status === "paid";
  const needsDetails = paid && data.needsBirthDetails && data.refundedCents === 0;
  const confirmed = paid && !needsDetails;
  const sent = data?.reportStatus === "accepted" || data?.reportStatus === "delivered";
  function saved(details: BirthDetails, confirmedAt: string) {
    setData(current => current ? { ...current, needsBirthDetails: false, birthDetails: details, detailsConfirmedAt: confirmedAt, deliveryDueAt: new Date(Date.parse(confirmedAt) + 24 * 3600000).toISOString() } : current);
    setModal(false);
    try { sessionStorage.removeItem(draftKey(id)); } catch { /* The server is authoritative. */ }
  }
  return <>
    <main className={styles.receipt}>
      <div className={styles.seal} aria-hidden="true">{paid ? <CheckCheck size={38} /> : <Clock3 size={38} />}</div>
      <p className={styles.eyebrow}>{confirmed ? "ORDER CONFIRMED" : paid ? "PAYMENT RECEIVED" : "YOUR ASTRO MAP ORDER"}</p>
      <h1>{confirmed ? "Thank you. Your journey starts here." : needsDetails ? "One last step for your Astro Map." : data?.status === "failed" ? "Your payment wasn’t completed." : "Confirming your payment…"}</h1>
      <p className={styles.lead}>
        {paid ? data.refundedCents > 0 ? "A refund has been recorded for this order. Contact our team if you need help." : needsDetails ? "Your payment is confirmed. Confirm your birth details so we can prepare your personalized report." : sent ? "Your report has been sent. Check your inbox and spam folder." : "Your order is confirmed. You’ll receive your personalized order by email within 24 hours." : "We’re checking your payment securely with Stripe. You won’t be charged again by checking its status."}
      </p>
      {paid && <div className={styles.order}>
        <div className={styles.orderTop}>
          <div><span className={styles.label}>Order ID</span><div className={styles.orderId}><code>{id}</code><button type="button" aria-label="Copy order ID" onClick={async () => {
            try { await navigator.clipboard.writeText(id); setCopied(true); } catch { setCopied(false); }
          }}>{copied ? <Check size={16} /> : <Copy size={16} />}</button></div><span className={styles.copyStatus} role="status">{copied ? "Copied" : ""}</span></div>
          <div className={styles.amount}><span className={styles.label}>Paid · USD</span><strong>{money(data.amount)}</strong></div>
        </div>
        <div className={styles.delivery}>
          <Mail size={21} aria-hidden="true" /><div><span className={styles.label}>Delivery email</span><strong>{data.customerEmail}</strong></div>
        </div>
        {confirmed && data.refundedCents === 0 && <div className={styles.delivery}>
          <Clock3 size={21} aria-hidden="true" /><div><span className={styles.label}>{sent ? "Report delivery" : "Expected within 24 hours"}</span><strong>{sent ? "Sent to your email" : data.deliveryDueAt ? `By ${new Date(data.deliveryDueAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : "We’ll email you when it’s ready"}</strong></div>
        </div>}
        {confirmed && data.detailsConfirmedAt && data.birthDetails && <div className={styles.savedDetails}>
          <p><ShieldCheck size={17} /> Birth details securely saved</p>
          <dl><div><dt>Place of birth</dt><dd>{data.birthDetails.birthPlace}</dd></div><div><dt>Date of birth</dt><dd>{dateLabel(data.birthDetails.birthDate)}</dd></div><div><dt>Time of birth</dt><dd>{timeLabel(data.birthDetails)}</dd></div></dl>
        </div>}
      </div>}
      {needsDetails && <button className={`${shared.primary} ${styles.action}`} onClick={() => setModal(true)}>Confirm birth details <ArrowRight size={18} /></button>}
      {!paid && <button className={`${shared.primary} ${styles.action}`} disabled={checking} onClick={() => setRetry(n => n + 1)}>{checking ? "Checking payment…" : "Check payment status"}</button>}
      {data?.status === "failed" && <a className={styles.returnLink} href={`${ASTRO_MAP_PATH}/checkout`} onClick={() => sessionStorage.removeItem("ar_us_astro_map_checkout")}>Return to checkout</a>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {confirmed && data.refundedCents === 0 && <p className={styles.nextStep}>Your payment receipt is on its way. We’ll prepare your report using your saved birth details and email it when it’s ready.</p>}
      {needsDetails && <p className={styles.nextStep}>Need to come back later? Your confirmation email includes a secure link to finish this step.</p>}
      <p className={styles.support}>Questions about your order? <a href={`mailto:team@astrorekha.com?subject=${encodeURIComponent(`Astro Map order ${id}`)}`}>We’re here to help.</a></p>
    </main>
    {modal && data?.birthDetails && <BirthConfirmation orderId={id} initial={data.birthDetails} onClose={() => setModal(false)} onSaved={saved} onReload={() => { setModal(false); setRetry(n => n + 1); }} />}
  </>;
}

function BirthConfirmation({ orderId, initial, onClose, onSaved, onReload }: {
  orderId: string; initial: BirthDetails; onClose: () => void;
  onSaved: (details: BirthDetails, confirmedAt: string) => void; onReload: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [details, setDetails] = useState<BirthDetails>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey(orderId)) || "null");
      if (saved?.savedAt > Date.now() - 7 * 86400000 && typeof saved.details?.birthPlace === "string" && typeof saved.details?.birthDate === "string" && typeof saved.details?.birthTime === "string" && typeof saved.details?.unknownTime === "boolean") return saved.details;
    } catch { /* Fall back to the purchased quiz snapshot. */ }
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const submitting = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLHeadingElement>("h2")?.focus({ preventScroll: true });
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { alive.current = false; element?.close(); document.body.style.overflow = previous; };
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(draftKey(orderId), JSON.stringify({ details, savedAt: Date.now() })); } catch { /* Saving to the server never depends on browser storage. */ }
  }, [orderId, details]);
  function change(patch: Partial<BirthDetails>) { setDetails(current => ({ ...current, ...patch })); setError(""); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const canonical = parseBirthDetails(details);
    if (!canonical) { setError("Check your birth date and birthplace, and enter your birth time or choose the default-time option."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      // Retry the same immutable payload; the server returns the original save on replay.
      for (let attempt = 0; attempt < 2; attempt++) {
        let response: Response;
        try {
          response = await fetch("/api/us/astro-map/payment/birth-details", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order: orderId, details: canonical }), signal: AbortSignal.timeout(15000),
          });
        } catch {
          if (attempt === 0) continue;
          throw new Error("Your connection was interrupted. Your entries are still here. Please try confirming again.");
        }
        const value = await response.json();
        if (response.status >= 500 && attempt === 0) continue;
        if (!response.ok) {
          if (value.code === "already_confirmed") setConflict(true);
          throw new Error(value.error || "We couldn’t save your details. Please try again.");
        }
        if (!value.ok || !parseBirthDetails(value.birthDetails) || !Number.isFinite(Date.parse(value.confirmedAt))) throw new Error("We couldn’t verify the save. Please try confirming again.");
        if (alive.current) onSaved(value.birthDetails, value.confirmedAt);
        return;
      }
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : "Unable to save. Please try again."); }
    finally { submitting.current = false; if (alive.current) setBusy(false); }
  }
  const [h, m] = details.birthTime.split(":");
  const hour = h && /\d/.test(h) ? String(Number(h) % 12 || 12) : "";
  const period = h && Number(h) >= 12 ? "PM" : "AM";
  function setTime(newHour: string, minute: string, ampm: string) {
    change({ birthTime: newHour ? `${String(Number(newHour) % 12 + (ampm === "PM" ? 12 : 0)).padStart(2, "0")}:${minute || "00"}` : "" });
  }
  return <dialog ref={dialog} className={styles.modal} aria-labelledby="birth-confirmation-title" aria-describedby="birth-confirmation-description" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <button className={styles.close} type="button" aria-label="Finish later" disabled={busy} onClick={onClose}><X size={22} /></button>
    <div className={styles.modalMark}><MapPin size={23} /></div>
    <h2 id="birth-confirmation-title" tabIndex={-1}>Confirm your birth details</h2>
    <p id="birth-confirmation-description" className={styles.modalIntro}>We’ll use these details to create your personalized report. Please check everything before confirming.</p>
    <form onSubmit={submit}>
      <fieldset disabled={busy} className={styles.fields}>
        <div><label htmlFor="birth-place">Place of birth <span>*</span></label><PlaceInput value={details.birthPlace} autoDetect={false} onChange={birthPlace => change({ birthPlace })} /></div>
        <div><label htmlFor="birth-date">Date of birth <span>*</span></label><BirthDateInput value={details.birthDate} onChange={birthDate => change({ birthDate })} /></div>
        <div><label id="birth-time-label">Time of birth {!details.unknownTime && <span>*</span>}</label>
          <div className={styles.time} role="group" aria-labelledby="birth-time-label">
            <select aria-label="Birth hour" disabled={details.unknownTime} value={details.unknownTime ? "12" : hour} onChange={e => setTime(e.target.value, m || "00", period)}><option value="">hh</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={String(i + 1)}>{String(i + 1).padStart(2, "0")}</option>)}</select>
            <span aria-hidden="true">:</span>
            <select aria-label="Birth minute" disabled={details.unknownTime} value={details.unknownTime ? "00" : m || "00"} onChange={e => setTime(hour || "12", e.target.value, period)}>{Array.from({ length: 60 }, (_, i) => <option key={i} value={String(i).padStart(2, "0")}>{String(i).padStart(2, "0")}</option>)}</select>
            <select aria-label="AM or PM" disabled={details.unknownTime} value={details.unknownTime ? "PM" : period} onChange={e => setTime(hour || "12", m || "00", e.target.value)}><option>AM</option><option>PM</option></select>
          </div>
        </div>
        <label className={styles.unknown}><input type="checkbox" role="switch" checked={details.unknownTime} onChange={e => change({ unknownTime: e.target.checked })} /><span className={styles.toggle} aria-hidden="true" /><span>I don’t know my birth time.<small>Use the default time of 12:00 PM.</small></span></label>
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {conflict ? <button className={shared.primary} type="button" onClick={onReload}>View saved details</button> : <button className={`${shared.primary} ${styles.confirm}`} disabled={busy} type="submit">{busy ? <><LoaderCircle size={19} className={styles.spinner} /> Saving your details…</> : <>Confirm details <ArrowRight size={19} /></>}</button>}
      <p className={styles.secure}><ShieldCheck size={14} /> Your details are saved securely with your order.</p>
    </form>
  </dialog>;
}
