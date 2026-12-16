const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(r,...args){return resolve.call(this,r.startsWith('@/')?path.join(process.cwd(),'src',r.slice(2)):r,...args)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
let testDb;
const load=Module._load;Module._load=function(r,...args){if(r==='./supabase-admin')return {getSupabaseAdmin:()=>testDb};return load.call(this,r,...args)};
global.fetch=async()=>{throw Error('Tests must not make network requests')};
const {NextRequest}=require('next/server');
const {reconstructAgencyTopUp}=require('../src/lib/profit-fees');
const {topUpsForWindow,readProfitTopUps}=require('../src/lib/profit-topups');
const {applyTopUpDay,withTopUpCharges,withConsolidatedTopUps}=require('../src/lib/profit-topup-response');
const {financialValues,combineRow,totalRows}=require('../src/lib/consolidated-profit');
const event=(at='2026-12-01T06:00:00Z')=>({id:'source-1',accountId:'1824756195370935',accountName:'Shiprocket test',kind:'limit_change',at,currency:'INR',amount:40939,before:100000,after:140939,reference:'fixture'});
function fixtureDb(history=[event()],fail=false){let calls=0;return {get calls(){return calls},from(table){calls++;assert.ok(['admin_balance_runs','admin_balance_history'].includes(table));let ascending=true,offset=0;const q={select(){return q},not(){return q},is(){return q},order(k,opt){if(k==='started_at')ascending=opt?.ascending!==false;return q},limit(){return q},in(){return q},gte(){return q},lt(){return q},range(n){offset=n;return q},async maybeSingle(){return {data:{started_at:ascending?'2026-12-01T06:00:00Z':'2026-12-07T06:00:00Z'},error:fail?{}:null}},then(ok,bad){return Promise.resolve({data:history.slice(offset,offset+500).map(payload=>({id:payload.id,payload})),error:fail?{}:null}).then(ok,bad)}};return q}}}
test('recharge reconstruction retains the complete GST separately from the agency fee',()=>{
 assert.deepEqual(reconstructAgencyTopUp(4093900),{rechargeMinor:4999881,agencyFeeMinor:143287,gstMinor:762694});
 assert.deepEqual(reconstructAgencyTopUp(1000000),{rechargeMinor:1221300,agencyFeeMinor:35000,gstMinor:186300});
});
test('repeat event IDs/imports deduplicate by account, timestamp and before/after',()=>{
 const e=event();const rows=topUpsForWindow([e,{...e,id:'another-import'}, {...e,accountId:'unrelated'}],[e.accountId],Date.parse('2026-12-01'),Date.parse('2026-12-02'));
 assert.equal(rows.length,1);assert.equal(rows[0].agencyFeeMinor,143287);
 assert.equal(topUpsForWindow([{...e,amount:-1}],[e.accountId],Date.parse('2026-12-01'),Date.parse('2026-12-02')).length,0);
 assert.throws(()=>topUpsForWindow([{...e,amount:40000}],[e.accountId],Date.parse('2026-12-01'),Date.parse('2026-12-02')),/evidence/);
 assert.throws(()=>topUpsForWindow([e,{...e,before:200000,after:240939}],[e.accountId],Date.parse('2026-12-01'),Date.parse('2026-12-02')),/Conflicting/);
 assert.equal(topUpsForWindow([{...e,before:0,after:e.amount}],[e.accountId],Date.parse('2026-12-01'),Date.parse('2026-12-02')).length,0);
});
test('both reporting timings; midnight and 11:30 boundary belong to exactly one day',async()=>{
 const events=[event('2026-12-01T05:59:59Z'),{...event('2026-12-01T06:00:00Z'),id:'next'}];
 const db=fixtureDb(events);
 const biz=await readProfitTopUps(db,['2026-11-30','2026-12-01'],'astrorekha','all','business_1130_ist','INR',90);
 assert.equal(biz.get('2026-11-30').topUps.length,1);assert.equal(biz.get('2026-12-01').topUps.length,1);
 const cal=await readProfitTopUps(db,['2026-12-01'],'astrorekha','meta','calendar_ist','INR',90);
 assert.equal(cal.get('2026-12-01').topUpCharge,286574);
});
test('non-agency funnels and Google do not inherit or duplicate agency account charges',async()=>{
 const db=fixtureDb();for(const [f,s] of [['us-main','all'],['us-soulmate','meta'],['soulmate','meta'],['astrorekha','google']]){
 const result=await readProfitTopUps(db,['2026-12-01'],f,s,'calendar_ist','INR',90);assert.equal(result.get('2026-12-01').topUpCharge,0)}assert.equal(db.calls,0);
});
test('incomplete history or failed read leaves charges/profit unknown',async()=>{
 for(const db of [fixtureDb([],true),fixtureDb()]){const days=await readProfitTopUps(db,['2026-01-01'],'astrorekha','all','calendar_ist','INR',90);assert.equal(days.get('2026-01-01').topUpCharge,null)}
 const row={date:'2026-12-01',revenue:10000,netRevenue:2000,gst:100,roas:2};
 const result=applyTopUpDay(row,{topUpCharge:null,topUpGstCredit:null,topUps:[]},true);assert.equal(result.netRevenue,null);assert.equal(result.gst,null);assert.equal(result.roas,2);
 assert.equal(result.profitUnavailable,undefined,'Missing top-up history must not change the existing GST availability flag');
});
test('unregistered funnels need no top-up database client',async()=>{
 const result=await readProfitTopUps(()=>{throw Error('Unexpected database client')},['2026-12-01'],'soulmate','meta','calendar_ist','INR',90);
 assert.equal(result.get('2026-12-01').topUpCharge,0);
});
test('top-up GST lowers net GST and raises profit bounds; fee remains a separate deduction',()=>{
 const bounds={adsCostINR:{min:100,max:200},adsCostUSD:{min:1,max:2},gst:{min:10,max:20},netRevenue:{min:1780,max:1890}};
 const row={date:'2026-12-01',revenue:2000,netRevenue:null,gst:100,adsCostINR:200,roas:10,financialBounds:bounds};
 const r=applyTopUpDay(row,{topUpCharge:35000,topUpGstCredit:186300,topUps:[]},true);
 assert.deepEqual(r.financialBounds.netRevenue,{min:3293,max:3403});assert.deepEqual(r.financialBounds.gst,{min:-1853,max:-1843});assert.equal(r.gst,-1763);assert.equal(r.adsCostINR,200);assert.equal(r.roas,10);assert.equal(row.financialBounds.netRevenue.min,1780);
 const unknown=applyTopUpDay(row,{topUpCharge:null,topUpGstCredit:null,topUps:[]},true);assert.equal(unknown.financialBounds,undefined);assert.equal(unknown.gst,null);
});
test('cached base response is overlaid once on each read, including totals and repeat refresh',async()=>{
 testDb=fixtureDb();const body={rows:[{date:'2026-12-01',revenue:10000,netRevenue:2000,gst:100,roas:2}],totals:{revenue:10000,netRevenue:2000,gst:100},exchangeRate:90};
 const request=new NextRequest('https://astrorekha.com/api/admin/profit-sheet?dayMode=calendar_ist');
 for(let i=0;i<2;i++){const r=await (await withTopUpCharges(request,Response.json(body),'astrorekha')).json();assert.equal(r.rows[0].netRevenue,8194.07);assert.equal(r.rows[0].gst,-7526.94);assert.equal(r.totals.netRevenue,8194.07);assert.equal(r.totals.gst,-7526.94);assert.equal(r.totals.topUpCharge,1432.87)}
 assert.equal(body.rows[0].netRevenue,2000);
});
test('consolidated report deducts only the owning contribution and totals reconcile',async()=>{
 testDb=fixtureDb();const values=financialValues({received:10000,refund:0,adsUsd:10,adsInr:900,gst:100,orders:1,bundles:1},'INR');
 const rows=[combineRow('2026-12-01',[{key:'astrorekha:meta',label:'Main',values},{key:'soulmate:meta',label:'Soul',values}],[],'INR')];
 const report={country:'india',currency:'INR',rows,total:totalRows(rows,'INR'),exchangeRate:90};
 const r=await (await withConsolidatedTopUps(Response.json(report))).json();assert.equal(r.rows[0].values.topUpCharge,1432.87);assert.equal(r.rows[0].values.profit,24194.07);assert.equal(r.total.values.profit,24194.07);assert.equal(r.rows[0].values.gst,-7426.94);assert.equal(r.rows[0].topUps.length,1);
});

test('11 December Shiprocket spend has no spend credit and one recharge credit',()=>{
 const {calculateProfitSheetGst,directIndianSpend}=require('../src/lib/profit-sheet-gst');
 const indianAdAccounts=[{accountId:'1824756195370935',spendInr:45048.96}];
 const calc=calculateProfitSheetGst(69159,.18,directIndianSpend(indianAdAccounts));
 assert.equal(calc.adGstCredit,0);
 const row={date:'2026-12-11',revenue:69159,netRevenue:69159-45048.96-calc.gst,gst:calc.gst,adsCostINR:45048.96,
  gstBreakdown:{...calc,indianAdSpendInr:45048.96,indianAdAccounts}};
 const day={topUpCharge:143287,topUpGstCredit:762694,topUps:[]};
 const next=applyTopUpDay(row,day,true);
 assert.equal(next.gst,4821.68);assert.equal(next.topUpGstCredit,7626.94);assert.equal(next.netRevenue,17855.49);
 assert.equal(next.gstBreakdown.topUpGstCredit,7626.94);assert.equal(next.revenue,row.revenue);assert.equal(next.adsCostINR,row.adsCostINR);
 assert.deepEqual(applyTopUpDay(next,day,true),next);
 assert.equal(Math.round((next.netRevenue-1632.21)*100)/100,16223.28);
});
test('US reports disregard all tax and fee deductions while preserving missing data and balances',async()=>{
 const {usProfitRow}=require('../src/lib/us-profit-reporting');
 const row={date:'2026-12-11',revenue:10000,adsInr:2500,salesGst:1800,adGst:450,topUpCharge:350,platformFee:236,balance:null,profit:4664};
 const next=usProfitRow(row);assert.equal(next.profit,7500);assert.equal(next.balance,null);
 for(const key of ['salesGst','adGst','topUpCharge','topUpGstCredit','platformFee'])assert.equal(next[key],0);
 assert.deepEqual(usProfitRow(next),next);assert.equal(row.profit,4664);
 assert.equal(usProfitRow({...row,adsInr:null}).profit,null);assert.equal(usProfitRow({...row,revenue:null}).profit,null);
 assert.equal(usProfitRow({...row,adsInr:NaN}).profit,null);assert.equal(usProfitRow({...row,stale:true}).profit,null);
 assert.equal(usProfitRow(row,false).profit,null);
 for(const funnel of ['us-main','us-soulmate']) {
  const request=new NextRequest('https://astrorekha.com/api/admin/'+funnel+'/profit?adSource=google');
  const result=await(await withTopUpCharges(request,Response.json({rows:[row],additionalReports:[{rows:[row],unknownRefundTime:true}]}),funnel)).json();
  assert.equal(result.rows[0].profit,7500);assert.equal(result.additionalReports[0].rows[0].profit,null);
 }
});
test('consolidated recharge GST follows the owning funnel/source, with no duplicate credit on refresh',async()=>{
 testDb=fixtureDb();const {filterConsolidatedSource}=require('../src/lib/consolidated-profit');
 const values=financialValues({received:10000,refund:0,adsUsd:10,adsInr:900,gst:100,orders:1,bundles:1},'INR');
 const parts=['astrorekha:meta','astrorekha:google','soulmate:meta','soulmate:google'].map(key=>({key,label:key,values}));
 const rows=[combineRow('2026-12-01',parts,[],'INR')];
 const report={country:'india',currency:'INR',rows,total:totalRows(rows,'INR'),exchangeRate:90};
 const result=await(await withConsolidatedTopUps(Response.json(report))).json();
 const again=await(await withConsolidatedTopUps(Response.json(result))).json();
 assert.equal(result.total.values.gst,again.total.values.gst);assert.equal(result.total.values.profit,again.total.values.profit);
 const owner=result.rows[0].contributions.find(p=>p.key==='astrorekha:meta');assert.equal(owner.topUpGstCredit,7626.94);
 assert.equal(result.rows[0].contributions.filter(p=>p.topUpGstCredit>0).length,1);
 assert.equal(Math.round(result.rows[0].contributions.reduce((sum,p)=>sum+p.values.profit,0)*100)/100,result.rows[0].values.profit);
 assert.equal(filterConsolidatedSource(result,'google').total.contributions.some(p=>p.topUpGstCredit>0),false);
 assert.equal(filterConsolidatedSource(result,'all',['soulmate']).total.contributions.some(p=>p.topUpGstCredit>0),false);
 const us=combineRow('2026-12-01',parts,[],'USD');assert.equal(us.values.gst,0);assert.equal(us.values.topUpCharge,0);assert.equal(us.values.platformFee,0);
 assert.equal(us.values.profit,us.values.revenue-us.values.adsUsd);
});

test('US consolidated breakdowns recalculate old cached tax-bearing contributions without changing balances',async()=>{
 const part={key:'us-main:google',label:'US main',salesTax:18,adTax:2,values:{...financialValues({received:100,refund:5,adsUsd:10,adsInr:900,gst:0,orders:1,bundles:1},'USD'),gst:20,topUpCharge:3,platformFee:2,profit:60}};
 const balances=[{id:'shared',name:'Shared',value:null,capturedAt:''}];
 const row={date:'2026-12-11',contributions:[part],balances,values:part.values};
 const p={country:'us',currency:'USD',exchangeRate:90,rows:[row],total:row};
 const result=await(await withConsolidatedTopUps(Response.json(p))).json();
 assert.equal(result.rows[0].values.profit,85);assert.equal(result.rows[0].contributions[0].values.profit,85);
 assert.equal(result.rows[0].contributions[0].salesTax,0);assert.equal(result.rows[0].contributions[0].values.platformFee,0);
 assert.deepEqual(result.rows[0].balances,balances);assert.equal(part.values.profit,60);
});

test('historical India GST uses total revenue in both windows and a single top-up credit on repeated reads',()=>{
 const {calculate}=require('./recalculate-india-ad-gst.cjs');
 const {applyTopUpDay}=require('../src/lib/profit-topup-response');
 for(const [mode,revenue,old,gst,net] of [
   ['calendar_ist',30849.12,4705.80,5552.84,2502.18],
   ['business_1130_ist',33248.98,5071.88,5984.82,2934.16],
 ]){
   const row={date:'2026-12-14',synced_at:'2026-12-16T10:00:00Z',revenue,
    gst:old,sales_gst_paise:Math.round(old*100),ads_cost_inr:10000,indian_ad_spend_inr:10000,
    indian_ad_accounts:[{accountId:'1824756195370935',spendInr:10000}]};
   const patch=calculate(row,mode);
   assert.equal(patch.gst,gst);
   assert.deepEqual(Object.keys(patch).sort(),['gst','net_revenue','profit_percent']);
   assert.deepEqual(calculate({...row,...patch},mode),{});
   const charge={topUpCharge:57313,topUpGstCredit:305066,topUps:[]};
   const output=applyTopUpDay({date:row.date,revenue,gst:patch.gst,netRevenue:patch.net_revenue},charge,true);
   assert.equal(output.gst,net);
   assert.deepEqual(applyTopUpDay(output,charge,true),output);
 }
});
