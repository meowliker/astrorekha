import { attachmentsForPlan } from "./report-delivery-template";
import type { MapPlanId } from "./catalog";
/** Side-effect-free email and invoice renderer. Used by the paid-order delivery worker. */
import { jsPDF } from "jspdf";
import { installUnicodeText, fittedPdfFontSize } from "./pdf-unicode";

export interface AstroMapConfirmationInvoice {
  planId?: MapPlanId | null;
  number: string;
  orderId: string;
  customerName: string;
  customerEmail: string;
  paidAt: string;
  detailsConfirmedAt: string | null;
  currency: "USD";
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  promotionCode: string | null;
  paymentStatus: "paid";
  orderUrl: string;
}
export interface ConfirmationRenderOptions {
  preview?: boolean;
}
const SUPPORT = "team@astrorekha.com";
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    value / 100,
  );
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
const dateTime = (value: string) =>
  new Date(value).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

/** Format a database-allocated sequence. Never generate numbers from time/randomness or in the browser. */
export function formatAstroMapInvoiceNumber(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new Error("Invoice sequence must be a positive safe integer.");
  return `ARM-INV-${String(sequence).padStart(5, "0")}`;
}
function validateInvoice(
  i: AstroMapConfirmationInvoice,
  options: ConfirmationRenderOptions,
) {
  if (i.paymentStatus !== "paid" || i.currency !== "USD")
    throw new Error("A paid USD order is required.");
  if ((!/^ARM-INV-\d{5,}$/.test(i.number) && !/^ARAM-\d{2}-\d{7,}$/.test(i.number)) || /^ARM-INV-0+$/.test(i.number))
    throw new Error("Invalid invoice number.");
  if (!/^us_am_[a-f0-9]{20}$/.test(i.orderId))
    throw new Error("Invalid Astro Map order reference.");
  if (
    !i.customerName?.trim() ||
    i.customerName.length > 120 ||
    /[\r\n]/.test(i.customerName)
  )
    throw new Error("Invalid customer name.");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.customerEmail) ||
    i.customerEmail.length > 254
  )
    throw new Error("Invalid customer email.");
  if (
    ![i.subtotalCents, i.discountCents, i.taxCents, i.totalCents].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    throw new Error("Invoice amounts must be nonnegative integer cents.");
  if (
    i.discountCents > i.subtotalCents ||
    i.subtotalCents - i.discountCents + i.taxCents !== i.totalCents ||
    i.totalCents <= 0
  )
    throw new Error("Invoice amounts do not reconcile.");
  if (
    !Number.isFinite(Date.parse(i.paidAt)) ||
    (i.detailsConfirmedAt !== null &&
      (!Number.isFinite(Date.parse(i.detailsConfirmedAt)) ||
        Date.parse(i.detailsConfirmedAt) < Date.parse(i.paidAt)))
  )
    throw new Error("Invalid payment or confirmation date.");
  if (i.promotionCode && !/^[A-Z0-9_-]{1,30}$/.test(i.promotionCode))
    throw new Error("Invalid promotion code.");
  if (!(options.preview && i.orderUrl === "order-preview.html")) {
    const url = new URL(i.orderUrl);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "astrorekha.com" ||
      url.username ||
      url.password ||
      url.port ||
      !url.pathname.startsWith("/us/astro-map/")
    )
      throw new Error("Order link must use the secure Astro Map route.");
  }
}
function delivery(i: AstroMapConfirmationInvoice) {
  return i.detailsConfirmedAt
    ? new Date(
        Date.parse(i.detailsConfirmedAt) + 24 * 60 * 60 * 1000,
      ).toISOString()
    : null;
}

