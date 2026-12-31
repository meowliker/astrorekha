import { SUPERPROFILE_RETURN_URL } from "./superprofile-return";
import { checkSuperProfileMeta, type HostedTracking } from "./superprofile-meta";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { PaymentQuote } from "./payment-quote";
import { getSupabaseAdmin } from "./supabase-admin";
import { receiptConfig, ReceiptError } from "./superprofile-receipts";
import { createSuperProfileBinding, superProfileAmountMinor } from "./superprofile-notifications";
import { superProfileRead } from "./superprofile-api";
import { isSuperProfileRekhaChat, SUPERPROFILE_REKHA_CHAT } from "./superprofile-chat-titles";
import bundledOffers from "../../artifacts/superprofile/offers-2026-12-08.json";

export type SuperProfileOffer = {
  type: PaymentQuote["type"]; productIds: string[]; coupon: "astroisone" | null;
  amountMinor: number; pageId: string; title: string; itemId: string; itemTitle: string;
  referenceTransport?: "manual" | "utm_content";
  items?: { productId: string; itemId: string; title: string; amountMinor: number }[];
};
export function superProfileOfferItems(offer: SuperProfileOffer) {
  return offer.items || [{ productId: offer.productIds[0], itemId: offer.itemId, title: offer.itemTitle, amountMinor: offer.amountMinor }];
}
function validOfferItems(offer: SuperProfileOffer) {
  if (!offer.items) return offer.productIds.length === 1;
  const items = offer.items;
  return Array.isArray(items) && items.every(i => i && typeof i === "object")
    && offer.type === "upsell" && !offer.coupon && items.length >= 2 && items.length <= 6
    && items.length === offer.productIds.length
    && new Set(items.map(i => i.itemId)).size === items.length
    && new Set(items.map(i => i.productId)).size === items.length
    && new Set(items.map(i => i.title)).size === items.length
    && items.every(i => offer.productIds.includes(i.productId) && /^[a-f0-9]{24}$/.test(i.itemId)
      && typeof i.title === "string" && i.title.length > 0 && Number.isSafeInteger(i.amountMinor) && i.amountMinor > 0)
    && items.reduce((sum, i) => sum + i.amountMinor, 0) === offer.amountMinor;
}
export const isSuperProfileOrderId = (id: string) => /^ARSP[a-f0-9]{32}$/.test(id);
export const createSuperProfileOrderId = () => `ARSP${randomBytes(16).toString("hex")}`;
export function superProfileOffers(): SuperProfileOffer[] {
  let offers: SuperProfileOffer[];
  try {
    // The 79 fixed-page mappings exceed the host's shared environment budget.
    // Require an explicit version; never silently enable a bundled catalog.
    const raw = process.env.SUPERPROFILE_OFFERS_JSON;
    offers = raw ? JSON.parse(raw) : process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION === "2026-12-08"
      ? structuredClone(bundledOffers) as SuperProfileOffer[] : [];
  }
  catch { throw new ReceiptError("SuperProfile offers are not configured", 503); }
  if (!Array.isArray(offers) || !offers.length || offers.length > 100 || offers.some(o => !o
    || !["bundle", "report", "upsell", "coins", "chat_pass"].includes(o.type) || !Array.isArray(o.productIds) || !o.productIds.length
    || o.productIds.some(id => typeof id !== "string" || !/^[a-z0-9-]{1,80}$/.test(id))
    || new Set(o.productIds).size !== o.productIds.length || !Number.isSafeInteger(o.amountMinor) || o.amountMinor <= 0
    || !/^[a-f0-9]{24}$/.test(o.pageId) || !/^[a-f0-9]{24}$/.test(o.itemId)
    || typeof o.title !== "string" || !o.title || typeof o.itemTitle !== "string" || !o.itemTitle
    || !validOfferItems(o)
    || ![undefined, "manual", "utm_content"].includes(o.referenceTransport)
    || ![null, "astroisone"].includes(o.coupon) || (o.coupon && (o.type !== "bundle" || o.amountMinor !== 100)))) {
    throw new ReceiptError("SuperProfile offers are not configured", 503);
  }
  return offers;
}
export function selectSuperProfileOffer(quote: PaymentQuote, coupon: string | null) {
  const ids = [...quote.productIds].sort().join(",");
  const matches = superProfileOffers().filter(o => o.type === quote.type && o.coupon === coupon
    && [...o.productIds].sort().join(",") === ids && o.amountMinor === quote.amount && quote.currency === "INR");
  if (matches.length !== 1) throw new ReceiptError("This selection is not available through SuperProfile", 400);
  if (!receiptConfig().pageIds.includes(matches[0].pageId)) throw new ReceiptError("Checkout page is not connected", 503);
  return matches[0];
}
export function superProfileReference(orderId: string) {
  const secret = process.env.SUPERPROFILE_CHECKOUT_SIGNING_KEY || "";
  if (!isSuperProfileOrderId(orderId) || !/^[a-f0-9]{64}$/.test(secret)) throw new ReceiptError("Checkout signing is not configured", 503);
  return `arsp_${createHmac("sha256", Buffer.from(secret, "hex")).update(`astrorekha:main:superprofile:live:${orderId}`).digest("base64url")}`;
}

