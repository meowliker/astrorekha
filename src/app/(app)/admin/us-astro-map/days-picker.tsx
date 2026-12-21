"use client";
import {useEffect,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,X} from "lucide-react";
import {ASTRO_MAP_ADMIN_START,shiftDay} from "@/lib/astro-map/admin-metrics";
const control="h-9 rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-white/80";
const formatDate=(date:string,options:Intl.DateTimeFormatOptions={day:"2-digit",month:"short"})=>new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US",{...options,timeZone:"UTC"});
export function MapDaysPicker({ mode, start, end, days, max, close, apply }: { mode: "range" | "days"; start: string; end: string; days: string[]; max: string; close: () => void; apply: (start: string, end: string, days: string[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(start.slice(0, 7) + "-01");
  const [first, setFirst] = useState(start), [last, setLast] = useState(end), [selection, setSelection] = useState(days);
  const [pickingEnd, setPickingEnd] = useState(false);
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close(); }, []);
  const moveMonth = (delta: number) => { const date = new Date(`${month}T00:00:00Z`); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1)).toISOString().slice(0, 10); };
  const rangeValid = first && last && first >= ASTRO_MAP_ADMIN_START && first <= last && last <= max && Date.parse(last) - Date.parse(first) < 366 * 86400000;
  const selectionValid = selection.length > 0 && Date.parse(selection[selection.length - 1]) - Date.parse(selection[0]) < 366 * 86400000;
  return <dialog ref={dialog} onCancel={close} onClick={(e) => { if (e.target === dialog.current) close(); }} aria-labelledby="profit-date-picker-title" className="w-[680px] max-w-[94vw] rounded-2xl border border-white/15 bg-[#1A2235] p-5 text-white shadow-2xl backdrop:bg-black/60 [color-scheme:dark]">
    <div className="flex items-center justify-between"><h2 id="profit-date-picker-title" className="font-medium">{mode === "range" ? "Custom Range" : "Specific Days"}</h2><button type="button" aria-label="Close date picker" onClick={close} className="rounded-md p-2 hover:bg-white/10"><X size={17} /></button></div>
    <div className="my-3 flex items-center justify-between"><button type="button" aria-label="Previous month" disabled={month.slice(0, 7) <= ASTRO_MAP_ADMIN_START.slice(0, 7)} className={`${control} disabled:opacity-30`} onClick={() => setMonth(moveMonth(-1))}><ChevronLeft size={16} /></button><p className="text-sm text-white/60">{mode === "range" ? "Select start and end dates" : "Select individual dates"}</p><button type="button" aria-label="Next month" disabled={month.slice(0, 7) >= max.slice(0, 7)} className={`${control} disabled:opacity-30`} onClick={() => setMonth(moveMonth(1))}><ChevronRight size={16} /></button></div>
    <div className="grid gap-5">{[month].map((monthStart) => {
      const date = new Date(`${monthStart}T00:00:00Z`), offset = (date.getUTCDay() + 6) % 7;
      const count = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      return <div key={monthStart}><p className="mb-3 text-sm text-white/80">{formatDate(monthStart, { month: "long", year: "numeric" })}</p><div className="grid grid-cols-7 gap-1">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="py-1 text-center text-xs text-white/35">{d}</span>)}{Array.from({ length: offset }, (_, i) => <span key={`empty-${i}`} />)}{Array.from({ length: count }, (_, i) => {
        const day = shiftDay(monthStart, i);
        const selected = mode === "days" ? selection.includes(day) : day >= first && day <= last;
        return <button type="button" key={day} aria-label={formatDate(day, { day: "numeric", month: "long", year: "numeric" })} aria-pressed={selected} disabled={day > max || day < ASTRO_MAP_ADMIN_START} className={`h-9 rounded-md text-sm transition-colors disabled:opacity-20 ${selected ? "bg-primary/25 text-rose-200" : "text-white/70 hover:bg-white/10"}`} onClick={() => {
          if (mode === "days") setSelection((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort());
          else if (!pickingEnd || day < first) { setFirst(day); setLast(day); setPickingEnd(true); }
          else { setLast(day); setPickingEnd(false); }
        }}>{i + 1}</button>;
      })}</div></div>;
    })}</div>
    {mode === "range" ? <div className="mt-5 grid grid-cols-2 gap-3"><label className="text-xs text-white/50">From<input aria-label="Range start" type="date" min={ASTRO_MAP_ADMIN_START} max={max} value={first} onChange={(e) => setFirst(e.target.value)} className={`${control} mt-1 w-full`} /></label><label className="text-xs text-white/50">Through<input aria-label="Range end" type="date" min={first} max={max} value={last} onChange={(e) => setLast(e.target.value)} className={`${control} mt-1 w-full`} /></label></div> : <p className="mt-4 text-sm text-white/60">{selection.length} days selected</p>}
    <div className="mt-5 flex justify-end gap-2">{mode === "days" && <button type="button" className={control} onClick={() => apply(start, end, [])}>Clear selection</button>}<button type="button" className={control} onClick={close}>Cancel</button><button type="button" disabled={mode === "days" ? !selectionValid : !rangeValid} onClick={() => apply(mode === "days" ? selection[0] : first, mode === "days" ? selection[selection.length - 1] : last, mode === "days" ? selection : [])} className="rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-30">Apply dates</button></div>
  </dialog>;
}