export function astroMapConfirmationEmail(
  i: AstroMapConfirmationInvoice,
  options: ConfirmationRenderOptions = {},
) {
  validateInvoice(i, options);
  const h = escapeHtml,
    due = delivery(i),
    first = i.customerName.trim().split(/\s+/)[0];
  const subject = "Your Astro-map order is confirmed";
  const preheader = `Thank you, ${first}. ${money(i.totalCents)} paid. Your invoice ${i.number} is attached.`;
  const reports = attachmentsForPlan(i.planId).map((report) => report.title);
  const single = reports.length === 1;
  const preparing = due
    ? (single ? "your map is being prepared" : "your reports are being prepared")
    : "we’re ready to begin once your details are confirmed";
  const arrivalTitle = due
    ? (single ? "Your map arrives within 24 hours" : "Your reports arrive within 24 hours")
    : "One more step: confirm your details";
  const arrivalBody = due
    ? `Your details are confirmed. We’ll email your ${single ? "personalized map" : reports.length === 2 ? "map and Love Report" : "four personalized reports"} within 24 hours.`
    : "Please confirm your full name and birth details. We’ll email your order within 24 hours after you confirm them.";
  const reportRows = reports.map(
    (report, index) =>
      `<tr><td style="padding:10px 0;border-bottom:1px solid #e9e4ef;color:#40374b;font-size:14px;line-height:22px">${h(report)}</td><td align="right" style="padding:10px 0 10px 12px;border-bottom:1px solid #e9e4ef;color:${index ? "#7050ab" : "#251c31"};font-size:14px;white-space:nowrap">${index ? money(0) : money(i.subtotalCents)}</td></tr>`,
  ).join("");
  const priceRow = (label: string, value: string, color = "#62586e") =>
    `<tr><td style="padding-top:12px;color:${color};font-size:13px;line-height:20px">${h(label)}</td><td align="right" style="padding-top:12px;color:${color};font-size:14px;white-space:nowrap">${h(value)}</td></tr>`;
  const html = `<!doctype html>
<html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${h(subject)}</title><style>@media only screen and (max-width:480px){.pad{padding-left:24px!important;padding-right:24px!important}.headline{font-size:32px!important;line-height:39px!important}.outer{padding:16px 8px!important}.receipt-pad{padding:22px 18px!important}.meta-col{display:block!important;width:100%!important;text-align:left!important;padding-bottom:10px!important}}</style></head>
<body style="margin:0;padding:0;background:#08060d;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${h(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#08060d"><tr><td class="outer" align="center" style="padding:36px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#15101e" style="width:100%;max-width:600px;border:1px solid #30243d;border-radius:18px;overflow:hidden">
<tr><td height="4" bgcolor="#8b5cf6" style="height:4px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="pad" style="padding:34px 40px 0"><p style="margin:0;color:#fb718f;font-size:27px;font-weight:700;letter-spacing:-1px">astrorekha</p></td></tr>
<tr><td class="pad" style="padding:32px 40px 25px"><p style="margin:0 0 15px;font-size:11px;font-weight:700;letter-spacing:2px;color:#bda1f4">ORDER CONFIRMED</p><h1 class="headline" style="margin:0;color:#f5f1ff;font-size:39px;line-height:46px;letter-spacing:-1px;font-weight:700">Your cosmic journey<br>starts here.</h1><p style="margin:22px 0 0;font-size:15px;line-height:25px;color:#c9c1d5">Hi ${h(first)},<br>Thank you for choosing AstroRekha. Your <strong style="color:#f5f1ff">${money(i.totalCents)} payment is confirmed</strong>, and ${preparing}.</p></td></tr>
<tr><td class="pad" style="padding:0 40px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#261b38" style="border-left:3px solid #a78bfa;border-radius:0 10px 10px 0"><tr><td style="padding:19px 20px"><p style="margin:0 0 8px;color:#f1eaff;font-size:16px;font-weight:700;line-height:23px">${arrivalTitle}</p><p style="margin:0;color:#cbbddd;font-size:13px;line-height:22px">${arrivalBody}</p></td></tr></table></td></tr>
<tr><td class="pad" style="padding:0 40px 29px"><p style="margin:0 0 16px;color:#a99ab9;font-size:11px;letter-spacing:1.5px;font-weight:700">ORDER DETAILS</p><p style="margin:0;color:#e7dfee;font-size:13px;line-height:23px"><strong>${h(i.customerName)}</strong><br><a href="mailto:${h(i.customerEmail)}" style="color:#bfb1ce;text-decoration:none;overflow-wrap:anywhere">${h(i.customerEmail)}</a></p><p style="margin:13px 0 0;color:#aa9cb9;font-size:11px;line-height:20px;overflow-wrap:anywhere;word-break:break-word">Order ID: ${h(i.orderId)}<br>Placed ${h(dateTime(i.paidAt))}</p></td></tr>
<tr><td class="pad" style="padding:0 40px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#faf8fd" style="border-radius:12px"><tr><td class="receipt-pad" style="padding:27px 26px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="color:#281e35;font-size:20px;font-weight:700">Your order summary</td><td align="right"><span style="color:#6c479e;font-size:11px;font-weight:700;letter-spacing:1px">PAID</span></td></tr></table>
<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px" aria-label="Purchased reports and payment breakdown"><tbody>${reportRows}${i.discountCents ? priceRow(i.promotionCode ? `Discount · ${i.promotionCode}` : "Discount", `−${money(i.discountCents)}`, "#7950ae") : ""}${i.taxCents ? priceRow("Tax", money(i.taxCents)) : ""}<tr><td style="padding-top:21px;color:#281e35;font-size:15px;font-weight:700">Total paid</td><td align="right" style="padding-top:21px;font-size:29px;font-weight:700;color:#281e35;white-space:nowrap">${money(i.totalCents)}</td></tr></tbody></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;border-top:1px dashed #d8cde3"><tr><td style="padding-top:17px"><p style="margin:0 0 5px;color:#5c397e;font-size:13px;font-weight:700">PDF invoice attached</p><p style="margin:0;color:#807087;font-size:12px;line-height:19px">${h(i.number)}.pdf &nbsp; · &nbsp; Keep it for your records.</p></td></tr></table>
</td></tr></table></td></tr>
${!due ? `<tr><td class="pad" style="padding:0 40px 28px"><a href="${h(i.orderUrl)}" style="display:block;padding:17px 24px;background:#8754d6;color:#ffffff;font-size:14px;font-weight:700;text-align:center;text-decoration:none;border-radius:9px">Confirm your details &#8594;</a></td></tr>` : ""}
<tr><td class="pad" style="padding:25px 40px 30px;border-top:1px solid #30243d"><p style="margin:0 0 13px;color:#ddd2e8;font-size:14px;line-height:23px">With warmth,<br><strong>The AstroRekha team</strong></p><p style="margin:0;color:#9f90ad;font-size:12px;line-height:21px">Questions about your order? <a href="mailto:${SUPPORT}" style="color:#c2a0ff;text-decoration:underline">${SUPPORT}</a><br>Please include your order ID so we can help.</p></td></tr>
</table><p style="margin:21px 0 0;color:#81738f;font-size:11px;line-height:19px;text-align:center">AstroRekha &nbsp; · &nbsp; Made for your journey.<br>You’re receiving this email because you placed an order.</p>
</td></tr></table></body></html>`;
  const text = `Hi ${i.customerName},\n\nYour AstroRekha order is confirmed. Your ${money(i.totalCents)} payment is confirmed, and ${preparing}.\n\n${arrivalBody}\n\nORDER DETAILS\nName: ${i.customerName}\nEmail: ${i.customerEmail}\nOrder ID: ${i.orderId}\nPlaced: ${dateTime(i.paidAt)}\n\nYOUR ORDER SUMMARY\n${reports.map((r, n) => `${r}: ${n ? money(0) : money(i.subtotalCents)}`).join("\n")}\n${i.discountCents ? `Discount${i.promotionCode ? ` (${i.promotionCode})` : ""}: -${money(i.discountCents)}\n` : ""}${i.taxCents ? `Tax: ${money(i.taxCents)}\n` : ""}Total paid: ${money(i.totalCents)}\n\nInvoice: ${i.number}\nYour PDF invoice is attached.${!due ? `\n\nConfirm your details: ${i.orderUrl}` : ""}\n\nWith warmth,\nThe AstroRekha team\n${SUPPORT}`;
  return { subject, preheader, html, text };
}

export function generateAstroMapConfirmationInvoice(
  i: AstroMapConfirmationInvoice,
  options: ConfirmationRenderOptions = {},
) {
  validateInvoice(i, options);
  const doc = installUnicodeText(new jsPDF({ compress: true }));
  doc.setCreationDate(new Date(i.paidAt));
  doc.setProperties({
    title: `AstroRekha Invoice ${i.number}`,
    author: "AstroRekha",
    subject: "Astro Map order invoice",
  });
  const ink = "#281E35",
    muted = "#81718C",
    violet = "#8050BF";
  function t(
    s: string,
    x: number,
    y: number,
    size = 10,
    bold = false,
    color = ink,
    width = 174,
  ) {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(s, width);
    doc.text(lines, x, y, { lineHeightFactor: 1.4 });
    return y + lines.length * size * 0.3528 * 1.4;
  }
  function rule(y: number) {
    doc.setDrawColor("#E5DDEA");
    doc.setLineWidth(0.25);
    doc.line(18, y, 192, y);
  }
  function right(s: string, y: number, size = 10, bold = false, color = ink) {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    doc.text(s, 192, y, { align: "right" });
  }
  doc.setFillColor("#15101E");
  doc.rect(0, 0, 210, 51, "F");
  doc.setFillColor("#8B5CF6");
  doc.rect(0, 0, 210, 2, "F");
  t("astrorekha", 18, 21, 22, true, "#FB718F");
  t("ORDER INVOICE", 18, 39, 16, true, "#C5A6F5");
  right("ORDER ID", 17, 8, true, "#C5A6F5");
  right(i.orderId, 25, 8.5, false, "#E5D9F3");
  t(i.number, 18, 68, 23, true);
  right(`Issued ${date(i.paidAt)}`, 68, 9, false, muted);
  rule(78);
  t("BILLED TO", 18, 91, 8, true, muted);
  let end = t(i.customerName, 18, 102, fittedPdfFontSize(doc,i.customerName,95,10,12), true, ink, 95);
  end = t(i.customerEmail, 18, end + 3, fittedPdfFontSize(doc,i.customerEmail,95,8,9), false, muted, 95);
  t("ISSUED BY", 132, 91, 8, true, muted);
  t("AstroRekha", 132, 102, 12, true);
  t(SUPPORT, 132, 112, 9, false, muted, 60);
  const start = Math.max(129, end + 8);
  doc.setFillColor("#F4EFF9");
  doc.roundedRect(18, start - 8, 174, 13, 2, 2, "F");
  t("DESCRIPTION", 23, start, 8, true, violet);
  right("AMOUNT (USD)", start, 8, true, violet);
  let y = start + 17;
  attachmentsForPlan(i.planId).forEach(({title: report}, index) => {
    t(report, index ? 29 : 23, y, 10, index === 0);
    right(
      index ? money(0) : money(i.subtotalCents),
      y,
      10,
      index === 0,
      index ? violet : ink,
    );
    y += 11;
  });
  rule(y - 3);
  if (i.discountCents) {
    t(
      i.promotionCode ? `Discount / ${i.promotionCode}` : "Discount",
      110,
      y + 9,
      9,
      false,
      muted,
      55,
    );
    right(`-${money(i.discountCents)}`, y + 9, 10, false, violet);
    y += 14;
  }
  if (i.taxCents) {
    t("Tax", 110, y + 9, 9, false, muted, 55);
    right(money(i.taxCents), y + 9);
    y += 12;
  }
  doc.setFillColor("#F4EFF9");
  doc.roundedRect(18, y + 3, 174, 21, 3, 3, "F");
  t("TOTAL PAID", 24, y + 16, 10, true, violet);
  doc.setFontSize(20);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(ink);
  doc.text(money(i.totalCents), 186, y + 17, { align: "right" });
  y += 35;
  t("One-time payment. No subscription or renewal.", 18, y, 9, false, muted);
  if (y + 10 > 264)
    throw new Error("Invoice content exceeds the single-page layout.");
  rule(269);
  t("Questions? team@astrorekha.com", 18, 287, 8, false, muted);
  right("Thank you for choosing AstroRekha.", 287, 8, false, muted);
  return {
    buffer: Buffer.from(doc.output("arraybuffer")),
    filename: `${i.number}.pdf`,
  };
}

/** Ready for a future delivery adapter: no network request occurs here. */
export function buildAstroMapConfirmation(
  i: AstroMapConfirmationInvoice,
  options: ConfirmationRenderOptions = {},
) {
  return {
    ...astroMapConfirmationEmail(i, options),
    attachment: generateAstroMapConfirmationInvoice(i, options),
  };
}
