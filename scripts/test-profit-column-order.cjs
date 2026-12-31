const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
let adminId='anay';const originalLoad=Module._load;Module._load=function(id,...args){if(id.endsWith('AdminAccessGate'))return {useAdminAccess:()=>({id:adminId})};return originalLoad.call(this,id,...args);};
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;
const {DraggableProfitTable:Table,ProfitColumnHeader:Header,ProfitColumnRow:Row,ProfitColumnGroup:Group,normalizeProfitColumnOrder,reorderProfitColumns}=require('../src/components/admin/DraggableProfitTable');
const h=React.createElement;
test('column order rejects duplicates/unknown IDs, restores new columns and moves either side',()=>{
 assert.deepEqual(normalizeProfitColumnOrder(['profit','profit','fake'],['date','received','profit']),['profit','date','received']);
 assert.deepEqual(normalizeProfitColumnOrder(['platformFee','profit','date'],['date','platformFee','platformFeeGst','profit'],{platformFeeGst:'platformFee'}),['platformFee','platformFeeGst','profit','date']);
 assert.deepEqual(reorderProfitColumns(['date','received','profit'],'profit','date',true),['profit','date','received']);
 assert.deepEqual(reorderProfitColumns(['date','received','profit'],'date','profit',false),['received','profit','date']);
});
test('headers, col widths, values and totals move together, persist personally, and preserve sorting',async()=>{
 const storage=new Map(),listeners=new Map();global.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};global.StorageEvent=class extends Event{};
 global.window={addEventListener:(type,fn)=>{if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener:(type,fn)=>listeners.get(type)?.delete(fn),dispatchEvent:e=>listeners.get(e.type)?.forEach(fn=>fn(e))};
 let sortClicks=0;const columns=['date','received','profit'];
 function Sheet({hidden=false}={}){const ids=hidden?['date','received']:columns;return h(Table,{preferenceKey:'test',columnIds:ids,allColumnIds:columns},
  h(Group,null,ids.map((id,i)=>h('col',{key:id,style:{width:i+100}}))),
  h('thead',null,h(Row,null,ids.map(id=>h(Header,{key:id,columnId:id},h('button',{onClick:()=>sortClicks++},id))))),
  h('tbody',null,h(Row,null,ids.map(id=>h('td',{key:id},id==='date'?'Dec 5':id==='received'?12345:456))),h(Row,null,h('td',{colSpan:ids.length},'Loading'))),
  h('tfoot',null,h(Row,null,ids.map(id=>h('td',{key:id},id==='date'?'TOTAL':id==='received'?12345:456)))));}
 let view;await act(async()=>{view=create(h('div',null,h(Sheet),h(Sheet,{hidden:true})));});
 const table=()=>view.root.findAllByType('table')[0];const ids=tag=>table().findByType(tag).findAll(n=>n.type==='td'||n.type==='th'||n.type==='col').map(n=>n.props['data-profit-column']).filter(Boolean);
 let th=()=>table().findAllByType('th');
 await act(async()=>th()[2].props.onDragStart({dataTransfer:{setData(){}}}));await act(async()=>th()[0].props.onDrop({preventDefault(){},clientX:0,currentTarget:{getBoundingClientRect:()=>({left:0,width:100})}}));
 for(const tag of ['thead','tbody','tfoot','colgroup'])assert.deepEqual(ids(tag),['profit','date','received']);
 assert.deepEqual(table().findByType('tfoot').findAllByType('td').map(n=>n.children[0]),['456','TOTAL','12345']);assert.equal(table().findByType('colgroup').findAllByType('col')[0].props.style.width,102);
 const loading=table().findByType('tbody').findAllByType('tr')[1];assert.equal(loading.findByType('td').props.colSpan,3);
 // Hidden columns keep their saved positions; a second sheet updates from the same preference event.
 assert.deepEqual(view.root.findAllByType('table')[1].findAllByType('th').map(n=>n.props['data-profit-column']),['date','received']);
 await act(async()=>th()[0].findAllByType('button')[1].props.onClick());assert.equal(sortClicks,1);
 await act(async()=>view.unmount());await act(async()=>{view=create(h(Sheet));});assert.deepEqual(ids('thead'),['profit','date','received']);
 adminId='buyer';await act(async()=>view.update(h(Sheet)));assert.deepEqual(ids('thead'),columns);assert.equal(storage.size,1);
 await act(async()=>table().findAllByType('th')[1].findAllByType('button')[0].props.onKeyDown({key:'ArrowLeft',preventDefault(){}}));assert.deepEqual(ids('thead'),['received','date','profit']);assert.equal(storage.size,2);await act(async()=>view.unmount());
});
