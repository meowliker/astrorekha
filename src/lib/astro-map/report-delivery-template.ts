import { reportsForPlan, type MapPlanId } from "./catalog";
/** Pure report delivery renderer, shared by local previews and the fulfillment worker. */
export const ASTRO_MAP_REPORT_ATTACHMENTS = [
  {
    kind: "astrocartography",
    title: "Astrocartography Report",
    filename: "Astrocartography-Report.pdf",
    description:
      "Explore your planetary lines and the locations connected to love, career, belonging and personal growth.",
  },
  {
    kind: "natal",
    title: "Natal Chart Report",
    filename: "Natal-Chart-Report.pdf",
    description:
      "Get to know your birth chart, personal strengths and the patterns that shape different areas of your life.",
  },
  {
    kind: "love",
    title: "Love Report",
    filename: "Love-Report.pdf",
    description:
      "Take a deeper look at emotional needs, attraction, communication and meaningful connection.",
  },
  {
    kind: "numerology",
    title: "Numerology Report",
    filename: "Numerology-Report.pdf",
    description:
      "Discover the themes in your name and birth date, with reflections and practical guidance for everyday life.",
  },
] as const;
export type AstroMapReportKind =
  (typeof ASTRO_MAP_REPORT_ATTACHMENTS)[number]["kind"];
