'use client';
import {Children,cloneElement,createContext,isValidElement,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactElement,type ReactNode,type TableHTMLAttributes,type HTMLAttributes,type ThHTMLAttributes} from 'react';
import {GripVertical} from 'lucide-react';
import {useAdminAccess} from './AdminAccessGate';

export function normalizeProfitColumnOrder(value:unknown,defaults:string[],newColumnAnchors?:Readonly<Record<string,string>>):string[]{
  const valid=Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'&&defaults.includes(id)):[];
  const order = [...new Set(valid)];
  for (const id of defaults) {
    if (order.includes(id)) continue;
    const anchor = newColumnAnchors?.[id];
    const index = anchor ? order.indexOf(anchor) : -1;
    order.splice(index < 0 ? order.length : index + 1, 0, id);
  }
  return order;
}
export function reorderProfitColumns(order:string[],from:string,to:string,before:boolean){
  if(from===to||!order.includes(from)||!order.includes(to))return order;
  const next=order.filter(id=>id!==from);next.splice(next.indexOf(to)+(before?0:1),0,from);return next;
}
type ColumnContext={ids:string[];order:string[];dragging:string|null;over:{id:string;before:boolean}|null;setDragging:(id:string|null)=>void;setOver:(target:{id:string;before:boolean}|null)=>void;reorder:(from:string,to:string,before:boolean)=>void;suppressClick:React.MutableRefObject<number>};
const Context=createContext<ColumnContext|null>(null);
const eventName='astro-profit-columns-changed';
// The horizontal overflow container would trap a CSS sticky top. Move the
// original header with page scroll so sorting, drag handles and widths stay in sync.
function usePinnedProfitHeader() {
  const ref = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const table = ref.current;
    const head = table?.tHead;
    if (!table || !head) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, height } = table.getBoundingClientRect();
      const offset = Math.max(0, Math.min(-top, height - head.offsetHeight));
      head.style.transform = offset ? `translateY(${offset}px)` : '';
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    const observer = new ResizeObserver(schedule);
    observer.observe(table);
    observer.observe(document.body);
    observer.observe(head);
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

export function DraggableProfitTable({columnIds,allColumnIds=columnIds,preferenceKey,newColumnAnchors,children,...props}:TableHTMLAttributes<HTMLTableElement>&{columnIds:string[];allColumnIds?:string[];preferenceKey:string;newColumnAnchors?:Readonly<Record<string,string>>}){
  const access=useAdminAccess(),storageKey=`ar_profit_columns_v1:${access?.id||'anonymous'}:${preferenceKey}`,schema=allColumnIds.join('|');
  const [saved,setSaved]=useState<{key:string;ids:string[]}|null>(null),[dragging,setDragging]=useState<string|null>(null),[over,setOver]=useState<{id:string;before:boolean}|null>(null);
  const tableRef = usePinnedProfitHeader();
  const suppressClick=useRef(0);
  useEffect(()=>{
    const defaults=schema.split('|');
    const read=()=>{let value:unknown;try{value=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{/* Storage can be blocked. */}setSaved({key:storageKey,ids:normalizeProfitColumnOrder(value,defaults,newColumnAnchors)});};
    const sync=(e:Event)=>{if(e instanceof StorageEvent?e.key===storageKey:(e as CustomEvent).detail===storageKey)read();};
    read();window.addEventListener('storage',sync);window.addEventListener(eventName,sync);
    return()=>{window.removeEventListener('storage',sync);window.removeEventListener(eventName,sync);};
  },[storageKey,schema,newColumnAnchors]);
  const order=normalizeProfitColumnOrder(saved?.key===storageKey?saved.ids:null,allColumnIds,newColumnAnchors);
  const reorder=(from:string,to:string,before:boolean)=>{
    const next=reorderProfitColumns(order,from,to,before);if(next===order)return;
    setSaved({key:storageKey,ids:next});
    try{localStorage.setItem(storageKey,JSON.stringify(next));window.dispatchEvent(new CustomEvent(eventName,{detail:storageKey}));}catch{/* Keep the arrangement for this visit if storage is unavailable. */}
  };
  return <Context.Provider value={{ids:columnIds,order,dragging,over,setDragging,setOver,reorder,suppressClick}}><table {...props} ref={tableRef} data-draggable-profit-table={preferenceKey}>{children}</table></Context.Provider>;
}
function orderedCells(children:ReactNode,context:ColumnContext|null){
  const cells=Children.toArray(children).filter(isValidElement) as ReactElement<Record<string,unknown>>[];
  if(!context||cells.length!==context.ids.length)return children;
  const byId=new Map(context.ids.map((id,index)=>[id,cells[index]]));
  return context.order.filter(id=>byId.has(id)).map(id=>cloneElement(byId.get(id)!,{key:id,'data-profit-column':id}));
}
/** Reorder existing cells without changing their calculations, formatting or actions. */
export function ProfitColumnRow({children,...props}:HTMLAttributes<HTMLTableRowElement>){return <tr {...props}>{orderedCells(children,useContext(Context))}</tr>;}
export function ProfitColumnGroup({children}: {children:ReactNode}){return <colgroup>{orderedCells(children,useContext(Context))}</colgroup>;}
export function ProfitColumnHeader({columnId,children,className='',...props}:ThHTMLAttributes<HTMLTableCellElement>&{columnId:string}){
  const context=useContext(Context);
  if(!context)return <th {...props} className={className}>{children}</th>;
  const {dragging,over,setDragging,setOver,reorder,suppressClick}=context;
  return <th {...props} scope="col" data-profit-column={columnId} draggable
    onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',columnId);setDragging(columnId);}}
    onDragOver={e=>{if(!dragging)return;e.preventDefault();e.dataTransfer.dropEffect='move';const rect=e.currentTarget.getBoundingClientRect();setOver({id:columnId,before:e.clientX<rect.left+rect.width/2});}}
    onDrop={e=>{e.preventDefault();if(dragging){const rect=e.currentTarget.getBoundingClientRect();reorder(dragging,columnId,e.clientX<rect.left+rect.width/2);}suppressClick.current=Date.now()+250;setDragging(null);setOver(null);}}
    onDragEnd={()=>{suppressClick.current=Date.now()+250;setDragging(null);setOver(null);}}
    onDragLeave={()=>setOver(null)} onClickCapture={e=>{if(Date.now()<suppressClick.current){e.preventDefault();e.stopPropagation();}}}
    className={`relative ${className} ${dragging===columnId?'opacity-50':''}`}>
    {over?.id===columnId&&dragging!==columnId&&<span aria-hidden="true" className={`pointer-events-none absolute inset-y-1 w-[3px] rounded bg-cyan-300 ${over.before?'left-0':'right-0'}`}/>}
    <div className={`flex items-center gap-1 ${className.includes('text-left')?'justify-start':'justify-end'}`}>
      <button type="button" aria-label={`Move ${columnId} column`} title="Drag to reorder · Left/Right arrow keys also work" className="shrink-0 cursor-grab rounded text-white/35 hover:text-white focus-visible:outline focus-visible:outline-cyan-300 active:cursor-grabbing"
        onKeyDown={e=>{if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;e.preventDefault();const visible=context.order.filter(id=>context.ids.includes(id)),index=visible.indexOf(columnId),delta=e.key==='ArrowLeft'?-1:1,target=visible[index+delta];if(target)reorder(columnId,target,delta<0);}}><GripVertical size={13}/></button>{children}
    </div>
  </th>;
}
