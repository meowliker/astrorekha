const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');
const {inspectSuperProfileRefund,auditSuperProfilePostPayments}=require('../src/lib/superprofile-post-payment-audit');
const creator='b'.repeat(24),page='c'.repeat(24),id='ARSP'+'a'.repeat(32),reference='arsp_'+'d'.repeat(43);
const hash=createHash('sha256').update(reference).digest('hex');
const evidence={saleId:'e'.repeat(24),orderId:'provider-order',pageId:page,creatorId:creator,amountMinor:99002,currency:'INR',providerCreatedAt:'2026-11-26T13:00:00.000Z',checkoutReferenceHash:hash};
const sale=patch=>({saleId:evidence.saleId,orderId:evidence.orderId,currency:'INR',grossCollected:'990.02',processedRefunds:'0.00',refundCoverageComplete:true,createdAt:evidence.providerCreatedAt,utm:{utm_content:reference},...patch});
const response=(patch={})=>({amountUnit:'major_units',items:[sale(patch)]});
function fixture(){
 process.env.SUPERPROFILE_CREATOR_ID=creator;
 const db=memoryDb();db.tables.payments=[{id,gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',gateway_merchant_id:'account',payment_mode:'live',payment_status:'paid',amount:99002,currency:'INR',gateway_transaction_id:evidence.orderId,paid_at:null,fulfilled_at:'2026-11-26T13:05:00.000Z',is_internal_order:true}];
 db.tables.superprofile_grants=[{order_id:id,creator_id:creator,provider_order_id:evidence.orderId,sale_id:evidence.saleId,evidence:{...evidence}}];
 db.tables.superprofile_checkout_bindings=[{order_id:id,page_id:page,creator_id:creator,account_id:'account',mode:'live',reference_hash:hash,reference_transport:'utm_content'}];
 return {db,config:{accountId:'account',mode:'live',pageIds:[page]}};
}
const reader=async name=>name==='get_product_context'?{creatorId:creator}:response();
test('zero, partial and full cumulative refunds retain unknown timestamps',()=>{
 for(const [amount,state,minor]of [['0.00','none',0],['1.01','partial',101],['990.02','full',99002]]){
  const result=inspectSuperProfileRefund(response({processedRefunds:amount}),evidence);
  assert.deepEqual(result,{amountMinor:99002,refundedMinor:minor,refundState:state,refundOccurredAt:null,paymentOccurredAt:null});
 }
});
test('incomplete coverage, wrong identity/reference/amount/currency/date and malformed refund amounts fail closed',()=>{
 for(const patch of [{refundCoverageComplete:false},{saleId:'f'.repeat(24)},{utm:null},{utm:{utm_content:'arsp_'+'f'.repeat(43)}},{grossCollected:'990.03'},{currency:'USD'},{createdAt:'2026-11-27T13:00:00.000Z'},...['-1','0.001','1e2','990.03',null,1,'NaN'].map(processedRefunds=>({processedRefunds}))])assert.throws(()=>inspectSuperProfileRefund(response(patch),evidence));
 assert.throws(()=>inspectSuperProfileRefund({amountUnit:'minor_units',items:[sale()]},evidence));
 assert.throws(()=>inspectSuperProfileRefund({amountUnit:'major_units',items:[sale(),sale()]},evidence));
 assert.equal(inspectSuperProfileRefund({amountUnit:'major_units',items:[]},evidence),null);
});
test('actual audit reads only owned paid records and never mutates finance, grants or customer access',async()=>{
 const {db,config}=fixture();
 for(const [key,value] of Object.entries({gateway:'paytm',app_id:'vedicrekha',funnel_id:'other',gateway_merchant_id:'other',payment_mode:'test',payment_status:'pending'})) db.tables.payments.push({...db.tables.payments[0],id:'foreign-'+key,[key]:value});
 const before=JSON.stringify(db.tables);
 const report=await auditSuperProfilePostPayments(db,config,reader);
 assert.equal(report.complete,true);assert.equal(report.needsReview,0);assert.equal(report.missingPaymentTimes,1);assert.equal(report.results.length,1);
 assert.equal(JSON.stringify(db.tables),before);assert.ok(db.calls.every(c=>c.operation==='select'));
 assert.equal(report.results[0].orderId,id);
});
test('confirmed refund flags review without a fabricated dated financial entry',async()=>{
 const {db,config}=fixture(),before=JSON.stringify(db.tables);
 const report=await auditSuperProfilePostPayments(db,config,async name=>name==='get_product_context'?{creatorId:creator}:response({processedRefunds:'12.34'}));
 assert.equal(report.complete,true);assert.equal(report.needsReview,1);assert.equal(report.results[0].observation.refundedMinor,1234);assert.equal(JSON.stringify(db.tables),before);
});
test('mismatched saved grant or missing automatic reference never queries sales',async()=>{
 for(const patch of [{amountMinor:1},{checkoutReferenceHash:undefined},{pageId:'f'.repeat(24)},{creatorId:'f'.repeat(24)}]){
  const {db,config}=fixture();Object.assign(db.tables.superprofile_grants[0].evidence,patch);let calls=0;
  const report=await auditSuperProfilePostPayments(db,config,async name=>{calls++;return reader(name)});
  assert.equal(report.complete,false);assert.equal(report.needsReview,1);assert.equal(calls,1);
 }
});
test('provider pagination must finish; duplicates, looping cursors and caps cannot report healthy',async()=>{
 for(const mode of ['duplicate','loop','cap','error','missing']){
  const {db,config}=fixture();let calls=0;
  const report=await auditSuperProfilePostPayments(db,config,async name=>{
   if(name==='get_product_context')return {creatorId:creator};calls++;
   if(mode==='error')throw Error('private credentials');
   if(mode==='missing')return {amountUnit:'major_units',items:[]};
   return {amountUnit:'major_units',items:calls===1||mode==='duplicate'?[sale()]:[],nextCursor:mode==='loop'?'same':'page'+calls};
  });
  assert.equal(report.complete,false);assert.equal(report.needsReview,1);assert.ok(calls<=3);assert.ok(!JSON.stringify(report).includes('private credentials'));
 }
});
test('truncation is explicit and wrong creator cannot audit sales',async()=>{
 const {db,config}=fixture();db.tables.payments.push({...db.tables.payments[0],id:'ARSP'+'f'.repeat(32)});
 const report=await auditSuperProfilePostPayments(db,config,reader,1);assert.equal(report.complete,false);assert.equal(report.truncated,true);assert.equal(report.results.length,1);
 await assert.rejects(auditSuperProfilePostPayments(db,config,async()=>({creatorId:'f'.repeat(24)})),/account mismatch/);
});
