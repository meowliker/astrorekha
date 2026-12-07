'use client';
import { Info } from 'lucide-react';
import { useId, useRef, useState, useEffect } from 'react';
export default function PlatformFeeDetail({date, knownMinor=0, commissionMinor=0, note,currency='INR'}:{date:string;knownMinor?:number;commissionMinor?:number;note?:string;currency?:string}) {
 const [open,setOpen]=useState(false),dialog=useRef<HTMLDialogElement>(null),id=useId();
 const money=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(n/100);
 useEffect(()=>{if(open){const element=dialog.current;element?.showModal();return()=>element?.close();}},[open]);
 return <><button type="button" aria-label={`Platform fee details for ${date}`} onClick={()=>setOpen(true)} className="ml-1 inline-flex text-white/45 hover:text-white"><Info size={16}/></button>
 {open&&<dialog ref={dialog} aria-labelledby={id} onCancel={()=>setOpen(false)} className="max-w-[95vw] w-[520px] rounded-2xl border border-white/15 bg-[#1A2235] p-5 text-left text-white backdrop:bg-black/70">
 <div className="flex justify-between gap-4"><h2 id={id} className="font-semibold">Platform fee · {date}</h2><button onClick={()=>setOpen(false)} aria-label="Close platform fee details">×</button></div>
 <dl className="my-4 text-sm"><div className="flex justify-between gap-4"><dt>Fastrr commission, including GST</dt><dd>{money(commissionMinor)}</dd></div><div className="mt-2 flex justify-between gap-4"><dt>Known / calculated fees</dt><dd>{money(knownMinor)}</dd></div></dl>
 {note&&<p className="text-sm text-white/65 whitespace-normal">{note}</p>}</dialog>}</>;
}
