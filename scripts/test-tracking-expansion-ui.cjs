const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;
const Rows=require('../src/app/(app)/admin/tracking/TrackingCampaignRows').default;
const base={key:'c',accountId:'123',campaignId:'999',accountName:'Fixture',campaignName:'Campaign',currency:'INR',status:'ACTIVE',spend:30,spendInr:30,orders:3,grossRevenue:300,revenue:300,refunds:0,refundAmount:0,metaPurchaseWindowAligned:true,adBreakdown:[{adsetId:null,adId:'201',term:'',content:'',orders:3,grossRevenue:300,revenue:300,refunds:0,refundAmount:0}]};
const child={...base,id:'101',level:'adset',parentId:'999',campaignName:'Set',orders:0,grossRevenue:0,revenue:0,adBreakdown:[]};
const children={adsets:[child],ads:[{...child,id:'201',level:'ad',parentId:'101',campaignName:'Ad'}]};
const props={rows:[base],columns:[{id:'campaign',label:'Campaign',value:r=>r.campaignName},{id:'orders',label:'AR sales',value:r=>String(r.orders)}],token:'session',dates:{start:'2026-12-01',end:'2026-12-01'},dayMode:'calendar_ist',refreshKey:'one',activeOnly:false,activeScope:'all',onMetaEditSaved(){}};
function setup(t){
 const saved=new Map();global.sessionStorage={getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)};
 let now=1_800_000_000_000; t.mock.method(Date,'now',()=>now);const intervals=new Map();let timer=0;
 global.window={setInterval(fn){intervals.set(++timer,fn);return timer},clearInterval(id){intervals.delete(id)}};

 return{saved,advance:async ms=>{now+=ms;await act(async()=>{for(const fn of [...intervals.values()])fn()})}};
}
const button=(tree,name)=>tree.root.findAllByType('button').find(b=>b.props['aria-label']===name||b.children.join('')===name);

test('collapse/reopen shares in-flight read and preserves campaign/adset/ad order attribution',async t=>{
 setup(t);let calls=0,finish,tree;
 t.mock.method(global,'fetch',()=>{calls++;return new Promise(r=>finish=r)});
 await act(async()=>{tree=create(React.createElement(Rows,props))});t.after(async()=>act(async()=>tree.unmount()));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));
 await act(async()=>button(tree,'Collapse Campaign').props.onClick({stopPropagation(){}}));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));assert.equal(calls,1);
 await act(async()=>finish(Response.json(children)));
 let setRow=tree.root.findAllByType('tr').find(r=>r.props.className?.includes('bg-[#111c2d]'));assert.ok(setRow);assert.equal(setRow.findAllByType('td').at(-1).findAllByType('span').at(-1).children.join(''),'3');
 await act(async()=>setRow.props.onClick());
 const adRow=tree.root.findAllByType('tr').find(r=>r.props.className?.includes('bg-[#0d1726]'));assert.ok(adRow);assert.equal(adRow.findAllByType('td').at(-1).findAllByType('span').at(-1).children.join(''),'3');assert.equal(calls,1,'Ad expansion uses the already loaded hierarchy');
});

test('cooldown expiry and summary refresh never restart a failed read; only explicit Retry does',async t=>{
 const {advance}=setup(t);let calls=0,tree;
 t.mock.method(global,'fetch',async()=>{calls++;return calls<3?Response.json({error:'Wait',retryAfterSeconds:calls===1?60:120,source:'meta'},{status:429}):Response.json(children)});
 await act(async()=>{tree=create(React.createElement(Rows,props))});t.after(async()=>act(async()=>tree.unmount()));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));assert.equal(calls,1);assert.equal(button(tree,'Retry').props.disabled,true);
 await act(async()=>button(tree,'Collapse Campaign').props.onClick({stopPropagation(){}}));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));assert.equal(calls,1);
 await advance(60_001);assert.equal(calls,1);assert.equal(button(tree,'Retry').props.disabled,false);
 for(let i=0;i<3;i++){
  await advance(60_001);await act(async()=>tree.update(React.createElement(Rows,{...props,refreshKey:'refresh-'+i})));
  await act(async()=>button(tree,'Collapse Campaign').props.onClick({stopPropagation(){}}));
  await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));
 }
 assert.equal(calls,1,'Parent refresh/reopen must not create an automatic retry loop');
 await act(async()=>button(tree,'Retry').props.onClick());assert.equal(calls,2);assert.equal(button(tree,'Retry').props.disabled,true);
 await advance(120_001);assert.equal(calls,2);assert.equal(button(tree,'Retry').props.disabled,false);
 await act(async()=>button(tree,'Retry').props.onClick());assert.equal(calls,3);assert.equal(button(tree,'Retry'),undefined);
 await act(async()=>button(tree,'Collapse Campaign').props.onClick({stopPropagation(){}}));await advance(120_000);
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));assert.equal(calls,3,'Successful hierarchy stays fresh for the dashboard reporting interval');
});

test('unmount/remount keeps the original cooldown deadline, not a fresh 60 seconds',async t=>{
 const {advance}=setup(t);let calls=0,tree;const ownProps={...props,token:'remount-session'};
 t.mock.method(global,'fetch',async()=>{calls++;return Response.json({error:'Wait',retryAfterSeconds:60,source:'meta'},{status:429})});
 await act(async()=>{tree=create(React.createElement(Rows,ownProps))});
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));
 await act(async()=>tree.unmount());await advance(30_000);
 await act(async()=>{tree=create(React.createElement(Rows,ownProps))});t.after(async()=>act(async()=>tree.unmount()));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));assert.equal(calls,1);
 assert.match(JSON.stringify(tree.toJSON()),/30/);
 await advance(30_001);assert.equal(calls,1);assert.equal(button(tree,'Retry').props.disabled,false);
});

test('cached details survive a failed refresh with an explicit saved timestamp',async t=>{
 const {saved}=setup(t);saved.set('ar_tracking_children_v3:calendar_ist:2026-12-01:2026-12-01:123:999',JSON.stringify({data:children,fetchedAt:Date.now()-360000}));let tree;
 t.mock.method(global,'fetch',async()=>Response.json({error:'Wait',retryAfterSeconds:60,source:'app_cooldown'},{status:429}));
 await act(async()=>{tree=create(React.createElement(Rows,{...props,token:'saved-fixture'}))});t.after(async()=>act(async()=>tree.unmount()));
 await act(async()=>button(tree,'Expand Campaign').props.onClick({stopPropagation(){}}));
 const output=JSON.stringify(tree.toJSON());assert.match(output,/Showing saved details from/);assert.match(output,/Latest Meta details are temporarily unavailable/);assert.ok(tree.root.findAllByType('tr').some(r=>r.props.className?.includes('bg-[#111c2d]')));
});
