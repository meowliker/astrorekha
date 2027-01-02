"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Info, X } from "lucide-react";
import {
  DraggableProfitTable,
  ProfitColumnGroup,
  ProfitColumnHeader,
  ProfitColumnRow,
} from "@/components/admin/DraggableProfitTable";
import AccountBalanceButton from "@/components/admin/AccountBalanceButton";
import RevenueBreakdownButton from "@/components/admin/RevenueBreakdownButton";
import SpendBreakdownButton from "@/components/admin/SpendBreakdownButton";
import { indiaProfitTotal, matchesIndiaRoas, type IndiaProfit } from "@/lib/india-normal-profit";
import { consolidatedIndiaSummary, type IndiaSheetRow } from "@/lib/india-profit-views";
import { RechargeCalculation } from "@/components/admin/ShiprocketGstDetails";
import GoogleProfitSavedNote from "@/components/admin/GoogleProfitSavedNote";
import type { ProfitSheetDayMode } from "./ProfitSheetTab";

const columns = [
  ["date", "Date", 106],
  ["orders", "Bundles / Orders", 98],
  ["revenue", "Revenue", 105],
  ["refund", "Refund", 91],
  ["afterRefund", "Revenue After Refund", 119],
  ["gst", "GST", 107],
  ["netRevenue", "Net Revenue", 109],
  ["platformFee", "Platform Fees", 102],
  ["platformFeeGst", "Platform Fees GST", 112],
  ["commission", "Commission", 109],
  ["adCost", "Ad Cost (₹)", 110],
  ["profit", "Profit", 102],
  ["inputCredit", "Input Tax Credit (GST)", 117],
  ["actualProfit", "Actual Profit", 106],
  ["profitPercent", "Profit %", 92],
  ["roas", "ROAS", 80],
  ["balance", "Account Balance", 111],
] as const;
type Column = (typeof columns)[number][0];
const ids = columns.map(([id]) => id);
const newColumnAnchors = { platformFeeGst: "platformFee" };
// Keep the longest headers to two lines while allowing amounts to set the column widths.
const labelLayout: Partial<Record<Column, string>> = {
  afterRefund: "min-w-[5rem]",
  inputCredit: "min-w-[4.75rem]",
  profitPercent: "whitespace-nowrap",
  adCost: "whitespace-nowrap",
};
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const money = (value: number | null) => (value == null ? "—" : inr.format(value / 100));
const tone = (value: number | null) =>
  value == null ? "text-white/40" : value < 0 ? "text-red-400" : "text-green-400";

function sortValue(row: IndiaSheetRow, key: Column) {
  if (key === "date") return Date.parse(row.date);
  if (key === "balance") return row.balance ?? null;
  return metricValue(row.values, key);
}
function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null),
    id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="inline-flex text-white/45 hover:text-white"
        aria-label={title}
        onClick={() => setOpen(true)}
      >
        <Info size={15} />
      </button>
      {open && (
        <dialog
          ref={dialog}
          onCancel={() => setOpen(false)}
          aria-labelledby={id}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="max-h-[85vh] overflow-y-auto w-[480px] max-w-[94vw] rounded-xl border border-white/15 bg-[#1A2235] p-5 text-left text-sm font-normal whitespace-normal text-white backdrop:bg-black/70"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="font-semibold" id={id}>
              {title}
            </h3>
            <button type="button" aria-label="Close details" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          {children}
        </dialog>
      )}
    </>
  );
}
function Line({ label, amount, total = false }: { label: string; amount: number | null; total?: boolean }) {
  return (
    <div
      className={`flex justify-between gap-3 py-2 ${total ? "border-t border-white/15 font-semibold" : "text-white/80"}`}
    >
      <span>{label}</span>
      <span>{amount == null ? "Unavailable" : money(amount)}</span>
    </div>
  );
}

type Metric = Exclude<Column, "date" | "balance">;
const isFeeColumn = (key: Metric) => key === "platformFee" || key === "platformFeeGst";
const metricValue = (v: IndiaProfit, key: Metric) =>
  key === "platformFee" ? v.platformFeeBeforeGst ?? v.platformFee : v[key];

function display(v: IndiaProfit, key: Metric) {
  if (key === "orders") return (v.bundles ?? "—") + " / " + (v.orders ?? "—");
  const value = metricValue(v, key);
  if (value == null) return "—";
  if (key === "profitPercent") return value.toFixed(2) + "%";
  if (key === "roas") return value.toFixed(2) + "×";
  if (key === "platformFee" && v.platformFeeBeforeGst == null) return money(value) + " total";
  return money(value);
}

