const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');let db,verifyCount,grantCount,providerFailure,grantFailure,recoveryCount,recoveredReceipt;
const stub=(p,exports)=>{const id=require.resolve(p);require.cache[id]={id,filename:id,loaded:true,exports}};
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../src/lib/superprofile-api',{verifySuperProfilePayment:async()=>{verifyCount++;if(providerFailure)throw Error('provider unavailable');return {orderId:'provider-fixture'}}});
stub('../src/lib/superprofile-missing-notification',{findMissingSuperProfileNotification:async()=>{recoveryCount++;return recoveredReceipt}});
const {reconcileSuperProfileOrder,fulfillSuperProfileNotification}=require('../src/lib/superprofile-reconciliation');
const {superProfileReference}=require('../src/lib/superprofile-checkout');
const id='ARSP'+'a'.repeat(32),pageId='b'.repeat(24);let receipt;
beforeEach(()=>{
 Object.assign(process.env,{SUPERPROFILE_FULFILLMENT_ENABLED:'true',SUPERPROFILE_CHECKOUT_SIGNING_KEY:'a'.repeat(64),SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'fixture',SUPERPROFILE_PAGE_IDS:pageId,SUPERPROFILE_RECEIPT_MODE:'live'});
 db=memoryDb();verifyCount=grantCount=recoveryCount=0;recoveredReceipt=null;providerFailure=grantFailure=false;
 const hash=createHash('sha256').update(superProfileReference(id)).digest('hex');
 receipt={checkout_reference_hash:hash,account_id:'fixture',mode:'live',page_id:pageId,amount_minor:100,product_title:'Test bundle',selected_product_titles:['Palm'],payment_id:'provider-fixture'};
 db.tables.payments=[{id,gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',payment_mode:'live',gateway_merchant_id:'fixture',currency:'INR',amount:100,payment_status:'pending'}];
 db.tables.superprofile_checkout_bindings=[{reference_hash:hash,order_id:id,account_id:'fixture',mode:'live',page_id:pageId,amount_minor:100,currency:'INR',product_title:'Test bundle',selected_product_titles:['Palm']}];
 db.tables.superprofile_receipts=[{id:1,account_id:'fixture',mode:'live',receipt}];
 db.rpc=async(name)=>{assert.equal(name,'fulfill_superprofile_payment');grantCount++;if(grantFailure)return {error:Error('database unavailable')};Object.assign(db.tables.payments[0],{fulfilled_at:new Date().toISOString(),payment_status:'paid',gateway_transaction_id:'provider-fixture'});return {data:true,error:null}};
 global.fetch=async()=>{throw Error('Network prohibited in fixture')};
});
test('notification verifies through API, then duplicate delivery preserves one grant',async()=>{
 assert.equal(await fulfillSuperProfileNotification(receipt),true);assert.equal(await fulfillSuperProfileNotification(receipt),true);
 assert.equal(grantCount,1);assert.equal(verifyCount,1);
 assert.equal(await fulfillSuperProfileNotification({...receipt,payment_id:'different-charge'}),false);
});
test('concurrent notification and status polling share the verification lease',async()=>{
 await Promise.all([reconcileSuperProfileOrder(id),reconcileSuperProfileOrder(id)]);assert.equal(verifyCount,1);assert.equal(grantCount,1);
});
test('provider and database failures retain pending evidence and succeed on later retry',async()=>{
 providerFailure=true;await assert.rejects(reconcileSuperProfileOrder(id));assert.equal(grantCount,0);
 assert.equal(db.tables.payments[0].payment_status,'pending');assert.equal(db.tables.superprofile_receipts.length,1);
 providerFailure=false;grantFailure=true;db.tables.payments[0].gateway_check_until=null;await assert.rejects(reconcileSuperProfileOrder(id));
 grantFailure=false;db.tables.payments[0].gateway_check_until=null;assert.ok((await reconcileSuperProfileOrder(id)).fulfilled_at);
});
test('unmatched, altered, unowned and disabled flows cannot grant reports',async()=>{
 receipt.amount_minor=99;await reconcileSuperProfileOrder(id);assert.equal(verifyCount,0);assert.equal(grantCount,0);
 db.tables.payments[0].app_id='other';await assert.rejects(reconcileSuperProfileOrder(id));assert.equal(verifyCount,0);
 db.tables.payments[0].app_id='astrorekha';process.env.SUPERPROFILE_FULFILLMENT_ENABLED='false';await reconcileSuperProfileOrder(id);assert.equal(verifyCount,0);
});

test('missing-notification fallback persists provider evidence before fulfillment and duplicate polling does not grant twice',async()=>{
 db.tables.superprofile_receipts=[];recoveredReceipt=receipt;
 db.onWrite=async(table,op)=>{if(table==='superprofile_receipts'&&op==='insert')db.tables.superprofile_receipts[0].id=2;};
 const r=await reconcileSuperProfileOrder(id);assert.equal(r.payment_status,'paid');assert.equal(recoveryCount,1);assert.equal(verifyCount,1);assert.equal(grantCount,1);assert.equal(db.tables.superprofile_receipts.length,1);
 await reconcileSuperProfileOrder(id);assert.equal(grantCount,1);assert.equal(recoveryCount,1);
});
test('missing-notification lookup with no exact paid sale leaves order and entitlements pending',async()=>{db.tables.superprofile_receipts=[];await reconcileSuperProfileOrder(id);assert.equal(recoveryCount,1);assert.equal(verifyCount,0);assert.equal(grantCount,0);assert.equal(db.tables.payments[0].payment_status,'pending');assert.equal(db.tables.superprofile_receipts.length,0);});
