import { paymentItemNames, splitPaymentAmount } from './payment-item-names';
import { normalizeIndianWhatsappNumber } from "./whatsapp";
import { jsPDF } from "jspdf";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INDIA_SUPPLIER } from "./india-invoice-brand";
import { getSupabaseAdmin } from "./supabase-admin";
import { DEFAULT_PRICING, normalizePricing, type PricingConfig } from "./pricing";
import { sendEmailWithAttachments } from "./brevo";

const PAID_STATUSES = new Set(["paid", "success", "captured"]);

// PNG copy of public/logo.webp for transparent, offline jsPDF rendering.
let invoiceLogo: Buffer | undefined;

export type PaymentRow = {
  payment_verified_at?: string | null;
  invoice_issued_at?:string|null;
  receipt_items?: Array<{ name: string; amount_minor: number }> | null;
  id: string;
  user_id: string | null;
  type: string | null;
  bundle_id: string | null;
  feature: string | null;
  coins: number | null;
  customer_email: string | null;
  customer_phone?: string | null;
  amount: number | null;
  currency: string | null;
  payment_status: string | null;
  paid_at?: string | null; gateway?: string | null; gateway_order_id?: string | null; gateway_transaction_id?: string | null;
  payu_txn_id: string | null;
    payu_payment_id: string | null;
    tax_mode: string | null;
    base_amount: number | null;
    gst_rate: number | null;
    gst_amount: number | null;
    total_amount: number | null;
    fulfilled_at: string | null;
    created_at: string | null;
  };

type UserRow = {
  id: string;
  email: string | null;
  name: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type OrderInvoice = {
  invoiceNumber: string;
  invoiceDate: string;
  customer: {
    userId: string;
    email: string;
    whatsappNumber?: string | null;
  };
  payment: {
    status: string;
    type: string;
    gateway: string;
    txnId: string;
    paymentId: string;
    paidAt: string;
  };
  items: Array<{
    name: string;
    quantity: number;
    kind?: "tax";
    amount: number;
    txnId?: string;
    paymentId?: string;
  }>;
    displayLines?: OrderInvoice["items"];
    subtotal: number;
    taxLines: Array<{
      label: string;
      ratePercent: number;
      amount: number;
    }>;
    total: number;
    currency: string;
    deliveryStatus: string;
  };

function firstDefined(...values: Array<string | null | undefined>): string {
  return values.find((value) => String(value || "").trim()) || "";
}

function normalizeComparable(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase();
}

function normalizeType(value: unknown): string {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "bundle") return "bundle_payment";
  return normalized || "unknown";
}

function moneyFromPaise(value: unknown): number {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount / 100 : 0;
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

function isExclusiveGstPayment(payment: PaymentRow): boolean {
  return String(payment.tax_mode || "").trim().toLowerCase() === "exclusive_gst";
}

function getPaymentTotalInr(payment: PaymentRow): number {
  return moneyFromPaise(payment.total_amount || payment.amount);
}

function getPaymentInvoiceLineInr(payment: PaymentRow): number {
  if (isExclusiveGstPayment(payment) && payment.base_amount != null && payment.gst_amount != null &&
      Number(payment.base_amount) + Number(payment.gst_amount) === Number(payment.total_amount || payment.amount)) {
    return moneyFromPaise(payment.base_amount);
  }
  return getPaymentTotalInr(payment);
}

function sanitizeInvoiceSuffixSource(value: string): string {
  return String(value || "").replace(/[^a-zA-Z0-9]/g, "");
}

function getIstDateCompact(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const getPart = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value || "";
  return `${getPart("year")}${getPart("month")}${getPart("day")}`;
}

function buildInvoiceNumber(now: Date, txnId: string, paymentId: string): string {
  const source = sanitizeInvoiceSuffixSource(txnId) || sanitizeInvoiceSuffixSource(paymentId);
  const fallback = Math.random().toString(36).slice(2);
  const suffix = (source || fallback).slice(-6).padStart(6, "0").toLowerCase();
  return `AR-INV-${getIstDateCompact(now)}-${suffix}`;
}

function formatDate(value: string, showIst: boolean): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: showIst ? "2-digit" : undefined,
    hour12: true,
  }).format(new Date(value)) + (showIst ? " IST" : "");
}

