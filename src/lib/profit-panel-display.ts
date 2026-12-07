/** Layout and available-day totals for the Meta/Google regional profit panels. */
export type ProfitPanelColumnKey = "date" | "day" | "orders" | "bundles" | "received" | "refund" | "revenue" | "adsUsd" | "adsInr" | "adGst" | "salesGst" | "gst" | "balance" | "topUpCharge" | "platformFee" | "profit" | "margin" | "roas";
type Row = { platformFee?: number | null; topUpCharge?: number | null; date: string; orders: number; bundles?: number; received: number; refund: number | null; revenue: number | null; adsUsd: number | null; adsInr: number | null; adGst: number | null; salesGst: number; balance: number | null; profit: number | null; roas: number | null };
type Column = { key: ProfitPanelColumnKey; label: string; hint?: string };

export function profitPanelColumns(usd: boolean): Column[] {
  return [
    { key: "date", label: "Date" }, { key: "day", label: "Day" },
    { key: "received", label: "Received" }, { key: "refund", label: "Refund" },
    { key: "revenue", label: "Revenue", hint: "Receipts less confirmed refunds" },
    ...(usd ? [{ key: "adsInr" as const, label: "Ads (USD)" }] : [
      { key: "adsUsd" as const, label: "Ads (USD)" }, { key: "adsInr" as const, label: "Ads (INR)" },
    ]),
    // Keep the existing tax deductions; combine only their display column.
    { key: "gst", label: "GST", hint: "Sales GST plus ad GST, as deducted by this sheet. Hover over a value for the breakdown." },
    { key: "topUpCharge", label: "Top-up charge" },
    ...(!usd ? [{ key: "platformFee" as const, label: "Platform fee" }] : []),
    { key: "balance", label: "Account Balance" }, { key: "profit", label: "Profit" },
    { key: "margin", label: "Profit %" }, { key: "roas", label: "ROAS" },
    { key: "bundles", label: "Bundle Purchases" }, { key: "orders", label: "Orders" },
  ];
}

export function profitPanelValue(row: Row, key: ProfitPanelColumnKey): number | string | null {
  if (key === "gst") return row.adGst === null ? null : row.salesGst + row.adGst;
  if (key === "day") return new Date(`${row.date}T00:00:00Z`).getUTCDay();
  if (key === "margin") return row.profit === null || row.revenue === null ? null : row.revenue > 0 ? row.profit / row.revenue * 100 : 0;
  return row[key] ?? null;
}

export function summarizeProfitColumn(rows: Row[], key: ProfitPanelColumnKey, attributionComplete = true) {
  if (["date", "day", "balance"].includes(key)) return { value: null, knownDays: 0, missingDays: 0 };
  if (key === "roas" || key === "margin") {
    const eligible = rows.filter(row => attributionComplete && Number.isFinite(row.revenue) &&
      (key === "roas" ? Number.isFinite(row.adsInr) : Number.isFinite(row.profit)));
    const revenue = eligible.reduce((sum, row) => sum + row.revenue!, 0);
    const metric = eligible.reduce((sum, row) => sum + (key === "roas" ? row.adsInr! : row.profit!), 0);
    const value = !eligible.length ? null : key === "roas" ? metric > 0 ? revenue / metric : null : revenue > 0 ? metric / revenue * 100 : 0;
    return { value, knownDays: eligible.length, missingDays: rows.length - eligible.length };
  }
  if (key === "platformFee" && rows.some(row => row.platformFee == null)) return { value: null, knownDays: rows.filter(row => row.platformFee != null).length, missingDays: rows.filter(row => row.platformFee == null).length };
  if (key === "topUpCharge" && rows.some(row => row.topUpCharge == null)) return { value: null, knownDays: rows.filter(row => row.topUpCharge != null).length, missingDays: rows.filter(row => row.topUpCharge == null).length };
  const values = rows.map(row => profitPanelValue(row, key)).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return { value: values.length ? values.reduce((sum, value) => sum + value, 0) : null, knownDays: values.length, missingDays: rows.length - values.length };
}
