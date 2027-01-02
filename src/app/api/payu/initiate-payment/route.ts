import { randomUUID } from "node:crypto";
import { mainCheckoutOwner, setMainCheckoutOrder, setMainCheckoutOwner } from "@/lib/main-checkout-owner";
import { reportSessionUser } from "@/lib/report-session";
import { GATEWAY_TEST_ID, gatewayTags } from "@/lib/gateway-test";
import { checkoutAssignment } from "@/lib/gateway-test-server";
import { readPriceAssignment } from "@/lib/bundle-price-test-server";
import { applyBundlePrices, BUNDLE_PRICE_TEST_ID } from "@/lib/bundle-price-test";
import { indiaGoogleAdsCheckout, normalIndiaCheckout } from "@/lib/superprofile-scope";
import { initiateSuperProfile } from "@/lib/superprofile-initiate";
import { saveCheckoutReportInputs } from "@/lib/checkout-report-inputs";
import { createGatewayCheckout, paymentProvider } from "@/lib/payments/providers";
import { activePaymentGateway } from "@/lib/payment-gateway";
import { quotePaymentOrder } from "@/lib/payment-quote";
import { ensurePaymentUser } from "@/lib/payu-checkout-user";
import { NextRequest, NextResponse } from "next/server";
import { readOrderAttribution } from "@/lib/order-attribution";
import { checkoutUsesRekha } from "@/lib/advisor-account";
import { withCheckoutAttribution } from "@/lib/checkout-attribution";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { DEFAULT_PRICING, normalizePricing, type PricingConfig } from "@/lib/pricing";
import { attributionFromQuery, sanitizePaymentAttribution, resolvePaymentAttribution, type PaymentAttributionPayload } from "@/lib/attribution";
import { recordMarketingEvent } from "@/lib/marketing-events";
import { normalizeIndianWhatsappNumber, toPayUPhoneNumber } from "@/lib/whatsapp";
import { upsertWhatsappSubscriber } from "@/lib/whatsapp-subscriber";
import {
  birthSnapshotToDbFields,
  birthSnapshotToUserDbFields,
  normalizeBirthDetailsSnapshot,
  type BirthDetailsInput,
} from "@/lib/birth-details";
import {
  CHAT_UNLIMITED_PASS_FEATURE,
  CHAT_UNLIMITED_PASS_ID,
  CHAT_UNLIMITED_PASS_NAME,
  REKHA_CHAT_PASS_NAME,
  CHAT_UNLIMITED_PASS_PRICE_INR,
  CHAT_UNLIMITED_PASS_TYPE,
} from "@/lib/chat-unlimited-pass";

const GST_RATE_PERCENT = 18;

// Fetch dynamic pricing from database
async function getPricingConfig(): Promise<PricingConfig> {
  try {
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from("settings")
      .select("value")
      .eq("key", "pricing")
      .maybeSingle();
    
    return normalizePricing(data?.value) || DEFAULT_PRICING;
  } catch {
    return DEFAULT_PRICING;
  }
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function toPaise(value: number): number {
  return Math.round(value * 100);
}

function coinsToQuestionCount(coins: number): number {
  return Math.floor(Math.max(0, coins) / 3);
}

async function getExistingWhatsappNumber(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId?: string
): Promise<string> {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) return "";

  const { data } = await supabase
    .from("users")
    .select("whatsapp_number")
    .eq("id", normalizedUserId)
    .maybeSingle();

  return normalizeIndianWhatsappNumber(data?.whatsapp_number);
}