async function getPricingConfig(): Promise<PricingConfig> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase.from("settings").select("value").eq("key", "pricing").maybeSingle();
  return normalizePricing(data?.value || DEFAULT_PRICING);
}

function buildPaymentItems(payment: PaymentRow, pricing: PricingConfig): OrderInvoice["items"] {
  const itemNames = paymentItemNames(payment, pricing);
  const total = getPaymentInvoiceLineInr(payment);
  const snapshot = payment.receipt_items;
  const savedItems = Array.isArray(snapshot) && snapshot.length > 0 && snapshot.every(item =>
    typeof item.name === "string" && Number.isSafeInteger(item.amount_minor) && item.amount_minor > 0) &&
    snapshot.reduce((sum, item) => sum + item.amount_minor, 0) === Math.round(total * 100) ? snapshot : null;
  if (snapshot != null && !savedItems) throw new Error("Saved invoice item prices do not match the captured payment.");
  const amounts = savedItems ? savedItems.map(item => item.amount_minor / 100) : splitPaymentAmount(total, itemNames.length);
  const names = savedItems ? savedItems.map(item => item.name) : itemNames;
  const txnId = firstDefined(payment.payu_txn_id, payment.id);
  const paymentId = firstDefined(payment.gateway_transaction_id, payment.payu_payment_id);

  return names.length
    ? names.map((name, index) => ({
        name,
        quantity: 1,
          amount: amounts[index],
        txnId,
        paymentId,
      }))
    : [{ name: "AstroRekha Digital Service", quantity: 1, amount: total, txnId, paymentId }];
}

function belongsToSameCustomer(payment: PaymentRow, primaryPayment: PaymentRow): boolean {
  if (payment.id === primaryPayment.id) return true;
  const paymentUserId = normalizeComparable(payment.user_id);
  const primaryUserId = normalizeComparable(primaryPayment.user_id);
  if (paymentUserId && primaryUserId && paymentUserId === primaryUserId) return true;

  const paymentEmail = normalizeComparable(payment.customer_email);
  const primaryEmail = normalizeComparable(primaryPayment.customer_email);
  return Boolean(paymentEmail && primaryEmail && paymentEmail === primaryEmail);
}

async function findPaidPayment(txnId: string): Promise<PaymentRow | null> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("payments")
    .select("*")
    .or(`payu_txn_id.eq.${txnId},payu_payment_id.eq.${txnId},gateway_transaction_id.eq.${txnId},id.eq.${txnId}`)
    .order("created_at", { ascending: false })
    .limit(10);

  return ((data || []) as PaymentRow[]).find((row) =>
    PAID_STATUSES.has(String(row.payment_status || "").toLowerCase())
  ) || null;
}

async function findUser(payment: PaymentRow): Promise<UserRow | null> {
  const supabase = getSupabaseAdmin();
  if (payment.user_id) {
    const { data } = await supabase.from("users").select("id,email,name,created_at,updated_at").eq("id", payment.user_id).maybeSingle();
    if (data) return data as UserRow;
  }

  if (payment.customer_email) {
    const { data } = await supabase
      .from("users")
      .select("id,email,name,created_at,updated_at")
      .eq("email", payment.customer_email)
      .maybeSingle();
    if (data) return data as UserRow;
  }

  return null;
}

export async function buildCombinedOrderInvoice(txnIds: string[], options?: { download: boolean }): Promise<OrderInvoice> {
  const uniqueTxnIds = Array.from(new Set(txnIds.map((txnId) => txnId.trim()).filter(Boolean)));
  const foundPayments = await Promise.all(uniqueTxnIds.map((txnId) => findPaidPayment(txnId)));
  if (foundPayments.some(payment => !payment)) throw new Error("A requested invoice payment is not verified paid.");
  const payments = foundPayments.filter((payment): payment is PaymentRow => Boolean(payment));
  const uniquePayments = Array.from(new Map(payments.map((payment) => [payment.id, payment])).values());
  const payment = uniquePayments[0];

  if (!payment) {
    throw new Error("No paid payment found for invoice.");
  }

  if (!uniquePayments.every((paidPayment) => belongsToSameCustomer(paidPayment, payment))) {
    throw new Error("Invoice transactions do not belong to the same customer.");
  }

  const [pricing, user] = await Promise.all([getPricingConfig(), findUser(payment)]);
  if (options?.download && uniquePayments.length === 1) {
    return downloadInvoiceForPayment(payment, pricing, user);
  }
  return invoiceForPayments(uniquePayments, pricing, user);
}

