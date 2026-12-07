"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Info, X } from "lucide-react";

import type { TopUpBreakdownEntry } from "@/lib/profit-fees";

const money = (value: number | null, currency: string) => value === null ? "—" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value / 100);

export default function TopUpBreakdownButton({ date, entries, note }: {
  date: string; entries: TopUpBreakdownEntry[]; note?: string;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label={`Top-up breakdown for ${date}`}
      className="ml-1 inline-flex rounded text-white/45 hover:text-white focus-visible:outline focus-visible:outline-primary">
      <Info size={16} />
    </button>
    {open && <dialog ref={dialog} aria-labelledby={titleId} onCancel={() => setOpen(false)}
      onClick={event => { if (event.target === dialog.current) setOpen(false); }}
      className="w-[680px] max-w-[95vw] rounded-2xl border border-white/15 bg-[#1A2235] p-5 text-left text-white shadow-2xl backdrop:bg-black/70">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id={titleId} className="text-lg font-semibold">Top-ups · {date}</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close top-up breakdown" className="rounded p-2 text-white/60 hover:bg-white/10"><X size={18} /></button>
      </div>
      {note && <p className="mb-4 whitespace-normal text-sm text-white/60">{note}</p>}
      <div className="max-h-[65vh] overflow-auto">
        {entries.length ? <table className="w-full text-sm">
          <thead className="text-xs text-white/50"><tr>
            <th className="p-3 text-left">Account / time (IST)</th>
            <th className="p-3 text-right">Total top-up</th>
            <th className="p-3 text-right">Top-up charge</th>
          </tr></thead>
          <tbody>{entries.map(entry => <tr key={entry.id} className="border-t border-white/10">
            <td className="p-3"><div>{entry.accountName}</div><div className="text-xs text-white/45">{entry.accountId}</div>
              <time className="text-xs text-white/60" dateTime={entry.occurredAt}>{new Date(entry.occurredAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })}</time></td>
            <td className="p-3 text-right">{money(entry.rechargeMinor, entry.currency)}</td>
            <td className="p-3 text-right text-red-300">{money(entry.agencyFeeMinor, entry.currency)}</td>
          </tr>)}</tbody>
        </table> : <p className="py-5 text-sm text-white/60">No recorded top-ups in this reporting window.</p>}
      </div>
    </dialog>}
  </>;
}
