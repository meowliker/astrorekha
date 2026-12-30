const Module=require('node:module'),path=require('node:path'); const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');
const {superProfileReadiness}=require('../src/lib/superprofile-readiness');
const {normalizePricing}=require('../src/lib/pricing');
const {quotePaymentOrder}=require('../src/lib/payment-quote');
const {superProfileProvider}=require('../src/lib/payments/providers/superprofile');
let db;const creator='b'.repeat(24),page='c'.repeat(24);
const offer={referenceTransport:'utm_content',type:'bundle',productIds:['palm-birth'],coupon:null,amountMinor:99002,pageId:page,title:'Palm + Birth',itemId:'d'.repeat(24),itemTitle:'Palm + Birth'};
beforeEach(()=>{db=memoryDb();db.rpc=async()=>({data:1,error:null});db.tables.superprofile_api_credentials=[{creator_id:creator,needs_reconnect:false}];Object.assign(process.env,{SUPERPROFILE_EXTENDED_CATALOG_ENABLED:'false',PAYTM_ENABLED:'true',PAYTM_MID:'fixtureMID',PAYTM_MERCHANT_KEY:'1234567890123456',PAYTM_ENVIRONMENT:'production',SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED:'true',SUPERPROFILE_AUTOMATIC_REFERENCE_VERIFIED:'true',SUPERPROFILE_ENABLED:'true',SUPERPROFILE_CUSTOMER_ROLLOUT_READY:'true',SUPERPROFILE_GA4_ENABLED:'true',SUPERPROFILE_NATIVE_META_VERIFIED:'true',SUPERPROFILE_NATIVE_META_VERIFICATION_DEFERRED:'false',SUPERPROFILE_FULFILLMENT_ENABLED:'true',SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED:'true',SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'fixture',SUPERPROFILE_PAGE_IDS:page,SUPERPROFILE_RECEIPT_MODE:'live',SUPERPROFILE_CREATOR_ID:creator,SUPERPROFILE_CHECKOUT_SIGNING_KEY:'a'.repeat(64),SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY:'a'.repeat(64),SUPERPROFILE_OFFERS_JSON:JSON.stringify([offer])}); const pricing=normalizePricing(); db.tables.settings=[{key:'pricing',value:pricing},{key:'payment_gateway',value:{active:'paytm'}}]; process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(pricing.bundles.filter(b=>b.active).map(b=>({...offer,productIds:[b.id],amountMinor:quotePaymentOrder(pricing,{type:'bundle',bundleId:b.id}).amount})));});
test('configured readiness reads only schema and connection metadata, never secrets or customers',async()=>{assert.deepEqual(await superProfileReadiness(db),{ready:true,blockers:[],warnings:[],customerOffers:3,testOffers:0});assert.ok(db.calls.every(c=>c.operation==='select'&&['superprofile_api_credentials','settings'].includes(c.table)));await superProfileProvider.assertReady(db,true)});
test('test-only offers cannot enable customer rollout even if the rollout flag was set',async()=>{process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([{...offer,coupon:'astroisone',amountMinor:100}]);const r=await superProfileReadiness(db);assert.equal(r.ready,false);assert.equal(r.customerOffers,0);assert.equal(r.testOffers,1);await assert.rejects(superProfileProvider.assertReady(db,true),/normal-price/);await superProfileProvider.assertReady(db,false)});
test('missing fulfillment, email, allowlist, keys and reconnect state fail closed',async()=>{process.env.SUPERPROFILE_FULFILLMENT_ENABLED='false';process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED='false';process.env.SUPERPROFILE_PAGE_IDS='e'.repeat(24);db.tables.superprofile_api_credentials[0].needs_reconnect=true;let r=await superProfileReadiness(db);assert.equal(r.ready,false);assert.ok(r.blockers.length>=4);assert.ok(!JSON.stringify(r).includes(process.env.SUPERPROFILE_RELAY_SECRET));process.env.SUPERPROFILE_CHECKOUT_SIGNING_KEY='';assert.equal((await superProfileReadiness(db)).ready,false)});
test('failed database reads are blockers, not readiness',async()=>{db.rpc=async()=>({data:null,error:{message:'private details'}});db.tables.superprofile_api_credentials=[];const r=await superProfileReadiness(db);assert.equal(r.ready,false);assert.ok(r.blockers.length>=4);assert.ok(!JSON.stringify(r).includes('private details'))});

test('customer rollout refuses manual references, unverified transport and missing Paytm backup',async()=>{
 process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_VERIFIED='false';assert.equal((await superProfileReadiness(db)).ready,false);
 process.env.SUPERPROFILE_AUTOMATIC_REFERENCE_VERIFIED='true';process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([{...offer,referenceTransport:'manual'}]);assert.equal((await superProfileReadiness(db)).ready,false);
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([offer]);process.env.PAYTM_ENABLED='false';assert.equal((await superProfileReadiness(db)).ready,false);
});

test('partial catalog, duplicate pages and price drift cannot activate customer checkout',async()=>{
 const offers=JSON.parse(process.env.SUPERPROFILE_OFFERS_JSON);
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers.slice(1)); assert.ok((await superProfileReadiness(db)).blockers.some(b=>b.includes('exactly one')));
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([...offers,offers[0]]); assert.equal((await superProfileReadiness(db)).ready,false);
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers); db.tables.settings[0].value.bundles[0].displayPrice+=1; assert.equal((await superProfileReadiness(db)).ready,false);
});