function Breakdown({
  day,
  metric,
  label,
  dayMode,
}: {
  day: IndiaSheetRow;
  metric: Metric;
  label: string;
  dayMode: ProfitSheetDayMode;
}) {
  const v = day.values;
  const title = columns.find((c) => c[0] === metric)![1];
  if (day.metaRow && metric === "afterRefund")
    return <RevenueBreakdownButton date={day.date} savedRevenue={day.metaRow.revenue} dayMode={dayMode} reportingTimeNote={day.reportingTimeNote} />;
  if (day.metaRow && metric === "adCost" && v.adCost != null)
    return <SpendBreakdownButton date={day.date} savedTotalINR={day.metaRow.adsCostINR} dayMode={dayMode} />;
  const showCommission =
    metric === "commission" && (day.topUps?.length || day.topUpNote || v.agencyFee !== 0);
  if (
    !day.parts &&
    metric !== "gst" &&
    metric !== "inputCredit" &&
    !isFeeColumn(metric) &&
    !(metric === "afterRefund" && day.reportingTimeNote) &&
    !showCommission &&
    !(metric === "adCost" && day.accounts?.length)
  )
    return null;
  return (
    <Detail title={title + " · " + label}>
      {day.parts?.map((part) => (
        <div key={part.key} className="border-b border-white/10 py-2">
          <div className="flex justify-between gap-3">
            <span>{part.label}</span>
            <span>{display(part.values, metric)}</span>
          </div>
          {part.retainedAt && <GoogleProfitSavedNote at={part.retainedAt} />}
          {metric === "adCost" &&
            part.accounts?.map((a) => (
              <div key={a.id} className="flex justify-between gap-2 pl-3 text-xs text-white/60">
                <span>{a.name}</span>
                <span>{a.adsInr == null ? "—" : inr.format(a.adsInr)}</span>
              </div>
            ))}
          {isFeeColumn(metric) && part.note && <p className="text-xs text-white/60">{part.note}</p>}
        </div>
      ))}
      {metric === "adCost" &&
        day.accounts?.map((a) => (
          <div key={a.id} className="flex justify-between gap-2 py-2">
            <span>{a.name}</span>
            <span>{a.adsInr == null ? "—" : inr.format(a.adsInr)}</span>
          </div>
        ))}
      {isFeeColumn(metric) ? (
        <>
          <Line label="Platform fees before GST" amount={v.platformFeeBeforeGst} />
          <Line label="Platform fees GST" amount={v.platformFeeGst} />
          <Line label="Total fee deducted from profit" amount={v.platformFee} total />
          {v.platformFee == null && day.knownMinor != null && day.knownMinor > 0 && (
            <Line label="Known fees so far (including GST)" amount={day.knownMinor} />
          )}
          {v.platformFee != null && v.platformFeeGst == null && (
            <p className="text-xs text-white/60">The total is used for profit. A separate GST amount is unavailable.</p>
          )}
          {day.platformFeeNote && <p className="text-xs text-white/60">{day.platformFeeNote}</p>}
        </>
      ) : metric === "gst" ? (
        <>
          <Line label="Revenue after refund" amount={v.afterRefund} />
          <Line label="Included GST (18 ÷ 118)" amount={v.gst} />
          <Line label="Net revenue" amount={v.netRevenue} total />
          {(day.parts || day.date === "Total") && (
            <p className="text-xs text-white/60">GST is rounded per source and day before summing.</p>
          )}
        </>
      ) : metric === "commission" && showCommission ? (
        <>
          {Array.from(new Map(day.topUps?.map((e) => [e.id, e])).values()).map((entry) => (
            <div key={entry.id} className="mb-2 border-b border-white/10 pb-2 text-xs text-white/65">
              <div className="flex justify-between gap-2">
                <span>
                  {entry.accountName} ·{" "}
                  {new Date(entry.occurredAt).toLocaleTimeString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  IST
                </span>
                <span>Top-up {(entry.currency === "USD" ? usd : inr).format(entry.rechargeMinor / 100)}</span>
              </div>
              <div className="mt-1 text-right">
                Agency fee {(entry.currency === "USD" ? usd : inr).format(entry.agencyFeeMinor / 100)}
              </div>
            </div>
          ))}
          <Line label="Shiprocket agency fee (3.5%)" amount={v.agencyFee} />
          <Line label="GST on commission (18%)" amount={v.commissionGst} />
          <Line label="Commission including GST" amount={v.commission} total />
          {day.topUpNote && <p className="text-xs text-white/60">{day.topUpNote}</p>}
        </>
      ) : metric === "inputCredit" ? (
        <>
          {day.topUps?.length && v.rechargeGst != null && v.commissionGst != null ? (
            <RechargeCalculation entries={day.topUps} credit={(v.rechargeGst + v.commissionGst) / 100} />
          ) : null}
          <Line label="GST on credited ad funds" amount={v.rechargeGst} />
          <Line label="GST on agency commission" amount={v.commissionGst} />
          <Line label="Eligible direct ad spend GST" amount={v.directAdGst} />
          <Line label="Total input tax credit" amount={v.inputCredit} total />
          {!!v.commissionGst && (
            <p className="mt-2 text-xs leading-5 text-white/60">
              Recharge GST includes the tax on commission. Shiprocket ad spend receives no second credit.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="flex justify-between gap-2 pt-3 font-semibold">
            <span>{title}</span>
            {display(v, metric)}
          </div>
          {metric === "afterRefund" && day.reportingTimeNote && <p className="text-xs text-white/60">{day.reportingTimeNote}</p>}
          {metric === "profitPercent" && <p>Actual Profit ÷ Net Revenue × 100</p>}
          {metric === "roas" && <p>Net Revenue ÷ Ad Cost</p>}
        </>
      )}
    </Detail>
  );
}

function Values({
  day,
  dayMode,
  index = 0,
  total = false,
}: {
  day: IndiaSheetRow;
  dayMode: ProfitSheetDayMode;
  index?: number;
  total?: boolean;
}) {
  const v = day.values;
  const estimated = Boolean(day.estimatedFeePayments);
  const label = total ? "Table total" : dateLabel.format(new Date(day.date));
  const cell = "whitespace-nowrap px-1.5 py-3 text-right min-[1800px]:px-2";
  const field = "flex items-center justify-end gap-[3px]";
  return (
    <ProfitColumnRow
      className={
        total
          ? "border-t-2 border-white/20 bg-white/10 font-semibold"
          : `border-b border-white/5 hover:bg-white/5 ${index % 2 === 0 ? "bg-white/[0.02]" : ""}`
      }
    >
      {columns.map(([key]) => {
        if (key === "date")
          return (
            <td key={key} className="whitespace-nowrap px-2 py-2.5 text-left text-white/90">
              {total ? (
                "TABLE TOTAL"
              ) : (
                <>
                  <time dateTime={day.date}>
                    {label}
                    <span className="block text-xs text-white/55">
                      {day.day || weekday.format(new Date(day.date))}
                      {day.stale ? " · Recalculate" : ""}
                    </span>
                  </time>
                  <GoogleProfitSavedNote at={day.retainedAt} />
                  {day.parts?.some((p) => p.retainedAt) && (
                    <span className="block text-xs text-amber-300">Saved spend</span>
                  )}
                </>
              )}
            </td>
          );
        if (key === "balance")
          return (
            <td key={key} className={cell + " " + tone(day.balance ?? null)}>
              <div className={field}>
                {day.balance == null ? "—" : (day.balanceCurrency === "INR" ? inr : usd).format(day.balance)}
                {day.accountBalance && <AccountBalanceButton data={day.accountBalance} />}
                {!!day.balances?.length && (
                  <Detail title={"Account Balance · " + label}>
                    {day.balances.map((b) => (
                      <div key={b.id} className="mb-2">
                        <div className="flex justify-between">
                          <span>{b.name}</span>
                          <span>{b.value == null ? "—" : inr.format(b.value)}</span>
                        </div>
                        <p className="text-xs text-white/60">
                          {day.parts
                            ?.filter((p) => b.sources?.includes(p.key))
                            .map((p) => p.label)
                            .join(" · ")}{" "}
                          {new Date(b.capturedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                        </p>
                      </div>
                    ))}
                    <p className="text-xs text-white/60">
                      Shared balances count once. The total uses the last selected day.
                    </p>
                  </Detail>
                )}
              </div>
            </td>
          );
        const value = metricValue(v, key);
        const provisional = estimated && value != null &&
          (key === "platformFee" || key === "platformFeeGst" || key === "profit" || key === "actualProfit" || key === "profitPercent");
        const color =
          value == null
            ? "text-white/40"
            : key === "orders"
              ? "text-white/80"
              : key === "roas"
                ? value >= 1
                  ? "text-green-400"
                  : "text-amber-400"
                : ["refund", "gst", "commission", "platformFee", "platformFeeGst", "adCost"].includes(key)
                  ? "text-red-400"
                  : tone(value);
        const contents =
          key === "orders" ? (
            <>
              {v.bundles ?? "—"} <span className="px-1 text-white/40">/</span> {v.orders ?? "—"}
            </>
          ) : provisional ? "Est. " + display(v, key) : display(v, key);
        return (
          <td
            key={key}
            className={cell + " " + color + (key === "actualProfit" ? " font-semibold" : "")}
            aria-label={
              key === "orders"
                ? (v.bundles ?? "Unknown") + " bundles, " + (v.orders ?? "unknown") + " orders"
                : undefined
            }
          >
            {day.parts ||
            ["gst", "adCost", "inputCredit", "commission", "afterRefund", "platformFee", "platformFeeGst"].includes(key) ? (
              <div className={field}>
                {contents}
                <Breakdown day={day} metric={key} label={label} dayMode={dayMode} />
              </div>
            ) : (
              contents
            )}
          </td>
        );
      })}
    </ProfitColumnRow>
  );
}
export default function IndiaNormalProfitTable({
  data,
  dayMode = "calendar_ist",
  roasFilter = "all",
  preferenceKey,
  title = "Profit Sheet",
  subtitle,
}: {
  data: IndiaSheetRow[];
  dayMode?: ProfitSheetDayMode;
  roasFilter?: string;
  preferenceKey: string;
  title?: string;
  subtitle?: string;
}) {
  const [sort, setSort] = useState<{ key: Column; ascending: boolean } | null>(null);
  const rows = data.filter((r) => matchesIndiaRoas(r.values, roasFilter));
  if (sort)
    rows.sort((a, b) => {
      const left = sortValue(a, sort.key),
        right = sortValue(b, sort.key);
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      return (sort.ascending ? 1 : -1) * (left - right);
    });
  const totals: IndiaSheetRow = {
    date: "Total",
    values: indiaProfitTotal(rows.map((r) => r.values)),
    estimatedFeePayments: rows.reduce((count, row) => count + (row.estimatedFeePayments ?? 0), 0),
    ...(rows[0]?.parts ? consolidatedIndiaSummary(rows) : {}),
  };
  return (
    <section className="overflow-hidden rounded-xl border border-white/10 bg-[#1A2235]">
      <div className="border-b border-white/10 px-4 py-3">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        {subtitle && <p className="mt-1 text-xs text-white/60">{subtitle}</p>}
        <p className="mt-0.5 text-xs text-white/55">
          Profit % = Actual Profit ÷ Net Revenue · ROAS = Net Revenue ÷ Ad Cost
        </p>
      </div>
      <div className="overflow-x-auto">
        <DraggableProfitTable
          columnIds={ids}
          newColumnAnchors={newColumnAnchors}
          preferenceKey={preferenceKey}
          className="w-full table-auto text-[13px] leading-5 tabular-nums text-white/80"
        >
          <ProfitColumnGroup>
            {columns.map(([key, , width]) => (
              <col key={key} style={{ width }} />
            ))}
          </ProfitColumnGroup>
          <thead>
            <ProfitColumnRow className="border-b border-white/10">
              {columns.map(([key, title]) => {
                const order = sort?.key === key ? (sort.ascending ? "ascending" : "descending") : "none";
                const Icon = order === "none" ? ArrowUpDown : order === "ascending" ? ArrowUp : ArrowDown;
                return (
                  <ProfitColumnHeader
                    key={key}
                    columnId={key}
                    aria-sort={order}
                    className={`px-1.5 py-3 text-xs font-semibold text-white/70 min-[1800px]:px-2 ${key === "date" ? "text-left" : "text-right"}`}
                  >
                    <button
                      type="button"
                      className="flex items-center gap-0.5 text-inherit hover:text-white"
                      onClick={() =>
                        setSort(order === "descending" ? null : { key, ascending: order === "none" })
                      }
                    >
                      <span
                        className={`${key === "date" ? "text-left" : "text-right"} ${labelLayout[key] ?? ""}`}
                      >
                        {title}
                      </span>
                      <Icon className="shrink-0 text-white/45" size={13} />
                    </button>
                  </ProfitColumnHeader>
                );
              })}
            </ProfitColumnRow>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((day, index) => <Values key={day.date} day={day} dayMode={dayMode} index={index} />)
            ) : (
              <tr>
                <td className="py-8 text-center text-white/45" colSpan={columns.length}>
                  No data for the selected dates and filters
                </td>
              </tr>
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <Values day={totals} dayMode={dayMode} total />
            </tfoot>
          )}
        </DraggableProfitTable>
      </div>
    </section>
  );
}
