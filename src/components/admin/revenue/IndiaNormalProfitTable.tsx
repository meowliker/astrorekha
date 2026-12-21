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
import PlatformFeeDetail from "@/components/admin/PlatformFeeDetail";
import RevenueBreakdownButton from "@/components/admin/RevenueBreakdownButton";
import SpendBreakdownButton from "@/components/admin/SpendBreakdownButton";
import {
  indiaProfitDay,
  indiaProfitTotal,
  matchesIndiaRoas,
  type IndiaProfit,
} from "@/lib/india-normal-profit";
import type { ProfitSheetDayMode, ProfitSheetRow } from "./ProfitSheetTab";

const columns = [
  ["date", "Date", 106],
  ["orders", "Bundles / Orders", 98],
  ["revenue", "Revenue", 105],
  ["refund", "Refund", 91],
  ["afterRefund", "Revenue After Refund", 119],
  ["gst", "GST", 107],
  ["netRevenue", "Net Revenue", 109],
  ["platformFee", "Platform Fees", 102],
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

type View = { day: ProfitSheetRow; values: IndiaProfit };
function sortValue(row: View, key: Column) {
  if (key === "date") return Date.parse(row.day.date);
  if (key === "balance") return row.day.accountBalance?.totalUSD ?? null;
  return row.values[key];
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
function Values({
  day,
  v,
  dayMode,
  index = 0,
}: {
  day?: ProfitSheetRow;
  v: IndiaProfit;
  dayMode: ProfitSheetDayMode;
  index?: number;
}) {
  const label = day ? dateLabel.format(new Date(day.date)) : "Table total";
  const balance = day?.accountBalance;
  const cell = "whitespace-nowrap px-1.5 py-3 text-right min-[1800px]:px-2";
  const field = "flex items-center justify-end gap-[3px]";
  return (
    <ProfitColumnRow
      className={
        day
          ? `border-b border-white/5 hover:bg-white/5 ${index % 2 === 0 ? "bg-white/[0.02]" : ""}`
          : "border-t-2 border-white/20 bg-white/10 font-semibold"
      }
    >
      <td className="whitespace-nowrap px-2 py-2.5 text-left text-white/90">
        {day ? (
          <time dateTime={day.date}>
            {label}
            <span className="block text-xs text-white/55">
              {day.day || weekday.format(new Date(day.date))}
            </span>
          </time>
        ) : (
          "TABLE TOTAL"
        )}
      </td>
      <td className={cell} aria-label={`${v.bundles} bundles, ${v.orders} orders`}>
        {v.bundles} <span className="px-1 text-white/40">/</span> {v.orders}
      </td>
      <td className={`${cell} text-green-400`}>{money(v.revenue)}</td>
      <td className={`${cell} text-red-400`}>{money(v.refund)}</td>
      <td className={`${cell} ${tone(v.afterRefund)}`}>
        <div className={field}>
          {money(v.afterRefund)}
          {day && <RevenueBreakdownButton date={day.date} savedRevenue={day.revenue} dayMode={dayMode} />}
        </div>
      </td>
      <td className={`${cell} text-red-400`}>
        <div className={field}>
          {money(v.gst)}
          {day && (
            <Detail title={`GST · ${label}`}>
              <Line label="Revenue after refund" amount={v.afterRefund} />
              <Line label="Included GST (18 ÷ 118)" amount={v.gst} />
              <Line label="Net revenue" amount={v.netRevenue} total />
            </Detail>
          )}
        </div>
      </td>
      <td className={`${cell} ${tone(v.netRevenue)}`}>{money(v.netRevenue)}</td>
      <td className={`${cell} text-red-400`}>
        <div className={field}>
          {money(v.platformFee)}
          {day && (
            <PlatformFeeDetail
              date={day.date}
              knownMinor={Math.round((day.knownPlatformFee ?? day.platformFee ?? 0) * 100)}
              commissionMinor={day.fastrrCommission}
              note={day.platformFeeNote}
            />
          )}
        </div>
      </td>
      <td className={`${cell} text-red-400`}>
        <div className={field}>
          {money(v.commission)}
          {day && (
            <Detail title={`Commission · ${label}`}>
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
                    <span>
                      Top-up {(entry.currency === "USD" ? usd : inr).format(entry.rechargeMinor / 100)}
                    </span>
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
            </Detail>
          )}
        </div>
      </td>
      <td className={`${cell} text-red-400`}>
        <div className={field}>
          {money(v.adCost)}
          {day && v.adCost != null && (
            <SpendBreakdownButton date={day.date} savedTotalINR={day.adsCostINR} dayMode={dayMode} />
          )}
        </div>
      </td>
      <td className={`${cell} ${tone(v.profit)}`}>{money(v.profit)}</td>
      <td className={`${cell} text-green-400`}>
        <div className={field}>
          {money(v.inputCredit)}
          <Detail title={`Input Tax Credit (GST) · ${label}`}>
            <Line label="GST on credited ad funds" amount={v.rechargeGst} />
            <Line label="GST on agency commission" amount={v.commissionGst} />
            <Line label="Eligible direct ad spend GST" amount={v.directAdGst} />
            <Line label="Total input tax credit" amount={v.inputCredit} total />
            <p className="mt-2 text-xs leading-5 text-white/60">
              Recharge GST includes the tax on commission. Shiprocket ad spend receives no second credit.
            </p>
          </Detail>
        </div>
      </td>
      <td className={`${cell} font-semibold ${tone(v.actualProfit)}`}>{money(v.actualProfit)}</td>
      <td className={`${cell} ${tone(v.profitPercent)}`}>
        {v.profitPercent == null ? "—" : v.profitPercent.toFixed(2) + "%"}
      </td>
      <td
        className={`${cell} ${v.roas == null ? "text-white/40" : v.roas >= 1 ? "text-green-400" : "text-amber-400"}`}
      >
        {v.roas == null ? "—" : v.roas.toFixed(2) + "×"}
      </td>
      <td className={`${cell} ${tone(balance?.totalUSD ?? null)}`}>
        {balance ? (
          <div className={field}>
            {usd.format(balance.totalUSD)}
            <AccountBalanceButton data={balance} />
          </div>
        ) : (
          "—"
        )}
      </td>
    </ProfitColumnRow>
  );
}

export default function IndiaNormalProfitTable({
  data,
  dayMode,
  roasFilter,
}: {
  data: ProfitSheetRow[];
  dayMode: ProfitSheetDayMode;
  roasFilter: string;
}) {
  const [sort, setSort] = useState<{ key: Column; ascending: boolean } | null>(null);
  const rows = data
    .map((day) => ({ day, values: indiaProfitDay(day) }))
    .filter((r) => matchesIndiaRoas(r.values, roasFilter));
  if (sort)
    rows.sort((a, b) => {
      const left = sortValue(a, sort.key),
        right = sortValue(b, sort.key);
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      return (sort.ascending ? 1 : -1) * (left - right);
    });
  const totals = indiaProfitTotal(rows.map((r) => r.values));
  return (
    <section className="overflow-hidden rounded-xl border border-white/10 bg-[#1A2235]">
      <div className="border-b border-white/10 px-4 py-3">
        <h3 className="text-sm font-semibold text-white">Profit Sheet</h3>
        <p className="mt-0.5 text-xs text-white/55">
          Profit % = Actual Profit ÷ Net Revenue · ROAS = Net Revenue ÷ Ad Cost
        </p>
      </div>
      <div className="overflow-x-auto">
        <DraggableProfitTable
          columnIds={ids}
          preferenceKey="india:meta:net-revenue-v1"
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
                      <span className={`${key === "date" ? "text-left" : "text-right"} ${labelLayout[key] ?? ""}`}>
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
              rows.map(({ day, values }, index) => (
                <Values key={day.date} day={day} v={values} dayMode={dayMode} index={index} />
              ))
            ) : (
              <tr>
                <td className="py-8 text-center text-white/45" colSpan={columns.length}>
                  No data for the selected dates and filters
                </td>
              </tr>
            )}
            {rows.length > 0 && <Values v={totals} dayMode={dayMode} />}
          </tbody>
        </DraggableProfitTable>
      </div>
    </section>
  );
}
