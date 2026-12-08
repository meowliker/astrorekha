import { shiprocketProvider } from "./providers/shiprocket";
import { airpayProvider } from "./providers/airpay";
import { payuProvider } from "./providers/payu";
import { paytmProvider } from "./providers/paytm";
import { pineLabsProvider } from "./providers/pinelabs";
import type { PaymentGateway, PaymentProvider } from "./types";

// SuperProfile readiness checks its fallback here without importing the registry
// that initializes SuperProfile itself. This keeps route initialization acyclic.
export const existingProviders: Record<Exclude<PaymentGateway, "superprofile">, PaymentProvider> = {
  shiprocket: shiprocketProvider, airpay: airpayProvider, payu: payuProvider,
  paytm: paytmProvider, pinelabs: pineLabsProvider,
};

export function existingPaymentProvider(value: unknown): PaymentProvider {
  if (typeof value !== "string" || !Object.prototype.hasOwnProperty.call(existingProviders, value)) {
    throw new Error("Invalid fallback payment gateway setting");
  }
  return existingProviders[value as keyof typeof existingProviders];
}
