const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(r,...args){return resolve.call(this,r.startsWith('@/')?path.join(process.cwd(),'src',r.slice(2)):r,...args)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
let calls=[], googleFail=false, lastScope;
const load=Module._load;Module._load=function(r,...args){
 if(r==='./google-ads-reporting')return {googleOrderAccount:row=>row.accountId,savedGoogleCampaigns:async()=>{if(googleFail)throw Error('Unavailable');return []},readConsolidatedGoogleContext:async()=>({accountId:'india',campaigns:[]})};
 if(r==='./supabase-admin')return {getSupabaseAdmin:()=>({})};
 if(r==='./admin-source-finance')return {readAdSourceFinance:async(db,funnel,source,start,end,mode,scope,onPurchase)=>{lastScope=scope;calls.push({funnel,source,mode});onPurchase({id:'o1',gateway:'shiprocket',gateway_transaction_id:'t1'},start,'2026-12-01T06:00:00Z',188682);return[{date:start,received:188682}]}};
 return load.call(this,r,...args);
};
global.fetch=async()=>{throw Error('No live network in tests')};
const {NextRequest}=require('next/server');
const {SUPERPROFILE_REPORTING_NOTE}=require('../src/lib/superprofile-finance');
const {applyPlatformFeeDay,readPlatformFeeDays}=require('../src/lib/platform-fee-report');
const {withPlatformFees,withConsolidatedPlatformFees}=require('../src/lib/platform-fee-response');
test('report uses the selected revenue timing and source, and computes per captured order',async()=>{
 for(const mode of ['calendar_ist','business_1130_ist']) for(const source of ['all','meta','google']){
  const day=(await readPlatformFeeDays(()=>({}),['2026-12-01'],'astrorekha',source,mode)).get('2026-12-01');
  assert.equal(day.fastrrCommission,4453);assert.equal(day.platformFee,4453);assert.deepEqual(calls.at(-1),{funnel:'astrorekha',source,mode});
 }
});
test('verified fee deduction leaves revenue, GST, ads, top-up and ROAS unchanged',()=>{
 const row={date:'2026-12-01',grossRevenue:1886.82,revenue:1886.82,netRevenue:1000,gst:100,adsCostINR:200,topUpCharge:20,roas:3};
 const day={platformFee:4453,platformFeeGst:679,knownPlatformFee:4453,fastrrCommission:4453,gatewayFee:0,missingFeePayments:0,feeReceipts:188682};
 const r=applyPlatformFeeDay(row,day,true);assert.equal(r.netRevenue,955.47);assert.equal(r.platformFee,44.53);assert.equal(r.platformFeeGst,6.79);
 for(const key of ['revenue','gst','adsCostINR','topUpCharge','roas'])assert.equal(r[key],row[key]);
 assert.equal(row.netRevenue,1000);
 assert.equal(applyPlatformFeeDay(row,{...day,feeReceipts:1},true).netRevenue,null);
 const minor=applyPlatformFeeDay({...row,received:188682,profit:100000},day,false);assert.equal(minor.profit,95547);assert.equal(minor.platformFee,4453);assert.equal(minor.platformFeeGst,679);
});
test('confirmed Fastrr fee is deducted once and repeat refresh never modifies cached input',async()=>{
 const body={rows:[{date:'2026-12-01',grossRevenue:1886.82,revenue:1886.82,netRevenue:1000,gst:100}],totals:{netRevenue:1000,revenue:1886.82},exchangeRate:90};
 const req=new NextRequest('https://astrorekha.com/api/admin/profit-sheet?dayMode=calendar_ist&adSource=meta');
 let previous;
 for(let i=0;i<2;i++){
  const r=await(await withPlatformFees(req,Response.json(body),'astrorekha')).json();
  assert.equal(r.rows[0].knownPlatformFee,44.53);assert.equal(r.rows[0].platformFee,44.53);assert.equal(r.rows[0].netRevenue,955.47);assert.equal(r.rows[0].gst,100);assert.equal(r.totals.netRevenue,955.47);
  if(previous)assert.deepEqual(r,previous);previous=r;
 }
 assert.equal(body.rows[0].netRevenue,1000);
});
test('cached informational payment timing never appears in the warning banner',async()=>{
 const req=new NextRequest('https://astrorekha.com/api/admin/profit-sheet?adSource=meta');
 const body={rows:[{date:'2026-12-01',grossRevenue:1886.82,revenue:1886.82,netRevenue:1000,reportingTimeNote:SUPERPROFILE_REPORTING_NOTE}]};
 for (const warning of ['', 'Ad spend is still updating.']) {
  const result=await(await withPlatformFees(req,Response.json({...body,syncWarning:[warning,SUPERPROFILE_REPORTING_NOTE].filter(Boolean).join(' ')}),'astrorekha')).json();
  assert.equal(result.syncWarning,warning || null);
  assert.equal(result.rows[0].reportingTimeNote,SUPERPROFILE_REPORTING_NOTE);
 }
});

test('non-success responses and non-report endpoints are not changed',async()=>{
 const req=new NextRequest('https://astrorekha.com/api/admin/profit-sheet');
 for(const response of [Response.json({error:'no'},{status:401}),Response.json({preparing:true},{status:202}),Response.json({gateways:[]})])assert.equal(await withPlatformFees(req,response,'astrorekha'),response);
});

test('Google fee rows use the owning account and its calendar window; context failure preserves revenue',async()=>{
 const req=new NextRequest('https://astrorekha.com/api/admin/profit-sheet?adSource=google');
 const body={dayMode:'google_account',account:{id:'india',timezone:'Asia/Calcutta'},rows:[{date:'2026-12-01',grossRevenue:1886.82,revenue:1886.82,netRevenue:1000,gst:100}]};
 const report=await(await withPlatformFees(req,Response.json(body),'astrorekha')).json();
 assert.equal(lastScope.timezone,'Asia/Calcutta');
 assert.equal(lastScope.include({accountId:'india'}),true);assert.equal(lastScope.include({accountId:'usa'}),false);
 assert.equal(report.rows[0].platformFee,44.53);
 googleFail=true;
 try {const failed=await(await withPlatformFees(req,Response.json(body),'astrorekha')).json();assert.equal(failed.rows[0].platformFee,null);assert.equal(failed.rows[0].revenue,1886.82);assert.equal(failed.rows[0].gst,100);} finally{googleFail=false;}
});
test('US Stripe sheets do not inherit India Fastrr pricing',async()=>{
 const req=new NextRequest('https://astrorekha.com/api/admin/us-main/profit');
 for(const funnel of ['us-main','us-soulmate']){const response=Response.json({rows:[{date:'2026-12-01',profit:100}]});assert.equal(await withPlatformFees(req,response,funnel),response);}
});
test('fee adjustment preserves ad and GST bounds',()=>{
 const bounds={adsCostINR:{min:100,max:200},adsCostUSD:{min:1,max:2},gst:{min:10,max:20},netRevenue:{min:1000,max:1100}};
 const r=applyPlatformFeeDay({date:'2026-12-01',grossRevenue:1886.82,revenue:1886.82,netRevenue:1000,financialBounds:bounds},{platformFee:4453,knownPlatformFee:4453,fastrrCommission:4453,gatewayFee:0,missingFeePayments:0,feeReceipts:188682},true);
 assert.deepEqual(r.financialBounds.adsCostINR,bounds.adsCostINR);assert.deepEqual(r.financialBounds.gst,bounds.gst);assert.deepEqual(r.financialBounds.netRevenue,{min:955.47,max:1055.47});assert.equal(bounds.netRevenue.min,1000);
});

test('consolidated report deducts each source fee once, retaining GST and cached input',async()=>{
 const {combineRow,financialValues,totalRows}=require('../src/lib/consolidated-profit');
 const parts=['astrorekha:meta','soulmate:meta'].map(key=>({key,label:key,note:'Source reporting scope.',values:financialValues({received:1886.82,refund:0,adsInr:200,adsUsd:2,gst:100,orders:1,bundles:1,topUpCharge:10},'INR')}));
 const row=combineRow('2026-12-01',parts,[],'INR');
 const body={country:'india',currency:'INR',exchangeRate:100,rows:[row],total:{...totalRows([row],'INR'),topUps:[{key:'saved-top-up'}],topUpNote:'Existing detail'}};
 const result=await(await withConsolidatedPlatformFees(Response.json(body))).json();
 assert.equal(result.rows[0].values.platformFee,89.06);
 assert.equal(result.rows[0].contributions[0].platformFeeGst,6.79);
 assert.equal(result.total.contributions[0].platformFeeGst,6.79);
 for(const part of result.rows[0].contributions){assert.equal(part.note,'Source reporting scope.');assert.match(part.platformFeeNote,/Fastrr/);}
 assert.match(result.total.contributions[0].platformFeeNote,/Fastrr/);
 assert.equal(result.total.values.platformFee,89.06);assert.deepEqual(result.total.topUps,body.total.topUps);assert.equal(result.total.topUpNote,body.total.topUpNote);
 assert.equal(result.rows[0].values.profit,Number((row.values.profit-89.06).toFixed(2)));
 for(let i=0;i<parts.length;i++)assert.equal(result.rows[0].contributions[i].values.profit,Number((parts[i].values.profit-44.53).toFixed(2)));
 assert.equal(result.rows[0].values.profit,result.rows[0].contributions.reduce((n,p)=>n+p.values.profit,0));
 assert.equal(result.rows[0].values.gst,row.values.gst);assert.equal(row.values.platformFee,0);
 const legacy=JSON.parse(JSON.stringify(row));delete legacy.contributions[0].values.platformFee;delete legacy.contributions[1].values.platformFee;
 assert.equal(combineRow(legacy.date,legacy.contributions,[],'USD').values.platformFee,0);
});

test('regional fee timing follows the actual fixed revenue window, not an unsupported query parameter',async()=>{
 const req=new NextRequest('https://astrorekha.com/api/admin/soulmate/profit?dayMode=calendar_ist&adSource=meta');
 const body={rows:[{date:'2026-12-01',received:188682,revenue:188682,profit:100000}]};
 const report=await(await withPlatformFees(req,Response.json(body),'soulmate')).json();
 assert.equal(calls.at(-1).mode,'business_1130_ist');assert.equal(report.rows[0].profit,95547);
});

test('Pine Labs uses a matched settlement including tax, never a blanket zero', async () => {
  const { createHash } = require('node:crypto');
  const ledger = require('../src/lib/pinelabs-mpr-ledger.json');
  const { pineLabsSettlementFee } = require('../src/lib/pinelabs-settled-fees');
  const { summarizePlatformFees } = require('../src/lib/platform-fees');
  const row = { id: 'fixture', gateway: 'pinelabs', gateway_order_id: 'ord', gateway_transaction_id: 'txn' };
  const hash = createHash('sha256').update(JSON.stringify(['soulmate', 'pinelabs', 'fixture', 'ord', 'txn', 117882])).digest('hex');
  const purchase = {id:row.id, paymentKey:'pinelabs:txn', gateway:'pinelabs', currency:'INR', occurredAt:'2026-11-16T05:00:00Z', amountMinor:117882};
  assert.equal(pineLabsSettlementFee('soulmate', row, 117882), undefined);
  ledger[hash] = { report: '2026-11-17', row: 3, feePaise: 0 };
  try {
    for (const override of [{id:'other'}, {gateway:'shiprocket'}, {gateway_order_id:'x'}, {gateway_transaction_id:'x'}]) {
      assert.equal(pineLabsSettlementFee('soulmate', {...row, ...override}, 117882), undefined);
    }
    assert.equal(pineLabsSettlementFee('astrorekha', row, 117882), undefined);
    assert.equal(pineLabsSettlementFee('soulmate', row, 117883), undefined);
    for (const amount of [0, 149]) {
      ledger[hash].feePaise = amount;
      const fee = pineLabsSettlementFee('soulmate', row, 117882);
      assert.equal(summarizePlatformFees([purchase, purchase], [fee, fee]).platformFee, amount);
      const mixed = summarizePlatformFees([purchase, {...purchase, paymentKey:'pinelabs:other'}], [fee]);
      assert.equal(mixed.platformFee, amount + 2711);
      assert.equal(mixed.platformFeeGst, amount === 0 ? 0 : null);
      assert.equal(mixed.estimatedFeePayments, 1);
    }
  } finally {
    delete ledger[hash];
  }
});