export function superProfileCheckoutUrl(pageId: string, reference: string, transport: "manual" | "utm_content") {
  if (!/^[a-f0-9]{24}$/.test(pageId) || !/^arsp_[A-Za-z0-9_-]{43}$/.test(reference)) throw new ReceiptError("Invalid checkout link", 400);
  const url = new URL(`https://superprofile.bio/vp/${pageId}`);
  // App campaign attribution remains on the saved payment. These tags describe
  // the separate app-to-provider checkout handoff and contain no buyer data.
  if (transport === "utm_content") {
    url.searchParams.set("utm_source", "astrorekha");
    url.searchParams.set("utm_medium", "checkout");
    url.searchParams.set("utm_campaign", "main_bundle");
    url.searchParams.set("utm_content", reference);
    url.searchParams.set("ar_checkout", reference);
    url.searchParams.set("checkout", "true");
  }
  return url.toString();
}

/** Verify hosted pricing before returning a link. The browser never selects a
 * provider page, price, currency, feature list or buyer identity. */
type SuperProfilePage = {
  productId?: string; state?: string; gst?: { gstRequired?: boolean };
  spec?: { externalTrackingIds?: HostedTracking; redirectSuccessURL?: string; title?: string; selling?: boolean; currency?: string; internationalPricingEnabled?: boolean;
    internationalCurrencies?: unknown[]; discounts?: unknown[]; bumpOffer?: { items?: unknown[] }; addOnSale?: { items?: unknown[] };
    products?: { _id?: string; title?: string; priceType?: number; price?: string; hasDiscountedPrice?: boolean; isMandatory?: boolean }[];
    inputFields?: { fieldName?: string; mandatory?: boolean; status?: number }[];
  };
};
export function validateSuperProfilePage(page: SuperProfilePage, offer: SuperProfileOffer) {
  const spec = page.spec, products = spec?.products;
  const expected = superProfileOfferItems(offer);
  const renamedChat = offer.type === "chat_pass"
    && offer.itemId === SUPERPROFILE_REKHA_CHAT.itemId
    && offer.title === SUPERPROFILE_REKHA_CHAT.legacyPageTitle
    && offer.itemTitle === SUPERPROFILE_REKHA_CHAT.legacyItemTitle
    && isSuperProfileRekhaChat(page.productId, spec?.title, products?.map(p => p.title) ?? []);
  const productsValid = validOfferItems(offer) && Array.isArray(products) && products.length === expected.length
    && new Set(products.map(p => p._id)).size === products.length
    && expected.every(item => {
      const product = products.find(p => p._id === item.itemId);
      return !!product && (product.title === item.title || renamedChat) && product.priceType === 1 && product.isMandatory === true
        && !product.hasDiscountedPrice && superProfileAmountMinor(product.price) === item.amountMinor;
    });
  const field = spec?.inputFields?.filter(f => f.fieldName === "AstroRekha order reference");
  const referenceValid = offer.referenceTransport === "utm_content"
    ? !!spec?.inputFields && !spec.inputFields.some(f => f.status === 1 && /astrorekha.*reference/i.test(f.fieldName || ""))
    : !!field && field.length === 1 && field[0].mandatory === true && field[0].status === 1;
  if (!offer.title || !offer.itemTitle || page.productId !== offer.pageId || page.state !== "published" || spec?.selling !== true || spec.currency !== "INR"
    || spec.internationalPricingEnabled || spec.internationalCurrencies?.length || page.gst?.gstRequired !== false
    || spec.discounts?.length || spec.bumpOffer?.items?.length || spec.addOnSale?.items?.length
    || (spec.title !== offer.title && !renamedChat) || !productsValid
    || !referenceValid) {
    throw new ReceiptError("Hosted checkout configuration has changed; please contact support", 503);
  }
}
export async function prepareSuperProfileCheckout(orderId: string, offer: SuperProfileOffer) {
  const config = receiptConfig();
  if (config.mode !== "live") throw new ReceiptError("SuperProfile has no verified sandbox checkout", 503);
  if (offer.referenceTransport === "utm_content") {
    if (process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED !== "true") throw new ReceiptError("Automatic checkout reference is not enabled for testing", 503);
    const schema = await getSupabaseAdmin({ fresh: true }).rpc("superprofile_automatic_reference_schema_version");
    if (schema.error || schema.data !== 1) throw new ReceiptError("Apply the automatic-reference migration before testing", 503);
  }
  // Authenticate the account first. Concurrent first reads can contend for the
  // rotating refresh-token lease and unnecessarily fail an otherwise valid checkout.
  const context = await superProfileRead("get_product_context", {});
  if (typeof context.creatorId !== "string" || context.creatorId !== process.env.SUPERPROFILE_CREATOR_ID) throw new ReceiptError("SuperProfile account mismatch", 503);
  const page = await superProfileRead<SuperProfilePage>("get_product", { productId: offer.pageId });
  validateSuperProfilePage(page, offer);
  const tracking = checkSuperProfileMeta(page.spec?.externalTrackingIds, !!offer.coupon);
  if (tracking !== "ok") console.warn("[superprofile] Meta configuration", { pageId: offer.pageId, issue: tracking });
  const reference = superProfileReference(orderId);
  const returnVerified = page.spec?.redirectSuccessURL === SUPERPROFILE_RETURN_URL;
  const db = getSupabaseAdmin({ fresh: true });
  await createSuperProfileBinding(db, orderId, offer.pageId, offer.title, superProfileOfferItems(offer).map(i => i.title), config,
    { reference, creatorId: context.creatorId, referenceTransport: offer.referenceTransport,
      returnVerified });
  return superProfileCheckoutResponse(orderId, offer.pageId, reference, offer.referenceTransport || "manual", returnVerified);
}

export function readSuperProfileBinding(order: { id: string; amount: number }, binding: {
  reference_hash: string; creator_id: string; amount_minor: number; page_id: string; reference_transport?: string;
}) {
  const reference = superProfileReference(order.id);
  if (binding.reference_hash !== createHash("sha256").update(reference).digest("hex")
    || binding.creator_id !== process.env.SUPERPROFILE_CREATOR_ID || binding.amount_minor !== order.amount
    || !/^[a-f0-9]{24}$/.test(binding.page_id)) throw new ReceiptError("Checkout configuration needs attention", 409);
  const transport = binding.reference_transport || "manual";
  if (transport !== "manual" && transport !== "utm_content") throw new ReceiptError("Unsupported checkout reference", 409);
  return { reference, transport } as const;
}

export function superProfileCheckoutResponse(
  orderId: string, pageId: string, reference: string, transport: "manual" | "utm_content", returnVerified: boolean,
) {
  const action = transport === "utm_content" && returnVerified
    ? superProfileCheckoutUrl(pageId, reference, transport)
    : `/payment/superprofile?txnid=${orderId}`;
  return { gateway: "superprofile" as const, action, txnId: orderId };
}