test('customer rollout waits for GA4 activation and verified native Meta delivery',async()=>{
 process.env.SUPERPROFILE_GA4_ENABLED='false';process.env.SUPERPROFILE_NATIVE_META_VERIFIED='false';
 const r=await superProfileReadiness(db);assert.equal(r.ready,false);assert.ok(r.blockers.some(b=>b.includes('GA4')));assert.ok(r.blockers.some(b=>b.includes('Meta')));
});


test('explicit Meta deferral enables selection without claiming verification or changing the active gateway',async()=>{
 process.env.SUPERPROFILE_NATIVE_META_VERIFIED='false';
 process.env.SUPERPROFILE_NATIVE_META_VERIFICATION_DEFERRED='true';
 db.tables.settings.push({key:'payment_gateway',value:{active:'paytm'}});
 const before=JSON.stringify(db.tables);
 const r=await superProfileReadiness(db);
 assert.equal(r.ready,true);assert.equal(r.warnings.length,1);assert.match(r.warnings[0],/deferred/);
 await superProfileProvider.assertReady(db,true);
 assert.equal(process.env.SUPERPROFILE_NATIVE_META_VERIFIED,'false');
 assert.equal(JSON.stringify(db.tables),before);
 assert.ok(db.calls.every(c=>c.operation==='select'));
});
test('Meta deferral cannot bypass rollout approval, fulfillment, GA4 or price validation',async()=>{
 process.env.SUPERPROFILE_NATIVE_META_VERIFIED='false';process.env.SUPERPROFILE_NATIVE_META_VERIFICATION_DEFERRED='true';
 process.env.SUPERPROFILE_CUSTOMER_ROLLOUT_READY='false';process.env.SUPERPROFILE_FULFILLMENT_ENABLED='false';process.env.SUPERPROFILE_GA4_ENABLED='false';
 db.tables.settings[0].value.bundles[0].displayPrice+=1;
 const r=await superProfileReadiness(db);assert.equal(r.ready,false);assert.ok(r.blockers.length>=4);
 await assert.rejects(superProfileProvider.assertReady(db,true));
});

test('extended catalog requires every active report, add-on, coin pack and pass at its exact price',async()=>{
 const {superProfileCatalog}=require('../src/lib/superprofile-catalog');
 process.env.SUPERPROFILE_EXTENDED_CATALOG_ENABLED='true';
 assert.equal((await superProfileReadiness(db)).ready,false);
 const catalog=superProfileCatalog(db.tables.settings[0].value,true);
 assert.ok(catalog.some(q=>q.type==='coins'));assert.ok(catalog.some(q=>q.type==='chat_pass'));
 assert.ok(catalog.some(q=>q.type==='report'));assert.ok(catalog.some(q=>q.type==='upsell'));
 const offers=catalog.map(q=>({...offer,type:q.type,productIds:q.productIds,amountMinor:q.amount}));
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers);assert.equal((await superProfileReadiness(db)).ready,true);
 const coin=offers.find(o=>o.type==='coins');coin.amountMinor++;process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers);
 assert.equal((await superProfileReadiness(db)).ready,false);
 coin.amountMinor--;process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers);
 db.rpc=async name=>({data:name==='superprofile_catalog_schema_version'?null:1,error:null});
 assert.ok((await superProfileReadiness(db)).blockers.some(b=>b.includes('extended-catalog migration')));
});

test('combined catalog covers all 57 carts and rejects missing combinations or shifted item prices',async()=>{
 const {superProfileCatalog,superProfileAddonCombinations}=require('../src/lib/superprofile-catalog');
 const pricing=db.tables.settings[0].value,combos=superProfileAddonCombinations(pricing);
 assert.equal(combos.length,57);assert.equal(new Set(combos.map(q=>[...q.productIds].sort().join(','))).size,57);
 assert.ok(combos.every(q=>q.productIds.length>=2&&q.productIds.length<=6));
 assert.ok(combos.every(q=>!q.features.includes('futurePartnerReport')));
 process.env.SUPERPROFILE_EXTENDED_CATALOG_ENABLED='true';process.env.SUPERPROFILE_COMBINED_ADDONS_ENABLED='true';
 try {
  const offers=superProfileCatalog(pricing,true,true).map(q=>({...offer,type:q.type,productIds:q.productIds,amountMinor:q.amount,...(q.productIds.length>1?{items:q.productIds.map((id,i)=>{const p=pricing.upsells.find(p=>p.id===id);return {productId:id,itemId:String(i+1).repeat(24),title:p.name,amountMinor:Math.round(p.price*100)}})}:{})}));
  process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers);assert.equal((await superProfileReadiness(db)).ready,true);
  process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers.slice(0,-1));assert.equal((await superProfileReadiness(db)).ready,false);
  const combo=offers.find(o=>o.items);combo.items[0].amountMinor++;combo.items[1].amountMinor--;process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify(offers);
  assert.equal((await superProfileReadiness(db)).ready,false);
 }finally{delete process.env.SUPERPROFILE_COMBINED_ADDONS_ENABLED;}
});

test('activation requires the guarded recovery RPC migration', async()=>{
 db.rpc=async name=>({data:name==='superprofile_recovery_schema_version'?null:1,error:null});
 const result=await superProfileReadiness(db);
 assert.equal(result.ready,false);
 assert.ok(result.blockers.some(b=>b.includes('recovery migration')));
});
