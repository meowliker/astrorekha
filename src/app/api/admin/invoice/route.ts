import { downloadInvoiceForPayment, generateOrderInvoicePdf, type PaymentRow, type OrderInvoice } from "@/lib/order-invoice";
import { getReportEvidence, type ReportEvidence } from "@/lib/invoice-report-evidence";
import { getCreditEvidence, type CreditEvidence } from "@/lib/invoice-credit-evidence";
import {withAdminAccess} from "@/lib/admin-access";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { DEFAULT_PRICING, normalizePricing, type PricingConfig } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type UserRow = {
  id: string;
  email: string | null;
  name: string | null;
  bundle_purchased: string | null;
  purchase_type: string | null;
  payment_status: string | null;
  unlocked_features: Record<string, boolean> | string | null;
  coins: number | null;
  payu_payment_id: string | null;
  payu_txn_id: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type AdminPayment = PaymentRow & { customer_name?: string | null };

type InvoiceItem = {
  name: string;
  quantity: number;
  amount: number;
};

type InvoicePayload = {
  creditEvidence: CreditEvidence | null;
  reportEvidence: ReportEvidence[];
  fulfillmentRecordedAt: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  source: string;
  customer: {
    userId: string;
    name: string;
    email: string;
  };
  payment: {
    status: string;
    type: string;
    gateway: string;
    txnId: string;
    paymentId: string;
    paidAt: string;
  };
    items: InvoiceItem[];
    subtotal: number;
    taxLines: Array<{
      label: string;
      ratePercent: number;
      amount: number;
    }>;
    total: number;
    currency: string;
  unlockedFeatures: string[];
  account: {
    createdAt: string | null;
    updatedAt: string | null;
  };
  orderMetadata: {
    purchaseType: string;
    bundle: string;
    paymentStatus: string;
    primaryTxnId: string;
    primaryPaymentId: string;
    accountCreated: string | null;
    lastUpdated: string | null;
  };
  activity: {
    birthChart: {
      generated: boolean;
      createdAt: string | null;
    };
    palmReading: {
      generated: boolean;
      createdAt: string | null;
    };
    soulmateSketch: {
      generated: boolean;
      createdAt: string | null;
    };
    futurePartnerReport: {
      generated: boolean;
      createdAt: string | null;
    };
  };
};

const PAID_STATUSES = ["paid", "success", "captured"];

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Failed to generate invoice";
}

async function verifyAdminSession(token: string) {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("admin_sessions")
    .select("id, expires_at")
    .eq("id", token)
    .maybeSingle();

  if (!data || new Date(data.expires_at) < new Date()) {
    return false;
  }

  return true;
}

async function getPricingConfig(): Promise<PricingConfig> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase.from("settings").select("value").eq("key", "pricing").maybeSingle();
  return normalizePricing(data?.value || DEFAULT_PRICING);
}

function normalizeType(value: unknown): string {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "bundle") return "bundle_payment";
  return normalized || "unknown";
}

function humanizeFeature(value: string): string {
  const labels: Record<string, string> = {
    palmReading: "Palm Reading Report",
    birthChart: "Birth Chart Report",
    prediction2026: "2026 Future Predictions Report",
    compatibilityTest: "Compatibility Report",
    soulmateSketch: "Soulmate Sketch",
    futurePartnerReport: "Future Partner Report",
    vastuShastraGuide: "Complete Vastu Shastra Guide Ebook",
    auraColorReport: "Aura Color Quiz",
    astrocartographyReport: "Astrocartography",
    pastLifeReport: "Past Life Report",
    numerologyReport: "Numerology Report",
    spiritAnimalReport: "Spirit Animal Report",
    witchArchetypeReport: "Witch Archetype Report",
  };
  return labels[value] || value.replace(/[-_]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
}

function splitTokens(value: string | null | undefined): string[] {
  return String(value || "")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
}

function firstDefined(...values: Array<string | null | undefined>): string {
  return values.find((value) => String(value || "").trim()) || "";
}

function isGenericCustomerName(value: string | null | undefined): boolean {
  const normalized = String(value || "").trim().toLowerCase();
  return !normalized || normalized === "customer" || normalized === "astrorekha customer";
}

function parseUnlockedFeatures(value: UserRow["unlocked_features"]): string[] {
  if (!value) return [];
  const parsed = typeof value === "string" ? safeJsonParse(value) : value;
  if (!parsed || typeof parsed !== "object") return [];

  return Object.entries(parsed)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => humanizeFeature(key));
}

