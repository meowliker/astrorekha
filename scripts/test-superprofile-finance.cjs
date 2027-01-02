const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,parent,...rest)};
const {superProfileFinanceTime,readSuperProfileFinance}=require('../src/lib/superprofile-finance');
const {readAdSourceFinance}=require('../src/lib/admin-source-finance');
const id='ARSP'+'a'.repeat(32),merchant='b'.repeat(24),at='2026-12-09T05:59:59Z';
const sale={id,amount:65962,currency:'INR',type:'bundle',gateway:'superprofile',payment_status:'paid',payment_mode:'live',app_id:'astrorekha',funnel_id:'main',gateway_merchant_id:merchant,payment_verified_at:at,fulfilled_at:'2026-12-09T06:00:01Z',created_at:'2026-12-01T00:00:00Z',is_internal_order:false,is_test:false,gateway_transaction_id:'order_abcdefgh1234',superprofile_grants:{order_id:id,creator_id:merchant,provider_order_id:'order_abcdefgh1234'},superprofile_checkout_bindings:{order_id:id,account_id:merchant,creator_id:merchant},utm_source:'facebook',utm_medium:'paid_social'};
function database(rows,error=false){return {from(table){assert.equal(table,'payments');const filters=[];let start=0,end=999;const q={select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},gte(k,v){filters.push(r=>r[k]!=null&&r[k]>=v);return q},lt(k,v){filters.push(r=>r[k]!=null&&r[k]<v);return q},is(k,v){filters.push(r=>(r[k]??null)===v);return q},or(s){assert.equal(s,'gateway.is.null,gateway.neq.superprofile');filters.push(r=>r.gateway!=='superprofile');return q},like(k,v){assert.equal(v,'pay_refund_%');filters.push(r=>String(r[k]).startsWith('pay_refund_'));return q},order(){return q},range(a,b){start=a;end=b;return q},then(ok,bad){return Promise.resolve(error?{error:{message:'fixture'}}:{data:rows.filter(r=>filters.every(f=>f(r))).slice(start,end+1),error:null}).then(ok,bad)}};return q}}}
test('financial observations require exactly one matching grant and never fabricate paid time',()=>{
 assert.equal(superProfileFinanceTime(sale),at);assert.equal(superProfileFinanceTime({...sale,superprofile_grants:[sale.superprofile_grants]}),at);
 for(const change of [{payment_verified_at:null},{fulfilled_at:null},{fulfilled_at:'2026-12-08T00:00:00Z'},{is_test:true},{is_internal_order:true},{payment_status:'pending'},{currency:'USD'},{funnel_id:'us-main'},{app_id:'vedicrekha'},{amount:-100},{amount:1.5},{superprofile_grants:[]},{superprofile_grants:[sale.superprofile_grants,sale.superprofile_grants]},{superprofile_grants:{order_id:id,creator_id:'wrong'}}])assert.equal(superProfileFinanceTime({...sale,...change}),null);
 assert.equal(sale.paid_at,undefined);
});
test('verified ledger deduplicates orders, omits tests and fails closed on incomplete reads',async()=>{
 const rows=await readSuperProfileFinance(database([sale,sale,{...sale,is_test:true}]),'2026-12-09T00:00:00Z','2026-12-10T00:00:00Z');assert.equal(rows.length,1);assert.equal(rows[0].amount,65962);assert.equal(rows[0].occurredAt,at);
 await assert.rejects(readSuperProfileFinance(database([],true),'2026-12-09','2026-12-10'),/Unable to read/);
});
test('source reports use observation boundaries once, preserve source tags and existing Fastrr receipts',async()=>{
 const old={id:'src_existing',amount:99002,type:'bundle',gateway:'shiprocket',payment_mode:'live',payment_status:'paid',currency:'INR',fulfilled_at:'2026-12-09T06:00:01Z',created_at:'2026-12-01T00:00:00Z',utm_source:'google',utm_medium:'cpc'};
 const data=[sale,sale,{...sale,id:'ARSP'+'c'.repeat(32),is_internal_order:true},old];
 const days=await readAdSourceFinance(database(data),'astrorekha','all','2026-12-08','2026-12-09','business_1130_ist');
 assert.equal(days[0].received,65962);assert.equal(days[0].orders,1);assert.equal(days[0].superProfileObservedOrders,1);assert.equal(days[1].received,99002);
 const calendar=await readAdSourceFinance(database(data),'astrorekha','all','2026-12-09','2026-12-09','calendar_ist');assert.equal(calendar[0].received,164964);assert.equal(calendar[0].orders,2);
 const google=await readAdSourceFinance(database(data),'astrorekha','google','2026-12-09','2026-12-09','calendar_ist');assert.equal(google[0].received,99002);
 const meta=await readAdSourceFinance(database(data),'astrorekha','meta','2026-12-09','2026-12-09','calendar_ist');assert.equal(meta[0].received,65962);
 assert.equal(sale.paid_at,undefined);
});
test('normal profit rebuild includes a verified Cosmofeed sale in both reporting windows once',async()=>{
 const payu=require('../src/lib/payu-api'),original=payu.getPayUTransactions;payu.getPayUTransactions=async()=>[];
 try {const {loadProfitFinancialRows}=require('../src/lib/normal-profit-report');
 for(const [mode,date] of [['calendar_ist','2026-12-09'],['business_1130_ist','2026-12-08']]){const result=await loadProfitFinancialRows(database([sale,sale]),'2026-12-08','2026-12-09',mode);assert.equal(result.financialRows.length,1);assert.equal(result.financialRows[0].dayKey,date);assert.equal(result.financialRows[0].amount,659.62);assert.equal(result.financialRows[0].gateway,'superprofile');assert.equal(result.paymentRows.length,0);}
 }finally{payu.getPayUTransactions=original}
});

