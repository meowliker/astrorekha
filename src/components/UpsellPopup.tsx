"use client";
import { initiatePaymentFetch } from "@/lib/payment-attempt-browser";
import InrReportCoupon from "@/components/InrReportCoupon";
import {useCustomerCommerce} from '@/hooks/useCustomerCommerce';
import {startUsAccountCheckout} from '@/lib/us-main/account-checkout-client';
import USProductOfferTracker from '@/components/us-main/ProductOfferTracker';
import type { CheckoutWidgetWindow, PayUBoltResponse, RazorpaySuccess } from "@/lib/checkout-widget-types";

import { openPaytmCheckout } from "@/lib/payment-checkout-browser";

import { isReportAvailableForPurchase } from "@/lib/customer-report-visibility";
import ProductOfferTracker from "@/components/ProductOfferTracker";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Lock, Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUserStore, featureNames, featurePrices, UnlockedFeatures } from "@/lib/user-store";
import { generateUserId } from "@/lib/user-profile";
import { getPaymentAttributionPayload } from "@/lib/attribution-client";
import { trackCheckout } from "@/lib/analytics";
import Script from "next/script";
import { normalizeIndianWhatsappNumber, toPayUPhoneNumber } from "@/lib/whatsapp";
import { useOnboardingStore } from "@/lib/onboarding-store";

// Map feature keys to report IDs for PayU checkout
const featureToReportId: Record<keyof UnlockedFeatures, string> = {
  palmReading: "report-palm",
  prediction2026: "report-2026",
  birthChart: "report-birth-chart",
  compatibilityTest: "report-compatibility",
  soulmateSketch: "report-soulmate-sketch",
  futurePartnerReport: "report-future-partner",
  vastuShastraGuide: "report-vastu-shastra-guide",
  auraColorReport: "report-aura-color",
  astrocartographyReport: "report-astrocartography",
  pastLifeReport: "report-past-life",
  numerologyReport: "report-numerology",
  spiritAnimalReport: "report-spirit-animal",
  witchArchetypeReport: "report-witch-archetype",
};

const PENDING_PAYMENT_KEY = "astrorekha_pending_payu_payment";

function savePendingPayUPayment(payment: {
  txnid: string;
  type: string;
  bundleId?: string;
  returnTo: string;
}) {
  localStorage.setItem(
    PENDING_PAYMENT_KEY,
    JSON.stringify({
      ...payment,
      createdAt: new Date().toISOString(),
    })
  );
}

