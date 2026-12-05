"use client";
import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type ReactNode,type CSSProperties} from 'react';
import {useRouter} from 'next/navigation';
import {GripVertical,Pencil,Check,X,RotateCcw,ChevronRight,DollarSign,Wallet,ShoppingBag,Radar,Tag,FlaskConical,ChartNoAxesCombined,Activity,MessageCircle,Shield,LogOut,MoveDiagonal2} from 'lucide-react';
import {useAdminAccess} from './AdminAccessGate';
import {useAdSource,sourceUrl} from './AcquisitionView';
import {DASHBOARD_CARDS,CARD_SIZES,dashboardSizeForWidth,defaultDashboardLayout,normalizeDashboardLayout,visibleDashboardLayout,moveDashboardCard,moveDashboardGroup,dashboardGrid,dashboardCardSpan,canPlaceDashboardCard,placeDashboardCard,type GridColumns,type GridSlot,type CardSize,type LayoutCard} from '@/lib/admin-dashboard-layout';
const icons:Record<string,typeof Shield>={revenue:DollarSign,wallet:Wallet,orders:ShoppingBag,tracking:Radar,pricing:Tag,tests:FlaskConical,analytics:ChartNoAxesCombined,activity:Activity,messages:MessageCircle,shield:Shield};
const tones:Record<string,string>={green:'bg-emerald-400/10 text-emerald-300',cyan:'bg-cyan-400/10 text-cyan-300',rose:'bg-rose-400/10 text-rose-300',blue:'bg-blue-400/10 text-blue-300',violet:'bg-violet-400/10 text-violet-300'};
const gridPlacement='[grid-row:var(--row-1)] [grid-column:var(--col-1)] sm:[grid-row:var(--row-2)] sm:[grid-column:var(--col-2)] lg:[grid-row:var(--row-4)] lg:[grid-column:var(--col-4)]';
const sizeNames:Record<CardSize,string>={compact:'Small',standard:'Medium',large:'Large',wide:'Full width'};
const control='rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-35';
const handle='touch-none rounded text-white/35 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';
const headers=()=>({'x-admin-session':localStorage.getItem('admin_session_token')||'','Content-Type':'application/json'});
function InlineText({value,label,multiline=false,className,onChange}:{value:string;label:string;multiline?:boolean;className:string;onChange:(value:string)=>void}){
  const [active,setActive]=useState(false),[text,setText]=useState(value);
  const finish=()=>{onChange(text.trim()||value);setActive(false);};
  if(!active)return <button type="button" aria-label={`Edit ${label}`} onClick={()=>{setText(value);setActive(true);}} className={`block w-full cursor-text rounded text-left hover:bg-white/5 focus-visible:outline focus-visible:outline-primary ${className}`}>{value}</button>;
  const props={autoFocus:true,'aria-label':label,value:text,maxLength:multiline?240:80,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setText(e.target.value),onBlur:finish,onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setActive(false);}else if(e.key==='Enter'&&(!multiline||!e.shiftKey)){e.preventDefault();finish();}},className:`block w-full min-w-0 rounded bg-white/5 outline outline-1 outline-primary ${className}`};
  return multiline?<textarea {...props} rows={2} className={`${props.className} resize-none`}/>:<input {...props}/>;
}
type DropPosition={id:string;after:boolean;slot?:GridSlot;columns?:GridColumns;visibleIds?:string[]};
type CardGhost={card:LayoutCard;x:number;y:number;width:number;height:number};
type Gesture={grid?:HTMLElement;columns?:GridColumns;cards?:LayoutCard[];rows?:number[];gap?:number;card?:LayoutCard;offsetX?:number;offsetY?:number;height?:number;kind:'card'|'group'|'resize';id:string;groupId?:string;startX:number;startY:number;width:number;gridWidth:number;size?:CardSize;moved:boolean};
export function DashboardLayoutEditor({systemStatus,onLogout}:{systemStatus?:ReactNode;onLogout?:()=>void}){
  const access=useAdminAccess(),router=useRouter(),adSource=useAdSource();
  const [saved,setSaved]=useState(defaultDashboardLayout),[draft,setDraft]=useState(defaultDashboardLayout);
  const [revision,setRevision]=useState(0),[ready,setReady]=useState(false),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[retry,setRetry]=useState(0);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[dragId,setDragId]=useState(''),[dropTarget,setDropTarget]=useState<DropPosition|null>(null);
  const gesture=useRef<Gesture|null>(null),lastDrop=useRef<DropPosition|null>(null);
  const [ghost,setGhost]=useState<CardGhost|null>(null);
  useEffect(()=>{
    if(!access?.id)return;
    const controller=new AbortController();setReady(false);setEditing(false);setError('');
    const timer=setTimeout(()=>controller.abort(),10000);let active=true;
    fetch('/api/admin/dashboard-layout',{headers:headers(),cache:'no-store',signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to load layout');if(active){const layout=normalizeDashboardLayout(d.layout);setSaved(layout);setDraft(layout);setRevision(d.revision);setReady(true);}}).catch(()=>{if(active)setError('Could not load your saved layout. The default dashboard is still available. Retry before editing.');}).finally(()=>clearTimeout(timer));
    return()=>{active=false;controller.abort();clearTimeout(timer);};
  },[access?.id,retry]);
  useEffect(()=>{
    if(!editing)return;
    // Resolve the same insertion position for both the placement preview and the drop.
    const targetAt=(e:PointerEvent,g:Gesture):DropPosition|null=>{
      const el=document.elementFromPoint(e.clientX,e.clientY);
      let target:HTMLElement|null|undefined;
      if(g.kind==='group')target=el?.closest<HTMLElement>('[data-workspace-id]');
      else{
        const workspace=el?.closest<HTMLElement>('[data-workspace-id]');
        if(!workspace||workspace.dataset.workspaceId!==g.groupId)return null;
        target=el?.closest<HTMLElement>('[data-card-id]');
        // Hit-test the original grid, not the preview's reflowed geometry.
        if(g.grid&&g.columns&&g.cards&&g.card&&el?.closest('[data-card-grid]')){
          const rect=g.grid.getBoundingClientRect(),gap=g.gap||0;
          const x=e.clientX-rect.left,y=e.clientY-rect.top;
          if(x>=0&&x<=rect.width&&y>=0){
            let row=1,top=0;const rows=g.rows||[];
            while(row<32&&y>top+(rows[row-1]||104)+gap/2){top+=(rows[row-1]||104)+gap;row++;}
            const column=Math.max(1,Math.min(g.columns-dashboardCardSpan(g.card.size,g.columns)+1,Math.floor(x/((rect.width+gap)/g.columns))+1));
            const span=dashboardCardSpan(g.card.size,g.columns),pointerColumn=Math.min(g.columns,Math.floor(x/((rect.width+gap)/g.columns))+1);
            // A pointer in either half of a wide free slot can select the whole slot.
            const candidates=Array.from({length:g.columns-span+1},(_,i)=>i+1).filter(c=>c<=pointerColumn&&c+span>pointerColumn).sort((a,b)=>Math.abs(a-column)-Math.abs(b-column));
            for(const candidate of candidates){const slot={row,column:candidate};if(canPlaceDashboardCard(g.cards,g.id,g.columns,slot))return {id:g.groupId!,after:false,slot,columns:g.columns,visibleIds:g.cards.map(c=>c.id)};}
          }
          // Empty space that cannot fit the card must not imply a valid placement.
          if(!target)return null;
        }
        // Keep the placement preview usable in the gaps between cards too.
        if(!target&&el?.closest('[data-card-grid]')){
          let distance=Infinity;
          for(const card of workspace.querySelectorAll<HTMLElement>('[data-card-id]')){
            if(card.dataset.cardId===g.id)continue;
            const rect=card.getBoundingClientRect();
            const next=Math.hypot(Math.max(rect.left-e.clientX,0,e.clientX-rect.right),Math.max(rect.top-e.clientY,0,e.clientY-rect.bottom));
            if(next<distance){distance=next;target=card;}
          }
        }
      }
      const id=g.kind==='group'?target?.dataset.workspaceId:target?.dataset.cardId;
      if(id===g.id&&g.kind==='card')return lastDrop.current;
      if(!target||!id||id===g.id)return null;
      const rect=target.getBoundingClientRect();
      return {id,after:g.kind==='group'?e.clientY>rect.top+rect.height/2:e.clientX>rect.left+rect.width/2};
    };
    const move=(e:PointerEvent)=>{
      const g=gesture.current;if(!g)return;
      if(Math.hypot(e.clientX-g.startX,e.clientY-g.startY)<5&&!g.moved)return;
      g.moved=true;e.preventDefault();setDragId(g.id);
      if(g.kind==='resize'){
        const size=dashboardSizeForWidth(g.width+e.clientX-g.startX,g.gridWidth);
        setDraft(d=>({...d,groups:d.groups.map(group=>({...group,cards:group.cards.map(c=>c.id===g.id?{...c,size}:c)}))}));
      }else{const target=targetAt(e,g);lastDrop.current=target;setDropTarget(target);if(g.kind==='card'&&g.card)setGhost({card:g.card,x:e.clientX-(g.offsetX||0),y:e.clientY-(g.offsetY||0),width:g.width,height:g.height||0});}
      if(g.kind!=='resize'){if(e.clientY<70)window.scrollBy(0,-20);else if(e.clientY>window.innerHeight-70)window.scrollBy(0,20);}
    };
    const end=(e:PointerEvent)=>{
      const g=gesture.current;if(!g)return;
      if(g.moved&&g.kind!=='resize'){
        const position=targetAt(e,g);
        if(position){const {id,after}=position;
          setDraft(d=>{if(position.slot&&position.columns)return placeDashboardCard(d,g.id,g.groupId!,position.columns,position.slot,position.visibleIds);if(g.kind==='group'){const others=d.groups.filter(x=>x.id!==g.id);const before=after?others[others.findIndex(x=>x.id===id)+1]?.id:id;return moveDashboardGroup(d,g.id,before);}
            const cards=d.groups.find(x=>x.id===g.groupId)!.cards.filter(x=>x.id!==g.id);const before=after?cards[cards.findIndex(x=>x.id===id)+1]?.id:id;return moveDashboardCard(d,g.id,g.groupId!,before);});
        }
      }
      gesture.current=null;lastDrop.current=null;setGhost(null);setDragId('');setDropTarget(null);
    };
    const cancel=()=>{const g=gesture.current;if(g?.kind==='resize')setDraft(d=>({...d,groups:d.groups.map(group=>({...group,cards:group.cards.map(c=>c.id===g.id?{...c,size:g.size!}:c)}))}));gesture.current=null;lastDrop.current=null;setGhost(null);setDragId('');setDropTarget(null);};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel();};
    window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',end);window.addEventListener('pointercancel',cancel);window.addEventListener('keydown',key);window.addEventListener('blur',cancel);
    return()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',cancel);window.removeEventListener('keydown',key);window.removeEventListener('blur',cancel);gesture.current=null;};
  },[editing]);
  if(!access)return null;
  const layout=editing?draft:saved;
  const projected=ghost&&dropTarget?(()=>{const group=layout.groups.find(g=>g.cards.some(c=>c.id===ghost.card.id));if(!group)return layout;if(dropTarget.slot&&dropTarget.columns)return placeDashboardCard(layout,ghost.card.id,group.id,dropTarget.columns,dropTarget.slot,dropTarget.visibleIds);const others=group.cards.filter(c=>c.id!==ghost.card.id);const before=dropTarget.after?others[others.findIndex(c=>c.id===dropTarget.id)+1]?.id:dropTarget.id;return moveDashboardCard(layout,ghost.card.id,group.id,before);})():layout;
  const groups=visibleDashboardLayout(projected,access).groups;
  const reportLink=(href:string)=>(/\/(revenue|tracking|analytics|profit|orders)$/.test(href)?sourceUrl(href,adSource):href);
  function changeCard(id:string,change:Partial<{title:string;description:string;size:CardSize}>){setDraft(d=>({...d,groups:d.groups.map(g=>({...g,cards:g.cards.map(c=>c.id===id?{...c,...change}:c)}))}));}
  function start(e:ReactPointerEvent<HTMLElement>,kind:Gesture['kind'],id:string,groupId?:string,size?:CardSize){
    if(saving||e.button!==0)return;e.preventDefault();e.stopPropagation();(e.currentTarget.closest<HTMLElement>('fieldset')||e.currentTarget).setPointerCapture(e.pointerId);
    const card=e.currentTarget.closest<HTMLElement>('[data-card-id]'),grid=card?.parentElement;
    const rect=card?.getBoundingClientRect();
    const computed=grid&&typeof getComputedStyle==='function'?getComputedStyle(grid):null;
    const count=computed?.gridTemplateColumns.split(' ').filter(Boolean).length;
    const columns=count===1||count===2||count===4?count as GridColumns:undefined;
    gesture.current={grid:grid||undefined,columns,cards:visibleDashboardLayout(draft,access!).groups.find(g=>g.id===groupId)?.cards,rows:computed?.gridTemplateRows.split(' ').map(parseFloat),gap:parseFloat(computed?.rowGap||'16'),kind,id,groupId,startX:e.clientX,startY:e.clientY,width:rect?.width||0,height:rect?.height||0,offsetX:e.clientX-(rect?.left||0),offsetY:e.clientY-(rect?.top||0),card:kind==='card'?draft.groups.flatMap(g=>g.cards).find(c=>c.id===id):undefined,gridWidth:grid?.getBoundingClientRect().width||1,size,moved:false};
  }
  function reorderKey(e:React.KeyboardEvent,id:string,groupId?:string){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const direction=['ArrowLeft','ArrowUp'].includes(e.key)?-1:1;
    if(groupId){const cards=groups.find(g=>g.id===groupId)!.cards,index=cards.findIndex(c=>c.id===id);if(index+direction<0||index+direction>=cards.length)return;setDraft(d=>moveDashboardCard(d,id,groupId,cards[direction<0?index-1:index+2]?.id));}
    else{const index=groups.findIndex(g=>g.id===id);if(index+direction<0||index+direction>=groups.length)return;setDraft(d=>moveDashboardGroup(d,id,groups[direction<0?index-1:index+2]?.id));}
  }
  async function save(){setSaving(true);setError('');try{const r=await fetch('/api/admin/dashboard-layout',{method:'PUT',headers:headers(),body:JSON.stringify({layout:normalizeDashboardLayout(draft),revision}),signal:AbortSignal.timeout(15000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to save');setSaved(normalizeDashboardLayout(d.layout));setRevision(d.revision);setEditing(false);setMessage('Your layout is saved for your account.');}catch(e){setError(e instanceof Error?e.message:'Unable to save. Your edits are still here.');}finally{setSaving(false);}}
  return <div>
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><span className="rounded-xl bg-primary/15 p-3"><Shield className="h-6 w-6 text-primary"/></span><div><h1 className="text-2xl font-bold text-white">Admin Dashboard</h1><p className="text-sm text-white/50">Manage your application</p></div></div>
      <div className="flex flex-wrap items-center gap-2">{editing?<>
        <button disabled={saving} className={control} title="Restore default layout" onClick={()=>{setDraft(defaultDashboardLayout());setMessage('Default layout restored. Save to apply it.');}}><RotateCcw className="mr-1 inline h-4 w-4"/>Reset</button>
        <button disabled={saving} className={control} onClick={()=>{setEditing(false);setDraft(saved);setError('');setMessage('');}}><X className="mr-1 inline h-4 w-4"/>Cancel</button>
        <button disabled={saving} className={`${control} border-primary/60 bg-primary text-white hover:bg-primary/85`} onClick={()=>void save()}><Check className="mr-1 inline h-4 w-4"/>{saving?'Saving…':'Save layout'}</button>
      </>:<button disabled={!ready} className={control} onClick={()=>{setDraft(structuredClone(saved));setEditing(true);setMessage('');setError('');}}><Pencil className="mr-2 inline h-4 w-4"/>Edit</button>}
      <button disabled={saving} onClick={onLogout} className={control}><LogOut className="mr-2 inline h-4 w-4"/>Logout</button></div>
    </header>
    {editing&&<p className="mb-5 text-xs text-white/45">Click text to edit · Drag handles to reorder · Drag a card’s bottom-right corner to resize · Only your account</p>}
    {error&&<div role="alert" className="mb-5 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4 text-sm text-amber-200">{error}{!editing&&<button className={`${control} ml-3`} onClick={()=>setRetry(n=>n+1)}>Reload saved layout</button>}</div>}
    <p role="status" aria-live="polite" className={message?'mb-3 text-sm text-emerald-300':'sr-only'}>{message}</p>
    {ghost&&(()=>{const def=DASHBOARD_CARDS.get(ghost.card.id)!,Icon=icons[def.icon]||Shield;return <div aria-hidden="true" data-dragged-card={ghost.card.id} className={`pointer-events-none fixed z-50 flex items-start gap-3 overflow-hidden rounded-2xl border border-primary/70 bg-[#202a40] text-white shadow-2xl ring-2 ring-primary/20 ${ghost.card.size==='compact'?'p-4':'p-6'}`} style={{left:ghost.x,top:ghost.y,width:ghost.width,minHeight:ghost.height}}><span className={`shrink-0 rounded-xl p-2.5 ${tones[def.tone]}`}><Icon size={ghost.card.size==='compact'?20:24}/></span><div className="min-w-0 break-words"><div className={`font-semibold ${ghost.card.size==='compact'?'text-sm':'text-lg'}`}>{ghost.card.title}</div><p className="mt-1 text-sm leading-relaxed text-white/50">{ghost.card.description}</p></div></div>;})()}
    <fieldset disabled={saving} className={`min-w-0 space-y-8 ${dragId?'select-none':''}`}>
      <legend className="sr-only">Dashboard workspaces</legend>
      {groups.map(group=>{const plans={1:dashboardGrid(group.cards,1),2:dashboardGrid(group.cards,2),4:dashboardGrid(group.cards,4)};return <section key={group.id} data-workspace-id={group.id} aria-label={group.title} className={`relative rounded-2xl ${dragId===group.id?'opacity-60':''}`}>
        {editing&&!ghost&&dropTarget?.id===group.id&&<span aria-hidden="true" data-drop-indicator="workspace" data-drop-side={dropTarget.after?'after':'before'} className={`pointer-events-none absolute inset-x-0 z-10 h-[3px] rounded-full bg-primary shadow-[0_0_8px_2px_rgba(244,63,94,0.5)] ${dropTarget.after?'-bottom-4':'-top-4'}`}/>}
        <div className="relative mb-4 flex items-center gap-2">
          {editing&&<button title="Drag to reorder; arrow keys also work" aria-label={`Drag ${group.title} workspace`} onPointerDown={e=>start(e,'group',group.id)} onKeyDown={e=>reorderKey(e,group.id)} className={`${handle} -ml-1 shrink-0 cursor-grab p-1 sm:absolute sm:-left-6 sm:ml-0`}><GripVertical size={16}/></button>}
          <h2 className="w-full text-sm font-semibold tracking-wide text-white/65">{editing?<InlineText label={`Workspace name for ${group.id}`} value={group.title} className="text-sm font-semibold tracking-wide text-white/65" onChange={title=>setDraft(d=>({...d,groups:d.groups.map(g=>g.id===group.id?{...g,title}:g)}))}/>:group.title}</h2>
        </div>
        <div data-card-grid className="grid auto-rows-[minmax(104px,auto)] grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" style={ghost&&group.cards.some(c=>c.id===ghost.card.id)?{paddingBottom:120}:undefined}>
          {group.cards.map(card=>{const def=DASHBOARD_CARDS.get(card.id)!;const Icon=icons[def.icon]||Shield;const href=reportLink(def.href);const titleClass=`block font-semibold ${card.size==='compact'?'text-sm':'text-lg'}`,descriptionClass='mt-1 block text-sm leading-relaxed text-white/50';
            const content=<><span className={`shrink-0 rounded-xl p-2.5 ${tones[def.tone]}`}><Icon className={card.size==='compact'?'h-5 w-5':'h-6 w-6'}/></span><div className="min-w-0 flex-1 break-words">{editing?<><InlineText label={`Name for ${def.title}`} value={card.title} className={titleClass} onChange={title=>changeCard(card.id,{title})}/><InlineText multiline label={`Description for ${def.title}`} value={card.description} className={descriptionClass} onChange={description=>changeCard(card.id,{description})}/></>:<><span className={titleClass}>{card.title}</span><span className={descriptionClass}>{card.description}</span></>}{card.id==='system-status'&&systemStatus}</div><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-white/30 group-hover:text-primary"/></>;
            const cardClass=`group flex h-full w-full items-start gap-3 rounded-2xl border border-white/10 bg-[#1A2235] text-left text-white transition-colors hover:border-primary/50 hover:bg-[#202a40] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${card.size==='compact'?'p-4':'p-6'}`;
            const placement=Object.fromEntries(([1,2,4] as const).flatMap(columns=>{const slot=plans[columns].get(card.id)!;return [[`--row-${columns}`,slot.row],[`--col-${columns}`,`${slot.column} / span ${dashboardCardSpan(card.size,columns)}`]]})) as CSSProperties;
            return <div key={card.id} style={placement} data-card-id={card.id} data-card-size={card.size} className={`relative ${gridPlacement} min-w-0 ${dragId===card.id?'ring-1 ring-primary/60 rounded-2xl':''}`}>
              {ghost?.card.id===card.id?<div aria-hidden="true" data-card-placement-preview={dropTarget?card.id:undefined} data-drop-side={dropTarget?.after?'after':'before'} className={`pointer-events-none h-full rounded-2xl ${dropTarget?"border-2 border-[#ff1744] shadow-[0_0_12px_2px_rgba(255,23,68,0.7),inset_0_0_8px_rgba(255,23,68,0.25)]":""}`} style={{minHeight:ghost.height}}/>:editing?<div className={cardClass}>{content}
                <button title="Drag within this workspace; arrow keys also work" aria-label={`Drag ${card.title} card`} onPointerDown={e=>start(e,'card',card.id,group.id)} onKeyDown={e=>reorderKey(e,card.id,group.id)} className={`${handle} absolute right-1 top-1 cursor-grab p-1`}><GripVertical size={14}/></button>
                <button title={`${sizeNames[card.size]} · Drag to resize or use arrow keys`} aria-label={`Resize ${card.title} card`} onPointerDown={e=>start(e,'resize',card.id,group.id,card.size)} onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const delta=['ArrowLeft','ArrowUp'].includes(e.key)?-1:1;changeCard(card.id,{size:CARD_SIZES[Math.max(0,Math.min(3,CARD_SIZES.indexOf(card.size)+delta))]});}} className={`${handle} absolute bottom-0 right-0 cursor-nwse-resize p-2`}><MoveDiagonal2 size={15}/><span className="sr-only">{sizeNames[card.size]}</span></button>
                {dragId===card.id&&gesture.current?.kind==='resize'&&<span className="pointer-events-none absolute bottom-1 right-9 rounded bg-[#0A0E1A] px-2 py-1 text-xs text-white/70">{sizeNames[card.size]}</span>}
              </div>:<button type="button" onMouseEnter={()=>router.prefetch(href)} onFocus={()=>router.prefetch(href)} onClick={()=>router.push(href)} className={cardClass}>{content}</button>}
            </div>;
          })}
        </div>
      </section>;})}
    </fieldset>
  </div>;
}
