const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
test('US rollup includes merged Google spend once and preserves unknown Meta history',async()=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const main=require('../src/lib/us-main-tracking-data'),soul=require('../src/lib/us-soulmate-tracking-data');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,main.soulmateTrackingCredentials,soul.soulmateTrackingCredentials];
 const date='2026-11-24';
 finance.readAdSourceFinance=async(_db,funnel,source)=>[{date,received:source==='meta'&&funnel==='us-main'?1000:0,refund:0,orders:source==='meta'&&funnel==='us-main'?1:0,refunds:0,bundleReceived:0,bundleRefund:0,bundleOrders:0,salesTax:0,gateways:{}}];
 const report=cost=>({account:{id:'google:4870113996',currency:'USD'},dailySpendInr:{[date]:{total:cost,indian:0}},warnings:[]});
 google.readConsolidatedGoogleContext=async()=>({accountId:'4870113996',campaigns:[],reports:{'us-main':report(5),'us-soulmate':report(2)},fetchedAt:'2026-12-01T00:00:00Z'});
 main.soulmateTrackingCredentials=async()=>[];soul.soulmateTrackingCredentials=async()=>[];
 const db={from(){const q={select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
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

test('an inaccessible historical account blocks only dates inside its configured window',async()=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const normal=require('../src/lib/normal-meta-campaigns'),soul=require('../src/lib/soulmate-tracking-data'),meta=require('../src/lib/soulmate-tracking-meta');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials,meta.fetchMetaTrackingAccount];
 const dates=['2026-11-24','2026-11-25'];
 finance.readAdSourceFinance=async()=>dates.map(date=>({date,received:0,refund:0,orders:0,refunds:0,bundleReceived:0,bundleRefund:0,bundleOrders:0,salesTax:0,gateways:{}}));
 const report={account:{id:'google:6752275511',currency:'INR'},dailySpendInr:Object.fromEntries(dates.map(d=>[d,{total:0,indian:0}])),warnings:[]};
 google.readConsolidatedGoogleContext=async()=>({accountId:'6752275511',campaigns:[],reports:{astrorekha:report,soulmate:report},fetchedAt:'2026-12-01T00:00:00Z'});
 normal.normalMetaCredentials=async()=>[{accountId:'111',campaignIds:['1111'],startDate:'2026-11-24',startTime:'00:00',endDate:'2026-11-25',endTime:'00:00'}, {accountId:'222',campaignIds:['2222'],startDate:'2026-11-25',startTime:'00:00'}];
 soul.soulmateTrackingCredentials=async()=>[];
 meta.fetchMetaTrackingAccount=async credential=>({account:{id:credential.accountId,name:credential.accountId,currency:'INR',timezone:'Asia/Kolkata',...(credential.accountId==='111'?{error:'Access denied'}:{})},dailySpendInr:{'2026-11-25':{total:10,indian:10}},warnings:[]});
 const db={from(){const q={select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 try{
  delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
  const r=await require('../src/lib/consolidated-profit-data').loadConsolidatedProfit(db,'india',dates[0],dates[1]);
  const get=d=>r.rows.find(r=>r.date===d).contributions.find(x=>x.key==='astrorekha:meta');
  assert.equal(get(dates[0]).values.adsInr,null);assert.equal(get(dates[1]).values.adsInr,10);
  assert.deepEqual(get(dates[1]).accounts.map(a=>a.id),['222']);
 }finally{[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials,meta.fetchMetaTrackingAccount]=originals;}
});

test('India Google GST agrees across both funnels and source totals; Meta policy stays separate',async()=>{
 const finance=require('../src/lib/admin-source-finance'),google=require('../src/lib/google-ads-reporting');
 const normal=require('../src/lib/normal-meta-campaigns'),soul=require('../src/lib/soulmate-tracking-data');
 const originals=[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials];
 const date='2026-12-11';
 finance.readAdSourceFinance=async()=>[{date,received:1200000,refund:200000,orders:2,refunds:1,bundleReceived:1200000,bundleRefund:200000,bundleOrders:2,salesTax:152542,gateways:{}}];
 const report={account:{id:'google:6752275511',currency:'INR'},dailySpendInr:{[date]:{total:4000,indian:4000}},warnings:[]};
 google.readConsolidatedGoogleContext=async()=>({accountId:'6752275511',campaigns:[],reports:{astrorekha:report,soulmate:report},fetchedAt:'2026-12-12T00:00:00Z'});
 normal.normalMetaCredentials=async()=>[];soul.soulmateTrackingCredentials=async()=>[];
 const db={from(){const q={select(){return q},lte(){return q},gt(){return q},gte(){return q},lt(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:{exchange_rate:90}}),then(a,b){return Promise.resolve({data:[]}).then(a,b)}};return q}};
 try{
  delete require.cache[require.resolve('../src/lib/consolidated-profit-data')];
  const r=await require('../src/lib/consolidated-profit-data').loadConsolidatedProfit(db,'india',date,date);
  for(const funnel of ['astrorekha','soulmate']) {
   const p=r.rows[0].contributions.find(x=>x.key===funnel+':google');
   assert.equal(p.salesTax,1800);assert.equal(p.adTax,-720);assert.equal(p.values.gst,1080);assert.equal(p.values.profit,4920);
   assert.equal(p.values.received,12000);assert.equal(p.values.refund,2000);assert.equal(p.values.orders,2);
  }
  const meta=r.rows[0].contributions.find(x=>x.key==='soulmate:meta');assert.equal(meta.salesTax,1525.42);
  assert.equal(r.total.values.gst,r.rows[0].contributions.reduce((n,p)=>n+p.values.gst,0));
 }finally{[finance.readAdSourceFinance,google.readConsolidatedGoogleContext,normal.normalMetaCredentials,soul.soulmateTrackingCredentials]=originals;}
});