function requireIssueEvidence(payment: PaymentRow) {
  if (payment.gateway === "superprofile" && !payment.invoice_issued_at) {
    throw new Error("Invoice awaits verified payment evidence");
  }
}

function invoiceForPayments(uniquePayments: PaymentRow[], pricing: PricingConfig, user: UserRow | null): OrderInvoice {
  const payment = uniquePayments[0];
  requireIssueEvidence(payment);
  // Legacy providers sometimes saved only the confirmation time. Never use the download clock.
  const paidAt = payment.gateway === "superprofile" ? payment.paid_at || ""
    : firstDefined(payment.paid_at, payment.payment_verified_at, payment.fulfilled_at);
  const invoiceTime = new Date(firstDefined(paidAt, payment.invoice_issued_at));
  if (!Number.isFinite(invoiceTime.getTime())) throw new Error("No recorded payment or issue date for invoice.");
  const taxLabel = (payment.currency || "INR") === "INR" ? "IGST" : "GST";
  const paymentTxnId = firstDefined(payment.payu_txn_id, payment.id);
  const paymentId = firstDefined(payment.gateway_transaction_id, payment.payu_payment_id);
  const items = uniquePayments.flatMap((paidPayment) => buildPaymentItems(paidPayment, pricing));
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));
  const total = roundMoney(uniquePayments.reduce((sum, paidPayment) => sum + getPaymentTotalInr(paidPayment), 0));
  const taxLines: OrderInvoice["taxLines"] = [];
  const displayLines: OrderInvoice["items"] = [];
  for (const paidPayment of uniquePayments) {
    displayLines.push(...buildPaymentItems(paidPayment, pricing));
    const tax = roundMoney(getPaymentTotalInr(paidPayment) - getPaymentInvoiceLineInr(paidPayment));
    if (tax > 0) {
      const rate = Number(paidPayment.gst_rate || 18);
      taxLines.push({ label: taxLabel, ratePercent: rate, amount: tax });
      displayLines.push({ name: `${taxLabel} (${rate}%)`, kind: "tax", quantity: 1, amount: tax,
        txnId: firstDefined(paidPayment.payu_txn_id, paidPayment.id),
        paymentId: firstDefined(paidPayment.gateway_transaction_id, paidPayment.payu_payment_id) });
    }
  }
  if (Math.round(displayLines.reduce((sum, item) => sum + item.amount, 0) * 100) !== Math.round(total * 100)) {
    throw new Error("Invoice lines do not match verified payments.");
  }

  return {
    invoiceNumber: buildInvoiceNumber(invoiceTime, paymentTxnId, paymentId),
    invoiceDate: invoiceTime.toISOString(),
    customer: {
      userId: user?.id || payment.user_id || "-",
      email: user?.email || payment.customer_email || "-",
      whatsappNumber: payment.customer_phone || null,
    },
    payment: {
      status: payment.payment_status || "paid",
      type: normalizeType(payment.type),
      gateway: payment.gateway === "superprofile" ? "Cosmofeed (SuperProfile)" : payment.gateway === "shiprocket" ? "Fastrr (Airpay)" : payment.gateway === "airpay" ? "Airpay" : payment.gateway === "pinelabs" ? "Pine Labs" : payment.gateway === "paytm" ? "Paytm" : "PayU",
      txnId: paymentTxnId,
      paymentId,
      paidAt,
    },
    items,
    displayLines,
    subtotal,
    taxLines,
    total,
    currency: payment.currency || "INR",
    deliveryStatus: "Completed digitally in-app",
  };
}

export async function buildOrderInvoice(txnId: string): Promise<OrderInvoice> {
  return buildCombinedOrderInvoice([txnId], { download: true });
}

// Apply presentation corrections to historical receipts without rewriting the stored snapshot.
function invoiceForDisplay(invoice: OrderInvoice): OrderInvoice {
  if (invoice.currency !== "INR") return invoice;
  return {
    ...invoice,
    invoiceDate: invoice.payment.paidAt || invoice.invoiceDate,
    taxLines: invoice.taxLines.map(line => ({ ...line, label: line.label.replace(/^GST\b/i, "IGST") })),
    displayLines: invoice.displayLines?.map(line => line.kind === "tax"
      ? { ...line, name: line.name.replace(/^GST\b/i, "IGST") } : line),
  };
}

