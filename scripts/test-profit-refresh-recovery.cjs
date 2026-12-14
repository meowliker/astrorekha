const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const page=fs.readFileSync('src/app/(app)/admin/revenue/page.tsx','utf8');
const source=page.slice(page.indexOf('  const fetchProfitSheet = async'),page.indexOf('  const fetchMetaBreakdown = async'))+'\nexports.run=fetchProfitSheet;';
function fixture(responses, sameQuery=true){
 const updates={},calls=[],exports={};
 const context={exports,AbortSignal,console:{error(){}},URL,Date,Error,encodeURIComponent,
 profitInFlight:{current:null},setProfitSyncProgress:v=>updates.progress=v,profitSheetRequestIdRef:{current:0},profitSheetDayMode:'calendar_ist',profitSheetSelectedDates:[],profitSheetStartDate:'2026-10-01',profitSheetEndDate:'2026-10-14',profitSheetCustomExchangeRate:'93',adSource:'all',sourceRef:{current:'all'},profitGoogleAccount:'all',
 profitLoadedQueryRef:{current:sameQuery?'all:calendar_ist:2026-10-01:2026-10-14:93':''},INDIAN_AD_GST_START_DATE:'2026-10-01',
 localStorage:{getItem:()=> 'test-session',removeItem(){}},router:{push(){}},sourceUrl:x=>x,
 getIstDateTimeParts:()=>({dayKey:'2026-12-04'}),getCurrentBusinessDateIso:()=> '2026-12-04',
 fetch:async url=>{calls.push(url);const item=responses.shift();if(item instanceof Error)throw item;assert.ok(item,'Unexpected request');return {ok:item.status<400,status:item.status,json:async()=>item.body};}};
 for(const key of ['Loading','Error','Data','FetchedAt','Preparing','Refreshing','LoadedMode','CustomExchangeRate'])context['setProfitSheet'+key]=v=>{updates[key]=v};
 context.setGoogleUnassigned=()=>{};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,context);
 return {run:()=>exports.run(undefined,true),updates,calls,context,read:()=>exports.run(undefined,false,true)};
}
test('a failed manual Meta refresh still loads saved rows and shows its warning',async()=>{
 const rows=[{date:'2026-10-01',revenue:123,spendUnavailable:true}];
 const f=fixture([{status:200,body:{syncWarning:'Taskmaster IND: ads_read denied',rows}}]);
 await f.run();assert.deepEqual(f.updates.Data,rows);assert.match(f.updates.Error,/Taskmaster IND/);assert.equal(f.calls.length,1);
});
test('one refresh requests the full display range without range sync or automatic historical GST updates',async()=>{
 const f=fixture([{status:200,body:{rows:[{date:'2026-10-01',revenue:123}]}}]);
 await f.run();
 assert.equal(f.calls.length,1);
 assert.match(f.calls[0],/startDate=2026-10-01&endDate=2026-10-14/);
 assert.match(f.calls[0],/refresh=1/);
 assert.doesNotMatch(f.calls[0],/sync=|refreshDates=/);
 assert.equal(f.updates.Data[0].revenue,123);
});
test('manual Meta refresh respects specific dates and background reads do not force a sync',async()=>{
 const f=fixture([{status:200,body:{rows:[]}},{status:200,body:{rows:[]}}]);
 f.context.adSource='meta';f.context.sourceRef.current='meta';
 f.context.profitSheetSelectedDates=['2026-10-01','2026-10-05','2026-10-14'];
 await f.run();await f.read();
 assert.equal(new URL(f.calls[0],'https://example.org').searchParams.get('refreshDates'),'2026-10-05,2026-10-14');
 assert.doesNotMatch(f.calls[1],/refresh=|sync=/);
});
test('network failure retains same-query rows but never retains another reporting window',async()=>{
 const same=fixture([Error('Network unavailable')]);await same.run();assert.equal(same.updates.Data,undefined);assert.match(same.updates.Error,/Network/);
 const other=fixture([Error('Network unavailable')],false);await other.run();assert.equal(other.updates.Data.length,0);
});
test('manual sync keeps visible rows, excludes overlapping focus/poll and double click, then unlocks both buttons',async()=>{
 const f=fixture([{status:200,body:{rows:[]}}]);
 const pending=f.run();
 assert.equal(f.updates.progress,'Refreshing…');
 assert.equal(f.updates.Loading,false);
 const poll=f.read(), duplicate=f.run();
 assert.equal(f.calls.length,1);
 await Promise.all([pending,poll,duplicate]);
 assert.equal(f.calls.length,1);
 assert.equal(f.updates.progress,'');
 assert.equal(f.context.profitInFlight.current,null);
 assert.deepEqual(f.updates.Data,[]);
});
test('Google click forces one report read, background poll does not force refresh',async()=>{
 const f=fixture([{status:200,body:{rows:[]}},{status:200,body:{rows:[]}}]);
 f.context.adSource='google';f.context.sourceRef.current='google';
 await f.run(); await f.read();
 assert.equal(f.calls.length,2);
 assert.match(f.calls[0],/refresh=1/);
 assert.doesNotMatch(f.calls[1],/refresh=|sync=range/);
});
test('missing session reports an error and releases refresh',async()=>{
 const f=fixture([]);f.context.localStorage.getItem=()=>null;
 await f.run();assert.match(f.updates.Error,/sign in/i);assert.equal(f.updates.progress,'');assert.equal(f.calls.length,0);
});