test('the confirmed setup purchase is excluded from sales and fees in both timings without changing payment evidence',async()=>{
 const setupId='ARSPcced9187dccd58f6f5b7783baa302ae8';
 const setup={...sale,id:setupId,payment_verified_at:'2026-12-09T11:42:18Z',fulfilled_at:'2026-12-09T11:42:18Z',superprofile_grants:{...sale.superprofile_grants,order_id:setupId},superprofile_checkout_bindings:{...sale.superprofile_checkout_bindings,order_id:setupId}};
 const customer={...sale,payment_verified_at:setup.payment_verified_at,fulfilled_at:setup.fulfilled_at};
 const fastrr={...customer,id:'fastrr-customer',gateway:'shiprocket',amount:188682};
 const before=JSON.stringify(setup);
 const {readPlatformFeeDays,applyPlatformFeeDay}=require('../src/lib/platform-fee-report');
 const {summarizePlatformFees}=require('../src/lib/platform-fees');
 for(const mode of ['calendar_ist','business_1130_ist']){
  const db=database([setup,setup,fastrr]);
  for(const source of ['all','meta']){
   const [day]=await readAdSourceFinance(db,'astrorekha',source,'2026-12-09','2026-12-09',mode);
   assert.equal(day.received,188682);assert.equal(day.orders,1);assert.equal(day.superProfileObservedOrders,undefined);
   const fee=(await readPlatformFeeDays(()=>db,['2026-12-09'],'astrorekha',source,mode)).get('2026-12-09');
   assert.equal(fee.platformFee,4453);assert.equal(fee.feeReceipts,188682);assert.equal(fee.missingFeePayments,0);
   const row={date:'2026-12-09',revenue:1886.82,grossRevenue:1886.82,netRevenue:1000};
   assert.equal(applyPlatformFeeDay(row,fee,true).netRevenue,955.47);
   assert.equal(applyPlatformFeeDay(row,fee,true).netRevenue,955.47);
  }
 }
 const kept=await readSuperProfileFinance(database([setup,customer]),'2026-12-09','2026-12-10');
 assert.equal(kept.length,1);assert.equal(kept[0].id,customer.id);
 assert.equal(summarizePlatformFees([{id:customer.id,paymentKey:customer.id,gateway:'superprofile',amountMinor:65962,currency:'INR',occurredAt:customer.payment_verified_at}]).platformFee,3892);
 assert.equal(JSON.stringify(setup),before);
});

