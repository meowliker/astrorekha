const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const {defaultDashboardLayout,normalizeDashboardLayout,visibleDashboardLayout,moveDashboardCard,DASHBOARD_CARDS}=require('../src/lib/admin-dashboard-layout');
test('normalization preserves custom order, restores new cards and rejects unknown routes and duplicate cards',()=>{
 const layout=defaultDashboardLayout();layout.groups.reverse();const first=layout.groups[0];first.title='My tools';first.cards.push({...layout.groups[1].cards[0],href:'https://attacker.invalid',scope:'public'});first.cards.push({id:'unknown',title:'Injected'});layout.groups[1].cards=[];
 const clean=normalizeDashboardLayout(layout),ids=clean.groups.flatMap(g=>g.cards.map(c=>c.id));assert.equal(clean.groups[0].title,'My tools');assert.equal(ids.length,DASHBOARD_CARDS.size);assert.equal(new Set(ids).size,ids.length);assert.ok(!ids.includes('unknown'));assert.ok(clean.groups.every(g=>g.cards.every(c=>!('href' in c)&&!('scope' in c))));
});
test('moving restricted cards never grants access or changes their route',()=>{
 const moved=moveDashboardCard(defaultDashboardLayout(),'workspace-access','us-main');const visible=visibleDashboardLayout(moved,{id:'buyer',name:'buyer',isAdministrator:false,workspaces:['us-main']});const ids=visible.groups.flatMap(g=>g.cards.map(c=>c.id));assert.ok(ids.includes('us-main-orders'));assert.ok(!ids.includes('workspace-access'));assert.ok(!ids.includes('orders'));assert.ok(ids.includes('google-workspace'));assert.equal(DASHBOARD_CARDS.get('workspace-access').href,'/admin/access');
});
test('malformed sizes and labels safely return to supported display values',()=>{
 const layout=defaultDashboardLayout();layout.groups[0].title=' '.repeat(5);layout.groups[0].cards[0].size='10000px';layout.groups[0].cards[0].title='x'.repeat(200);const clean=normalizeDashboardLayout(layout);assert.equal(clean.groups[0].title,'Overview');assert.equal(clean.groups[0].cards[0].size,'wide');assert.equal(clean.groups[0].cards[0].title.length,80);
});
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;global.localStorage={getItem:()=> 'fixture-session'};
const originalLoad=Module._load;let apiAccess={id:'test-admin',name:'Test',isAdministrator:true,workspaces:[]};const navigation=[];
Module._load=function(id,...args){if(id==='next/navigation')return {useRouter:()=>({push:x=>navigation.push(x),prefetch:()=>{}})};if(id.endsWith('AdminAccessGate'))return {useAdminAccess:()=>apiAccess};if(id.endsWith('AcquisitionView'))return {useAdSource:()=> 'meta',sourceUrl:x=>x};return originalLoad.call(this,id,...args);};
const {DashboardLayoutEditor}=require('../src/components/admin/DashboardLayoutEditor');
const button=(view,text)=>view.root.findAllByType('button').find(b=>b.children.filter(x=>typeof x==='string').join('')===text);
test('inline editor cancels, saves text and preset sizes, reorders and retains failed edits',async()=>{
 const listeners={};global.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener:(name)=>delete listeners[name]};
 let saved=defaultDashboardLayout(),revision=0,fail=false,writes=0;global.fetch=async(url,opts)=>{if(opts.method==='PUT'){writes++;if(fail)return Response.json({error:'Changed in another tab'},{status:409});const body=JSON.parse(opts.body);assert.equal(body.revision,revision);saved=normalizeDashboardLayout(body.layout);revision++;}return Response.json({layout:saved,revision});};let view;await act(async()=>{view=create(React.createElement(DashboardLayoutEditor));});
 const editName=async(value)=>{await act(async()=>view.root.findByProps({'aria-label':'Edit Name for Account Balances'}).props.onClick());await act(async()=>view.root.findByProps({'aria-label':'Name for Account Balances'}).props.onChange({target:{value}}));await act(async()=>view.root.findByProps({'aria-label':'Name for Account Balances'}).props.onBlur());};
 await act(async()=>button(view,'Edit').props.onClick());await editName('My balances');await act(async()=>button(view,'Cancel').props.onClick());assert.equal(writes,0);
 await act(async()=>button(view,'Edit').props.onClick());await editName('My balances');
 await act(async()=>view.root.findByProps({'aria-label':'Resize My balances card'}).props.onKeyDown({key:'ArrowLeft',preventDefault(){}}));
 await act(async()=>view.root.findByProps({'aria-label':'Drag My balances card'}).props.onKeyDown({key:'ArrowRight',preventDefault(){}}));
 await act(async()=>button(view,'Save layout').props.onClick());assert.equal(writes,1);assert.equal(saved.groups[0].cards[1].title,'My balances');assert.equal(saved.groups[0].cards[1].size,'large');
 await act(async()=>view.unmount());await act(async()=>{view=create(React.createElement(DashboardLayoutEditor));});assert.equal(view.root.findByProps({'data-card-id':'account-balances'}).props['data-card-size'],'large');await act(async()=>button(view,'Edit').props.onClick());await act(async()=>button(view,'Reset').props.onClick());fail=true;await act(async()=>button(view,'Save layout').props.onClick());assert.ok(button(view,'Save layout'));assert.ok(view.root.findByProps({role:'alert'}).children.includes('Changed in another tab'));await act(async()=>view.unmount());
});
test('drag width snaps to the four presets and clamps at the bounds',()=>{
 const {dashboardSizeForWidth}=require('../src/lib/admin-dashboard-layout');
 assert.deepEqual([-100,250,500,750,1200].map(w=>dashboardSizeForWidth(w,1000)),['compact','compact','standard','large','wide']);
 for(const size of ['compact','standard','large','wide']){const layout=defaultDashboardLayout();layout.groups[0].cards[0].size=size;assert.equal(normalizeDashboardLayout(layout).groups[0].cards[0].size,size);}
});
test('pointer gestures resize, reorder cards/workspaces, reject other workspaces, and cancel safely',async()=>{
 const listeners={};global.window={innerHeight:1000,scrollBy(){},addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener:(name)=>delete listeners[name]};
 let target=null;global.document={elementFromPoint:()=>target};global.fetch=async()=>Response.json({layout:defaultDashboardLayout(),revision:0});let view;await act(async()=>{view=create(React.createElement(DashboardLayoutEditor));});await act(async()=>button(view,'Edit').props.onClick());
 const down={button:0,pointerId:1,clientX:100,clientY:200,preventDefault(){},stopPropagation(){},currentTarget:{setPointerCapture(){},closest:()=>({getBoundingClientRect:()=>({width:1000}),parentElement:{getBoundingClientRect:()=>({width:1000})}})}};
 const event=x=>({clientX:x,clientY:200,preventDefault(){}});
 const cards=()=>view.root.findAll(n=>typeof n.type==='string'&&n.props['data-card-id']).map(n=>n.props['data-card-id']);
 await act(async()=>view.root.findByProps({'aria-label':'Resize Account Balances card'}).props.onPointerDown(down));await act(async()=>listeners.pointermove(event(-400)));assert.equal(view.root.findByProps({'data-card-id':'account-balances'}).props['data-card-size'],'standard');await act(async()=>listeners.keydown({key:'Escape'}));assert.equal(view.root.findByProps({'data-card-id':'account-balances'}).props['data-card-size'],'wide');
 const targetCard={dataset:{cardId:'consolidated-profit'},getBoundingClientRect:()=>({left:0,width:100,top:100,height:100}),closest:()=>({dataset:{workspaceId:'overview'}})};target={closest:()=>targetCard};
 await act(async()=>view.root.findByProps({'aria-label':'Drag Account Balances card'}).props.onPointerDown(down));await act(async()=>listeners.pointermove(event(250)));await act(async()=>listeners.pointerup(event(250)));assert.deepEqual(cards().slice(0,2),['consolidated-profit','account-balances']);
 const before=cards();target={closest:()=>({...targetCard,dataset:{cardId:'orders'},closest:()=>({dataset:{workspaceId:'astrorekha'}})})};await act(async()=>view.root.findByProps({'aria-label':'Drag Account Balances card'}).props.onPointerDown(down));await act(async()=>listeners.pointermove(event(250)));await act(async()=>listeners.pointerup(event(250)));assert.deepEqual(cards(),before);
 target={closest:()=>({dataset:{workspaceId:'astrorekha'},getBoundingClientRect:()=>({top:100,height:100})})};await act(async()=>view.root.findByProps({'aria-label':'Drag Overview workspace'}).props.onPointerDown(down));await act(async()=>listeners.pointermove(event(250)));await act(async()=>listeners.pointerup(event(250)));assert.equal(view.root.findAll(n=>typeof n.type==='string'&&n.props['data-workspace-id'])[1].props['data-workspace-id'],'overview');await act(async()=>view.unmount());
});