function matchesSavedLines(invoice: OrderInvoice): boolean {
  const minor = (amount: number) => Math.round(amount * 100);
  const orderLines = invoice.displayLines || invoice.items;
  const subtotal = invoice.items.reduce((sum, line) => sum + minor(line.amount), 0);
  const tax = invoice.taxLines.reduce((sum, line) => sum + minor(line.amount), 0);
  return invoice.items.length > 0 && subtotal === minor(invoice.subtotal) && subtotal + tax === minor(invoice.total)
    && (!invoice.displayLines || orderLines.reduce((sum, line) => sum + minor(line.amount), 0) === minor(invoice.total))
    && [...invoice.items, ...orderLines].every(line =>
      (!line.txnId || line.txnId === invoice.payment.txnId) &&
      (!line.paymentId || line.paymentId === invoice.payment.paymentId));
}

export async function downloadInvoiceForPayment(payment: PaymentRow, pricing: PricingConfig, user: UserRow | null): Promise<OrderInvoice> {
  if (!PAID_STATUSES.has(String(payment.payment_status).toLowerCase())) throw new Error("Payment is not paid.");
  requireIssueEvidence(payment);
  if ((payment.currency || "INR") === "INR" && payment.user_id) {
    const { data, error } = await getSupabaseAdmin().from("purchase_access_emails")
      .select("order_ids,user_id,amount_minor,invoice_snapshot")
      .eq("source", "IN").eq("order_id", payment.id).maybeSingle();
    if (error) throw new Error("Unable to verify saved invoice.");
    const saved = data?.invoice_snapshot as OrderInvoice | undefined;
    // A combined email may include other orders. A single-order download must never include them.
    if (saved && (!data?.order_ids?.length || data.order_ids.length === 1)) {
      if (data?.user_id !== payment.user_id || (data.order_ids?.length && data.order_ids[0] !== payment.id) ||
          saved.customer.userId !== payment.user_id || saved.currency !== "INR" ||
          ![payment.id, payment.payu_txn_id].includes(saved.payment.txnId) ||
          saved.payment.paymentId !== firstDefined(payment.gateway_transaction_id, payment.payu_payment_id) ||
          Number(data.amount_minor) !== Number(payment.amount) || Math.round(saved.total * 100) !== Number(payment.amount) ||
          !matchesSavedLines(saved) || !/^AR-INV-[a-zA-Z0-9-]+$/.test(saved.invoiceNumber)) {
        throw new Error("Saved invoice does not match this payment.");
      }
      return invoiceForDisplay({
        ...saved,
        customer: { ...saved.customer, whatsappNumber: saved.customer.whatsappNumber ?? payment.customer_phone },
        payment: { ...saved.payment, paidAt: payment.paid_at || saved.payment.paidAt },
      });
    }
  }
  return invoiceForPayments([payment], pricing, user);
}

