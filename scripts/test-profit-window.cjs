const fs=require("fs"),ts=require("typescript"),vm=require("vm"),assert=require("node:assert/strict");
const now=Date.parse("2026-12-14T10:00:00Z");
class FixedDate extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
function mod(file,mocks={},rewrite=x=>x){
 const exports={};
 const js=ts.transpileModule(rewrite(fs.readFileSync("src/"+file+".ts","utf8")),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(js,{exports,require:id=>id==="node:crypto"?require(id):mocks[id]||{},Date:FixedDate,URL,Response,console,Intl,URLSearchParams});
 return exports;
}
const first='2026-12-01',last='2026-12-14',old='2026-12-07';
const completion=mod("lib/profit-completion");
const dates=Array.from({length:14},(_,i)=>completion.shiftReportDate(first,i));
const {test}=require("node:test");
for (const funnel of ['soulmate','us-main','us-soulmate']){
test(funnel+' refresh restricts selected dates on POST and automatic GET',async()=>{
 const log=[];let gap=false;
 const ledger={
  syncSoulmateProfitLedger:async(_,start,end)=>{log.push([start,end]);return {start,end}},
  readSoulmateProfitLedger:async(_,start,end)=>({rows:dates.filter(d=>d>=start&&d<=end&&(!gap||d!==dates[3])).map(date=>({date,syncedAt:'2026-12-14T09:59:00Z'})),missing:[]})};
 const job=mod('lib/profit-refresh-jobs',{'./profit-completion':completion,['./'+funnel+'-profit-ledger']:ledger});
 const route=mod('app/api/admin/'+funnel+'/profit/route',{'@/lib/profit-window':mod('lib/profit-window',{'./profit-completion':completion}),'@/lib/profit-refresh-jobs':job,'@/lib/admin-access':{withAdminAccess:f=>f},'@/lib/profit-topup-response':{withTopUpCharges:(_,r)=>r},'@/lib/platform-fee-response':{withPlatformFees:(_,r)=>r},'@/lib/admin-source-finance':{readAdSourceFinance:async()=>[]},'@/lib/admin-acquisition':{parseAdSource:()=>'meta'},'next/server':{NextResponse:Response},['@/lib/'+funnel+'-admin']:{soulmateAdmin:async()=>({})},['@/lib/'+funnel+'-profit-ledger']:ledger,['@/lib/'+funnel+'-profit']:mod('lib/'+funnel+'-profit',{'./us-soulmate-analytics-range':{US_ANALYTICS_LAUNCH_DATE:'2026-10-28'}})});
 const req={nextUrl:new URL("https://example.invalid/?start="+first+"&end="+old),json:async()=>({mode:'last2',start:first,end:old})};
 for(const step of ['POST','GET','GET']){
 const r=await route[step](req);
 assert.equal(r.status,200,JSON.stringify(await r.json()));
 assert.equal(log.length,0);
 if(step==='GET')gap=true;
 }

 for(const [days,expected] of [[undefined,[dates[12],last]],[[first,last],[last,last]],[[dates[12]],[dates[12],dates[12]]]]){
  req.json=async()=>({mode:'last2',start:first,end:last,days});
  const response=await route.POST(req);
  assert.equal(response.status,200);
  assert.deepEqual(log.splice(0),[expected]);
 }
 req.nextUrl=new URL('https://example.invalid/?start='+first+'&end='+last+'&refreshDates='+first+','+last);
 ledger.readSoulmateProfitLedger=async()=>({rows:[],missing:[]});
 assert.equal((await route.GET(req)).status,200);
 assert.deepEqual(log.splice(0),[[last,last]]);
 await job.refreshRegionalProfit({},funnel);
 assert.deepEqual(log,[[dates[12],last]]);
});
}
test('midnight, 11:30 IST and the New York DST boundary use reporting days',()=>{
 const w=mod('lib/profit-window',{'./profit-completion':completion});
 const at=Date.parse('2026-12-14T05:59:59Z');
 assert.equal(completion.reportingToday('business_1130_ist',at),dates[12]);
 assert.equal(completion.reportingToday('calendar_ist',at),dates[13]);
 assert.equal(completion.reportingToday('business_1130_ist',at+1000),dates[13]);
 const span=w.advertiserDates(Date.parse('2026-11-01T04:00Z'),Date.parse('2026-11-02T05:00Z'),'America/New_York');
 assert.equal(span.since,'2026-11-01'); assert.equal(span.until,span.since);
});
test('scheduled normal refresh never reopens a missing older date in either timing',async()=>{
 const calls=[];
 const db={from(){return {select(){return this},gte(){return this},lte(){return this},
   order(){return {data:[{date:first,exchange_rate:91}]}}}}};
 const job=mod('lib/profit-refresh-jobs',{'./profit-completion':completion,
   './normal-profit-report':{syncProfitSheetRows:async(_,start,end,rate,mode)=>calls.push([start,end,rate,mode])}});
 for(const mode of ['business_1130_ist','calendar_ist']){
  await job.refreshNormalProfit(db,mode);
  assert.deepEqual(calls.splice(0),[[last,last,91,mode],[dates[12],dates[12],91,mode]]);
 }
});
