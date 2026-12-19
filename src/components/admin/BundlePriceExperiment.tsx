'use client';
import {useCallback,useEffect,useRef,useState, type ComponentType} from 'react';
import {Button} from '@/components/ui/button';
import {ArrowLeft,ChevronRight,Eye,UserCheck,ShoppingCart,IndianRupee,RefreshCw,Play,Pause,Settings} from 'lucide-react';
type Variant={gateway_visitors?:number;failed?:number;unconfirmed?:number;pending?:number;fulfilling?:number;excluded?:number;variant:string;assigned:number;exposures:number;checkout_visitors:number;checkout_attempts:number;buyers:number;paid_orders:number;revenue_minor:number};
type Attribution={buyers?:number;checkout_visitors?:number;variant:string;source:string;campaign_id:string;campaign:string;adset_id:string;adset:string;ad_id:string;ad:string;checkout_attempts:number;paid_orders:number;revenue_minor:number};
type BundlePurchases={variant:string;bundle_id:string;buyers:number;paid_orders:number;revenue_minor:number|null};
type Data={canManage?:boolean;blocker?:string|null;config:{updated_at?:string;started_at?:string|null;status:string;b_percent:number;winner?:string|null};currentPrices:Record<string,number>;newPrices:Record<string,number>;stats:{bundles?:BundlePurchases[];variants:Variant[];attribution:Attribution[];daily:{day:string;checkout_visitors?:number;checkout_attempts?:number;paid_orders?:number;revenue_minor?:number;variant:string;assigned:number;exposures:number;buyers:number}[]}};
const money=(minor:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(minor/100);
const rate=(n:number,d:number)=>d?`${(n/d*100).toFixed(2)}%`:'—';
const panel='bg-card/50 backdrop-blur-sm border border-border rounded-xl p-6 mb-6';
const field='w-full px-3 py-2 bg-background border border-border rounded-lg';
const names:Record<string,string>={'palm-reading':'Palm Reading','palm-birth':'Palm + Birth Chart','palm-birth-sketch':'Palm + Birth Chart + Soulmate Sketch + Future Partner Report'};
const empty=(variant:string):Variant=>({variant,assigned:0,exposures:0,checkout_visitors:0,checkout_attempts:0,buyers:0,paid_orders:0,revenue_minor:0});
function presetDates(preset:string){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const day=new Date(`${today}T00:00:00Z`),start=new Date(day),end=new Date(day);
 if(preset==='yesterday'){start.setUTCDate(start.getUTCDate()-1);end.setUTCDate(end.getUTCDate()-1);}
 if(preset.startsWith('last_'))start.setUTCDate(start.getUTCDate()-Number(preset.slice(5))+1);
 if(preset==='this_month')start.setUTCDate(1);
 return preset==='all'?{start:'',end:''}:{start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
function MetricCard({title,value,subtitle,icon:Icon,color}:{title:string;value:string;subtitle:string;icon:ComponentType<{className?:string}>;color:string}){
 return <div className="bg-card/50 backdrop-blur-sm border border-border rounded-xl p-4 min-w-0"><div className="flex items-center justify-between mb-3 gap-2"><p className="text-sm text-muted-foreground">{title}</p><Icon className={`w-4 h-4 shrink-0 ${color}`}/></div><p className="text-2xl font-bold break-words">{value}</p><p className="text-xs text-muted-foreground mt-1">{subtitle}</p></div>;
}
export default function BundlePriceExperiment({gateway=false,summary=false,onOpen,onBack,refreshKey=0}:{gateway?:boolean;summary?:boolean;onOpen?:()=>void;onBack?:()=>void;refreshKey?:number}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[split,setSplit]=useState(30),[editing,setEditing]=useState(false);
 const [start,setStart]=useState(''),[end,setEnd]=useState(''),[preset,setPreset]=useState('all'),[applied,setApplied]=useState({start:'',end:''});
 const requestId=useRef(0);
 const [finishing,setFinishing]=useState(false);
 const [winner,setWinner]=useState('');
 const endpoint=gateway?'/api/admin/gateway-test':'/api/admin/bundle-price-test';
 const title=gateway?'Gateway test · Fastrr vs Pine Labs':'Bundle price test';
 const gatewayName=(v:string)=>v==='A'?'Fastrr (Airpay)':'Pine Labs';
 const canManage=!gateway||data?.canManage;
 const statusLabel=data?.config.status==='active'?'Active':data?.config.status==='completed'?
   (gateway?('Completed'+(data.config.winner?' · Winner '+data.config.winner:'')):'Completed · Winner B'):'Paused';

 const load=useCallback(async()=>{const id=++requestId.current;setLoading(true);setError('');try{const r=await fetch(`${endpoint}?${new URLSearchParams({...(applied.start?{start:applied.start}:{}),...(applied.end?{end:applied.end}:{})})}`,{cache:'no-store'});const d=await r.json();if(!r.ok)throw new Error(d.error);if(id===requestId.current){setData(d);setSplit(d.config.b_percent);}}catch(e){if(id===requestId.current){setData(null);setError(e instanceof Error?e.message:'Unable to load experiment');}}finally{if(id===requestId.current)setLoading(false)}},[applied,endpoint]);
 useEffect(()=>{const requests=requestId;void load();return()=>{requests.current++}},[load,refreshKey]);
 async function save(status:string,bPercent:number){setBusy(true);setError('');try{const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,bPercent,...(gateway?{version:data?.config.updated_at,winner:winner||null}:{})})});const d=await r.json();if(!r.ok)throw new Error(d.error);setEditing(false);setFinishing(false);await load();}catch(e){setError(e instanceof Error?e.message:'Unable to save experiment')}finally{setBusy(false)}}
 function applyRange(){if(start&&end&&start>end){setError('Start date must be on or before end date.');return;}setApplied({start,end});}
 if(summary){
  const variants=data?.stats.variants||[];
  const a=variants.find(v=>v.variant==='A'),b=variants.find(v=>v.variant==='B');
  return <button type="button" onClick={onOpen} aria-label={`Open ${title}`} className="w-full text-left bg-card/50 backdrop-blur-sm border border-border rounded-xl p-6 mb-4 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors">
   <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
    <div className="flex items-center gap-4"><span aria-hidden="true" className={`w-3 h-3 shrink-0 rounded-full ${data?.config.status==='active'?'bg-green-500':data?.config.status==='paused'?'bg-yellow-500':'bg-gray-500'}`}/><div><h3 className="font-semibold">{title}</h3><p className="text-sm text-muted-foreground">{data?`${100-data.config.b_percent}% / ${data.config.b_percent}% split · ${statusLabel}`:error?'Unable to load summary · Open to retry':'Loading summary…'}</p></div></div>
    <div className="flex items-center justify-between sm:justify-end gap-6">
     {data&&<><div className="text-right"><p className="text-sm text-muted-foreground">{gateway?"Checkout visitors":"Visitors"}</p><p className="font-semibold">{variants.reduce((n,v)=>n+(gateway?v.checkout_visitors:v.assigned),0).toLocaleString()}</p></div><div className="text-right"><p className="text-sm text-muted-foreground">Buyers</p><p className="font-semibold">{variants.reduce((n,v)=>n+v.buyers,0).toLocaleString()}</p></div><div className="text-right"><p className="text-sm text-muted-foreground">{gateway?"Completion A vs B":"A vs B"}</p><p className="font-semibold"><span className="text-blue-400">{rate(a?.buyers||0,(gateway?a?.checkout_visitors:a?.assigned)||0)}</span> / <span className="text-purple-400">{rate(b?.buyers||0,(gateway?b?.checkout_visitors:b?.assigned)||0)}</span></p></div></>}
     <ChevronRight aria-hidden="true" className="w-5 h-5 shrink-0 text-muted-foreground"/>
    </div>
   </div>
  </button>;
 }

 const variants=['A','B'].map(v=>data?.stats.variants.find(row=>row.variant===v)||empty(v));
 const metrics:{label:string;value:(v:Variant)=>string}[]=[
  ...(gateway?[
   {label:'Checkout completion rate',value:(v:Variant)=>rate(v.buyers,v.checkout_visitors)},
   {label:'Checkout visitors without a purchase',value:(v:Variant)=>(v.checkout_visitors-v.buyers).toLocaleString()},
   {label:'Actual share of assigned visitors',value:(v:Variant)=>rate(v.assigned,variants.reduce((n,x)=>n+x.assigned,0))},
  ]:[]),
  {label:'Assigned visitors',value:v=>v.assigned.toLocaleString()},
  {label:'Paywall views (unique)',value:v=>v.exposures.toLocaleString()},
  {label:'Conversions (unique buyers)',value:v=>v.buyers.toLocaleString()},
  {label:'Conversion rate',value:v=>rate(v.buyers,v.assigned)},
  {label:'Checkout visitors',value:v=>v.checkout_visitors.toLocaleString()},
  {label:'Checkout rate',value:v=>rate(v.checkout_visitors,v.assigned)},
  {label:'Checkout attempts',value:v=>v.checkout_attempts.toLocaleString()},
  ...(gateway?[
    {label:'Visitors with a gateway order',value:(v:Variant)=>v.gateway_visitors?.toLocaleString()??'—'},
    {label:'Failed or cancelled attempts',value:(v:Variant)=>v.failed?.toLocaleString()??'—'},
    {label:'Pending at gateway',value:(v:Variant)=>v.pending?.toLocaleString()??'—'},
    {label:'Gateway order unconfirmed',value:(v:Variant)=>v.unconfirmed?.toLocaleString()??'—'},
    {label:'Awaiting fulfilment',value:(v:Variant)=>v.fulfilling?.toLocaleString()??'—'},
    {label:'Duplicate or missing capture ID',value:(v:Variant)=>v.excluded?.toLocaleString()??'—'},
    {label:'Paid orders / attempts',value:(v:Variant)=>rate(v.paid_orders,v.checkout_attempts)},
  ]:[]),
  {label:'Paid orders',value:v=>v.paid_orders.toLocaleString()},
  {label:'Gross bundle revenue',value:v=>money(v.revenue_minor)},
  {label:'Revenue / assigned visitor',value:v=>v.assigned?money(v.revenue_minor/v.assigned):'—'},
  {label:'Average order value',value:v=>v.paid_orders?money(v.revenue_minor/v.paid_orders):'—'},
 ];
 return <>
  <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
   <div className="flex items-center gap-4"><Button variant="ghost" size="icon" aria-label="Back to A/B tests" onClick={onBack}><ArrowLeft className="w-5 h-5"/></Button><div><h1 className="text-2xl font-bold">{title}</h1><p className="text-sm text-muted-foreground">{gateway?'Normal India bundle paywall · Google excluded · Same prices and URL':'Current prices vs ₹729 / ₹999 / ₹1,769 before GST'}</p><p className="text-xs text-muted-foreground">Applied cohort: {applied.start||'All dates'}{applied.end?` → ${applied.end}`:applied.start?' → now':''} · Midnight IST</p></div></div>
   {data&&<div className="flex flex-wrap items-center gap-2"><span className={`px-3 py-1 rounded-full text-xs font-medium ${data.config.status==='active'?'bg-green-500/20 text-green-400':'bg-yellow-500/20 text-yellow-400'}`}>{statusLabel}</span>{canManage&&data.config.status!=='completed'&&<Button variant="outline" size="sm" disabled={busy||loading||editing||finishing||!!(gateway&&data.blocker&&data.config.status!=='active')} onClick={()=>save(data.config.status==='active'?'paused':'active',data.config.b_percent)}>{data.config.status==='active'?<Pause className="w-4 h-4 mr-2"/>:<Play className="w-4 h-4 mr-2"/>}{data.config.status==='active'?'Pause':gateway&&!data.config.started_at?'Start test':'Resume'}</Button>} {gateway&&canManage&&data.config.status==='paused'&&data.config.started_at&&<Button variant="outline" size="sm" disabled={busy||loading||editing} onClick={()=>setFinishing(true)}>Complete test</Button>}<Button variant="outline" size="sm" aria-label="Refresh analytics"  onClick={load} disabled={loading}><RefreshCw className={`w-4 h-4 ${loading?'animate-spin':''}`}/></Button></div>}
  </div>
  {gateway&&data?.config.status==='paused'&&!data.blocker&&<p className="mb-4 text-sm text-muted-foreground">Before starting, confirm Pine Labs is accepting live payments. Starting routes new eligible checkouts to both gateways.</p>}
  {gateway&&data?.blocker&&<p role="alert" className="mb-4 text-amber-400">{data.blocker}</p>}
  {gateway&&data&&finishing&&<section className={panel}><h2 className="text-lg font-semibold">Complete gateway test</h2><p className="text-sm my-3">This permanently closes the test. The active gateway stays unchanged.</p><select aria-label="Winner" className={field} value={winner} onChange={e=>setWinner(e.target.value)}><option value="">No winner</option><option value="A">A · Fastrr</option><option value="B">B · Pine Labs</option></select><div className="flex gap-3 mt-4"><Button variant="outline" onClick={()=>setFinishing(false)}>Cancel</Button><Button disabled={busy} onClick={()=>save('completed',data.config.b_percent)}>Confirm completion</Button></div></section>}
  {error&&<p role="alert"  className="text-red-400 mb-6">{error}</p>}
  {!data&&<p role="status" className="text-muted-foreground">{error?'Test data unavailable.':'Loading test data…'} <Button variant="outline" onClick={load} disabled={loading}>Retry</Button></p>}
  {data&&<>
   <section className={panel}><h2 className="text-lg font-semibold mb-4">Date Range Filter</h2><div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
    <label className="text-sm"><span className="text-muted-foreground block mb-1">Range Preset</span><select className={field} value={preset} onChange={e=>{const p=e.target.value;setPreset(p);if(p!=='custom'){const r=presetDates(p);setStart(r.start);setEnd(r.end)}}}><option value="all">Since Test Start</option><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="last_7">Last 7 Days</option><option value="last_14">Last 14 Days</option><option value="last_30">Last 30 Days</option><option value="this_month">This Month</option><option value="custom">Custom (Calendar)</option></select></label>
    <label className="text-sm"><span className="text-muted-foreground block mb-1">Start Date</span><input type="date" className={field} value={start} onChange={e=>{setStart(e.target.value);setPreset('custom')}}/></label>
    <label className="text-sm"><span className="text-muted-foreground block mb-1">End Date</span><input type="date" className={field} value={end} onChange={e=>{setEnd(e.target.value);setPreset('custom')}}/></label>
    <Button disabled={loading} onClick={applyRange}>Apply</Button><Button variant="outline" disabled={loading} onClick={()=>{setStart('');setEnd('');setPreset('all');setApplied({start:'',end:''})}}>Clear</Button>
   </div><p className="text-xs text-muted-foreground mt-3">Dates select visitors first assigned during midnight–11:59 PM IST. Their verified purchases are counted through now.</p></section>
   <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3 mb-4"><h2 className="text-lg font-semibold">Traffic Split</h2>{editing?<div className="flex gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={()=>{setSplit(data.config.b_percent);setEditing(false)}}>Cancel</Button><Button size="sm" disabled={busy||!Number.isInteger(split)||split<(gateway?1:0)||split>(gateway?99:100)} onClick={()=>save(data.config.status,split)}>Save</Button></div>:<Button variant="outline" size="sm" disabled={!canManage||finishing||loading||busy||data.config.status==='completed'} onClick={()=>setEditing(true)}><Settings className="w-4 h-4 mr-2"/>Edit Weights</Button>}</div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{['A','B'].map(v=><div key={v} className={`rounded-lg p-4 border ${v==='A'?'bg-blue-500/10 border-blue-500/30':'bg-purple-500/10 border-purple-500/30'}`}><div className="flex items-center justify-between mb-2 gap-3"><span className="font-medium">Variant {v}</span>{editing?<label className="text-sm">Traffic (%)<input aria-label={`Variant ${v} traffic percentage`} type="number" min={gateway?1:0} max={gateway?99:100} step={1} value={v==='A'?100-split:split} onChange={e=>setSplit(v==='A'?100-Number(e.target.value):Number(e.target.value))} className={`${field} mt-1 max-w-28`}/></label>:<span className={`text-2xl font-bold ${v==='A'?'text-blue-400':'text-purple-400'}`}>{v==='A'?100-data.config.b_percent:data.config.b_percent}%</span>}</div><p className="text-xs text-muted-foreground">{gateway?gatewayName(v):v==='A'?'Variant A prices':'Variant B prices'} · Same bundle-pricing URL</p>{!gateway&&<p className="text-xs text-muted-foreground mt-1">{Object.values(v==='A'?data.currentPrices:data.newPrices).map(p=>money(p*100)).join(' / ')} before GST</p>}</div>)}</div>
    <p className="text-xs text-muted-foreground mt-3">{gateway?'New visitors are assigned randomly. Returning browsers keep their group during the test. While paused, new checkouts use the active gateway. Existing orders keep their original gateway.':'Split changes affect new visitors only. Returning visitors keep their assigned prices while paused. Completed tests use standard prices.'}</p>
   </section>
   {variants.map(v=><section className="mb-6" key={v.variant}><h2 className="text-lg font-semibold mb-4 flex items-center gap-2"><span className={`w-3 h-3 rounded-full ${v.variant==='A'?'bg-blue-500':'bg-purple-500'}`}/>Variant {v.variant} - {gateway?gatewayName(v.variant):v.variant==='A'?'Variant A Prices':'Variant B Prices'}</h2><div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
    <MetricCard title="Paywall Views" value={v.exposures.toLocaleString()} subtitle={`${v.assigned.toLocaleString()} assigned visitors`} icon={Eye} color={v.variant==='A'?'text-blue-400':'text-purple-400'}/>
    {gateway?<MetricCard title="Completed checkouts" value={v.buyers.toLocaleString()} subtitle={`${rate(v.buyers,v.checkout_visitors)} of checkout visitors · ${v.paid_orders} paid orders`} icon={UserCheck} color="text-green-400"/>:<MetricCard title="Conversions" value={v.buyers.toLocaleString()} subtitle={`${rate(v.buyers,v.assigned)} of assigned visitors · ${v.paid_orders} paid orders`} icon={UserCheck} color="text-green-400"/>}
    <MetricCard title="Checkout Visitors" value={v.checkout_visitors.toLocaleString()} subtitle={`${rate(v.checkout_visitors,v.assigned)} checkout rate`} icon={ShoppingCart} color="text-orange-400"/>
    <MetricCard title="Revenue" value={money(v.revenue_minor)} subtitle={`${v.assigned?money(v.revenue_minor/v.assigned):'—'} per assigned visitor`} icon={IndianRupee} color="text-emerald-400"/>
   </div></section>)}
   <section className={panel}>
    <h2 id="bundle-purchases-heading" className="text-lg font-semibold mb-4">Bundles purchased</h2>
    {data.stats.bundles ? <div className="overflow-x-auto"><table aria-labelledby="bundle-purchases-heading" className="w-full text-sm">
     <thead><tr className="border-b border-border"><th scope="col" className="w-1/2 py-3 px-4 text-left font-medium text-muted-foreground">Bundle</th><th scope="col" className="w-1/4 py-3 px-4 text-center font-medium text-blue-400">Variant A</th><th scope="col" className="w-1/4 py-3 px-4 text-center font-medium text-purple-400">Variant B</th></tr></thead>
     <tbody>{Object.entries(names).map(([id,name])=><tr key={id} className="border-b border-border/50">
      <th scope="row" className="py-3 px-4 text-left font-normal">{name}</th>
      {variants.map(v=>{
       const bundle=data.stats.bundles?.find(row=>row.variant===v.variant&&row.bundle_id===id);
       return <td key={v.variant} className="py-3 px-4 text-center"><span className={`block font-semibold whitespace-nowrap ${v.variant==='A'?'text-blue-400':'text-purple-400'}`}>{bundle ? `${bundle.buyers.toLocaleString()} ${bundle.buyers===1?'buyer':'buyers'}` : '—'}</span><span className="block text-xs text-muted-foreground whitespace-nowrap mt-1">{bundle ? `${bundle.paid_orders.toLocaleString()} paid ${bundle.paid_orders===1?'order':'orders'}` : 'Unavailable'}</span><span className="block text-sm font-medium whitespace-nowrap mt-2">{bundle?.revenue_minor!=null ? money(bundle.revenue_minor) : '—'} <span className="text-xs font-normal text-muted-foreground">revenue</span></span></td>;
      })}
     </tr>)}</tbody>
    </table></div> : <p className="text-sm text-muted-foreground">Bundle breakdown unavailable. Refresh to retry.</p>}
    <p className="text-xs text-muted-foreground mt-3">Verified purchases for the selected visitor cohort. Buyers are unique per bundle; a visitor who buys different bundles appears under each. Revenue includes GST, before refunds and fees.</p>
   </section>
   <section className={panel}><h2 className="text-lg font-semibold mb-4">Side-by-Side Comparison</h2><div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-border"><th className="text-left py-3 px-4 text-sm font-medium text-muted-foreground">Metric</th><th className="text-center py-3 px-4 text-sm font-medium text-blue-400">Variant A</th><th className="text-center py-3 px-4 text-sm font-medium text-purple-400">Variant B</th></tr></thead><tbody>{metrics.map(m=><tr className="border-b border-border/50" key={m.label}><td className="py-3 px-4 text-sm">{m.label}</td>{variants.map(v=><td key={v.variant} className="py-3 px-4 text-sm text-center whitespace-nowrap">{m.value(v)}</td>)}</tr>)}</tbody></table></div><p className="text-xs text-muted-foreground mt-3">{gateway?'Checkout starts when an order is saved. Completion counts unique buyers with a verified, fulfilled payment divided by unique checkout visitors. Retries add attempts. Pending orders can still complete.':'Conversion rate is unique buying visitors ÷ assigned visitors. Paywall views are deduplicated. Unequal traffic splits mean raw totals alone do not establish a winner; no statistical winner is calculated here.'}</p></section>
   <section className={panel}><h2 className="text-lg font-semibold mb-4">Funnel Decision Summary</h2><div className="grid grid-cols-1 md:grid-cols-2 gap-4">{variants.map(v=><div key={v.variant} className={`rounded-lg border p-4 ${v.variant==='A'?'border-blue-500/30 bg-blue-500/5':'border-purple-500/30 bg-purple-500/5'}`}><p className={`text-sm font-semibold mb-3 ${v.variant==='A'?'text-blue-300':'text-purple-300'}`}>Variant {v.variant} ({gateway?gatewayName(v.variant):v.variant==='A'?'Variant A Prices':'Variant B Prices'})</p><div className="grid grid-cols-2 gap-3 text-sm">{metrics.filter(m=>['Checkout completion rate','Checkout visitors without a purchase','Assigned visitors','Conversions (unique buyers)','Checkout visitors','Paid orders','Gross bundle revenue','Revenue / assigned visitor'].includes(m.label)).map(m=><div key={m.label}><p className="text-muted-foreground">{m.label}</p><p className="text-lg font-semibold break-words">{m.value(v)}</p></div>)}</div></div>)}</div><p className="text-xs text-muted-foreground mt-3">Normal India bundles only. Revenue includes GST, before refunds and fees. Coupons and add-ons are excluded. Purchases come from payment records; a visitor is one browser identity.</p></section>
   {!gateway&&<section className={panel}><h2 className="text-lg font-semibold mb-4">Bundle Prices</h2><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b border-border"><th className="p-3">Bundle</th><th className="p-3 text-blue-400">A · Base / with GST</th><th className="p-3 text-purple-400">B · Base / with GST</th></tr></thead><tbody>{Object.entries(data.newPrices).map(([id,p])=><tr key={id} className="border-b border-border/50"><td className="p-3">{names[id]||id}</td><td className="p-3 whitespace-nowrap">{money(data.currentPrices[id]*100)} / {money(Math.round(data.currentPrices[id]*118))}</td><td className="p-3 whitespace-nowrap">{money(p*100)} / {money(Math.round(p*118))}</td></tr>)}</tbody></table></div></section>}
<section className={panel}>
   <details className="mb-4"><summary className="cursor-pointer font-semibold">Campaign, ad-set and ad breakdown</summary><p className="text-xs text-muted-foreground my-2">Saved order attribution only. Missing tags remain unattributed; no campaign or ad is guessed. Counts are checkout attempts and verified paid orders, not platform-attributed conversions.</p><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Variant','Source','Campaign / ID','Ad set / ID','Ad / ID',...(gateway?['Visitors','Buyers','Completion']:[]),'Checkouts','Paid','Revenue'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{data.stats.attribution.map((r,i)=><tr key={i} className="border-t border-border"><td className="p-2">{r.variant}</td><td>{r.source}</td><td>{r.campaign}<small className="block">{r.campaign_id}</small></td><td>{r.adset||'Unknown'}<small className="block">{r.adset_id}</small></td><td>{r.ad||'Unknown'}<small className="block">{r.ad_id}</small></td>{gateway&&<><td>{r.checkout_visitors}</td><td>{r.buyers}</td><td>{rate(r.buyers||0,r.checkout_visitors||0)}</td></>}<td>{r.checkout_attempts}</td><td>{r.paid_orders}</td><td>{money(r.revenue_minor)}</td></tr>)}</tbody></table>{!data.stats.attribution.length&&<p className="py-3">No checkout data yet.</p>}</div></details>
   <details className="mb-4"><summary className="cursor-pointer font-semibold">Daily visitor cohorts</summary><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['IST date','Variant','Assigned','Viewed',...(gateway?['Checkout visitors','Attempts']:[]),'Buyers',...(gateway?['Completion','Paid orders','Revenue']:[])].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{data.stats.daily.map(r=><tr key={r.day+r.variant}>{[r.day,r.variant,r.assigned,r.exposures,...(gateway?[r.checkout_visitors,r.checkout_attempts]:[]),r.buyers,...(gateway?[rate(r.buyers,r.checkout_visitors||0),r.paid_orders,money(r.revenue_minor||0)]:[])].map((c,i)=><td className="p-2" key={i}>{c}</td>)}</tr>)}</tbody></table></div></details>
</section>
</>}
</>;
}