test('tracking and finance agree at the cutoff, require owner and grant, and reject competing orders',async()=>{
 const {paidPayments}=require('../src/lib/tracking-sales');
 const {paidAt,trackingDayStartUtc,nextTrackingDayStartUtc}=require('../src/lib/tracking-dashboard');
 const rows=[sale,sale,{...sale,is_internal_order:true},{...sale,is_test:true},
  {...sale,superprofile_checkout_bindings:null},{...sale,superprofile_grants:null},
  {...sale,gateway_transaction_id:'another'},{...sale,payment_mode:'test'}];
 for(const [mode,day,n] of [['calendar_ist','2026-12-09',1],['business_1130_ist','2026-12-08',1],['business_1130_ist','2026-12-09',0]]){
  const t=await paidPayments(database(rows),trackingDayStartUtc(day,mode),nextTrackingDayStartUtc(day,mode));
  const [f]=await readAdSourceFinance(database(rows),'astrorekha','all',day,day,mode);
  assert.equal(t.length,n);assert.equal(f.orders,n);assert.equal(f.received,n*sale.amount);
  if(n)assert.equal(paidAt(t[0]),at);
 }
 const other='ARSP'+'f'.repeat(32);
 const competing={...sale,id:other,superprofile_grants:{...sale.superprofile_grants,order_id:other},superprofile_checkout_bindings:{...sale.superprofile_checkout_bindings,order_id:other}};
 await assert.rejects(paidPayments(database([sale,competing]),'2026-12-08','2026-12-10'),/Conflicting/);
 await assert.rejects(readAdSourceFinance(database([sale,competing]),'astrorekha','all','2026-12-09','2026-12-09','calendar_ist'),/Conflicting/);
});

test('the Profit Sheet uses the rounded SuperProfile rate and settlement evidence can be read separately',async()=>{
 const {superProfileSettlementFee}=require('../src/lib/superprofile-settled-fees');
 const {summarizePlatformFees}=require('../src/lib/platform-fees');
 const {readPlatformFeeDays}=require('../src/lib/platform-fee-report');
 const row={...sale,gateway_order_id:sale.gateway_transaction_id};
 const key=require('node:crypto').createHash('sha256').update(JSON.stringify(['astrorekha',row.gateway,id,row.gateway_order_id,row.gateway_transaction_id,row.amount])).digest('hex');
 const ledger={[key]:{feePaise:3891,gstPaise:593,reference:'fixture'}};
 const actual=superProfileSettlementFee('astrorekha',row,65962,ledger);
 assert.equal(superProfileSettlementFee('astrorekha',row,65963,ledger),undefined);
 const p={id,paymentKey:'superprofile:'+row.gateway_transaction_id,gateway:row.gateway,amountMinor:row.amount,currency:'INR',occurredAt:at};
 const fee=(await readPlatformFeeDays(()=>database([row,row]),['2026-12-09'],'astrorekha','all','calendar_ist')).get('2026-12-09');
 assert.equal(fee.platformFee,3892);assert.equal(fee.platformFeeGst,594);assert.equal(fee.fastrrCommission,0);assert.match(fee.platformFeeNote,/5% of the order value plus 18% GST/);
 const settled=summarizePlatformFees([p,p],[actual,actual]);
 assert.equal(settled.platformFee,3891);assert.equal(settled.platformFeeGst,593);assert.equal(settled.platformFeeNote,undefined);
 assert.throws(()=>summarizePlatformFees([p],[actual,{...actual,gstMinor:594}]),/Conflicting/);
});
