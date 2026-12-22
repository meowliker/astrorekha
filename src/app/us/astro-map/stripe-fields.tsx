"use client";
import { useEffect, useRef, useState } from "react";
import {
  loadUSStripe,
  collectDeferredPayment,
  confirmInlinePayment,
  type PaymentElement,
} from "../soulmate/stripe-inline-client";
import type { MapPlan } from "@/lib/astro-map/catalog";
import { trackMapEvent, emitMapTrackingResult, readMapGaIdentity } from "@/lib/astro-map/tracking-client";
import styles from "./astro-map.module.css";
export type PayAction = {
  ready: boolean;
  pay: (email: string, key: string) => Promise<string>;
};
export function StripeFields({
  onChange,
  plan,
}: {
  plan: MapPlan;
  onChange: (value: PayAction | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true,
      element: PaymentElement | undefined,
      busy = false,
      ready = false,
      complete = false;
    onChange(null);
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      if (active && !ready) {
        setError(
          "Secure payment is taking longer than expected. Please try again.",
        );
        setLoading(false);
      }
    }, 20000);
    void (async () => {
      try {
        const key = process.env.NEXT_PUBLIC_US_SOULMATE_STRIPE_PUBLISHABLE_KEY;
        if (!key) throw new Error("Secure payment is currently unavailable.");
        const Stripe = await loadUSStripe();
        if (!active) return;
        const stripe = Stripe(key);
        const elements = stripe.elements({
          mode: "payment",
          amount: plan.price,
          currency: "usd",
          allowedPaymentMethodTypes: ["card"],
          paymentMethodCreation: "manual",
          appearance: {
            theme: "night",
            variables: {
              colorPrimary: "#E11D48",
              colorBackground: "#111018",
              colorText: "#F5F3FF",
              borderRadius: "12px",
              fontFamily: "Arial, sans-serif",
            },
          },
        });
        const publish = () => {
          if (!active) return;
          onChange({
            ready: ready && complete,
            pay: async (email, checkoutKey) => {
              if (!active || !ready || !complete || busy)
                throw new Error("Please complete your card details.");
              busy = true;
              try {
                const identity = readMapGaIdentity();
                const method = await collectDeferredPayment(
                  stripe,
                  elements,
                  email,
                );
                trackMapEvent("payment_info", { plan: plan.id });
                const response = await fetch("/api/us/astro-map/checkout", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ checkoutKey, plan: plan.id, context: await identity }),
                });
                const result = await response.json();
                if (!response.ok)
                  throw new Error(result.error || "Unable to start payment.");
                emitMapTrackingResult(result.tracking, "/us/astro-map/checkout");
                if (
                  typeof result.receiptUrl !== "string" ||
                  !/^\/us\/astro-map\/payment\?order=us_am_[a-f0-9]{20}$/.test(
                    result.receiptUrl,
                  )
                )
                  throw new Error("Invalid receipt.");
                if (!result.checkStatus) {
                  if (
                    result.amount !== plan.price ||
                    typeof result.clientSecret !== "string"
                  )
                    throw new Error("Payment total changed. Please reload.");
                  const checkout = stripe.initCheckoutElementsSdk({
                    clientSecret: result.clientSecret,
                    elementsOptions: {
                      appearance: { theme: "night", variables: {} },
                    },
                  });
                  const loaded = await checkout.loadActions();
                  if (loaded.type === "error")
                    throw new Error(loaded.error.message);
                  await confirmInlinePayment(loaded.actions, plan.price, {
                    paymentMethod: method,
                  });
                }
                return result.receiptUrl;
              } finally {
                busy = false;
              }
            },
          });
        };
        element = elements.create("payment", {
          layout: "tabs",
          wallets: { link: "never" },
          fields: { billingDetails: { email: "never", phone: "never" } },
        });
        element.on("ready", () => {
          ready = true;
          window.clearTimeout(timer);
          if (active) {
            setLoading(false);
            setError("");
          }
          publish();
        });
        element.on("change", (e) => {
          complete = e.complete;
          publish();
        });
        element.on("loaderror", () => {
          if (active) {
            ready = false;
            setLoading(false);
            setError("Secure payment could not load. Please try again.");
            publish();
          }
        });
        if (container.current) element.mount(container.current);
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : "Payment unavailable.");
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timer);
      element?.destroy();
    };
  }, [onChange, retry, plan]);
  return (
    <div>
      {loading && (
        <p className={styles.muted} role="status">
          Loading secure card fields…
        </p>
      )}
      <div ref={container} aria-label="Secure card payment" />
      {error && (
        <div role="alert">
          <p className={styles.error}>{error}</p>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => setRetry((r) => r + 1)}
          >
            Retry payment fields
          </button>
        </div>
      )}
    </div>
  );
}