export function generateOrderInvoicePdf(source: OrderInvoice, options?: { stableMetadata?: boolean }): Buffer {
  const invoice = invoiceForDisplay(source);
  const doc = new jsPDF();
  if (options?.stableMetadata) {
    // A prepared receipt must retry the same attachment, not a new random PDF ID
    // and creation timestamp. The saved invoice snapshot is the sole input.
    doc.setCreationDate(new Date(invoice.invoiceDate));
    doc.setFileId(createHash("sha256").update(JSON.stringify([invoice.invoiceNumber, invoice.invoiceDate, invoice.payment.txnId])).digest("hex").slice(0, 32));
  }
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const rightX = pageWidth - margin;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const line = (lineY: number) => {
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.2);
    doc.line(margin, lineY, rightX, lineY);
  };

  const text = (value: string, x: number, lineY: number, options?: { maxWidth?: number; align?: "left" | "right" }) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    if (options?.maxWidth) {
      const lines = doc.splitTextToSize(value, options.maxWidth);
      doc.text(lines, x, lineY, { align: options.align || "left" });
      return lines.length * 5;
    }
    doc.text(value, x, lineY, { align: options?.align || "left" });
    return 5;
  };

  const india = invoice.currency === "INR";
  const paidAt = invoice.payment.paidAt ? formatDate(invoice.payment.paidAt, india) : "Not supplied by payment provider";
  const invoiceDate = formatDate(invoice.invoiceDate, india);
  const totalLabel = `${invoice.currency} ${invoice.total.toFixed(2)}`;
  const hasTaxLines = invoice.taxLines.length > 0;

  doc.setFillColor(26, 32, 50);
  doc.rect(0, 0, pageWidth, 34, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  if (india) {
    invoiceLogo ??= readFileSync(join(process.cwd(), "assets/invoice/astrorekha.png"));
    doc.addImage(invoiceLogo, "PNG", margin, 6, 22, 22, "astrorekha", "FAST");
    doc.text(`${INDIA_SUPPLIER.brand} Invoice`, margin + 26, 19.5);
  } else {
    doc.text("AstroRekha Invoice", margin, 16);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  if (india) {
    doc.text(`GSTIN: ${INDIA_SUPPLIER.gstin}`, rightX, 10, { align: "right" });
    doc.text(`Invoice No: ${invoice.invoiceNumber}`, rightX, 18, { align: "right" });
    doc.text(`Invoice Date: ${invoiceDate}`, rightX, 26, { align: "right" });
  } else {
    doc.text(`Invoice No: ${invoice.invoiceNumber}`, rightX - 62, 14);
    doc.text(`Invoice Date: ${invoiceDate}`, rightX - 62, 24);
  }

  if (india) {
    const columnGap = 14;
    const columnWidth = (contentWidth - columnGap) / 2;
    const sellerX = margin + columnWidth + columnGap;
    const detailsY = 49;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(105, 92, 125);
    doc.text("BILLED TO", margin, detailsY);
    doc.text("ISSUED BY", sellerX, detailsY);

    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    const buyerEmail = doc.splitTextToSize(invoice.customer.email, columnWidth);
    doc.text(buyerEmail, margin, detailsY + 12);
    doc.text(INDIA_SUPPLIER.brand, sellerX, detailsY + 12);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(95, 95, 105);
    let buyerY = detailsY + 22 + (buyerEmail.length - 1) * 5;
    const phone = normalizeIndianWhatsappNumber(invoice.customer.whatsappNumber);
    if (phone) {
      doc.text(`+91 ${phone.slice(3)}`, margin, buyerY);
      buyerY += 6;
    }
    const userIdLines = doc.splitTextToSize(`User ID: ${invoice.customer.userId}`, columnWidth);
    doc.text(userIdLines, margin, buyerY);
    doc.text(INDIA_SUPPLIER.email, sellerX, detailsY + 22);
    y = Math.max(detailsY + 43, buyerY + userIdLines.length * 4 + 6);
  } else {
    y = 54;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(20, 20, 20);
    doc.text("Billed To", margin, y);
    y += 8;
    y += text(`Email: ${invoice.customer.email}`, margin, y, { maxWidth: contentWidth }) + 1;
    y += text(`User ID: ${invoice.customer.userId}`, margin, y, { maxWidth: contentWidth }) + 5;
  }

  line(y);
  y += 10;
  if (!india) y += text(`Payment Gateway: ${invoice.payment.gateway}`, margin, y) + 1;
  y += text(`Payment Status: ${invoice.payment.status}`, margin, y) + 1;
  y += text(`Paid At: ${paidAt}`, margin, y) + 5;

  line(y);
  y += 9;
  doc.setFillColor(242, 245, 248);
  doc.rect(margin, y - 5, contentWidth, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.text("#", margin + 2, y);
  doc.text("Item", margin + 9, y);
  doc.text("Txn ID", margin + 66, y);
  doc.text("Payment ID", margin + 109, y);
  doc.text("Qty", rightX - 40, y);
  doc.text(`Amount (${invoice.currency})`, rightX - 4, y, { align: "right" });
  y += 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  let productNumber = 0;
  // India lists purchased items here and shows the captured tax once below the subtotal.
  const rows = india ? invoice.items : invoice.displayLines || invoice.items;
  rows.forEach((item) => {
    const isTax = item.kind === "tax";
    const itemIndent = isTax ? 8 : 0;
    const itemLines = doc.splitTextToSize(item.name, 52 - itemIndent);
    const txnLines = doc.splitTextToSize(item.txnId || "-", 40);
    const paymentLines = doc.splitTextToSize(item.paymentId || "-", india ? 28 : 37);
    const rowHeight = Math.max(itemLines.length, txnLines.length, paymentLines.length, 1) * 4 + 4;

    if (!isTax) {
      doc.text(String(++productNumber), margin + 2, y);
      doc.text(txnLines, margin + 66, y);
      doc.text(paymentLines, margin + 109, y);
      doc.text(String(item.quantity), rightX - 39, y);
    }
    doc.text(itemLines, margin + 9 + itemIndent, y);
    doc.text(`${invoice.currency} ${item.amount.toFixed(2)}`, rightX - 4, y, { align: "right" });
    y += rowHeight;
  });

  line(y);
  y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  if (hasTaxLines && (india || !invoice.displayLines)) {
    doc.text(`Subtotal: ${invoice.currency} ${invoice.subtotal.toFixed(2)}`, rightX, y, { align: "right" });
    y += 6;
    invoice.taxLines.forEach((taxLine) => {
      doc.text(
        `${taxLine.label} (${taxLine.ratePercent}%): ${invoice.currency} ${taxLine.amount.toFixed(2)}`,
        rightX,
        y,
        { align: "right" }
      );
      y += 6;
    });
  }
  doc.setFontSize(12);
  doc.text(`Total: ${totalLabel}`, rightX, y, { align: "right" });
  y += 14;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  y += text(
    india ? "View your purchased access and report status in your AstroRekha account."
      : "Your purchase has been delivered digitally to your AstroRekha account ",
    margin,
    y,
    { maxWidth: contentWidth }
  );

  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text("AstroRekha digital order invoice", margin, 286);

  return Buffer.from(doc.output("arraybuffer"));
}

export async function sendOrderInvoiceEmail(txnId: string): Promise<OrderInvoice> {
  return sendCombinedOrderInvoiceEmail([txnId]);
}

export async function sendCombinedOrderInvoiceEmail(txnIds: string[]): Promise<OrderInvoice> {
  const invoice = await buildCombinedOrderInvoice(txnIds);
  const recipientEmail = invoice.customer.email;
  if (!recipientEmail || recipientEmail === "-") {
    throw new Error("Cannot send invoice email without customer email.");
  }

  const pdf = generateOrderInvoicePdf(invoice);
  const subject = `Order Confirmation`;
  const itemList = (invoice.displayLines || invoice.items)
    .map((item) => {
      return `<li${item.kind === "tax" ? ' style="list-style:none;padding-left:20px"' : ""}>${item.name} - INR ${item.amount.toFixed(2)}</li>`;
    })
    .join("");
  const taxSummary = !invoice.displayLines && invoice.taxLines.length
    ? `
<p><strong>Tax Summary:</strong><br/>
Subtotal: INR ${invoice.subtotal.toFixed(2)}<br/>
${invoice.taxLines
  .map((taxLine) => `${taxLine.label} (${taxLine.ratePercent}%): INR ${taxLine.amount.toFixed(2)}`)
  .join("<br/>")}<br/>
Total Paid: INR ${invoice.total.toFixed(2)}</p>`
    : `<p><strong>Total Paid:</strong> INR ${invoice.total.toFixed(2)}</p>`;
  const html = `
    <p>Namaste 🙏🏻</p>

<p>Thank you for your purchase! Your purchase is confirmed and is now available in your AstroRekha account.</p>

  <p><strong>Order Summary:</strong></p>
  <ul>${itemList}</ul>
  ${taxSummary}

<p>
  Log in to AstroRekha to access your reports and begin your journey:<br/>
  <a href="https://astrorekha.com/login">astrorekha.com/login</a>
</p>

<p>
  For any questions, reach us at <a href="mailto:team.astrorekha@gmail.com">team.astrorekha@gmail.com</a>.<br/><br/>
</p>

<p>
  With gratitude,<br/>
  <strong>Team AstroRekha</strong>
</p>
<p style="font-size:12px;line-height:1.6;color:#666;margin-top:16px">This is a digital product. Access your purchased reports by signing in to your AstroRekha account at astrorekha.com/login. No physical product will be shipped or delivered.</p>
  `;

  await sendEmailWithAttachments(
    { email: recipientEmail },
    subject,
    html,
    [
      {
        name: `${invoice.invoiceNumber}.pdf`,
        content: pdf.toString("base64"),
      },
    ]
  );

  return invoice;
}