function normalizePayUStatus(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function isPayUCancelOrFailure(value: unknown): boolean {
  const status = normalizePayUStatus(value);
  return (
    !status ||
    status.includes("cancel") ||
    status.includes("fail") ||
    status.includes("bounce") ||
    status.includes("drop") ||
    status === "usercancelled"
  );
}

interface UpsellPopupProps {
  isOpen: boolean;
  onClose: () => void;
  feature: keyof UnlockedFeatures;
  onPurchase?: () => void;
}

export function UpsellPopup({ isOpen, onClose, feature, onPurchase }: UpsellPopupProps) {
  const commerce=useCustomerCommerce();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handlePageShow = () => setIsProcessing(false);
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const handlePurchase = async () => {
    if (!isReportAvailableForPurchase(feature)) return;
    setIsProcessing(true);
    setError("");

    try {
      const reportId = featureToReportId[feature];
      if(!commerce.ready)throw new Error(commerce.error||'Please wait for account prices.');
      if(commerce.isUS){await startUsAccountCheckout('report',reportId,commerce.data!.userId);return;}
      const checkoutWhatsappNumber = normalizeIndianWhatsappNumber(
        localStorage.getItem("astrorekha_whatsapp_number")
      );
      
      const response = await initiatePaymentFetch("/api/payments/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: generateUserId(),
          packageId: reportId,
          type: "report",
          email: localStorage.getItem("astrorekha_email") || "",
          firstName: localStorage.getItem("astrorekha_name") || "Customer",
          whatsappNumber: checkoutWhatsappNumber,
          birthDetails: useOnboardingStore.getState(),
          attribution: getPaymentAttributionPayload(),
        }),
      });

      const data = await response.json();

      if (data.txnId) {
        trackCheckout(reportId, data.productInfo || featureNames[feature], Number(data.amount));
        savePendingPayUPayment({
          txnid: data.txnId,
          type: "report",
          bundleId: reportId,
          returnTo: window.location.pathname,
        });
        if (await openPaytmCheckout(data)) return;
        const bolt = (window as unknown as CheckoutWidgetWindow).bolt;
        if (!bolt) {
          setError("Payment checkout is still loading. Please try again.");
          setIsProcessing(false);
          return;
        }

        bolt.launch({
          key: data.key,
          txnid: data.txnId,
          hash: data.hash,
          amount: data.amount,
          firstname: data.firstName,
          email: data.email,
          phone: data.phone || toPayUPhoneNumber(checkoutWhatsappNumber),
          productinfo: data.productInfo,
          udf1: data.udf1,
          udf2: data.udf2,
          udf3: data.udf3,
          udf4: data.udf4,
          udf5: data.udf5,
          surl: `${window.location.origin}/api/payu/success`,
          furl: `${window.location.origin}/api/payu/failure`,
        }, {
          responseHandler: async (response: PayUBoltResponse) => {
            if (response.response.txnStatus === "SUCCESS") {
              const verifyRes = await fetch("/api/payu/verify-payment", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  txnid: response.response.txnid,
                  mihpayid: response.response.mihpayid,
                  status: "success",
                  hash: response.response.hash,
                  additionalCharges: response.response.additionalCharges,
                  amount: data.amount,
                  productinfo: data.productInfo,
                  firstname: data.firstName,
                  email: data.email,
                  phone: data.phone || toPayUPhoneNumber(checkoutWhatsappNumber),
                  udf1: data.udf1,
                  udf2: data.udf2,
                  udf3: data.udf3,
                  udf4: data.udf4,
                  udf5: data.udf5,
                  key: data.key,
                }),
              }).catch(() => null);
              if (!verifyRes?.ok || !(await verifyRes.json().catch(() => null))?.success) {
                window.location.href = `/payment/processing?txnid=${encodeURIComponent(data.txnId)}&source=report_popup`;
                return;
              }
              localStorage.removeItem(PENDING_PAYMENT_KEY);
              setIsProcessing(false);
              onPurchase?.();
              onClose();
              if (!onPurchase) {
                window.location.reload();
              }
            } else if (isPayUCancelOrFailure(response.response.txnStatus)) {
              localStorage.removeItem(PENDING_PAYMENT_KEY);
              setError("Payment was cancelled. You can try again whenever you're ready.");
              setIsProcessing(false);
            } else {
              window.location.href = `/payment/processing?txnid=${encodeURIComponent(data.txnId)}&source=report_popup`;
            }
          },
          catchException: (error: unknown) => {
            console.error("PayU Bolt error:", error);
            localStorage.removeItem(PENDING_PAYMENT_KEY);
            setError("Payment was cancelled. You can try again whenever you're ready.");
            setIsProcessing(false);
          }
        });
      } else {
        setError(data.error || "Unable to start checkout. Please try again.");
        setIsProcessing(false);
      }
    } catch (err) {
      console.error("Checkout error:", err);
      setError("Something went wrong. Please try again.");
      setIsProcessing(false);
    }
  };

  const featureName = featureNames[feature];
  const usdProduct=commerce.data?.products.find(p=>p.id===featureToReportId[feature]&&p.type==='report');
  const price = commerce.isUS ? (usdProduct?.cents ?? 0)/100 : featurePrices[feature];
  const isVastuGuide = feature === "vastuShastraGuide";
  const isAuraColorReport = feature === "auraColorReport";
  const isAstrocartographyReport = feature === "astrocartographyReport";
  const isPastLifeReport = feature === "pastLifeReport";
  const isNumerologyReport = feature === "numerologyReport";
  const isWitchArchetypeReport = feature === "witchArchetypeReport";
  const isSpiritAnimalReport = feature === "spiritAnimalReport";
  const displayName = isVastuGuide ? "Vastu Shastra Guide" : featureName;
  const description = isVastuGuide
    ? "Get the ebook with practical Vastu guidance for home, entrance, remedies, and business."
    : isAuraColorReport
    ? `Get your personalized ${featureName.toLowerCase()} and discover deeper insights about your cosmic energy.`
    : isAstrocartographyReport
    ? "Discover your most supportive places for love, career, home, and spiritual growth through your birth map."
    : isPastLifeReport
    ? "Reveal your symbolic past-life archetype, karmic gifts, repeating patterns, and soul lesson from your birth details."
    : isNumerologyReport
    ? "Unlock your Mulank, Bhagyank, name number, compatibility numbers, remedies, and complete numerology guidance."
    : isSpiritAnimalReport
    ? "Reveal the spirit animal that reflects your instincts, inner strengths, and personal path, with guidance inspired by its symbolism."
    : isWitchArchetypeReport
    ? "Discover your symbolic witch archetype, strengths, relationships, and personal practices."
    : `Get your personalized ${featureName.toLowerCase()} and discover deeper insights about your cosmic journey.`;
  const ctaLabel = isVastuGuide ? "Get EBook" : `Get ${featureName}`;

  if (!isReportAvailableForPurchase(feature)) return null;

  return (
    <>
      {commerce.ready&&!commerce.isUS&&<Script src="https://jssdk.payu.in/bolt/bolt.min.js" strategy="afterInteractive" />}
      <AnimatePresence>
        {isOpen && (
          <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-gradient-to-b from-[#1A1F2E] to-[#0A0E1A] rounded-3xl w-full max-w-sm p-6 border border-white/10"
          >
            {commerce.ready&&(commerce.isUS?<USProductOfferTracker type="report" id={featureToReportId[feature]} name={featureNames[feature]}/>:<ProductOfferTracker type="report" id={featureToReportId[feature]} name={featureNames[feature]}/>)}
            {/* Close Button */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors"
            >
              <X className="w-4 h-4 text-white" />
            </button>

            {/* Icon */}
            <div className="flex justify-center mb-6">
              <div className="w-20 h-20 rounded-full bg-gradient-to-br from-primary/30 to-purple-500/30 flex items-center justify-center">
                <Lock className="w-10 h-10 text-primary" />
              </div>
            </div>

            {/* Title */}
            <h2 className="text-white text-xl font-bold text-center mb-2">
              Unlock {displayName}
            </h2>

            {/* Description */}
            <p className="text-white/60 text-center text-sm mb-6">
              {description}
            </p>

            {/* Price */}
            <div className="bg-white/5 rounded-2xl p-4 mb-6 border border-white/10">
              <div className="flex items-center justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkles className="w-5 h-5 flex-shrink-0 text-primary" />
                  <span className="truncate text-white font-medium">{displayName}</span>
                </div>
                <div className="ml-3 flex-shrink-0 text-right">
                  <span className="text-white text-xl font-bold">{!commerce.ready?'Loading…':commerce.isUS?(usdProduct?.cents?'$'+price.toFixed(2):'Unavailable'):'₹'+price}</span>
                </div>
              </div>
            </div>

            {/* Error Message */}
            {(error||commerce.error) && (
              <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl">
                <p className="text-red-400 text-sm text-center">{error||commerce.error}</p>
              </div>
            )}

            {/* Purchase Button */}
            <Button
              onClick={handlePurchase}
              disabled={isProcessing||!commerce.ready||(commerce.isUS&&(!usdProduct?.cents||!commerce.data?.enabled))}
              className="w-full h-14 px-4 text-base sm:text-lg font-semibold whitespace-nowrap bg-gradient-to-r from-primary to-purple-600 hover:from-primary/90 hover:to-purple-600/90"
              size="lg"
            >
              {isProcessing ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                ctaLabel
              )}
            </Button>

            {commerce.ready && !commerce.isUS && <InrReportCoupon productId={featureToReportId[feature]} disabled={isProcessing} onBusyChange={setIsProcessing} />}

            {/* Cancel Link */}
            <button
              onClick={onClose}
              className="w-full mt-3 text-white/50 text-sm hover:text-white/70 transition-colors"
            >
              Maybe later
            </button>
          </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// Pack of 3 Upsell Popup
interface AllUpsellsPopupProps {
  isOpen: boolean;
  onClose: () => void;
  onPurchase?: () => void;
}

export function AllUpsellsPopup({ isOpen, onClose, onPurchase }: AllUpsellsPopupProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const handlePurchase = async () => {
    setIsProcessing(true);
    setError("");

    try {
      const response = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: totalPrice * 100, // paise
          userId: generateUserId(),
          bundleId: "ultra-pack",
          type: "upsell",
        }),
      });

      const data = await response.json();

      if (data.orderId) {
        const options = {
          key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: totalPrice * 100,
          currency: "INR",
          name: "AstroRekha",
          description: "Unlock All Reports",
          order_id: data.orderId,
          handler: async (res: RazorpaySuccess) => {
            await fetch("/api/razorpay/verify-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: res.razorpay_order_id,
                razorpay_payment_id: res.razorpay_payment_id,
                razorpay_signature: res.razorpay_signature,
              }),
            });
            setIsProcessing(false);
            onPurchase?.();
            onClose();
            window.location.reload();
          },
          prefill: { email: localStorage.getItem("astrorekha_email") || "" },
          theme: { color: "#7C3AED" },
        };
        const rzp = new (window as unknown as CheckoutWidgetWindow).Razorpay(options);
        rzp.on("payment.failed", () => {
          setError("Payment failed. Please try again.");
          setIsProcessing(false);
        });
        rzp.open();
      } else {
        setError(data.error || "Unable to start checkout. Please try again.");
        setIsProcessing(false);
      }
    } catch (err) {
      console.error("Checkout error:", err);
      setError("Something went wrong. Please try again.");
      setIsProcessing(false);
    }
  };

  const totalPrice = 1249; // INR discounted bundle price
  const originalPrice = 1749; // INR original price

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-gradient-to-b from-[#1A1F2E] to-[#0A0E1A] rounded-3xl w-full max-w-sm p-6 border border-primary/30"
          >
            {/* Close Button */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors"
            >
              <X className="w-4 h-4 text-white" />
            </button>

            {/* Badge */}
            <div className="flex justify-center mb-4">
              <span className="px-3 py-1 bg-gradient-to-r from-primary to-purple-600 text-white text-xs font-bold rounded-full">
                BEST VALUE
              </span>
            </div>

            {/* Icon */}
            <div className="flex justify-center mb-4">
              <div className="w-20 h-20 rounded-full bg-gradient-to-br from-primary/30 to-purple-500/30 flex items-center justify-center">
                <Sparkles className="w-10 h-10 text-primary" />
              </div>
            </div>

            {/* Title */}
            <h2 className="text-white text-xl font-bold text-center mb-2">
              Unlock Everything
            </h2>

            {/* Description */}
            <p className="text-white/60 text-center text-sm mb-6">
              Get all premium reports and unlock your complete cosmic profile.
            </p>

            {/* Features List */}
            <div className="space-y-2 mb-6">
              {(["prediction2026", "birthChart", "compatibilityTest"] as const).map((feature) => (
                <div key={feature} className="flex items-center gap-2 text-white/80 text-sm">
                  <div className="w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center">
                    <Sparkles className="w-3 h-3 text-primary" />
                  </div>
                  <span>{featureNames[feature]}</span>
                </div>
              ))}
            </div>

            {/* Price */}
            <div className="bg-white/5 rounded-2xl p-4 mb-6 border border-primary/20">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-white/50 text-sm line-through">₹{originalPrice}</span>
                  <span className="ml-2 text-green-400 text-xs font-semibold">Save 28%</span>
                </div>
                <span className="text-white text-2xl font-bold">₹{totalPrice}</span>
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl">
                <p className="text-red-400 text-sm text-center">{error}</p>
              </div>
            )}

            {/* Purchase Button */}
            <Button
              onClick={handlePurchase}
              disabled={isProcessing}
              className="w-full h-14 text-lg font-semibold bg-gradient-to-r from-primary to-purple-600 hover:from-primary/90 hover:to-purple-600/90"
              size="lg"
            >
              {isProcessing ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                "Unlock All Reports"
              )}
            </Button>

            {/* Cancel Link */}
            <button
              onClick={onClose}
              disabled={isProcessing}
              className="w-full mt-3 text-white/50 text-sm hover:text-white/70 transition-colors"
            >
              Maybe later
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
