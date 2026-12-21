"use client";

import Image from "next/image";
import { INDIA_SUPPLIER } from "@/lib/india-invoice-brand";
import { loadAdminInvoice } from "@/lib/admin-invoice-client";
import type { ReportEvidence } from "@/lib/invoice-report-evidence";
import type { CreditEvidence } from "@/lib/invoice-credit-evidence";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, FileJson, Loader2, Printer } from "lucide-react";

type InvoicePayload = {
  creditEvidence?: CreditEvidence | null;
  reportEvidence?: ReportEvidence[];
  fulfillmentRecordedAt?: string | null;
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
  items: Array<{
    name: string;
    quantity: number;
    amount: number;
    }>;
    subtotal: number;
    taxLines?: Array<{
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

function formatCurrency(value: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
}


function AdminInvoiceViewContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const userId = searchParams.get("userId") || "";
  const txnId = searchParams.get("txnId") || "";
  const entrySource = searchParams.get("from") || "";
  const isFromOrders = entrySource === "orders";
  const backRoute = isFromOrders ? "/admin/orders" : "/admin/invoices";
  const pageTitle = "Digital Delivery Invoice";
  const pageSubtitle = isFromOrders
    ? "Order proof and customer invoice"
    : "";
  const [invoice, setInvoice] = useState<InvoicePayload | null>(null);
  const india = invoice?.currency === "INR";
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("admin_session_token");
    const expiry = localStorage.getItem("admin_session_expiry");

    if (!token || !expiry || new Date(expiry) < new Date()) {
      localStorage.removeItem("admin_session_token");
      localStorage.removeItem("admin_session_expiry");
      router.push("/admin/login");
      return;
    }

    setLoading(true);
    setError("");

    setInvoice(null);
    loadAdminInvoice<InvoicePayload>(token, userId, txnId)
      .then(result => { if (active) setInvoice(result); })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : "Failed to generate invoice"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router, txnId, userId]);

  const downloadPdf = async () => {
    if (!invoice || downloading) return;
    setError("");
    setDownloading(true);
    try {
      const token = localStorage.getItem("admin_session_token") || "";
      const params = new URLSearchParams({ format: "pdf", txnId: txnId || invoice.orderMetadata.primaryTxnId });
      if (userId) params.set("userId", userId);
      const response = await fetch(`/api/admin/invoice?${params}`, {
        cache: "no-store", headers: { "x-admin-session": token },
      });
      if (!response.ok || response.headers.get("content-type") !== "application/pdf") {
        throw new Error("Invoice download failed. Please reload the order and try again.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = response.headers.get("content-disposition")?.match(/filename="([^"]+\.pdf)"/)?.[1] || `${invoice.invoiceNumber}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF download failed");
    } finally {
      setDownloading(false);
    }
  };

  const downloadJson = () => {
    if (!invoice) return;
    const blob = new Blob([JSON.stringify(invoice, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${invoice.invoiceNumber}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#0A0E1A] text-white">
      <div className="print:hidden border-b border-white/10 bg-[#111827]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push(backRoute)}
              className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-white/15 hover:text-white"
              aria-label={isFromOrders ? "Back to orders" : "Back to invoice generator"}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-xl font-semibold">{pageTitle}</h1>
              {pageSubtitle && <p className="text-xs text-white/45">{pageSubtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={downloadPdf}
              disabled={!invoice || loading || downloading}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Invoice
            </button>
            <button
              onClick={downloadJson}
              disabled={!invoice}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <FileJson className="h-4 w-4" />
              JSON
            </button>
            <button
              onClick={() => window.print()}
              disabled={!invoice}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Print
            </button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-5xl px-4 py-6 print:max-w-none print:bg-white print:p-0">
        {loading ? (
          <div className="rounded-2xl border border-white/10 bg-[#141C2E] px-4 py-16 text-center text-white/50 print:hidden">
            <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-primary" />
            Loading invoice...
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-4 text-sm text-red-200 print:hidden">
            {error}
          </div>
        ) : invoice ? (
          <section data-india-invoice={india || undefined} className="rounded-2xl border border-[#334155] bg-[#1B2233] p-6 text-[#F8FAFC] shadow-2xl print:rounded-none print:border-[#334155] print:bg-[#1B2233] print:p-6 print:text-[#F8FAFC] print:shadow-none">
            <div className={india
              ? "-mx-6 -mt-6 mb-6 flex flex-col gap-4 rounded-t-2xl bg-[#1A2032] p-6 sm:flex-row sm:items-center sm:justify-between print:flex-row print:items-center print:justify-between print:rounded-none print:[print-color-adjust:exact]"
              : "mb-12 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"}>
              <h2 className="flex items-center gap-3 text-2xl font-bold">
                {india && <Image src="/logo.webp" alt="" width={72} height={72} unoptimized priority className="size-16 shrink-0 rounded-full sm:size-[72px]" />}
                AstroRekha Invoice
              </h2>
              <div className="break-words text-sm leading-5 text-[#E5E7EB] sm:text-right print:text-right">
                {india && <p>GSTIN: {INDIA_SUPPLIER.gstin}</p>}
                <p>Invoice No: {invoice.invoiceNumber}</p>
                <p>Date: {formatDateTime(invoice.invoiceDate)}</p>
                <p>Currency: {invoice.currency}</p>
              </div>
            </div>

            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <div className="min-h-[205px] rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                <h3 className="mb-3 text-base font-semibold">{india ? "Billed To" : "Customer"}</h3>
                <div className="space-y-1 text-sm text-[#E5E7EB]">
                  <p className="break-all">User ID: {invoice.customer.userId}</p>
                  <p className="break-all">Email: {invoice.customer.email}</p>
                </div>
                {india && (
                  <div className="mt-4">
                    <h3 className="mb-1 text-base font-semibold">Issued By</h3>
                    <p className="text-sm text-[#E5E7EB]">{INDIA_SUPPLIER.brand}</p>
                    <p className="break-all text-sm text-[#E5E7EB]">{INDIA_SUPPLIER.email}</p>
                  </div>
                )}
              </div>

              <div className="min-h-[205px] rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                <h3 className="mb-3 text-base font-semibold">Order Metadata</h3>
                <div className="space-y-1 text-sm text-[#E5E7EB]">
                  <p>Purchase Type: {invoice.orderMetadata.purchaseType}</p>
                  <p>Bundle: {invoice.orderMetadata.bundle}</p>
                  <p>Payment Status: {invoice.orderMetadata.paymentStatus}</p>
                  <p className="break-all">Primary Txn ID: {invoice.orderMetadata.primaryTxnId || "-"}</p>
                  <p className="break-all">Primary Payment ID: {invoice.orderMetadata.primaryPaymentId || "-"}</p>
                  <p>Account Created: {formatDateTime(invoice.orderMetadata.accountCreated)}</p>
                  <p>Last Updated: {formatDateTime(invoice.orderMetadata.lastUpdated)}</p>
                </div>
              </div>
            </div>

            <div className="mb-4 overflow-x-auto rounded-xl border border-[#334155]">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-[#2B3448] text-[#E5E7EB]">
                  <tr>
                    <th className="w-16 px-4 py-3 text-left font-semibold">#</th>
                    <th className="px-4 py-3 text-left font-semibold">Item</th>
                    <th className="px-4 py-3 text-left font-semibold">Txn ID</th>
                    <th className="px-4 py-3 text-left font-semibold">Paid At (IST)</th>
                    <th className="px-4 py-3 text-right font-semibold">Amount ({invoice.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item, index) => (
                    <tr key={`${item.name}-${index}`} className="border-t border-[#334155] text-[#D1D5DB]">
                      <td className="px-4 py-3">{index + 1}</td>
                      <td className="px-4 py-3">{item.name}</td>
                      <td className="break-all px-4 py-3 text-xs">{invoice.payment.txnId || invoice.payment.paymentId || "-"}</td>
                      <td className="px-4 py-3">{formatDateTime(invoice.payment.paidAt)}</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(item.amount, invoice.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="min-h-[140px] rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                <h3 className="mb-3 text-base font-semibold">{invoice.creditEvidence ? "Purchased Service" : "Unlocked Features"}</h3>
                {invoice.creditEvidence ? (
                  <div className="space-y-2 text-sm text-[#D1D5DB]"><p>{invoice.creditEvidence.coins} in-app chat coins</p><p>Service: Chat questions</p><p>Access: Customer’s AstroRekha account</p></div>
                ) : invoice.unlockedFeatures.length ? (
                  <ul className="list-disc space-y-2 pl-5 text-sm text-[#D1D5DB]">
                    {invoice.unlockedFeatures.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[#94A3B8]">No unlocked feature metadata found.</p>
                )}
              </div>

                <div className="min-h-[140px] rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                  <h3 className="mb-3 text-base font-semibold">Total</h3>
                  {(invoice.taxLines || []).length > 0 ? (
                    <div className="mb-3 space-y-1 text-sm text-[#D1D5DB]">
                      <div className="flex justify-between gap-3">
                        <span>Subtotal</span>
                        <span>{formatCurrency(invoice.subtotal, invoice.currency)}</span>
                      </div>
                      {(invoice.taxLines || []).map((taxLine) => (
                        <div key={`${taxLine.label}-${taxLine.ratePercent}`} className="flex justify-between gap-3">
                          <span>
                            {taxLine.label} ({taxLine.ratePercent}%)
                          </span>
                          <span>{formatCurrency(taxLine.amount, invoice.currency)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <p className="text-2xl font-bold">{formatCurrency(invoice.total, invoice.currency)}</p>
                <p className="mt-4 text-xs leading-5 text-[#9CA3AF]">
                  Generated from saved payment and account activity records. All timestamps are shown in IST.
                </p>
              </div>

              {invoice.creditEvidence ? (
                <>
                  <div className="rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                    <h3 className="mb-3 text-base font-semibold">Chat Credit Fulfillment</h3>
                    <div className="space-y-2 text-sm text-[#D1D5DB]">
                      <p>Purchased credits recorded: {invoice.creditEvidence.coins} coins</p>
                      <p>Fulfillment recorded: {formatDateTime(invoice.creditEvidence.fulfillmentRecordedAt)} IST</p>
                      <p className="break-all text-xs text-[#94A3B8]">Source: payments · {invoice.creditEvidence.paymentRecordId}</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                    <h3 className="mb-3 text-base font-semibold">Customer Account Access</h3>
                    <div className="space-y-2 text-sm text-[#D1D5DB]">
                      <p>First chat-page visit after purchase: {formatDateTime(invoice.creditEvidence.firstChatVisit?.at)} IST</p>
                      <p>Chat-page visits after purchase: {invoice.creditEvidence.chatVisitCount}</p>
                      <p className="break-all text-xs text-[#94A3B8]">Source: marketing_events · {invoice.creditEvidence.firstChatVisit?.id || "No event recorded"}</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#334155] bg-[#0F172A] p-4 md:col-span-2">
                    <h3 className="mb-3 text-base font-semibold">Subsequent Chat Activity</h3>
                    <div className="space-y-2 text-sm text-[#D1D5DB]">
                      <p>Retained snapshot: {invoice.creditEvidence.retainedChat.userMessages} user messages · {invoice.creditEvidence.retainedChat.assistantMessages} assistant messages</p>
                      <p>From {formatDateTime(invoice.creditEvidence.retainedChat.firstAt)} to {formatDateTime(invoice.creditEvidence.retainedChat.lastAt)} IST</p>
                      <p className="text-xs text-[#94A3B8]">Source: chat_messages · Account {invoice.customer.userId}</p>
                      <p className="text-xs leading-5 text-[#94A3B8]">Account activity is subsequent to purchase. Individual messages are not allocated to a specific top-up. Page visits record navigation, not message delivery.</p>
                      <p className="text-xs text-[#94A3B8]">Records checked: {formatDateTime(invoice.creditEvidence.checkedAt)} IST</p>
                    </div>
                  </div>
                </>
              ) : null}

              {(invoice.reportEvidence || []).map((report) => (
                <div key={report.key} className="rounded-xl border border-[#334155] bg-[#0F172A] p-4">
                  <h3 className="mb-3 text-base font-semibold">{report.name} · Delivery &amp; Access</h3>
                  <div className="space-y-2 text-sm text-[#D1D5DB]">
                    <p>Purchased access: {report.accessEnabled ? "Enabled" : "Not enabled"}</p>
                    <p>Report status: {report.state}</p>
                    <p>Generation time: {report.generatedAt ? `${formatDateTime(report.generatedAt)} IST` : "Not recorded"}</p>
                    {report.recordCreatedAt ? <p>Report record created: {formatDateTime(report.recordCreatedAt)} IST</p> : null}
                    <p>First report-page visit after purchase: {report.firstPageVisit ? `${formatDateTime(report.firstPageVisit.at)} IST` : "Not recorded"}</p>
                    <p>Report-page visits after purchase: {report.pageVisitCount}</p>
                    {report.generatedBeforePurchase ? <p className="text-xs text-[#94A3B8]">The saved report was generated before this purchase.</p> : null}
                    <p className="break-all text-xs text-[#94A3B8]">Source: {report.source} · {report.recordId || "No saved report row"}</p>
                    {report.firstPageVisit ? <p className="break-all text-xs text-[#94A3B8]">Access event: {report.firstPageVisit.id}</p> : null}
                  </div>
                </div>
              ))}
              {invoice.reportEvidence?.length ? (
                <div className="rounded-xl border border-[#334155] bg-[#0F172A] p-4 md:col-span-2">
                  <h3 className="mb-3 text-base font-semibold">Record Verification</h3>
                  <div className="space-y-2 text-sm text-[#D1D5DB]">
                    <p>Payment fulfillment recorded: {formatDateTime(invoice.fulfillmentRecordedAt)} IST</p>
                    <p>Records checked: {formatDateTime(invoice.reportEvidence[0].checkedAt)} IST</p>
                    <p className="text-xs leading-5 text-[#94A3B8]">Payment fulfillment, report generation and page visits are separate records. Page visits record navigation, not a confirmed download or customer acknowledgement.</p>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}

export default function AdminInvoiceViewPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0A0E1A] px-4 py-16 text-center text-white/50">
          Loading invoice...
        </div>
      }
    >
      <AdminInvoiceViewContent />
    </Suspense>
  );
}