export function attachmentsForPlan(id?: string | null) {
  const kinds = reportsForPlan(id);
  return ASTRO_MAP_REPORT_ATTACHMENTS.filter(({ kind }) => kinds.includes(kind));
}
export interface ReportDeliveryRecipient {
  planId?: MapPlanId | null;
  customerName: string;
  customerEmail: string;
  orderId: string;
}
export interface ReportDeliveryAttachment {
  kind: AstroMapReportKind;
  buffer: Buffer;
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

/** Require exactly the files the customer purchased. */
export function buildAstroMapReportDelivery(
  recipient: ReportDeliveryRecipient,
  files: ReportDeliveryAttachment[],
) {
  if (
    !recipient.customerName?.trim() ||
    recipient.customerName.length > 120 ||
    /[\r\n]/.test(recipient.customerName)
  )
    throw new Error("Invalid recipient name.");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.customerEmail) ||
    recipient.customerEmail.length > 254
  )
    throw new Error("Invalid recipient email.");
  if (!/^us_am_[a-f0-9]{20}$/.test(recipient.orderId))
    throw new Error("Invalid Astro Map order reference.");
  const reports = attachmentsForPlan(recipient.planId);
  const single = reports.length === 1;
  if (files.length !== reports.length || new Set(files.map((f) => f.kind)).size !== reports.length)
    throw new Error("Exactly the purchased reports are required.");
  const attachments = reports.map((report) => {
    const file = files.find((f) => f.kind === report.kind);
    if (
      !file ||
      !Buffer.isBuffer(file.buffer) ||
      file.buffer.length < 100 ||
      file.buffer.subarray(0, 5).toString() !== "%PDF-" ||
      !file.buffer.subarray(-1024).includes(Buffer.from("%%EOF"))
    )
      throw new Error(`Missing or invalid PDF: ${report.title}`);
    return {
      kind: report.kind,
      title: report.title,
      filename: report.filename,
      buffer: file.buffer,
    };
  });
  if (
    attachments.reduce((sum, a) => sum + a.buffer.length, 0) >
    6 * 1024 * 1024
  )
    throw new Error("Report attachments exceed the 6 MiB bundle budget.");
  const h = escapeHtml,
    first = recipient.customerName.trim().split(/\s+/)[0];
  const subject = single ? "Your Astro Map is ready" : "Your Astro-map reports are ready";
  const intro = single
    ? "Your personalized Astrocartography Report is attached to this email."
    : "Your personalized reports are ready. You’ll find your PDFs attached to this email.";
  const guide = single
    ? "Start with your world map, then explore the locations linked to your goals."
    : "Start with your Astrocartography Report to explore your map and location insights. Then turn to the other reports for a closer look at your personal themes.";
  const preheader = `${first}, ${intro}`;
  const rows = reports.map(
    (report, index) =>
      `<tr><td valign="top" width="36" style="padding:21px 10px 21px 0;${index < 3 ? "border-bottom:1px solid #e9e4ef;" : ""}color:#9467c8;font-size:12px;font-weight:700;line-height:24px">0${index + 1}</td><td style="padding:21px 0;${index < 3 ? "border-bottom:1px solid #e9e4ef;" : ""}"><p style="margin:0 0 7px;color:#281e35;font-size:16px;line-height:24px;font-weight:700">${report.title}</p><p style="margin:0;color:#786880;font-size:13px;line-height:21px">${report.description}</p></td></tr>`,
  ).join("");
  const html = `<!doctype html><html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${h(subject)}</title><style>@media only screen and (max-width:480px){.pad{padding-left:24px!important;padding-right:24px!important}.headline{font-size:32px!important;line-height:39px!important}.outer{padding:16px 8px!important}.reports-pad{padding:24px 20px!important}}</style></head>
<body style="margin:0;padding:0;background:#08060d;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${h(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#08060d"><tr><td class="outer" align="center" style="padding:36px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#15101e" style="width:100%;max-width:600px;border:1px solid #30243d;border-radius:18px;overflow:hidden">
<tr><td height="4" bgcolor="#8b5cf6" style="height:4px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="pad" style="padding:34px 40px 0"><p style="margin:0;color:#fb718f;font-size:27px;font-weight:700;letter-spacing:-1px">astrorekha</p></td></tr>
<tr><td class="pad" style="padding:32px 40px 26px"><p style="margin:0 0 15px;color:#bda1f4;font-size:11px;font-weight:700;letter-spacing:2px">${single ? "YOUR MAP IS READY" : "YOUR REPORTS ARE READY"}</p><h1 class="headline" style="margin:0;color:#f5f1ff;font-size:39px;line-height:46px;font-weight:700;letter-spacing:-1px">Explore your<br>Cosmic Journey.</h1><p style="margin:22px 0 0;color:#c9c1d5;font-size:15px;line-height:25px">Hi ${h(first)},<br>${intro}</p></td></tr>
<tr><td class="pad" style="padding:0 40px 27px"><p style="margin:0 0 13px;color:#a99ab9;font-size:11px;font-weight:700;letter-spacing:1.5px">PREPARED FOR YOU</p><p style="margin:0;color:#e7dfee;font-size:14px;line-height:23px"><strong>${h(recipient.customerName)}</strong><br><a href="mailto:${h(recipient.customerEmail)}" style="color:#bfb1ce;text-decoration:none;overflow-wrap:anywhere">${h(recipient.customerEmail)}</a></p><p style="margin:10px 0 0;color:#aa9cb9;font-size:11px;line-height:20px;overflow-wrap:anywhere;word-break:break-word">Order ID: ${h(recipient.orderId)}</p></td></tr>
<tr><td class="pad" style="padding:0 40px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#faf8fd" style="border-radius:12px"><tr><td class="reports-pad" style="padding:27px 26px 8px"><h2 style="margin:0;color:#281e35;font-size:21px;line-height:29px">${single ? "Your personalized map" : "Your reports, made for you."}</h2><p style="margin:8px 0 0;color:#8a748e;font-size:12px;line-height:20px">${single ? "YOUR PDF" : "YOUR COLLECTION"}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:5px">${rows}</table></td></tr></table></td></tr>
<tr><td class="pad" style="padding:0 40px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#261b38" style="border-left:3px solid #a78bfa;border-radius:0 10px 10px 0"><tr><td style="padding:20px"><p style="margin:0 0 8px;color:#f1eaff;font-size:16px;line-height:23px;font-weight:700">A good place to begin</p><p style="margin:0;color:#cbbddd;font-size:13px;line-height:22px">${guide}</p></td></tr></table><p style="margin:17px 0 0;color:#b3a6c1;font-size:12px;line-height:21px">Save your order to your device so you can revisit it whenever you like.</p></td></tr>
<tr><td class="pad" style="padding:25px 40px 30px;border-top:1px solid #30243d"><p style="margin:0 0 17px;color:#c9c1d5;font-size:14px;line-height:24px">Thank you for letting AstroRekha be part of your journey. We hope your reading brings fresh perspective to the places, connections and possibilities ahead.</p><p style="margin:0 0 15px;color:#ddd2e8;font-size:14px;line-height:23px">With warmth,<br><strong>The AstroRekha team</strong></p><p style="margin:0;color:#9f90ad;font-size:12px;line-height:21px">Have a question about your order? <a href="mailto:${SUPPORT}" style="color:#c2a0ff;text-decoration:underline">${SUPPORT}</a><br>Please include your order ID so we can help.</p></td></tr>
</table><p style="margin:21px 0 0;color:#81738f;font-size:11px;line-height:19px;text-align:center">AstroRekha &nbsp; · &nbsp; Made for your journey.<br>You’re receiving this email because you placed an order.</p></td></tr></table></body></html>`;
  const text = `Hi ${recipient.customerName},\n\n${intro}\n\nPREPARED FOR YOU\n${recipient.customerName}\n${recipient.customerEmail}\nOrder ID: ${recipient.orderId}\n\n${single ? "YOUR REPORT" : "YOUR REPORTS"}\n${reports.map((r, n) => `${n + 1}. ${r.title}\n${r.description}\nAttachment: ${r.filename}`).join("\n\n")}\n\nA GOOD PLACE TO BEGIN\n${guide}\n\nSave your order to your device so you can revisit it whenever you like.\n\nThank you for letting AstroRekha be part of your journey. We hope your reading brings fresh perspective to the places, connections and possibilities ahead.\n\nWith warmth,\nThe AstroRekha team\n\nHave a question about your order? ${SUPPORT}\nPlease include your order ID so we can help.`;
  return { subject, preheader, html, text, attachments };
}
