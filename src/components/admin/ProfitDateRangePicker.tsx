"use client";

import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

type Range = { start: string; end: string };
const DAY = 86400000;
const monthStart = (date: string, offset = 0) => new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1+offset,1)).toISOString().slice(0,10);
const shiftDate = (date: string, days: number) => new Date(Date.parse(date)+days*DAY).toISOString().slice(0,10);
const label = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;

/** The normal profit sheet's two-month range selection, with draft/apply behavior. */
export default function ProfitDateRangePicker({value,onChange,minimum,maximum,timeZone}: {
  value:Range; onChange:(range:Range)=>void; minimum:string; maximum:string; timeZone:string;
}) {
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState(value);
  const [month,setMonth]=useState(()=>monthStart(value.end,-1));
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDivElement>(null);
  const end=draft.end||draft.start;
  const valid=validDate(draft.start)&&validDate(end)&&draft.start>=minimum&&end>=draft.start&&end<=maximum&&Date.parse(end)-Date.parse(draft.start)<366*DAY;
  const close=()=>{setOpen(false);trigger.current?.focus();};
  useEffect(()=>{
    if(!open)return;
    dialog.current?.focus();
    const outside=(event:MouseEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
    const keyboard=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();setOpen(false);trigger.current?.focus();}
      if(event.key==='Tab'){
        const nodes=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
        if(!nodes?.length)return;
        const first=nodes[0],last=nodes[nodes.length-1];
        if(event.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    };
    document.addEventListener('mousedown',outside);document.addEventListener('keydown',keyboard);
    return()=>{document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',keyboard);};
  },[open]);
  const choose=(date:string)=>{
    if(!draft.start||draft.end)setDraft({start:date,end:''});
    else setDraft({start:date<draft.start?date:draft.start,end:date<draft.start?draft.start:date});
  };
  const control='rounded-lg border border-white/10 bg-white/5 p-2 text-sm text-white/75 hover:bg-white/10 disabled:opacity-30';
  return <div ref={root} className="relative">
    <p className="mb-1 text-xs text-white/50">Custom Range</p>
    <button ref={trigger} type="button" aria-label="Choose reporting date range" aria-expanded={open} aria-haspopup="dialog" onClick={()=>{setDraft(value);setMonth(monthStart(value.end,-1));setOpen(!open);}} className={`${control} flex items-center gap-2 px-3`}><Calendar size={16}/>{label(value.start)} – {label(value.end)}</button>
    {open&&<div ref={dialog} role="dialog" aria-label="Select date range" aria-modal="true" tabIndex={-1} className="absolute right-0 top-[calc(100%+8px)] z-50 max-h-[80vh] w-[min(680px,calc(100vw-40px))] overflow-y-auto rounded-2xl border border-white/15 bg-[#1A2235] p-4 shadow-2xl max-sm:fixed max-sm:inset-x-5 max-sm:top-24 max-sm:w-auto">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-medium">Custom Range</h2><button type="button" onClick={close} aria-label="Close custom range picker" className={control}><X size={16}/></button></div>
      <div className="mb-3 flex items-center justify-between"><button type="button" aria-label="Previous month" disabled={month<=monthStart(minimum)} onClick={()=>setMonth(monthStart(month,-1))} className={control}><ChevronLeft size={16}/></button><p className="text-sm text-white/75">Select Date Range · {timeZone}</p><button type="button" aria-label="Next month" disabled={monthStart(month,1)>=monthStart(maximum)} onClick={()=>setMonth(monthStart(month,1))} className={control}><ChevronRight size={16}/></button></div>
      <div className="mb-3 grid gap-3 sm:grid-cols-2">{[0,1].map(offset=>{
        const current=monthStart(month,offset),first=new Date(current).getUTCDay();
        return <div key={current}><h3 className="mb-2 text-sm font-medium text-white/75">{new Date(current).toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})}</h3><div className="grid grid-cols-7 gap-1 text-center">
          {['Su','Mo','Tu','We','Th','Fr','Sa'].map(day=><span key={day} className="py-1 text-xs text-white/45">{day}</span>)}
          {Array.from({length:42},(_,i)=>{
            const date=shiftDate(current,i-first),inMonth=date.slice(0,7)===current.slice(0,7),edge=inMonth&&(date===draft.start||date===draft.end),inside=inMonth&&draft.end&&date>draft.start&&date<draft.end;
            return <button key={date} type="button" aria-label={label(date)} aria-pressed={edge} disabled={!inMonth||date<minimum||date>maximum} onClick={()=>choose(date)} className={`h-9 rounded-md text-xs disabled:cursor-not-allowed disabled:opacity-25 ${edge?'bg-[#E9144A] font-semibold text-white':inside?'bg-[#E9144A]/20 text-white':'hover:bg-white/10'}`}>{inMonth?Number(date.slice(8)):''}</button>;
          })}</div></div>;
      })}</div>
      <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs text-white/50">Start Date (type)<input aria-label="Range start date" type="date" min={minimum} max={maximum} value={draft.start} onChange={e=>setDraft({start:e.target.value,end:e.target.value>draft.end?'':draft.end})} className="mt-1 block w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white [color-scheme:dark]"/></label><label className="text-xs text-white/50">End Date (type)<input aria-label="Range end date" type="date" min={draft.start||minimum} max={maximum} value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})} className="mt-1 block w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white [color-scheme:dark]"/></label></div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p aria-live="polite" className="text-xs text-white/60">{validDate(draft.start)?`${label(draft.start)}${validDate(draft.end)?` → ${label(draft.end)}`:' · choose end date'}`:'Choose start date'}{!valid&&' · Choose a valid range of up to 366 days.'}</p><div className="flex gap-2"><button type="button" className={control} onClick={()=>setDraft(value)}>Reset</button><button type="button" disabled={!valid} onClick={()=>{if(valid){onChange({start:draft.start,end});close();}}} className="rounded-lg bg-[#E9144A] px-3 py-2 text-sm font-medium disabled:opacity-40">Apply Range</button></div></div>
    </div>}
  </div>;
}
