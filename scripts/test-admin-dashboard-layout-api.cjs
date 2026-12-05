const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const store=new Map();let broken=false;
const db={from(table){assert.equal(table,'admin_dashboard_layouts');let operation='read',values,filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},insert(v){operation='insert';values=v;return q},update(v){operation='update';values=v;return q},single(){return q.maybeSingle()},async maybeSingle(){if(broken)return {error:{code:'XX000'}};const id=operation==='insert'?values.admin_id:filters.admin_id;assert.ok(id,'Every query must be owned by a server-selected admin');const old=store.get(id);if(operation==='read')return {data:old||null};if(operation==='insert'&&old)return {error:{code:'23505'}};if(operation==='update'&&(!old||old.revision!==filters.revision))return {data:null};store.set(id,{...old,...values});return {data:{revision:values.revision}};}};return q}};
const load=Module._load;Module._load=function(id,...args){if(id==='@/lib/admin-access')return {readAdminAccess:async req=>req.headers.get('x-test-admin')?{id:req.headers.get('x-test-admin')}:null};if(id==='@/lib/supabase-admin')return {getSupabaseAdmin:()=>db};return load.call(this,id,...args)};
const {NextRequest}=require('next/server'),{GET,PUT}=require('../src/app/api/admin/dashboard-layout/route'),{defaultDashboardLayout}=require('../src/lib/admin-dashboard-layout');
const request=(id,body,extra={})=>new NextRequest('https://astrorekha.com/api/admin/dashboard-layout',{method:body?'PUT':'GET',headers:{...(id?{'x-test-admin':id}:{}),origin:'https://astrorekha.com',...extra},...(body?{body:JSON.stringify(body)}:{})});
test('layout API is personal, authenticated, conflict-safe and rejects cross-origin cookie writes',async()=>{
 assert.equal((await GET(request())).status,401);assert.equal((await PUT(request(null,{layout:defaultDashboardLayout(),revision:0}))).status,401);
 assert.equal((await PUT(request('alice',{layout:defaultDashboardLayout(),revision:0},{origin:'https://evil.invalid'}))).status,403);
 const initial=await (await GET(request('alice'))).json();assert.equal(initial.revision,0);initial.layout.groups[0].title='Alice only';
 let response=await PUT(request('alice',{...initial,admin_id:'bob'}));assert.equal(response.status,200);assert.equal(store.has('bob'),false);assert.equal(store.get('alice').layout.groups[0].title,'Alice only');
 const bob=await (await GET(request('bob'))).json();assert.equal(bob.revision,0);assert.equal(bob.layout.groups[0].title,'Overview');
 assert.equal((await PUT(request('alice',initial))).status,409);const updated={...initial,revision:1};assert.equal((await PUT(request('alice',updated))).status,200);assert.equal((await PUT(request('alice',updated))).status,409);assert.equal(store.get('alice').revision,2);
 assert.equal((await PUT(request('alice',{layout:initial.layout,revision:-1}))).status,400);broken=true;assert.equal((await GET(request('alice'))).status,503);
});
