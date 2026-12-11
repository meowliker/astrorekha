const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const {metaReportingFetch}=require('../src/lib/meta-reporting-fetch');
const {fetchMetaTrackingChildren}=require('../src/lib/tracking-meta-detail');
const {requestTrackingDetail}=require('../src/lib/tracking-detail-request');

test('BUC cooldown is isolated by account and use case and identifies fresh Meta vs local waiting',async t=>{
 let calls=0;
 t.mock.method(global,'fetch',async input=>{calls++;const u=new URL(input);return u.pathname.endsWith('/111/insights')?Response.json({error:{code:80000,error_subcode:2446079,message:'Too many calls'}},{status:400}):Response.json({data:[]})});
 const read=(id,kind,account)=>metaReportingFetch(`https://graph.facebook.com/v21.0/${id}/${kind}?access_token=buc-test`,{}, {accountId:account});
 await assert.rejects(read('111','insights','123'),e=>e.source==='meta'&&e.metaCode===80000&&e.retryAfterSeconds===60);
 await assert.rejects(read('112','insights','123'),e=>e.source==='app_cooldown'&&e.metaCode===80000&&e.retryAfterSeconds<=60);
 assert.equal(calls,1,'Cooldown must not call Meta again');
 await read('111','adsets','123'); await read('222','insights','456');assert.equal(calls,3,'Unrelated account and management reads remain available');
});

test('explicit provider retry is respected rather than shortened to the default',async t=>{
 t.mock.method(global,'fetch',async()=>Response.json({error:{code:80004,message:'Too many calls'}},{status:429,headers:{'Retry-After':'180'}}));
 await assert.rejects(metaReportingFetch('https://graph.facebook.com/v21.0/act_999/campaigns?access_token=explicit-limit'),e=>e.source==='meta'&&e.retryAfterSeconds===180);
});

function metaFixture(t,token,aligned=true){
 const calls=[];
 t.mock.method(global,'fetch',async(input,init)=>{
  assert.ok(!init.method||init.method==='GET','Never write to Meta');
  const u=new URL(input);calls.push(u);
  if(u.pathname.endsWith('/act_123'))return Response.json({name:'Fixture',currency:'INR',timezone_name:'Asia/Kolkata',timezone_offset_hours_utc:5.5});
  if(u.pathname.endsWith('/adsets')){assert.equal(u.searchParams.get('limit'),'100');return Response.json({data:[{id:'101',name:'Set',campaign_id:'999',effective_status:'ACTIVE',daily_budget:'10000'}]});}
  if(u.pathname.endsWith('/ads'))return Response.json({data:[{id:'201',name:'Ad',campaign_id:'999',adset_id:'101',effective_status:'ACTIVE'}]});
  const idField=u.searchParams.get('level')==='ad'?'ad_id':'adset_id',id=idField==='ad_id'?'201':'101';
  if(!u.searchParams.get('fields').includes('date_start'))return Response.json({data:[{[idField]:id,spend:'30',impressions:'500',reach:'350',clicks:'12',actions:[{action_type:'purchase',value:'2'}]}]});
  assert.equal(aligned,false,'Aligned window must not request hourly/daily fallback');
  assert.equal(u.searchParams.get('time_increment'),'1','Fallback daily totals must be grouped by date');
  return Response.json({data:[{[idField]:id,date_start:'2026-12-01',spend:'10',...(u.searchParams.has('breakdowns')?{hourly_stats_aggregated_by_advertiser_time_zone:'12:00:00 - 12:59:59'}:{})},{[idField]:id,date_start:'2026-12-02',spend:'20',...(u.searchParams.has('breakdowns')?{hourly_stats_aggregated_by_advertiser_time_zone:'12:00:00 - 12:59:59'}:{})}]});
 });
 return{calls,credential:{accountId:'123',accessToken:token}};
}
test('aligned campaign expansion uses five reads and preserves hierarchy, spend and unsummed reach',async t=>{
 const {calls,credential}=metaFixture(t,'aligned-fixture');
 const result=await fetchMetaTrackingChildren(credential,'999',{start:'2026-12-01',end:'2026-12-02'},90,'calendar_ist');
 assert.equal(calls.length,5);assert.equal(result.adsets[0].spend,30);assert.equal(result.ads[0].spend,30);assert.equal(result.adsets[0].reach,350);assert.equal(result.adsets[0].metaPurchases,2);assert.equal(result.ads[0].parentId,'101');assert.equal(result.adsets[0].orders,0,'Provider purchases must not become AR orders');
});
test('shifted windows retain hourly allocation and per-day normalization',async t=>{
 const {calls,credential}=metaFixture(t,'shifted-fixture',false);
 const result=await fetchMetaTrackingChildren(credential,'999',{start:'2026-12-01',end:'2026-12-02'},90,'business_1130_ist');
 assert.equal(calls.length,9);assert.equal(result.adsets[0].spend,30);assert.equal(result.ads[0].spend,30);assert.equal(result.adsets[0].metaPurchaseWindowAligned,false);
});
test('identical expansion reads share a request and failures are never cached as empty rows',async t=>{
 let calls=0,finish;let now=Date.now();t.mock.method(Date,'now',()=>now);
 t.mock.method(global,'fetch',()=>{calls++;return new Promise(r=>{finish=r})});
 const first=requestTrackingDetail('/api/admin/tracking/details?fixture=1','session');const second=requestTrackingDetail('/api/admin/tracking/details?fixture=1','session');
 assert.equal(calls,1);finish(Response.json({error:'Wait',retryAfterSeconds:60,source:'app_cooldown'},{status:429}));
 const rejected=await Promise.allSettled([first,second]);assert.ok(rejected.every(r=>r.status==='rejected'&&r.reason.retryAfterSeconds===60));
 await assert.rejects(requestTrackingDetail('/api/admin/tracking/details?fixture=1','session'),e=>e.retryAfterSeconds===60);assert.equal(calls,1);now+=60001;
 t.mock.method(global,'fetch',async()=>{calls++;return Response.json({adsets:[{id:'101'}],ads:[]})});
 assert.equal((await requestTrackingDetail('/api/admin/tracking/details?fixture=1','session')).adsets[0].id,'101');assert.equal(calls,2);
});


