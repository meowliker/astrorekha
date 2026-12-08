const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');let db,calls,fail;
const stub=(name,exports)=>{const id=require.resolve(name);require.cache[id]={id,filename:id,loaded:true,exports}};
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../src/lib/superprofile-reconciliation',{reconcileSuperProfileOrder:async id=>{calls.push(id);if(fail===id)throw Error('private token');return {fulfilled_at:'2026-11-30T08:00:00Z'}}});
const {GET}=require('../src/app/api/cron/reconcile-superprofile-payments/route'),{NextRequest}=require('next/server');
const request=auth=>new NextRequest('http://localhost/api/cron/reconcile-superprofile-payments',{headers:auth?{authorization:'Bearer fixture-cron'}:{}});
const row=id=>({id,gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',gateway_merchant_id:'fixture-account',payment_mode:'live',payment_status:'pending',fulfilled_at:null,gateway_checked_at:null});
beforeEach(()=>{db=memoryDb();calls=[];fail=null;Object.assign(process.env,{CRON_SECRET:'fixture-cron',SUPERPROFILE_FULFILLMENT_ENABLED:'true',SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'fixture-account',SUPERPROFILE_PAGE_IDS:'b'.repeat(24),SUPERPROFILE_RECEIPT_MODE:'live'})});
test('anonymous cron cannot read purchases and every response is private/no-store',async()=>{const r=await GET(request(false));assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(db.calls.length,0);assert.equal(calls.length,0)});
test('scheduled recovery works without a notification and only attempts this app/account/live/main pending orders',async()=>{
 db.tables.payments=[row('owned')];
 for(const [key,value]of Object.entries({gateway:'paytm',app_id:'vedicrekha',funnel_id:'other',gateway_merchant_id:'other',payment_mode:'test',payment_status:'paid',fulfilled_at:'2026-11-29T00:00:00Z'}))db.tables.payments.push({...row('foreign-'+key),[key]:value});
 const r=await GET(request(true));assert.equal(r.status,200);assert.deepEqual(calls,['owned']);assert.deepEqual(await r.json(),{scanned:1,fulfilled:1,errors:0,deferred:0});assert.equal(r.headers.get('cache-control'),'private, no-store');
});
test('one lookup failure does not prevent the next pending order, or leak provider errors',async()=>{db.tables.payments=[row('first'),row('second')];fail='first';const r=await GET(request(true));assert.equal(r.status,503);const body=await r.json();assert.equal(body.fulfilled,1);assert.equal(body.errors,1);assert.deepEqual(calls,['first','second']);assert.ok(!JSON.stringify(body).includes('private token'))});
test('disabled fulfillment leaves pending orders alone and a large backlog is bounded',async()=>{db.tables.payments=[row('owned')];process.env.SUPERPROFILE_FULFILLMENT_ENABLED='false';assert.equal((await GET(request(true))).status,200);assert.equal(calls.length,0);process.env.SUPERPROFILE_FULFILLMENT_ENABLED='true';db.tables.payments=Array.from({length:20},(_,i)=>row('order-'+i));assert.equal((await GET(request(true))).status,200);assert.equal(calls.length,12)});
