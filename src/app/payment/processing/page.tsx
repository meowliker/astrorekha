"use client";
import { SuperProfilePaymentHelp } from "@/components/SuperProfilePaymentHelp";
import { SuperProfileOrderRecovery } from "@/components/SuperProfileOrderRecovery";
import { clearSuperProfileReturnOrder, isSuperProfileOrderId, readReturnPointer, readSuperProfileReturnOrder, rememberSuperProfileOrder } from "@/lib/superprofile-return";
import { clearCompletedPaymentAttempts } from "@/lib/payment-attempt-browser";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock3, Loader2, XCircle } from "lucide-react";
import { watchPayUPayment, type PayUStatus } from "@/lib/payu-checkout-recovery";
import { useUserStore } from "@/lib/user-store";
import { trackVerifiedPaymentPurchase } from "@/lib/verified-payment-pixel";
import { reportTaboolaPurchase } from "@/lib/taboola-purchase";
import { Button } from "@/components/ui/button";
import { discoverBundleRetryPath } from "@/lib/discover-bundle-checkout";
import { validShiprocketCheckoutPath } from "@/lib/shiprocket-checkout-recovery";

type PendingPayment = {
  txnid: string;
  type?: string;
  bundleId?: string;
  returnTo?: string;
  createdAt?: string;
  checkoutPath?: string;
};

type PaymentStatusResponse = PayUStatus;

const PENDING_PAYMENT_KEY = "astrorekha_pending_payu_payment";

function normalizeStatus(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function getStoredPendingPayment(): PendingPayment | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PENDING_PAYMENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.txnid === "string" && parsed.txnid.trim()) {
      return parsed;
    }
  } catch {
    // ignore corrupt pending payment state
  }
  return null;
}

function clearPendingPayment(txnid: string) {
  const pending = getStoredPendingPayment();
  if (!pending || pending.txnid === txnid) {
    window.localStorage.removeItem(PENDING_PAYMENT_KEY);
  }
}

function resolveReturnTo(status: PaymentStatusResponse, pending: PendingPayment | null): string {
  const type = normalizeStatus(status.type || pending?.type || "");
  if (type === "bundle" || type === "bundle_payment") {
    return "/onboarding/bundle-upsell";
  }
  if (type === "upsell") {
    return "/onboarding/step-19";
  }
  if (type === "chat_pass") {
    return "/chat";
  }
  const allowed = ["/reports", "/onboarding/bundle-upsell", "/onboarding/step-19", "/chat"];
  return pending?.returnTo && allowed.includes(pending.returnTo) ? pending.returnTo : "/reports";
}

function appendUpsellTxnId(txnid: string) {
  const existing = window.localStorage
    .getItem("astrorekha_upsell_txn_ids")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean) || [];
  if (!existing.includes(txnid)) {
    window.localStorage.setItem("astrorekha_upsell_txn_ids", [...existing, txnid].join(","));
  }
}

function PaymentProcessingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const storedPending = useMemo(() => getStoredPendingPayment(), []);
  const providerReturn = searchParams.get("gateway") === "superprofile";
  const txnid = useMemo(() => {
    const explicit = searchParams.get("txnid");
    if (!providerReturn) return explicit || storedPending?.txnid || "";
    if (explicit) return isSuperProfileOrderId(explicit) ? explicit : "";
    // Do not adopt an unrelated open checkout from another tab or gateway.
    const session = readSuperProfileReturnOrder(), pointer = readReturnPointer();
    if (session && pointer && session !== pointer) return "";
    return session || pointer;
  }, [providerReturn, searchParams, storedPending]);
  const cosmofeed = isSuperProfileOrderId(txnid);
  const [verifyContact,setVerifyContact] = useState<PayUStatus["verifyContact"]>();
  const [needOwner, setNeedOwner] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    if (!cosmofeed) return;
    const timer = window.setTimeout(() => setShowHelp(true), 30000);
    return () => window.clearTimeout(timer);
  }, [cosmofeed, txnid]);
  const [statusText, setStatusText] = useState("Confirming your payment...");
  const [isFailed, setIsFailed] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const isFastrr = /^src[a-f0-9]{24}$/.test(txnid);
  const [resumeAllowed, setResumeAllowed] = useState(false);
  const [resumePath, setResumePath] = useState<string | null>(null);

  useEffect(() => {
    if (!txnid) {
      setStatusText("We could not find the payment reference for this checkout.");
      setIsFailed(true);
      setCanRetry(true);
      return;
    }

    setCanRetry(false);
    setResumeAllowed(false);
    setResumePath(null);
    setIsFailed(false);
    setStatusText("Confirming your payment...");
    let navigationFallback: ReturnType<typeof setTimeout> | undefined;
    const monitor = watchPayUPayment({
      txnid,
      ...(isFastrr ? { maxWaitMs: 20000 } : {}),
      ...(cosmofeed ? { onOwnerRequired: () => setNeedOwner(true) } : {}),
      onPaid: (data) => {
        setResumeAllowed(false);
        try {
          if (cosmofeed && data.checkoutContact) {
            const {email,phone,whatsapp,mainId} = data.checkoutContact;
            if (localStorage.getItem("astrorekha_main_txn_id") !== mainId) {
              localStorage.removeItem("astrorekha_upsell_txn_ids");
              localStorage.removeItem("astrorekha_registration_completed");
            }
            localStorage.setItem("astrorekha_main_txn_id",mainId);
            localStorage.setItem("astrorekha_checkout_email",email);
            localStorage.setItem("astrorekha_email",email);
            localStorage.setItem("astrorekha_whatsapp_number",phone);
            localStorage.setItem("astrorekha_whatsapp_opt_in",String(whatsapp));
            localStorage.removeItem("astrorekha_whatsapp_opt_in_at");
            sessionStorage.removeItem("ar_sp_hosted_bundle");
          }
          if (cosmofeed) clearSuperProfileReturnOrder(txnid);
          const candidate = getStoredPendingPayment() || storedPending;
          const pending = candidate?.txnid === txnid ? candidate : null;
          const paymentType = normalizeStatus(data.type || pending?.type || "");
          const bundleId = data.bundleId || pending?.bundleId || "";
          if (bundleId && (paymentType === "bundle" || paymentType === "bundle_payment")) {
            localStorage.setItem("astrorekha_bundle_id", bundleId);
            localStorage.setItem("astrorekha_selected_plan", bundleId);
          }
          if (paymentType === "bundle" || paymentType === "bundle_payment") {
            localStorage.setItem("astrorekha_main_txn_id", txnid);
          }
          if (paymentType === "upsell") appendUpsellTxnId(txnid);
          // Replace the stale anonymous identity only after verified payment.
          if (data.userId) {
            localStorage.setItem("astrorekha_user_id", data.userId);
            localStorage.setItem("astrorekha_anon_id", data.userId);
            useUserStore.getState().setUserId(data.userId);
          }
          localStorage.setItem("astrorekha_payment_completed", "true");
          if (paymentType !== "chat_pass") localStorage.setItem("astrorekha_purchase_type", "one-time");
          clearPendingPayment(txnid);
          clearCompletedPaymentAttempts(txnid);
          void reportTaboolaPurchase(data.taboolaPurchase, pending);
          // Analytics must not prevent the customer from reaching their purchase.
          try {
            trackVerifiedPaymentPurchase(data, bundleId || paymentType);
          } catch { /* Server purchase tracking has its own durable retry. */ }
          setStatusText("Payment confirmed. Opening your next step...");
          const destination = resolveReturnTo(data, pending);
          router.replace(destination);
          navigationFallback = setTimeout(() => window.location.replace(destination), 5000);
        } catch {
          setStatusText("Your payment is confirmed, but this browser could not finish saving your session. Enable site storage, then check again. Do not pay again.");
          setCanRetry(true);
        }
      },
      onFailed: () => {
        setResumeAllowed(false);
        clearPendingPayment(txnid);
        setStatusText("Payment was not completed. You can return to checkout.");
        setIsFailed(true);
        setCanRetry(true);
      },
      onWaiting: (data) => {
        if (cosmofeed && data?.contactPending) {
          if (data.verifyContact) setVerifyContact(data.verifyContact);
          setStatusText("Payment confirmed. Waiting for your checkout details. Please do not pay again.");
          return;
        }
        if (isFastrr) {
          setCanRetry(true);
          const path = data?.checkoutUrl ? validShiprocketCheckoutPath(data.checkoutUrl, txnid) : null;
          setStatusText(path
            ? "Payment has not been confirmed. If you have not paid, continue your existing checkout. If you have been charged, check again instead of paying again."
            : "We could not confirm this payment yet. Check again or return to your order. If you have been charged, do not make another payment.");
          setResumePath(path);
          setResumeAllowed(!!data?.success && ["created", "pending"].includes(normalizeStatus(data.status)) && !!path);
        } else {
          setStatusText("Waiting for payment confirmation. If you have been charged, do not pay again; we will check this transaction automatically.");
        }
      },
      onExpired: () => {
        setStatusText("We could not confirm this payment yet. Check again to continue with the same transaction. If you have been charged, do not make another payment.");
        setCanRetry(true);
      },
    });
    const resume = () => { if (document.visibilityState === "visible") void monitor.checkNow(); };
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      monitor.stop();
      clearTimeout(navigationFallback);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [router, storedPending, txnid, retryKey, isFastrr, cosmofeed]);

  if (cosmofeed && verifyContact) {
    return <main className="min-h-screen bg-background flex items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6">
        <h1 className="text-xl font-semibold">Payment confirmed</h1>
        <p className="mt-3 text-sm">{verifyContact.missing
          ? "We haven’t received your contact details yet. Confirm them to continue without paying again."
          : "Verify your email to link this purchase to your existing account."}</p>
        <SuperProfileOrderRecovery contact={{...verifyContact,txnId:txnid}}
          onRecovered={() => window.location.replace("/payment/processing?txnid=" + encodeURIComponent(txnid))} />
      </div>
    </main>;
  }

  if ((providerReturn && !txnid) || (cosmofeed && needOwner)) {
    return <main className="min-h-screen bg-background flex items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6">
        <SuperProfileOrderRecovery onRecovered={id => {
          rememberSuperProfileOrder(id);
          window.location.replace("/payment/processing?txnid=" + encodeURIComponent(id));
        }} />
      </div>
    </main>;
  }

  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
          {isFailed ? (
            <XCircle className="h-7 w-7 text-red-400" />
          ) : canRetry ? (
            <Clock3 className="h-7 w-7 text-amber-400" />
          ) : (
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          )}
        </div>
        <h1 className="text-xl font-semibold text-foreground">Payment Status</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{statusText}</p>
        {txnid && <p className="mt-3 text-xs text-muted-foreground/70">Transaction: {txnid}</p>}
        {cosmofeed && (showHelp || canRetry) && <SuperProfilePaymentHelp txnId={txnid}
          onConfirmed={() => setRetryKey(key => key + 1)} onOwnerRequired={() => setNeedOwner(true)} />}
        {canRetry && (
          <div className="mt-5 flex flex-col gap-2">
            {resumeAllowed && resumePath && <Button onClick={() => window.location.assign(resumePath)} className="w-full">
              Continue to Payment
            </Button>}
            <Button onClick={() => setRetryKey((value) => value + 1)} className="w-full">
              Check Again
            </Button>
            {isFailed && <Button variant="outline" onClick={() => router.replace(discoverBundleRetryPath(txnid, storedPending))} className="w-full">
              Back to Checkout
            </Button>}
            {isFastrr && !isFailed && <Button variant="outline" onClick={() => router.replace(
              storedPending?.type === "bundle" ? `${discoverBundleRetryPath(txnid, storedPending)}?review=${encodeURIComponent(txnid)}` : "/reports"
            )} className="w-full">Back to Order</Button>}
          </div>
        )}
      </div>
    </main>
  );
}

export default function PaymentProcessingPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-background flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </main>
      }
    >
      <PaymentProcessingContent />
    </Suspense>
  );
}