test('repeated provider rejection backs off instead of resetting to 60s; success clears the incident',async t=>{
 let now=Date.now(),calls=0,limited=true;t.mock.method(Date,'now',()=>now);
 t.mock.method(global,'fetch',async()=>{calls++;return limited?Response.json({error:{code:17,error_subcode:2446079,message:'User request limit reached'}},{status:400}):Response.json({data:[]})});
 const read=()=>metaReportingFetch('https://graph.facebook.com/v21.0/999/adsets?fields=id,daily_budget&access_token=backoff-fixture',{}, {accountId:'123'});
 await assert.rejects(read(),e=>e.source==='meta'&&e.retryAfterSeconds===60);
 now+=60001;await assert.rejects(read(),e=>e.source==='meta'&&e.retryAfterSeconds===120);
 now+=60001;await assert.rejects(read(),e=>e.source==='app_cooldown'&&e.retryAfterSeconds===60);assert.equal(calls,2);
 now+=60001;await assert.rejects(read(),e=>e.source==='meta'&&e.retryAfterSeconds===240);
 now+=240001;limited=false;await read();limited=true;
 await assert.rejects(read(),e=>e.source==='meta'&&e.retryAfterSeconds===60);
});

test('provider recovery headers take precedence over local backoff',async t=>{
 t.mock.method(global,'fetch',async()=>Response.json({error:{code:80004,message:'Too many calls'}},{status:400,headers:{'x-business-use-case-usage':JSON.stringify({'123':[{type:'ads_management',estimated_time_to_regain_access:12}]})}}));
 await assert.rejects(metaReportingFetch('https://graph.facebook.com/v21.0/999/adsets?access_token=provider-estimate',{}, {accountId:'123'}),e=>e.retryAfterSeconds===720);
});

test('429 without a provider delay retains a sensible minimum wait',async t=>{
 let calls=0;
 t.mock.method(global,'fetch',async()=>{calls++;return Response.json({error:'Rate limited'},{status:429})});
 await assert.rejects(requestTrackingDetail('/missing-delay','missing-delay-fixture'),e=>e.retryAfterSeconds===60);
 await assert.rejects(requestTrackingDetail('/missing-delay','missing-delay-fixture'),e=>e.retryAfterSeconds>59);
 assert.equal(calls,1);
});
