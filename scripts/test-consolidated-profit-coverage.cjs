const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
test('US rollup includes merged Google spend once and preserves unknown Meta history',async t=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const main=require('../src/lib/us-main-tracking-data'),soul=require('../src/lib/us-soulmate-tracking-data');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,main.soulmateTrackingCredentials,soul.soulmateTrackingCredentials];
 const date='2026-11-24';
 t.mock.timers.enable({apis:['Date'],now:Date.parse(date+'T12:00Z')});
 finance.readAdSourceFinance=async(_db,funnel,source)=>[{date,received:source==='meta'&&funnel==='us-main'?1000:0,refund:0,orders:source==='meta'&&funnel==='us-main'?1:0,refunds:0,bundleReceived:0,bundleRefund:0,bundleOrders:0,salesTax:0,gateways:{}}];
 const report=cost=>({account:{id:'google:4870113996',currency:'USD'},dailySpendInr:{[date]:{total:cost,indian:0}},warnings:[]});
 google.readConsolidatedGoogleContext=async()=>({accountId:'4870113996',campaigns:[],reports:{'us-main':report(5),'us-soulmate':report(2)},fetchedAt:'2026-12-01T00:00:00Z'});
 main.soulmateTrackingCredentials=async()=>[];soul.soulmateTrackingCredentials=async()=>[];
 const db={from(){const q={upsert:async()=>({}),select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 try{
  delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
  const r=await require('../src/lib/consolidated-profit-data').loadConsolidatedProfit(db,'us',date,date);
  const parts=r.rows[0].contributions;
  const normal=parts.find(x=>x.key==='us-main:google');assert.equal(normal.values.adsUsd,5);
  assert.equal(parts.find(x=>x.key==='us-soulmate:google').values.adsUsd,2);
  const meta=parts.find(x=>x.key==='us-main:meta');assert.equal(meta.values.received,10);assert.equal(meta.values.adsUsd,null);assert.equal(meta.values.profit,null);assert.equal(meta.retainAllowed,false);assert.deepEqual(meta.accounts,[]);assert.match(meta.note,/no configured Meta/);
  assert.equal(r.complete,false);assert.equal(r.total.values.profit,null);
 }finally{[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,main.soulmateTrackingCredentials,soul.soulmateTrackingCredentials]=originals;}
});

test('an inaccessible historical account blocks only dates inside its configured window',async t=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const normal=require('../src/lib/normal-meta-campaigns'),soul=require('../src/lib/soulmate-tracking-data'),meta=require('../src/lib/soulmate-tracking-meta');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials,meta.fetchMetaTrackingAccount];
 const dates=['2026-11-24','2026-11-25'];
 t.mock.timers.enable({apis:['Date'],now:Date.parse(dates[1]+'T12:00Z')});
 finance.readAdSourceFinance=async()=>dates.map(date=>({date,received:0,refund:0,orders:0,refunds:0,bundleReceived:0,bundleRefund:0,bundleOrders:0,salesTax:0,gateways:{}}));
 const report={account:{id:'google:6752275511',currency:'INR'},dailySpendInr:Object.fromEntries(dates.map(d=>[d,{total:0,indian:0}])),warnings:[]};
 google.readConsolidatedGoogleContext=async()=>({accountId:'6752275511',campaigns:[],reports:{astrorekha:report,soulmate:report},fetchedAt:'2026-12-01T00:00:00Z'});
 normal.normalMetaCredentials=async()=>[{accountId:'111',campaignIds:['1111'],startDate:'2026-11-24',startTime:'00:00',endDate:'2026-11-25',endTime:'00:00'}, {accountId:'222',campaignIds:['2222'],startDate:'2026-11-25',startTime:'00:00'}];
 soul.soulmateTrackingCredentials=async()=>[];
 meta.fetchMetaTrackingAccount=async credential=>({account:{id:credential.accountId,name:credential.accountId,currency:'INR',timezone:'Asia/Kolkata',...(credential.accountId==='111'?{error:'Access denied'}:{})},dailySpendInr:{'2026-11-25':{total:10,indian:10}},warnings:[]});
 const db={from(){const q={upsert:async()=>({}),select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 try{
  delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
  const r=await require('../src/lib/consolidated-profit-data').loadConsolidatedProfit(db,'india',dates[0],dates[1]);
  const get=d=>r.rows.find(r=>r.date===d).contributions.find(x=>x.key==='astrorekha:meta');
  assert.equal(get(dates[0]).values.adsInr,null);assert.equal(get(dates[1]).values.adsInr,10);
  assert.deepEqual(get(dates[1]).accounts.map(a=>a.id),['222']);
 }finally{[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials,meta.fetchMetaTrackingAccount]=originals;}
});

test('India sales GST uses 18% of revenue after refunds for both Google and Meta while ad GST remains separate',async t=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const normal=require('../src/lib/normal-meta-campaigns'),soul=require('../src/lib/soulmate-tracking-data');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials];
 const date='2026-12-11';
 t.mock.timers.enable({apis:['Date'],now:Date.parse(date+'T12:00Z')});
 finance.readAdSourceFinance=async()=>[{date,received:1200000,refund:200000,orders:2,refunds:1,bundleReceived:1200000,bundleRefund:200000,bundleOrders:2,salesTax:152542,gateways:{}}];
 const report={account:{id:'google:6752275511',currency:'INR'},dailySpendInr:{[date]:{total:4000,indian:4000}},warnings:[]};
 google.readConsolidatedGoogleContext=async()=>({accountId:'6752275511',campaigns:[],reports:{astrorekha:report,soulmate:report},fetchedAt:'2026-12-12T00:00:00Z'});
 normal.normalMetaCredentials=async()=>[];soul.soulmateTrackingCredentials=async()=>[];
 const db={from(){const q={upsert:async()=>({}),select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 try{
  delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
  const r=await require('../src/lib/consolidated-profit-data').loadConsolidatedProfit(db,'india',date,date);
  for(const funnel of ['astrorekha','soulmate']) {
   const p=r.rows[0].contributions.find(x=>x.key===funnel+':google');
   assert.equal(p.salesTax,1800);assert.equal(p.adTax,-720);assert.equal(p.values.gst,1080);assert.equal(p.values.profit,4920);
   assert.equal(p.values.received,12000);assert.equal(p.values.refund,2000);assert.equal(p.values.orders,2);
  }
  const meta=r.rows[0].contributions.find(x=>x.key==='soulmate:meta');assert.equal(meta.salesTax,1800);
  assert.equal(r.total.values.gst,r.rows[0].contributions.reduce((n,p)=>n+p.values.gst,0));
 }finally{[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials]=originals;}
});

test('saved normal India spend replaces a failed day once and uses fresh revenue',()=>{
 const {recoverCalendarSpend}=require('../src/lib/consolidated-meta-recovery');
 const part={key:'astrorekha:meta',accounts:[{id:'1',adsInr:100},{id:'2',adsInr:null}],salesTax:180,
   values:{received:1100,refund:100,adsInr:null,adsUsd:null,profit:null}};
 const saved={source:'payu_live_and_verified_backups',date:'2026-12-01',synced_at:'2026-12-02T10:00:00Z',
   ads_cost_inr:300,indian_ad_spend_inr:300,indian_ad_accounts:[{accountId:'2',spendInr:200},{accountId:'1',spendInr:100}]};
 const run=(p=part,s=saved,shared=new Set(),cutoff=0)=>recoverCalendarSpend(p,s,92.55,shared,cutoff);
 const r=run();
 assert.equal(r.values.adsInr,300); assert.equal(r.retainedAt,saved.synced_at);
 assert.equal(r.values.gst,126); assert.equal(r.values.profit,574);
 assert.equal(r.values.roas,1000/300); assert.deepEqual(r.accounts.map(a=>a.adsInr),[100,200]);
 assert.equal(Math.round(r.accounts.reduce((sum,a)=>sum+a.adsUsd,0)*100),Math.round(r.values.adsUsd*100));
 assert.equal(run(r),r);
 const agency='1824756195370935';
 const mixed=run({...part,accounts:[{id:'1'},{id:agency}]},{...saved,
   indian_ad_accounts:[{accountId:'1',spendInr:100},{accountId:agency,spendInr:200}]});
 assert.equal(mixed.values.adsInr,300);
 assert.equal(mixed.adTax,-18);
 assert.equal(mixed.values.gst,162);
 assert.equal(mixed.values.profit,538);
 for(const bad of [{source:'meta_balance_snapshot'},{synced_at:'2026-12-01T11:00:00Z'},
    {ads_cost_inr:500},{indian_ad_spend_inr:null},{indian_ad_accounts:[{accountId:'1',spendInr:300}]},
    {indian_ad_accounts:[{accountId:'1',spendInr:100},{accountId:'1',spendInr:200}]}]){
   assert.equal(run(part,{...saved,...bad}),part);
 }
 assert.equal(run(part,saved,new Set(['1'])),part);
 assert.equal(run(part,saved,new Set(),Date.parse('2026-12-03')),part);
 for(const p of [{...part,key:'soulmate:meta'},{...part,key:'astrorekha:google'},{...part,values:{adsInr:401}},
   {...r,retainedAt:'2026-12-03T00:00:00Z'}])assert.equal(run(p),p);
});

test('aligned India profit needs daily campaign spend only and tracking still needs other fields',async()=>{
 const {fetchMetaTrackingAccount}=require('../src/lib/soulmate-tracking-meta');
 const original=global.fetch,calls=[];
 try{
  global.fetch=async url=>{
   const u=new URL(url);calls.push(u);
   if(u.pathname.endsWith('/insights'))return Response.json({data:[{date_start:'2026-12-01',campaign_id:'12345',spend:'345.67'},{date_start:'2026-12-01',campaign_id:'56789',spend:'100'}]});
   if(u.pathname.endsWith('/campaigns'))throw Error('Metadata unavailable');
   return Response.json({name:'Test',currency:'INR',timezone_name:'Asia/Kolkata',timezone_offset_hours_utc:5.5});
  };
  const cred={accountId:'98765888',accessToken:'fixture-spend',campaignIds:['12345'],startDate:'2026-10-01',active:true};
  const dates={start:'2026-12-01',end:'2026-12-01'};
  const r=await fetchMetaTrackingAccount(cred,dates,92.55,'calendar_ist',true,true);
  assert.equal(r.account.error,undefined);assert.equal(r.dailySpendInr[dates.start].total,345.67);
  assert.equal(calls.length,2);assert.equal(calls[1].searchParams.get('fields'),'campaign_id,date_start,spend');
  assert.equal(calls[1].searchParams.has('breakdowns'),false);
  assert.deepEqual(JSON.parse(calls[1].searchParams.get('filtering'))[0].value,['12345']);
  const tracking=await fetchMetaTrackingAccount(cred,dates,92.55,'calendar_ist',true);
  assert.match(tracking.account.error,/Metadata unavailable/);
 }finally{global.fetch=original}
});

for(const country of ['india','us']) test(country+' consolidated refresh combines saved days and the last two reporting dates once',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-14T10:00:00Z')});
 const all=['2026-12-11','2026-12-12','2026-12-13','2026-12-14'];
 const [main,soul]=country==='india'?['astrorekha','soulmate']:['us-main','us-soulmate'];
 const currency=country==='india'?'INR':'USD';
 const calls=[],writes=[];
 const mocked=(name,key,fn)=>t.mock.method(require('../src/lib/'+name),key,fn);
 mocked('admin-source-finance','readAdSourceFinance',async(_,f,s,start,end)=>all.filter(d=>d>=start&&d<=end).map(date=>({
   date,received:0,refund:0,orders:0,refunds:0,bundleReceived:0,bundleRefund:0,bundleOrders:0,salesTax:0,gateways:{}})));
 const report={account:{id:'google:test',currency},dailySpendInr:Object.fromEntries(all.map(d=>[d,{total:0,indian:0}])),warnings:[]};
 mocked('google-ads-reporting','readConsolidatedGoogleContext',async()=>({accountId:'test',campaigns:[],reports:{[main]:report,[soul]:report},fetchedAt:'2026-12-14T09:00Z'}));
 const creds=async()=>[{accountId:'111',campaignIds:['1111'],startDate:all[0],startTime:'00:00'}];
 if(country==='india')mocked('normal-meta-campaigns','normalMetaCredentials',creds);
 else mocked(main+'-tracking-data','soulmateTrackingCredentials',creds);
 mocked(soul+'-tracking-data','soulmateTrackingCredentials',async()=>[]);
 const account={id:'111',name:'fixture',currency,timezone:country==='india'?'Asia/Kolkata':'America/New_York'};
 mocked((country==='india'?soul:main)+'-tracking-meta','fetchMetaTrackingAccount',async(_,window)=>{
   calls.push(window);
   return {account,dailySpendInr:Object.fromEntries(all.map(d=>[d,{total:20,indian:0}])),warnings:[]};
 });
 mocked('profit-day-store','readProfitDays',async(_,scope)=>new Map(all.slice(0,3).map(d=>[d,{covered:true,accounts:scope.endsWith(':'+main)?[{account,total:10,indian:0}]:[]}])) );
 mocked('profit-day-store','saveProfitDays',async(_,scope,days)=>writes.push([...days.keys()]));
 const db={from(){const q={select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
 const load=require('../src/lib/consolidated-profit-data').loadConsolidatedProfit;
 const get=r=>r.total.contributions.find(p=>p.key===main+':meta').values[country==='india'?'adsInr':'adsUsd'];
 assert.equal(get(await load(db,country,all[0],all[1],true)),20);
 assert.deepEqual(calls,[]);assert.deepEqual(writes,[]);
 assert.equal(get(await load(db,country,all[0],all[3],true)),60);
 assert.deepEqual(calls,[{start:all[2],end:all[3]}]);
 assert.deepEqual(writes,[[all[2]],[all[2]]]);
});

test('India reconciles a settled calendar observation once without replacing a newer or differently scoped cost',()=>{
 const {recoverCalendarSpend}=require('../src/lib/consolidated-meta-recovery');
 const part={key:'astrorekha:meta',accounts:[{id:'1',adsInr:30},{id:'2',adsInr:50}],
   fetchedAt:'2026-12-14T13:25:48Z',salesTax:180,
   values:{received:1000,refund:0,adsInr:80,adsUsd:1,platformFee:2,topUpCharge:0}};
 const saved={source:'payu_live_and_verified_backups',date:'2026-12-13',synced_at:'2026-12-14T17:45:52Z',
   ads_cost_inr:90,indian_ad_spend_inr:90,indian_ad_accounts:[{accountId:'2',spendInr:55},{accountId:'1',spendInr:35}]};
 const run=(p,s=saved,shared=new Set())=>recoverCalendarSpend(p,s,90,shared,0);
 const result=run(part);
 assert.equal(result.values.adsInr,90);
 assert.equal(result.values.platformFee,2);
 assert.equal(result.values.received,1000);
 assert.deepEqual(result.accounts.map(a=>a.adsInr),[35,55]);
 assert.equal(result.fetchedAt,saved.synced_at);
 assert.equal(result.retainedAt,undefined);
 assert.equal(run(result),result);
 for(const synced_at of [part.fetchedAt,'2026-12-14T12:00:00Z','invalid'])assert.equal(run(part,{...saved,synced_at}),part);
 assert.equal(run(part,saved,new Set(['1'])),part);
 assert.equal(run(part,{...saved,indian_ad_accounts:[{accountId:'2',spendInr:55},{accountId:'3',spendInr:35}]}),part);
 assert.equal(part.values.adsInr,80);
});
