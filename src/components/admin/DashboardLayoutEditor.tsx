"use client";
import {useEffect,useState,type DragEvent,type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import {ArrowUp,ArrowDown,GripVertical,Pencil,Check,X,RotateCcw,ChevronRight,DollarSign,Wallet,ShoppingBag,Radar,Tag,FlaskConical,ChartNoAxesCombined,Activity,MessageCircle,Shield} from 'lucide-react';
import {useAdminAccess} from './AdminAccessGate';
import {useAdSource,sourceUrl} from './AcquisitionView';
import {DASHBOARD_CARDS,defaultDashboardLayout,normalizeDashboardLayout,visibleDashboardLayout,moveDashboardCard,moveDashboardGroup,type CardSize} from '@/lib/admin-dashboard-layout';
const icons:Record<string,typeof Shield>={revenue:DollarSign,wallet:Wallet,orders:ShoppingBag,tracking:Radar,pricing:Tag,tests:FlaskConical,analytics:ChartNoAxesCombined,activity:Activity,messages:MessageCircle,shield:Shield};
const tones:Record<string,string>={green:'bg-emerald-400/10 text-emerald-300',cyan:'bg-cyan-400/10 text-cyan-300',rose:'bg-rose-400/10 text-rose-300',blue:'bg-blue-400/10 text-blue-300',violet:'bg-violet-400/10 text-violet-300'};
const widths:Record<CardSize,string>={compact:'col-span-1',standard:'col-span-1 lg:col-span-2',wide:'col-span-1 sm:col-span-2 lg:col-span-4'};
const control='rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-35';
const input='w-full rounded-lg border border-white/15 bg-[#0c1321] px-3 py-2 text-sm text-white outline-none focus:border-primary';
const headers=()=>({'x-admin-session':localStorage.getItem('admin_session_token')||'','Content-Type':'application/json'});
type DragItem={kind:'card'|'group';id:string};
export function DashboardLayoutEditor({systemStatus}:{systemStatus?:ReactNode}){
  const access=useAdminAccess(),router=useRouter(),adSource=useAdSource();
  const [saved,setSaved]=useState(defaultDashboardLayout),[draft,setDraft]=useState(defaultDashboardLayout);
  const [revision,setRevision]=useState(0),[ready,setReady]=useState(false),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[retry,setRetry]=useState(0);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[drag,setDrag]=useState<DragItem|null>(null),[dropTarget,setDropTarget]=useState('');
  useEffect(()=>{
    if(!access?.id)return;
    const controller=new AbortController();setReady(false);setEditing(false);setError('');
    const timer=setTimeout(()=>controller.abort(),10000);let active=true;
    fetch('/api/admin/dashboard-layout',{headers:headers(),cache:'no-store',signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to load layout');if(active){const layout=normalizeDashboardLayout(d.layout);setSaved(layout);setDraft(layout);setRevision(d.revision);setReady(true);}}).catch(()=>{if(active)setError('Could not load your saved layout. The default dashboard is still available. Retry before editing.');}).finally(()=>clearTimeout(timer));
    return()=>{active=false;controller.abort();clearTimeout(timer);};
  },[access?.id,retry]);
  if(!access)return null;
  const layout=editing?draft:saved,visible=visibleDashboardLayout(layout,access);
  const allowedGroups=new Set([...visible.groups,...visibleDashboardLayout(defaultDashboardLayout(),access).groups].map(g=>g.id));
  const groups=editing?layout.groups.filter(g=>allowedGroups.has(g.id)).map(g=>({...g,cards:visible.groups.find(v=>v.id===g.id)?.cards||[]})):visible.groups;
  const reportLink=(href:string)=>(/\/(revenue|tracking|analytics|profit|orders)$/.test(href)?sourceUrl(href,adSource):href);
  function changeCard(id:string,change:Partial<{title:string;description:string;size:CardSize}>){setDraft(d=>({...d,groups:d.groups.map(g=>({...g,cards:g.cards.map(c=>c.id===id?{...c,...change}:c)}))}));}
  function shiftGroup(id:string,direction:number){const index=groups.findIndex(g=>g.id===id),target=direction<0?groups[index-1]?.id:groups[index+2]?.id;setDraft(d=>moveDashboardGroup(d,id,target));setMessage('Workspace moved. Save to keep your changes.');}
  function shiftCard(groupId:string,id:string,direction:number){const cards=groups.find(g=>g.id===groupId)?.cards||[],index=cards.findIndex(c=>c.id===id);const target=direction<0?cards[index-1]?.id:cards[index+2]?.id;setDraft(d=>moveDashboardCard(d,id,groupId,target));setMessage('Card moved. Save to keep your changes.');}
  function startDrag(event:DragEvent,kind:DragItem['kind'],id:string){setDrag({kind,id});event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',id);}
  function drop(event:DragEvent,groupId:string,cardId?:string){event.preventDefault();event.stopPropagation();if(!drag||saving)return;setDraft(d=>drag.kind==='group'?moveDashboardGroup(d,drag.id,groupId):moveDashboardCard(d,drag.id,groupId,cardId));setDrag(null);setDropTarget('');setMessage('Layout updated. Save to keep your changes.');}
  async function save(){setSaving(true);setError('');try{const r=await fetch('/api/admin/dashboard-layout',{method:'PUT',headers:headers(),body:JSON.stringify({layout:normalizeDashboardLayout(draft),revision}),signal:AbortSignal.timeout(15000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to save');setSaved(normalizeDashboardLayout(d.layout));setRevision(d.revision);setEditing(false);setMessage('Your layout is saved for your account.');}catch(e){setError(e instanceof Error?e.message:'Unable to save. Your edits are still here.');}finally{setSaving(false);}}
  return <div>
    <div className="sticky top-3 z-20 mb-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#121a2b]/95 p-4 shadow-lg backdrop-blur">
      <div><p className="text-sm font-medium text-white">{editing?'Make this dashboard yours':'Your workspaces'}</p><p className="mt-1 text-xs text-white/50">{editing?'Drag handles or use arrows to reorder. Changes apply only to your account.':'Personal layout · saved across devices'}</p></div>
      <div className="flex flex-wrap gap-2">{editing?<>
        <button disabled={saving} className={control} onClick={()=>{setDraft(defaultDashboardLayout());setMessage('Default layout restored in preview. Save to apply it.');}}><RotateCcw className="mr-1 inline h-4 w-4"/>Reset layout</button>
        <button disabled={saving} className={control} onClick={()=>{setEditing(false);setDraft(saved);setError('');setMessage('Edits discarded.');}}><X className="mr-1 inline h-4 w-4"/>Cancel</button>
        <button disabled={saving} className={`${control} border-primary/60 bg-primary text-white hover:bg-primary/85`} onClick={()=>void save()}><Check className="mr-1 inline h-4 w-4"/>{saving?'Saving…':'Save layout'}</button>
      </>:<button disabled={!ready} className={control} onClick={()=>{setDraft(structuredClone(saved));setEditing(true);setMessage('');setError('');}}><Pencil className="mr-2 inline h-4 w-4"/>Edit layout</button>}</div>
    </div>
    {error&&<div role="alert" className="mb-5 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4 text-sm text-amber-200">{error}{!editing&&<button className={`${control} ml-3`} onClick={()=>setRetry(n=>n+1)}>Reload saved layout</button>}</div>}
    <p role="status" aria-live="polite" className="mb-3 text-sm text-emerald-300">{message}</p>
    <fieldset disabled={saving} className="min-w-0 space-y-8">
      <legend className="sr-only">Dashboard workspaces</legend>
      {groups.map((group,groupIndex)=><section key={group.id} aria-label={group.title} onDragOver={e=>{if(editing&&drag){e.preventDefault();setDropTarget(group.id);}}} onDrop={e=>drop(e,group.id)} className={`rounded-2xl ${editing?'border border-dashed border-white/15 p-4':''} ${dropTarget===group.id?'ring-2 ring-primary/60':''}`}>
        <div className="mb-4 flex flex-wrap items-center gap-2">{editing?<>
          <button type="button" draggable onDragStart={e=>startDrag(e,'group',group.id)} onDragEnd={()=>{setDrag(null);setDropTarget('');}} title="Drag workspace" aria-label={`Drag ${group.title} workspace`} className={`${control} cursor-grab p-2`}><GripVertical size={16}/></button>
          <label className="min-w-40 flex-1"><span className="sr-only">Workspace name for {group.title}</span><input maxLength={80} value={group.title} className={input} onChange={e=>setDraft(d=>({...d,groups:d.groups.map(g=>g.id===group.id?{...g,title:e.target.value}:g)}))}/></label>
          <button className={`${control} p-2`} disabled={groupIndex===0} aria-label={`Move ${group.title} workspace up`} onClick={()=>shiftGroup(group.id,-1)}><ArrowUp size={16}/></button>
          <button className={`${control} p-2`} disabled={groupIndex===groups.length-1} aria-label={`Move ${group.title} workspace down`} onClick={()=>shiftGroup(group.id,1)}><ArrowDown size={16}/></button>
        </>:<h2 className="text-sm font-semibold tracking-wide text-white/65">{group.title}</h2>}</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {group.cards.map((card,index)=>{const def=DASHBOARD_CARDS.get(card.id)!;const Icon=icons[def.icon]||Shield;const href=reportLink(def.href);return <div key={card.id} data-card-id={card.id} data-card-size={card.size} onDragOver={e=>{if(editing&&drag?.kind==='card'){e.preventDefault();e.stopPropagation();setDropTarget(card.id);}}} onDrop={e=>{if(drag?.kind==='card')drop(e,group.id,card.id);}} className={`${widths[card.size]} min-w-0 ${dropTarget===card.id?'rounded-2xl ring-2 ring-primary':''}`}>
            {editing?<div className="h-full rounded-2xl border border-white/15 bg-[#1A2235] p-4">
              <div className="mb-3 flex items-center gap-2"><button draggable onDragStart={e=>startDrag(e,'card',card.id)} onDragEnd={()=>{setDrag(null);setDropTarget('');}} aria-label={`Drag ${card.title} card`} className={`${control} cursor-grab p-2`}><GripVertical size={16}/></button><Icon size={18} className="text-white/50"/><span className="flex-1"/><button className={`${control} p-2`} disabled={index===0} aria-label={`Move ${card.title} card earlier`} onClick={()=>shiftCard(group.id,card.id,-1)}><ArrowUp size={14}/></button><button className={`${control} p-2`} disabled={index===group.cards.length-1} aria-label={`Move ${card.title} card later`} onClick={()=>shiftCard(group.id,card.id,1)}><ArrowDown size={14}/></button></div>
              <label className="block text-xs text-white/50">Card name<input aria-label={`Name for ${def.title}`} maxLength={80} className={`${input} mt-1`} value={card.title} onChange={e=>changeCard(card.id,{title:e.target.value})}/></label>
              <label className="mt-3 block text-xs text-white/50">Description<textarea aria-label={`Description for ${def.title}`} maxLength={240} rows={2} className={`${input} mt-1 resize-y`} value={card.description} onChange={e=>changeCard(card.id,{description:e.target.value})}/></label>
              <label className="mt-3 block text-xs text-white/50">Size<select aria-label={`Size for ${def.title}`} value={card.size} className={`${input} mt-1`} onChange={e=>changeCard(card.id,{size:e.target.value as CardSize})}><option value="compact">Small</option><option value="standard">Medium</option><option value="wide">Large · full width</option></select></label>
              <label className="mt-3 block text-xs text-white/50">Workspace<select aria-label={`Workspace for ${def.title}`} value={group.id} className={`${input} mt-1`} onChange={e=>setDraft(d=>moveDashboardCard(d,card.id,e.target.value))}>{groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
            </div>:<button type="button" onMouseEnter={()=>router.prefetch(href)} onFocus={()=>router.prefetch(href)} onClick={()=>router.push(href)} className={`group flex h-full w-full items-start gap-3 rounded-2xl border border-white/10 bg-[#1A2235] text-left text-white transition-colors hover:border-primary/50 hover:bg-[#202a40] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${card.size==='compact'?'p-4':'p-6'}`}>
              <span className={`shrink-0 rounded-xl p-2.5 ${tones[def.tone]}`}><Icon className={card.size==='compact'?'h-5 w-5':'h-6 w-6'}/></span><span className="min-w-0 flex-1 break-words"><span className={`block font-semibold ${card.size==='compact'?'text-sm':'text-lg'}`}>{card.title}</span><span className="mt-1 block text-sm leading-relaxed text-white/50">{card.description}</span>{card.id==='system-status'&&systemStatus}</span><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-white/30 group-hover:text-primary"/>
            </button>}
          </div>;})}
        </div>{editing&&!group.cards.length&&<p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-white/40">Drop a card here or choose this workspace from a card’s menu.</p>}
      </section>)}
    </fieldset>
  </div>;
}