function extractAttributionFromReferer(referer: string | undefined): PaymentAttributionPayload {
  if (!referer) return {};
  try {
    const url = new URL(referer);
    return sanitizePaymentAttribution({
      ...attributionFromQuery(url.searchParams),
      landing_path: `${url.pathname}${url.search}`,
      landing_url: url.toString(),
      referrer_url: referer,
      captured_at: new Date().toISOString(),
    });
  } catch {
    return {};
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      priceAssignmentId?: string | null;
      hostedContact?: boolean;
      whatsappInvoiceConsent?: boolean;
      gatewayAssignmentId?: string;
      gatewayPaywall?: string;
      type?: string;
      bundleId?: string;
      packageId?: string;
      receiptParentOrderId?: string;
      userId?: string;
      email?: string;
        firstName?: string;
        whatsappNumber?: string;
        phone?: string;
        paywallTestId?: string;
        paywallVariant?: "A" | "B";
        attribution?: PaymentAttributionPayload;
        birthDetails?: BirthDetailsInput;
        palmImage?: string;
      };
      const {
        type,
        bundleId,
        packageId,
        userId,
        email,
        firstName,
        whatsappNumber,
        phone,
        paywallTestId,
        paywallVariant,
        attribution,
        birthDetails,
      } = body;
      const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      const requestedWhatsappNumber = normalizeIndianWhatsappNumber(whatsappNumber || phone);
      let normalizedPaywallTestId = typeof paywallTestId === "string" ? paywallTestId.trim() || null : null;
      let normalizedPaywallVariant = paywallVariant === "B" ? "B" : paywallVariant === "A" ? "A" : null;
      const shouldApplyExclusiveGst = type === "bundle";
      const sanitizedAttribution = sanitizePaymentAttribution(attribution);
      const birthDetailsSnapshot = normalizeBirthDetailsSnapshot(birthDetails, "payu_initiate");
    const requestReferrer = request.headers.get("referer") || undefined;
    const refererAttribution = extractAttributionFromReferer(requestReferrer);
    const { firstTouch, lastTouch, campaignTouch, gaClientId, gaSessionId } = await readOrderAttribution();
    // Pick a whole touch. Never combine an older Meta campaign with a newer Google click.
    const finalAttribution = resolvePaymentAttribution(campaignTouch, sanitizedAttribution, refererAttribution);
    if (campaignTouch?.landing_path?.startsWith("/") && !campaignTouch.landing_path.startsWith("//")) {
      try { finalAttribution.landing_url = new URL(campaignTouch.landing_path, request.url).href; } catch { /* Invalid optional attribution must not block checkout. */ }
    }
    // Persist the normalized touch, including source/medium inferred from auto-tagged Google clicks.
    const savedLastTouch = lastTouch || Object.values(finalAttribution).some(Boolean) ? {
      ...finalAttribution,
      ...(campaignTouch !== lastTouch ? { attribution_origin: "retained_meta_before_return_visit", observed_last_touch: lastTouch } : {}),
    } : null;

    // Independent configuration reads can run together; prices remain server-authoritative.
    const priceAssignment = type === "bundle" ? await readPriceAssignment(request) : null;
    if (body.priceAssignmentId && body.priceAssignmentId !== priceAssignment?.id) return NextResponse.json({error:"Your price assignment could not be verified. Please reload."},{status:409});
    if (priceAssignment) { normalizedPaywallTestId = BUNDLE_PRICE_TEST_ID; normalizedPaywallVariant = priceAssignment.variant; }
    else if (normalizedPaywallTestId === BUNDLE_PRICE_TEST_ID || normalizedPaywallTestId === GATEWAY_TEST_ID) { normalizedPaywallTestId = null; normalizedPaywallVariant = null; }
    const googleIndia = indiaGoogleAdsCheckout(request, lastTouch ?? firstTouch, finalAttribution, sanitizedAttribution);
    const [activeGateway, basePricing] = await Promise.all([
      activePaymentGateway({
        type, productIds: (bundleId || packageId || "").split(",").filter(Boolean),
        priceExperiment: !!priceAssignment,
        googleIndia,
        normalIndia: db => normalIndiaCheckout(db, request, body, finalAttribution, sanitizedAttribution),
      }),
      getPricingConfig(),
    ]);
    const experiment = activeGateway === "shiprocket" && !googleIndia && !priceAssignment && body.gatewayAssignmentId
      ? await checkoutAssignment(request,body,finalAttribution,sanitizedAttribution,campaignTouch,lastTouch) : null;
    const gateway = experiment?.gateway ?? activeGateway;
    if(experiment){
      normalizedPaywallTestId = GATEWAY_TEST_ID;
      normalizedPaywallVariant = experiment.assignment.variant;
    }
    const pricing = priceAssignment ? applyBundlePrices(basePricing,priceAssignment.prices) : basePricing;
    if (body.hostedContact && (gateway !== "superprofile" || type !== "bundle" || priceAssignment)) {
      return NextResponse.json({contactRequired:true},{status:409});
    }
    if (gateway === "superprofile") return initiateSuperProfile(request, body, pricing, {attribution:finalAttribution,firstTouch,lastTouch:savedLastTouch,gaClientId,gaSessionId});
    const provider = paymentProvider(gateway);
    const backup = gateway !== "payu" ? { mode: provider.mode() } : null;
    const merchantKey = process.env.PAYU_MERCHANT_KEY;
    const merchantSalt = process.env.PAYU_MERCHANT_SALT;

    if (gateway === "payu" && (!merchantKey || !merchantSalt)) {
      return NextResponse.json(
        { error: "PayU not configured" },
        { status: 500 }
      );
    }

      let amount: number;
      let baseAmount: number | null = null;
      let gstAmount: number | null = null;
      let gstRate: number | null = null;
      let taxMode: "inclusive" | "exclusive_gst" = "inclusive";
      let productInfo: string;
      const metadata: Record<string, string> = {
        userId: userId || "",
        type: type || "",
    };
    if (normalizedPaywallTestId) metadata.paywallTestId = normalizedPaywallTestId;
    if (normalizedPaywallVariant) metadata.paywallVariant = normalizedPaywallVariant;

    if (type === "bundle") {
      const bundle = pricing.bundles.find(b => b.id === bundleId);
      if (!bundle) {
        return NextResponse.json({ error: `Invalid bundle: ${bundleId}` }, { status: 400 });
      }
        baseAmount = bundle.displayPrice || bundle.price;
        if (shouldApplyExclusiveGst) {
          gstRate = GST_RATE_PERCENT;
          gstAmount = roundMoney(baseAmount * (GST_RATE_PERCENT / 100));
          amount = roundMoney(baseAmount + gstAmount);
          taxMode = "exclusive_gst";
          metadata.taxMode = taxMode;
          metadata.baseAmountInr = baseAmount.toFixed(2);
          metadata.gstRatePercent = String(GST_RATE_PERCENT);
          metadata.gstAmountInr = gstAmount.toFixed(2);
          metadata.totalAmountInr = amount.toFixed(2);
        } else {
          amount = bundle.price;
          baseAmount = bundle.price;
        }
        productInfo = bundle.name;
        metadata.bundleId = bundle.id;
        metadata.features = JSON.stringify(bundle.features);
    } else if (type === "upsell") {
      const selectedUpsellIds = (bundleId || packageId || "")
        .split(",")
        .map((id: string) => id.trim())
        .filter(Boolean);

      if (selectedUpsellIds.length === 0) {
        return NextResponse.json({ error: "Invalid upsell selection" }, { status: 400 });
      }

      const selectedUpsells = selectedUpsellIds
        .map((id: string) => pricing.upsells.find((u) => u.id === id))
        .filter(Boolean) as PricingConfig["upsells"];

      if (selectedUpsells.length !== selectedUpsellIds.length) {
        return NextResponse.json({ error: "Invalid upsell" }, { status: 400 });
      }

      amount = selectedUpsells.reduce((sum, upsell) => sum + upsell.price, 0);
      productInfo =
        selectedUpsells.length === 1
          ? selectedUpsells[0].name
          : `Upsells: ${selectedUpsells.map((u) => u.name).join(" + ")}`;

      metadata.feature =
        selectedUpsells.length === 1
          ? selectedUpsells[0].feature
          : selectedUpsells.map((u) => u.feature).join(",");
    } else if (type === "coins") {
      const coinPkg = pricing.coinPackages.find(c => c.id === packageId);
      if (!coinPkg) {
        return NextResponse.json({ error: "Invalid coin package" }, { status: 400 });
      }
      amount = coinPkg.price;
      productInfo = `${coinsToQuestionCount(coinPkg.coins)} Questions`;
      metadata.coins = coinPkg.coins.toString();
    } else if (type === CHAT_UNLIMITED_PASS_TYPE) {
      if (packageId && packageId !== CHAT_UNLIMITED_PASS_ID) {
        return NextResponse.json({ error: "Invalid chat pass" }, { status: 400 });
      }
      amount = CHAT_UNLIMITED_PASS_PRICE_INR;
      productInfo = CHAT_UNLIMITED_PASS_NAME;
      metadata.feature = CHAT_UNLIMITED_PASS_FEATURE;
      metadata.chatPassMinutes = "20";
    } else if (type === "report") {
      const report = pricing.reports.find(r => r.id === packageId);
      if (!report) {
        return NextResponse.json({ error: "Invalid report" }, { status: 400 });
      }
      amount = report.price;
      productInfo = report.name;
      metadata.feature = report.feature;
      metadata.reportId = report.id;
    } else {
      return NextResponse.json({ error: "Invalid purchase type" }, { status: 400 });
    }

    // Backup gateways store the complete catalog snapshot, with server-side availability checks.
    const quote = gateway !== "payu" ? quotePaymentOrder(pricing, { type: type || "", bundleId, packageId }) : null;
    if (quote) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
      amount = quote.amount / 100; baseAmount = quote.baseAmount === null ? null : quote.baseAmount / 100;
      gstAmount = quote.gstAmount === null ? null : quote.gstAmount / 100;
      productInfo = quote.productName; taxMode = quote.taxMode;
      metadata.feature = type === CHAT_UNLIMITED_PASS_TYPE ? CHAT_UNLIMITED_PASS_FEATURE : quote.features.join(","); metadata.coins = String(quote.coins);
    }
    const supabase = getSupabaseAdmin();
    const checkoutWhatsappNumber =
      requestedWhatsappNumber || (await getExistingWhatsappNumber(supabase, mainCheckoutOwner(request) || undefined));
    const payuPhone = toPayUPhoneNumber(checkoutWhatsappNumber);

    if (type === "bundle" && !payuPhone) {
      return NextResponse.json(
        { error: "WhatsApp number is required to continue checkout." },
        { status: 400 }
      );
    }

    // Generate unique transaction ID
    // PayU v1 limits txnid to 25 characters; the same ID is our payments.id.
    const txnId = provider.createReportId();

    const owner = mainCheckoutOwner(request);
    const signedIn = reportSessionUser(request);
    if (signedIn) {
      const account = await supabase.from("users").select("email").eq("id", signedIn).maybeSingle();
      if (account.error) throw account.error;
      if (!account.data || (account.data.email || "").toLowerCase() !== normalizedEmail)
        return NextResponse.json({ error: "Use the email on your signed-in account to continue." }, { status: 403 });
    }
    let newlyCreated: string | null = null;
    const resolvedPaymentUserId = await ensurePaymentUser({
      supabase,
      userId: owner || `anon_${randomUUID()}`,
      onCreated: id => { newlyCreated = id; },
      email: normalizedEmail,
      whatsappNumber: checkoutWhatsappNumber,
    });
    const ownsCheckout = !!resolvedPaymentUserId && (resolvedPaymentUserId === owner || resolvedPaymentUserId === newlyCreated);
    if (type !== "bundle" && !ownsCheckout) {
      return NextResponse.json({ error: "Sign in to your AstroRekha account before purchasing." }, { status: 401 });
    }
    if (type === "bundle" && !ownsCheckout && resolvedPaymentUserId) {
      const previous = await supabase.from("payments").select("id").eq("user_id", resolvedPaymentUserId)
        .eq("customer_email", normalizedEmail).in("payment_status", ["paid", "success", "captured"])
        .in("type", ["bundle", "bundle_payment"]).is("account_reset_at", null).limit(1).maybeSingle();
      if (previous.error) throw previous.error;
      if (previous.data) return NextResponse.json({ error: "This email already has a purchase. Please sign in to access it." }, { status: 409 });
    }
    metadata.userId = resolvedPaymentUserId || "";
    const withOwner = (response: NextResponse) => {
      if (!ownsCheckout || !resolvedPaymentUserId) return response;
      setMainCheckoutOwner(response, resolvedPaymentUserId);
      return type === "bundle" ? setMainCheckoutOrder(response, txnId) : response;
    };
    const rekhaPass = type === CHAT_UNLIMITED_PASS_TYPE && await checkoutUsesRekha(request, resolvedPaymentUserId);
    const checkoutProductInfo = rekhaPass ? REKHA_CHAT_PASS_NAME : productInfo;
    // Prepare PayU parameters
    const payuParams = {
      key: merchantKey || "",
      txnid: txnId,
      amount: amount.toFixed(2),
      productinfo: checkoutProductInfo,
      firstname: firstName || "Customer",
      email: normalizedEmail || "customer@astrorekha.com",
      phone: payuPhone,
      udf1: (finalAttribution.utm_campaign || "").slice(0, 255),
      udf2: (finalAttribution.utm_term || "").slice(0, 255),
      udf3: (finalAttribution.utm_content || "").slice(0, 255),
      udf4: txnId,
      udf5: metadata.coins || "",
    };

    const nowIso = new Date().toISOString();

    if (ownsCheckout && resolvedPaymentUserId && birthDetailsSnapshot) {
      const birthFields = birthSnapshotToDbFields(birthDetailsSnapshot);
      const userBirthFields = birthSnapshotToUserDbFields(birthDetailsSnapshot);

      if (Object.keys(birthFields).length > 0) {
        await supabase.from("user_profiles").upsert(
          {
            id: resolvedPaymentUserId,
            email: normalizedEmail || null,
            ...birthFields,
            updated_at: nowIso,
          },
          { onConflict: "id" }
        );
      }

      if (Object.keys(userBirthFields).length > 0) {
        await supabase
          .from("users")
          .update({
            ...userBirthFields,
            updated_at: nowIso,
          })
          .eq("id", resolvedPaymentUserId);
      }
    }

    if (checkoutWhatsappNumber && ownsCheckout) {
      upsertWhatsappSubscriber({
        supabase,
        userId: resolvedPaymentUserId || userId || null,
        email: normalizedEmail || null,
        whatsappNumber: checkoutWhatsappNumber,
        source: "payu_initiate",
      }).catch((error) => {
        console.error("[payu/initiate-payment] WhatsApp subscriber sync failed", error);
      });
    }

    // Receipt grouping is separate from payment verification and fulfillment.
    // Only explicitly linked onboarding add-ons may share a bundle's receipt.
    let receiptParentOrderId: string | null = null;
    if (type === "upsell" && body.receiptParentOrderId) {
      const parent = await supabase.from("payments").select("id,user_id,customer_email,type,payment_status,fulfilled_at,created_at")
        .eq("id", String(body.receiptParentOrderId).trim()).maybeSingle();
      if (parent.error || !parent.data || !["bundle", "bundle_payment"].includes(parent.data.type) ||
          parent.data.payment_status !== "paid" || !parent.data.fulfilled_at ||
          parent.data.user_id !== resolvedPaymentUserId || parent.data.customer_email?.toLowerCase() !== normalizedEmail) {
        return NextResponse.json({ error: "Unable to verify the bundle for these add-ons. Please reload." }, { status: 409 });
      }
      receiptParentOrderId = parent.data.id;
    }
    const receiptItems = rekhaPass ? [{ name: checkoutProductInfo, amount_minor: toPaise(amount) }]
      : type === "upsell"
      ? (bundleId || packageId || "").split(",").map(id => pricing.upsells.find(item => item.id === id.trim())!)
        .map(item => ({ name: item.name, amount_minor: toPaise(item.price) }))
      : null;

    // Save payment record (await to ensure it's created before returning)
    const paymentRecord = {
      id: txnId,
      receipt_parent_order_id: receiptParentOrderId,
      receipt_items: receiptItems,
      payu_txn_id: gateway === "payu" ? txnId : null,
      ...(quote && backup ? { gateway, gateway_order_id: gateway === "paytm" ? txnId : null, payment_mode: backup.mode,
        product_name: productInfo, fulfillment_features: quote.features, fulfillment_coins: quote.coins,
        customer_phone: payuPhone, customer_name: firstName || "Customer" } : {}),
      user_id: resolvedPaymentUserId,
      type,
      bundle_id: (bundleId || packageId || null),
      feature: metadata.feature || null,
      coins: metadata.coins ? parseInt(metadata.coins, 10) : null,
      customer_email: normalizedEmail || null,
      amount: toPaise(amount), // Store in paise for consistency
      ...(priceAssignment ? {price_assignment_id:priceAssignment.id} : {}),
      ...(experiment ? {gateway_test_assignment_id:experiment.assignment.id} : {}),
      paywall_test_id: normalizedPaywallTestId,
      paywall_variant: normalizedPaywallVariant,
      tax_mode: taxMode,
      base_amount: baseAmount !== null ? toPaise(baseAmount) : null,
      gst_rate: gstRate,
      gst_amount: gstAmount !== null ? toPaise(gstAmount) : null,
      total_amount: toPaise(amount),
      currency: "INR",
      payment_status: "created",
      birth_details_snapshot: birthDetailsSnapshot,
      birth_details_complete: birthDetailsSnapshot?.completeForBirthChart || false,
      fbclid: finalAttribution.fbclid || null,
      fbc: finalAttribution.fbc || null,
      fbp: finalAttribution.fbp || null,
      meta_client_user_agent: request.headers.get("user-agent")?.slice(0, 1024) || null,
      utm_source: finalAttribution.utm_source || null,
      utm_medium: finalAttribution.utm_medium || null,
      utm_campaign: finalAttribution.utm_campaign || null,
      utm_term: finalAttribution.utm_term || null,
      utm_content: finalAttribution.utm_content || null,
      utm_id: finalAttribution.utm_id || null,
      click_id: finalAttribution.click_id || null,
      meta_campaign_id: finalAttribution.meta_campaign_id || null,
      meta_adset_id: finalAttribution.meta_adset_id || null,
      meta_ad_id: finalAttribution.meta_ad_id || null,
      fb_campaign_id: finalAttribution.meta_campaign_id || null,
      fb_adset_id: finalAttribution.meta_adset_id || null,
      fb_ad_id: finalAttribution.meta_ad_id || null,
      first_touch: firstTouch,
      last_touch: savedLastTouch,
      ga_client_id: gaClientId,
      ga_session_id: gaSessionId,
      landing_path: finalAttribution.landing_path || null,
      landing_url: finalAttribution.landing_url || null,
      referrer_url: finalAttribution.referrer_url || requestReferrer || null,
      attribution_captured_at: finalAttribution.captured_at || nowIso,
      created_at: nowIso,
    };
    let { error: paymentError } = await supabase.from("payments").insert(paymentRecord);
    if (paymentError && /fb_campaign_id|fb_adset_id|fb_ad_id|first_touch|last_touch|ga_client_id|ga_session_id|meta_client_user_agent/i.test(paymentError.message)) {
      // Preserve checkout during a code-before-migration rollout; existing UTM columns still save.
      const legacyRecord = { ...paymentRecord } as Record<string, unknown>;
      for (const column of [
        "fb_campaign_id", "fb_adset_id", "fb_ad_id", "first_touch", "last_touch",
        "ga_client_id", "ga_session_id", "meta_client_user_agent",
      ]) {
        delete legacyRecord[column];
      }
      console.warn("[payu/initiate-payment] New attribution columns unavailable; retrying with existing payment columns");
      ({ error: paymentError } = await supabase.from("payments").insert(legacyRecord));
    }

    if (paymentError) {
      console.error("Failed to save payment record:", paymentError);
      return NextResponse.json(
        { error: "Unable to create payment record. Please try again." },
        { status: 500 }
      );
    }

    await Promise.all([
      saveCheckoutReportInputs("IN", paymentRecord.id, body.palmImage),
      recordMarketingEvent({
        eventName: "checkout_started",
        userId: resolvedPaymentUserId,
        email: normalizedEmail || null,
        productType: type || null,
        productId: bundleId || packageId || null,
        productName: productInfo,
        paymentId: txnId,
        payuTxnId: gateway === "payu" ? txnId : null,
        amount: toPaise(amount),
        currency: "INR",
        route: finalAttribution.landing_path || null,
        url: finalAttribution.landing_url || null,
        referrerUrl: finalAttribution.referrer_url || requestReferrer || null,
        attribution: finalAttribution,
        metadata,
      }),
    ]);

    const paymentMode = backup?.mode ?? provider.mode();
    const checkoutTracking = type === "bundle" && paymentMode === "live" ? { taboolaCheckout: true } : {};

    if (backup) {
      try {
        const checkout = await createGatewayCheckout(gateway, { kind: "reports", order: { id: txnId, gateway, currency: "INR", amount: toPaise(amount), customer_email: normalizedEmail,
          customer_name: firstName, customer_phone: payuPhone, payment_mode: paymentMode, product_name: checkoutProductInfo } });
        return withOwner(withCheckoutAttribution(NextResponse.json({ ...checkout, ...checkoutTracking, ...(experiment ? gatewayTags(experiment.assignment) : {}), txnId, amount: amount.toFixed(2), productInfo: checkoutProductInfo }, { headers: { "Cache-Control": "no-store" } }), txnId));
      } catch {
        // A timeout does not mean a charge failed. Keep the saved order for reconciliation.
        return NextResponse.json({ error: "Payment checkout could not be opened. Please try again.", orderId: txnId }, { status: 503 });
      }
    }
    const checkout = await createGatewayCheckout(gateway, { kind: "reports", order: {
      id: txnId, gateway, amount: toPaise(amount), currency: "INR", customer_email: normalizedEmail,
      payment_mode: paymentMode,
    }, payu: payuParams });
    return withOwner(withCheckoutAttribution(NextResponse.json({ ...checkout, ...checkoutTracking }), txnId));
  } catch (error: unknown) {
    console.error("PayU initiate payment error:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to initiate payment";
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}
