const assert = require('node:assert/strict');
const {test, beforeEach} = require('node:test');
const Module = require('node:module'), path = require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name,parent,...rest) { return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../../src',name.slice(2)):name,parent,...rest); };
const stub = (file,exports) => { const id=require.resolve(file); require.cache[id]={id,filename:id,loaded:true,exports}; };
// Never load production secrets or contact a provider/database from this suite.
global.fetch = async () => { throw Error('Unexpected network call'); };
Object.assign(process.env,{SHIPROCKET_CHECKOUT_API_KEY:'fixture',SHIPROCKET_CHECKOUT_API_SECRET:'fixture',SHIPROCKET_CHECKOUT_ENVIRONMENT:'production'});
const id='src'+'a'.repeat(24), providerId='b'.repeat(24), customerId='support-customer';
let tables, apiCalls, grants, writes, legacyApply, remotePatch, outage, grantFailure, paymentReads, changeOwnerAtRead;
const db = {from(table) {
  let filters=[],patch,insert;
  const run=async()=>{
    if(table==='payments' && ++paymentReads===changeOwnerAtRead) tables.payments[0].user_id='someone-else';
    if(insert){ const record={id:'action-'+tables[table].length,...insert};tables[table].push(record);writes++;return {data:{...record},error:null}; }
    const matching=(tables[table]||[]).filter(row=>filters.every(f=>f(row)));
    if(patch) { writes++;matching.forEach(row=>Object.assign(row,patch)); }
    return {data:matching[0]?{...matching[0]}:null,error:null};
  };
  const q={select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},neq(k,v){filters.push(r=>r[k]!==v);return q},
    or(value){if(value.startsWith('gateway_check_until.'))filters.push(r=>!r.gateway_check_until||Date.parse(r.gateway_check_until)<Date.now());return q},
    update(p){patch=p;return q},insert(p){insert=p;return q},single:run,maybeSingle:run,then(ok,bad){return run().then(ok,bad)}};
  return q;
},rpc(){legacyApply++;throw Error('Fastrr must never use legacy support_apply');}};
stub('../../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../../src/lib/support/auth',{db:()=>db,checked:r=>{if(r.error)throw Error('DB failure');return r.data},audit:async(actor,event,target,detail)=>{tables.support_audit.push({actor,event,target,detail});}});
stub('../../src/lib/support/customer',{customerSnapshot:async()=>({})});
stub('../../src/lib/support/reports',{calculateBirth:async()=>{throw Error('Unexpected birth repair')},recoverReport:async()=>{throw Error('Unexpected report repair')}});
stub('../../src/lib/soulmate-purchase-tracking',{sendSoulmatePurchase:async()=>{throw Error('Wrong funnel')}});
stub('../../src/lib/soulmate-invoice',{confirmSoulmatePurchase:async()=>{throw Error('Wrong funnel')}});
const api=require('../../src/lib/shiprocket-checkout-api');
const capture=()=>({txn_id:'F1',pg_transaction_id:'AP1',gateway:'Airpay',payment_status:'Success',amount:100,amount_received:100,created_at:'2026-11-25T12:00:00Z'});
stub('../../src/lib/shiprocket-checkout-api',{...api,fetchShiprocketOrder:async()=>{apiCalls++;await Promise.resolve();if(outage)throw Error('Provider unavailable');return {order_id:providerId,cart_data:{items:[{variant_id:'123',quantity:1}]},currency:'INR',status:'SUCCESS',payment_type:'PREPAID',payment_status:'Success',total_amount_payable:100,payments:[capture()],...remotePatch};}});
stub('../../src/lib/payu-fulfillment',{fulfillPayUPayment:async(p,o)=>{
  assert.equal(o.verifiedByShiprocketApi,true);assert.equal(p.amount,'100.00');assert.equal(o.paidAt,'2026-11-25T12:00:00.000Z');
  if(grantFailure)throw Error('Fulfillment unavailable');
  const payment=tables.payments.find(r=>r.id===p.txnid);
  if(!payment.fulfilled_at){grants++;Object.assign(payment,{payment_status:'paid',fulfilled_at:new Date().toISOString(),paid_at:o.paidAt,gateway_transaction_id:p.mihpayid});}
  return {success:true};
}});
const {verifyPurchase,paymentFor,reconcileSupportFastrrPayment}=require('../../src/lib/support/payments');
const {createAction,executeAction}=require('../../src/lib/support/actions');
const {reconcileShiprocketOrder}=require('../../src/lib/shiprocket-reconciliation');
const actor={id:'staff',role:'support',kind:'api'};
const request={customerId,kind:'reconcile_payment',reason:'Verified receipt supplied by the customer',requestKey:'11111111-1111-4111-8111-111111111111',payload:{paymentId:id}};
beforeEach(()=>{
 apiCalls=grants=writes=legacyApply=paymentReads=0;changeOwnerAtRead=-1;outage=grantFailure=false;remotePatch={};
 tables={payments:[{id,user_id:customerId,gateway:'shiprocket',gateway_order_id:providerId,amount:10000,currency:'INR',payment_mode:'live',payment_status:'pending',customer_email:'fixture@example.invalid',type:'bundle',bundle_id:'palm-birth',fulfilled_at:null}],shiprocket_checkout_sessions:[{order_id:id,provider_order_id:providerId,variant_id:'123',payment_mode:'live'}],support_actions:[],support_cases:[],support_audit:[]};
});
test('support provider verification is read-only and returns saved purchase benefits',async()=>{
 const before=JSON.stringify(tables);const verified=await verifyPurchase(tables.payments[0]);
 assert.equal(verified.transactionId,'F1');assert.deepEqual(verified.features,['palmReading','birthChart']);assert.equal(verified.coins,15);
 assert.equal(writes,0);assert.equal(grants,0);assert.equal(JSON.stringify(tables),before);
});
test('support action reuses Fastrr fulfillment and repeated requests do not grant twice',async()=>{
 const result=await createAction(actor,request);assert.equal(result.status,'complete');assert.equal(grants,1);assert.equal(legacyApply,0);
 assert.equal(tables.payments[0].gateway_transaction_id,'F1');assert.equal(tables.payments[0].paid_at,'2026-11-25T12:00:00.000Z');
 const retry=await createAction(actor,request);assert.equal(retry.id,result.id);assert.equal(tables.support_actions.length,1);assert.equal(apiCalls,1);
 await createAction(actor,{...request,requestKey:'22222222-2222-4222-8222-222222222222'});assert.equal(grants,1);assert.equal(apiCalls,1);
 assert.ok(tables.support_audit.some(r=>r.event==='payment_reconciled'));
});
test('support and callback recovery share the payment lease',async()=>{
 const results=await Promise.all([createAction(actor,request),reconcileShiprocketOrder(id)]);
 assert.equal(grants,1);assert.equal(apiCalls,1);assert.equal(legacyApply,0);assert.equal(tables.payments[0].payment_status,'paid');
 assert.ok(['complete','needs_review'].includes(results[0].status));
});
for(const [label,patch] of [
 ['pending',{status:'INITIATED',payment_status:null}],['wrong order',{order_id:'c'.repeat(24)}],
 ['wrong amount',{total_amount_payable:99}],['wrong currency',{currency:'USD'}],
 ['wrong cart',{cart_data:{items:[{variant_id:'456',quantity:1}]}}],['COD',{payment_type:'COD'}],
 ['multiple captures',{payments:[capture(),{...capture(),txn_id:'F2'}]}],
 ['wrong gateway',{payments:[{...capture(),gateway:'Paytm'}]}],
 ['underpaid capture',{payments:[{...capture(),amount_received:99}]}],
 ['missing payment time',{payments:[{...capture(),created_at:''}]}],
])test(label+' never completes a support repair or grants access',async()=>{
 remotePatch=patch;const result=await createAction(actor,request);assert.equal(result.status,'needs_review');assert.equal(grants,0);assert.equal(legacyApply,0);assert.equal(tables.payments[0].payment_status,'pending');
});
test('missing session and busy verification remain open without another provider call',async()=>{
 tables.shiprocket_checkout_sessions=[];let r=await createAction(actor,request);assert.equal(r.status,'needs_review');assert.equal(apiCalls,0);
 tables.payments[0].gateway_check_until=new Date(Date.now()+60000).toISOString();r=await reconcileSupportFastrrPayment(id,customerId).catch(e=>e);assert.match(r.message,/not complete/);assert.equal(grants,0);assert.equal(apiCalls,0);
});
test('wrong owner, refunded receipts, unsupported benefits and environment mismatch do not grant',async()=>{
 const original={...tables.payments[0]};
 for(const patch of [{user_id:'other'},{payment_status:'refunded'},{payment_status:'partially_refunded'},{payment_status:'chargeback'},{payment_mode:'test'},{type:'unknown',bundle_id:null}]){
  tables.payments[0]={...original,...patch};await assert.rejects(reconcileSupportFastrrPayment(id,customerId));assert.equal(grants,0);assert.equal(apiCalls,0);
 }
 tables.payments[0]={...original,user_id:null};await assert.rejects(paymentFor(id,customerId,true),/locks the original order identity/);
});
test('support ownership is rechecked inside the shared reconciler before the cached-paid fast path',async()=>{
 Object.assign(tables.payments[0],{payment_status:'paid',fulfilled_at:'2026-11-25T12:00:00Z'});
 const action={id:'action',customer_id:customerId,actor_id:'staff',kind:'reconcile_payment',payload:{paymentId:id},status:'running'};tables.support_actions.push(action);
 changeOwnerAtRead=3;const r=await executeAction(action);assert.equal(r.status,'needs_review');assert.equal(grants,0);assert.equal(apiCalls,0);
});
test('provider and fulfillment failures stay reviewable and retry safely',async()=>{
 outage=true;let r=await createAction(actor,request);assert.equal(r.status,'needs_review');assert.equal(grants,0);
 outage=false;grantFailure=true;tables.payments[0].gateway_check_until=null;
 r=await createAction(actor,{...request,requestKey:'22222222-2222-4222-8222-222222222222'});assert.equal(r.status,'needs_review');assert.equal(grants,0);
 grantFailure=false;tables.payments[0].gateway_check_until=null;
 r=await createAction(actor,{...request,requestKey:'33333333-3333-4333-8333-333333333333'});assert.equal(r.status,'complete');assert.equal(grants,1);
});
test('paid but unfulfilled Fastrr receipt still verifies and grants only once',async()=>{
 tables.payments[0].payment_status='paid';
 const result=await createAction(actor,request);assert.equal(result.status,'complete');assert.equal(grants,1);assert.equal(apiCalls,1);
 await reconcileSupportFastrrPayment(id,customerId);assert.equal(grants,1);assert.equal(apiCalls,1);
});
test('conflicting saved transaction and provider session binding cannot grant',async()=>{
 tables.payments[0].gateway_transaction_id='different-capture';let result=await createAction(actor,request);assert.equal(result.status,'needs_review');assert.equal(grants,0);
 tables.payments[0].gateway_transaction_id=null;tables.payments[0].gateway_check_until=null;tables.payments[0].gateway_order_id='d'.repeat(24);
 result=await createAction(actor,{...request,requestKey:'22222222-2222-4222-8222-222222222222'});assert.equal(result.status,'needs_review');assert.equal(grants,0);assert.equal(apiCalls,1);
});