function featuresForPayment(payment: PaymentRow, pricing: PricingConfig): string[] {
  const type = normalizeType(payment.type);
  const bundleId = splitTokens(payment.bundle_id)[0] || "";
  const featureTokens = splitTokens(payment.feature);

  if (type === "bundle_payment") {
    const bundle = pricing.bundles.find((plan) => plan.id === bundleId);
    return (bundle?.features || []).map(humanizeFeature);
  }

  const directFeatures = featureTokens.map(humanizeFeature);
  if (directFeatures.length) return directFeatures;

  const ids = splitTokens(payment.bundle_id);
  const mapped = ids.flatMap((id) => {
    const upsell = pricing.upsells.find((plan) => plan.id === id);
    if (upsell?.feature) return [humanizeFeature(upsell.feature)];
    const report = pricing.reports.find((plan) => plan.id === id);
    if (report?.feature) return [humanizeFeature(report.feature)];
    return [];
  });

  return mapped;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function titleFromId(value: string | null | undefined): string {
  return String(value || "")
    .split(/[-_]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function findUser(payment: PaymentRow): Promise<UserRow | null> {
  const supabase = getSupabaseAdmin();
  if (payment.user_id) {
    const { data } = await supabase.from("users").select("*").eq("id", payment.user_id).maybeSingle();
    return data as UserRow | null;
  }

  if (payment?.customer_email) {
    const { data } = await supabase.from("users").select("*").eq("email", payment.customer_email).maybeSingle();
    if (data) return data as UserRow;
  }

  return null;
}

async function findPayment(userId: string, txnId: string): Promise<AdminPayment | null> {
  const query = getSupabaseAdmin().from("payments").select("*");
  if (userId) query.eq("user_id", userId);
  if (txnId) {
    if (!/^[A-Za-z0-9_.:-]+$/.test(txnId)) return null;
    query.or(`payu_txn_id.eq.${txnId},payu_payment_id.eq.${txnId},gateway_transaction_id.eq.${txnId},id.eq.${txnId}`);
  }
  const { data, error } = await query.in("payment_status", PAID_STATUSES).limit(2);
  if (error) throw error;
  const matches = ((data || []) as AdminPayment[]).filter(payment =>
    PAID_STATUSES.includes(String(payment.payment_status).toLowerCase()) &&
    (!userId || payment.user_id === userId) &&
    (!txnId || [payment.gateway_transaction_id, payment.payu_txn_id, payment.payu_payment_id, payment.id].includes(txnId)));
  if (matches.length > 1) throw new AmbiguousPaymentError("Multiple paid orders found. Enter the exact order ID.");
  return matches[0] || null;
}

class AmbiguousPaymentError extends Error {}

async function buildProof(primaryPayment: AdminPayment, user: UserRow | null, pricing: PricingConfig, invoice: OrderInvoice): Promise<InvoicePayload> {
  const customerName = firstDefined(
    isGenericCustomerName(primaryPayment.customer_name) ? "" : primaryPayment.customer_name,
    isGenericCustomerName(user?.name) ? "" : user?.name,
    "Customer"
  );

  const { items, subtotal, taxLines, total, invoiceNumber, invoiceDate, payment, currency } = invoice;
  const customerUserId = invoice.customer.userId;
  const paymentFeatures = uniqueStrings(featuresForPayment(primaryPayment, pricing));
  const isCreditPurchase = normalizeType(primaryPayment.type) === "coins";
  const unlockedFeatures = isCreditPurchase ? [] : paymentFeatures.length
    ? paymentFeatures
    : parseUnlockedFeatures(user?.unlocked_features || null);
  const unlocked = typeof user?.unlocked_features === "string" ? safeJsonParse(user.unlocked_features) : user?.unlocked_features;
  const reportEvidence = isCreditPurchase ? [] : await getReportEvidence(
    getSupabaseAdmin({ fresh: true }), customerUserId, unlockedFeatures, primaryPayment.created_at || "",
    (unlocked && typeof unlocked === "object" ? unlocked : {}) as Record<string, unknown>
  );
  const legacyActivity = (key: string) => {
    const report = reportEvidence.find((item) => item.key === key);
    return { generated: report?.complete || false, createdAt: report?.generatedAt || null };
  };
  const activity = { birthChart: legacyActivity("birthChart"), palmReading: legacyActivity("palmReading"), soulmateSketch: legacyActivity("soulmateSketch"), futurePartnerReport: legacyActivity("futurePartnerReport") };
  const creditEvidence = isCreditPurchase
    ? await getCreditEvidence(getSupabaseAdmin({ fresh: true }), primaryPayment) : null;
  const itemNames = items.map((item) => item.name).filter(Boolean);
  const customerEmail = invoice.customer.email;

  return {
    creditEvidence,
    reportEvidence,
    fulfillmentRecordedAt: primaryPayment.fulfilled_at || null,
    invoiceNumber,
    invoiceDate,
    source: "payments",
    customer: {
      userId: customerUserId,
      name: customerName,
      email: !customerEmail || customerEmail.toLowerCase() === "customer@astrorekha.com" ? "Not recorded" : customerEmail,
    },
    payment,
    items,
    subtotal,
    taxLines,
    total,
    currency,
    unlockedFeatures,
    account: {
      createdAt: user?.created_at || null,
      updatedAt: user?.updated_at || null,
    },
    orderMetadata: {
      purchaseType: normalizeType(primaryPayment.type) || user?.purchase_type || "",
      bundle: itemNames.join(", ") || titleFromId(user?.bundle_purchased || primaryPayment.bundle_id),
      paymentStatus: primaryPayment.payment_status || user?.payment_status || "paid",
      primaryTxnId: payment.txnId,
      primaryPaymentId: payment.paymentId,
      accountCreated: user?.created_at || null,
      lastUpdated: user?.updated_at || primaryPayment.fulfilled_at || primaryPayment.created_at || null,
    },
    activity,
  };
}

async function handleGET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = request.headers.get("x-admin-session") || searchParams.get("token") || "";
    const userId = searchParams.get("userId")?.trim() || "";
    const txnId = searchParams.get("txnId")?.trim() || "";
    const format = searchParams.get("format") || "json";

    if (!token || !(await verifyAdminSession(token))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!userId && !txnId) {
      return NextResponse.json({ error: "Enter a user ID or transaction ID." }, { status: 400 });
    }

    const payment = await findPayment(userId, txnId);
    if (!payment) return NextResponse.json({ error: "No matching paid order found." }, { status: 404 });
    const [pricing, user] = await Promise.all([getPricingConfig(), findUser(payment)]);
    const invoice = await downloadInvoiceForPayment(payment, pricing, user);

    if (format === "pdf") {
      const pdf = Uint8Array.from(generateOrderInvoicePdf(invoice, { stableMetadata: true }));
      return new NextResponse(pdf, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${invoice.invoiceNumber}.pdf"`,
        },
      });
    }

    return NextResponse.json({ invoice: await buildProof(payment, user, pricing, invoice) });
  } catch (error: unknown) {
    if (error instanceof AmbiguousPaymentError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("Admin invoice API error:", error);
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

export const GET=withAdminAccess(handleGET);
