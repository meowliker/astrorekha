import { AGENCY_FEE_BPS, RECHARGE_GST_BPS, type TopUpBreakdownEntry } from "@/lib/profit-fees";
import { usesTopUpGst } from "@/lib/profit-sheet-gst";
import type { ConsolidatedRow, Contribution, Country } from "@/lib/consolidated-profit";
import { gstExplanation } from "@/lib/consolidated-profit-details";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (amount?: number | null) => amount == null ? "Unavailable" : inr.format(amount);

export function RechargeCalculation({ entries, credit }: { entries: TopUpBreakdownEntry[]; credit: number }) {
  // Use the saved minor amounts, including per-event rounding. Never derive a recharge from spend.
  if (!entries.length || credit <= 0) return null;
  const seen = new Set<string>();
  let total = 0;
  const rows = [];
  for (const entry of entries) {
    const { id, currency, rechargeMinor, agencyFeeMinor, gstMinor, exchangeRate } = entry;
    if (!id || seen.has(id) || !usesTopUpGst(entry.accountId) ||
        ![rechargeMinor, agencyFeeMinor, gstMinor].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
    seen.add(id);
    const taxable = rechargeMinor - gstMinor;
    const credited = taxable - agencyFeeMinor;
    if (credited <= 0 || (currency !== "USD" && currency !== "INR")) return null;
    if (currency === "USD" && (!exchangeRate || !Number.isFinite(exchangeRate) || exchangeRate <= 0)) return null;
    const converted = currency === "USD" ? Math.round(gstMinor * exchangeRate!) : gstMinor;
    total += converted;
    const format = (minor: number) => currency === "INR" ? money(minor / 100) : `$${(minor / 100).toFixed(2)}`;
    rows.push(<div key={id} className="py-2">
      {entries.length > 1 && <p className="font-medium text-white">Recharge {rows.length + 1}</p>}
      <div className="flex justify-between gap-2"><span>Ad funds credited</span><span>{format(credited)}</span></div>
      <div className="flex justify-between gap-2"><span>Agency fee ({AGENCY_FEE_BPS / 100}%)</span><span>+{format(agencyFeeMinor)}</span></div>
      <div className="mt-1 flex flex-wrap justify-between gap-x-2 border-t border-white/10 pt-1 font-medium text-white">
        <span>{format(taxable)} × {RECHARGE_GST_BPS / 100}% GST</span>
        <span>= {format(gstMinor)}</span>
      </div>
      {currency === "USD" && <p className="text-right">{format(gstMinor)} × {exchangeRate} = {money(converted / 100)}</p>}
    </div>);
  }
  if (total !== Math.round(credit * 100)) return null;
  return <div className="divide-y divide-white/10 rounded-lg bg-white/5 px-3 text-xs leading-5 text-white/75">{rows}</div>;
}

export function ShiprocketGstDetails({ entries, credit, netGst }: {
  entries?: TopUpBreakdownEntry[]; credit?: number | null; netGst: number | null;
}) {
  return <>
    <div className="space-y-2">
      {entries && credit != null && <RechargeCalculation entries={entries} credit={credit} />}
      <div className="flex justify-between gap-4 text-amber-300">
        <span>Estimated Shiprocket recharge GST</span>
        <span className="shrink-0">{credit == null ? "Unavailable" : "−" + money(credit)}</span>
      </div>
    </div>
    <div className="flex justify-between gap-4 border-t border-white/15 pt-4 text-base font-semibold">
      <span>GST deducted from revenue</span><span>{money(netGst)}</span>
    </div>
    <p className="text-xs leading-relaxed text-white/55">Shiprocket GST is credited once on the recharge date. The agency fee is deducted separately from profit.</p>
  </>;
}

export function ConsolidatedGstDetails({ country, row, part }: {
  country: Country; row: ConsolidatedRow; part: Contribution;
}) {
  if (country !== "india" || part.key !== (row.topUpSourceKey ?? "astrorekha:meta") || part.topUpGstCredit === undefined) {
    return <p className="mt-2 text-xs leading-5 text-white/60">{gstExplanation(part, country)}</p>;
  }
  return <div className="mt-3 space-y-2 text-sm tabular-nums">
    <div className="flex justify-between gap-4"><span>18% of revenue after refunds (estimate)</span><span>{money(part.salesTax)}</span></div>
    <div className="flex justify-between gap-4 text-amber-300">
      <span>Direct INR spend × 18%</span><span>{part.adTax == null ? "Unavailable" : "−" + money(Math.abs(part.adTax))}</span>
    </div>
    <ShiprocketGstDetails entries={row.topUpNote ? undefined : row.topUps} credit={part.topUpGstCredit} netGst={part.values.gst} />
  </div>;
}
