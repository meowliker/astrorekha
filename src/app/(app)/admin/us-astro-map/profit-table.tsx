"use client";
import {useState} from "react";
import {ArrowUpDown, Download} from "lucide-react";
import {DraggableProfitTable,ProfitColumnRow,ProfitColumnHeader} from "@/components/admin/DraggableProfitTable";
import {profitPanelColumns,profitPanelValue,summarizeProfitColumn,type ProfitPanelColumnKey} from "@/lib/profit-panel-display";
import {profitRow,istDateTime,type MapDaily} from "@/lib/astro-map/admin-metrics";
import {money} from "@/lib/astro-map/catalog";
const columns=profitPanelColumns(true);
export function MapProfitTable({daily}:{daily:MapDaily[]}) {
 const [roas,setRoas]=useState("all"),[sort,setSort]=useState<{key:ProfitPanelColumnKey;asc:boolean}>({key:"date",asc:true});
 const rows=daily.map(profitRow).filter(r=>roas==="all"||(roas==="positive"&&r.roas!==null&&r.roas>1)||(roas==="negative"&&r.roas!==null&&r.roas<=1)||(roas==="noads"&&r.adsInr===0)||(roas==="unavailable"&&r.roas===null)).sort((a,b)=>{
  const x=profitPanelValue(a,sort.key),y=profitPanelValue(b,sort.key);if(x===null)return y===null?0:1;if(y===null)return -1;const n=typeof x==="string"?x.localeCompare(String(y)):x-Number(y);return sort.asc?n:-n;
 });
 const display=(key:ProfitPanelColumnKey,v:number|string|null)=>v===null?"—":key==="date"?new Date(`${v}T00:00:00Z`).toLocaleDateString("en-US",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):key==="day"?["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][Number(v)]:["orders","bundles"].includes(key)?String(v):key==="roas"?`${Number(v).toFixed(2)}×`:key==="margin"?`${Number(v).toFixed(1)}%`:money(Number(v));
 function exportCsv(){const csv=[columns.map(c=>c.label),...rows.map(r=>columns.map(c=>display(c.key,profitPanelValue(r,c.key))))].map(row=>row.map(v=>`"${v.replaceAll('"','""')}"`).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement('a');a.href=url;a.download='Astro-Map-Profit.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Astro Map Profit Sheet</h2><p className="mt-1 text-xs text-white/50">Reporting day: 11:30 AM IST – 11:29 AM IST the next day. USD.</p></div><div className="flex gap-3"><select aria-label="ROAS Filter" className="rounded-lg border border-white/10 bg-[#1A2235] px-3 py-2 text-sm" value={roas} onChange={e=>setRoas(e.target.value)}><option value="all">All</option><option value="positive">Profitable (ROAS &gt; 1)</option><option value="negative">Loss (ROAS ≤ 1)</option><option value="noads">No Ads</option><option value="unavailable">ROAS unavailable</option></select><button className="flex items-center gap-2 rounded-lg border border-white/10 px-3 text-sm" onClick={exportCsv}><Download size={15}/>Export CSV</button></div></div>
  <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#1A2235]"><DraggableProfitTable preferenceKey="us-astro-map" columnIds={columns.map(c=>c.key)} className="w-full min-w-[1500px] text-sm"><caption className="sr-only">Astro Map daily revenue and profit</caption>
   <thead className="bg-white/5 text-xs text-white/60"><ProfitColumnRow>{columns.map(c=><ProfitColumnHeader columnId={c.key} key={c.key} aria-sort={sort.key===c.key?sort.asc?"ascending":"descending":"none"} className="px-4 py-5 font-medium"><button onClick={()=>setSort({key:c.key,asc:sort.key===c.key?!sort.asc:true})} className="flex items-center gap-2 whitespace-nowrap">{c.label}<ArrowUpDown size={13}/></button></ProfitColumnHeader>)}</ProfitColumnRow></thead>
   <tbody>{rows.map(row=><ProfitColumnRow key={row.date} className="border-b border-white/10 odd:bg-white/[.025] hover:bg-white/[.045]">{columns.map(c=><td key={c.key} className={`whitespace-nowrap px-4 py-4 ${c.key==='profit'?(row.profit??0)<0?'text-red-300':'text-emerald-400':'text-white/75'}`}>{display(c.key,profitPanelValue(row,c.key))}</td>)}</ProfitColumnRow>)}</tbody>
   <tfoot className="bg-white/5 font-medium"><ProfitColumnRow>{columns.map(c=>{const sum=summarizeProfitColumn(rows,c.key);return <td key={c.key} className="whitespace-nowrap px-4 py-5">{c.key==='date'?'Total':c.key==='day'?'':display(c.key,sum.missingDays ? null : sum.value)}</td>;})}</ProfitColumnRow></tfoot>
  </DraggableProfitTable></div>
  {!rows.length&&<p className="py-5 text-center text-sm text-white/50">No dates match this filter.</p>}
  <p className="text-xs leading-relaxed text-white/50">Profit = revenue after refunds − ad spend, matching the other US profit sheets. Profit % = profit ÷ revenue. ROAS = revenue ÷ ad spend. Refunds here restate the original sale date. Unknown costs and balances are never treated as zero.</p>
  {daily.some(d=>d.syncedAt)&&<p className="text-xs text-white/40">Last Meta sync: {istDateTime(daily.map(d=>d.syncedAt).filter(Boolean).sort().at(-1))}</p>}
 </section>;
}
