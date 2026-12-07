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
test('recharge reconstruction only returns total and agency fee; no GST profit deduction',()=>{
 assert.deepEqual(reconstructAgencyTopUp(4093900),{rechargeMinor:4999881,agencyFeeMinor:143287});
 assert.deepEqual(reconstructAgencyTopUp(1000000),{rechargeMinor:1221300,agencyFeeMinor:35000});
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
 const result=applyTopUpDay(row,{topUpCharge:null,topUps:[]},true);assert.equal(result.netRevenue,null);assert.equal(result.gst,100);assert.equal(result.roas,2);
 assert.equal(result.profitUnavailable,undefined,'Missing top-up history must not change the existing GST availability flag');
});
test('unregistered funnels need no top-up database client',async()=>{
 const result=await readProfitTopUps(()=>{throw Error('Unexpected database client')},['2026-12-01'],'soulmate','meta','calendar_ist','INR',90);
 assert.equal(result.get('2026-12-01').topUpCharge,0);
});
test('profit and margin deduct fee once, while GST, revenue, ads, ROAS and bounds remain intact',()=>{
 const bounds={adsCostINR:{min:100,max:200},adsCostUSD:{min:1,max:2},gst:{min:10,max:20},netRevenue:{min:1780,max:1890}};
 const row={date:'2026-12-01',revenue:2000,netRevenue:null,gst:100,adsCostINR:200,roas:10,financialBounds:bounds};
 const r=applyTopUpDay(row,{topUpCharge:35000,topUps:[]},true);
 assert.deepEqual(r.financialBounds.netRevenue,{min:1430,max:1540});assert.deepEqual(r.financialBounds.gst,bounds.gst);assert.equal(r.gst,100);assert.equal(r.adsCostINR,200);assert.equal(r.roas,10);assert.equal(row.financialBounds.netRevenue.min,1780);
 const unknown=applyTopUpDay(row,{topUpCharge:null,topUps:[]},true);assert.deepEqual(unknown.financialBounds.gst,bounds.gst);assert.equal(unknown.financialBounds.netRevenue,undefined);
});
test('cached base response is overlaid once on each read, including totals and repeat refresh',async()=>{
 testDb=fixtureDb();const body={rows:[{date:'2026-12-01',revenue:10000,netRevenue:2000,gst:100,roas:2}],totals:{revenue:10000,netRevenue:2000,gst:100},exchangeRate:90};
 const request=new NextRequest('https://astrorekha.com/api/admin/profit-sheet?dayMode=calendar_ist');
 for(let i=0;i<2;i++){const r=await (await withTopUpCharges(request,Response.json(body),'astrorekha')).json();assert.equal(r.rows[0].netRevenue,567.13);assert.equal(r.rows[0].gst,100);assert.equal(r.totals.netRevenue,567.13);assert.equal(r.totals.topUpCharge,1432.87)}
 assert.equal(body.rows[0].netRevenue,2000);
});
test('consolidated report deducts only the owning contribution and totals reconcile',async()=>{
 testDb=fixtureDb();const values=financialValues({received:10000,refund:0,adsUsd:10,adsInr:900,gst:100,orders:1,bundles:1},'INR');
 const rows=[combineRow('2026-12-01',[{key:'astrorekha:meta',label:'Main',values},{key:'soulmate:meta',label:'Soul',values}],[],'INR')];
 const report={country:'india',currency:'INR',rows,total:totalRows(rows,'INR'),exchangeRate:90};
 const r=await (await withConsolidatedTopUps(Response.json(report))).json();assert.equal(r.rows[0].values.topUpCharge,1432.87);assert.equal(r.rows[0].values.profit,16567.13);assert.equal(r.total.values.profit,16567.13);assert.equal(r.rows[0].values.gst,200);assert.equal(r.rows[0].topUps.length,1);
});
