const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const {BUNDLE_PRICE_TEST_ID,BUNDLE_PRICE_TEST_PRICES,applyBundlePrices,priceExperimentTags}=require('../src/lib/bundle-price-test');
const {choosePriceVariant,priceAssignmentToken,verifyPriceAssignmentToken}=require('../src/lib/bundle-price-test-server');
const {normalizePricing}=require('../src/lib/pricing'),{quotePaymentOrder}=require('../src/lib/payment-quote');
const {buildMetaPurchaseEvent}=require('../src/lib/meta-purchase');
test('70/30 allocation includes exact boundaries and never accepts invalid weights',()=>{
 const counts={A:0,B:0};for(let bucket=0;bucket<10000;bucket++)counts[choosePriceVariant(30,bucket)]++;
 assert.deepEqual(counts,{A:7000,B:3000});assert.equal(choosePriceVariant(0,0),'A');assert.equal(choosePriceVariant(100,9999),'B');for(const n of [-1,101,0.3,NaN])assert.throws(()=>choosePriceVariant(n));
});
test('assignment capabilities reject tampering and expiry without being login credentials',()=>{
 process.env.REPORT_SESSION_SECRET='isolated-fixture-secret';const id='11111111-1111-4111-8111-111111111111';const token=priceAssignmentToken(id,100000);assert.equal(verifyPriceAssignmentToken(token,100001),id);assert.equal(verifyPriceAssignmentToken(token+'x',100001),null);assert.equal(verifyPriceAssignmentToken(token,100000+91*86400000),null);assert.equal(verifyPriceAssignmentToken('x.y'),null);
});
test('variant B charges exact base/GST totals and preserves features, coins and non-bundle prices',()=>{
 const pricing=normalizePricing(),before=JSON.stringify(pricing),variant=applyBundlePrices(pricing,BUNDLE_PRICE_TEST_PRICES);
 const expected={'palm-reading':[72900,13122,86022],'palm-birth':[99900,17982,117882],'palm-birth-sketch':[176900,31842,208742]};
 for(const [id,amounts]of Object.entries(expected)){const q=quotePaymentOrder(variant,{type:'bundle',bundleId:id}),a=quotePaymentOrder(pricing,{type:'bundle',bundleId:id});assert.deepEqual([q.baseAmount,q.gstAmount,q.amount],amounts);assert.deepEqual(q.features,a.features);assert.equal(q.coins,a.coins)}
 assert.equal(JSON.stringify(pricing),before);assert.deepEqual(variant.upsells,pricing.upsells);assert.equal(variant.bundles.find(p=>p.id==='palm-reading').discount,'');
});
test('control assignment retains saved prices after catalog changes',()=>{const p=normalizePricing();p.bundles[0].price=9999;p.bundles[0].displayPrice=9999;assert.equal(quotePaymentOrder(applyBundlePrices(p,{'palm-reading':559}),{type:'bundle',bundleId:'palm-reading'}).amount,65962)});
test('experiment Meta metadata keeps the same deduplication ID and gross value',()=>{const order={id:'src-test',amount:86022,paywall_test_id:BUNDLE_PRICE_TEST_ID,paywall_variant:'B'};const e=buildMetaPurchaseEvent(order);assert.equal(e.event_id,'src-test');assert.equal(e.custom_data.value,860.22);assert.equal(e.custom_data.experiment_variant,'B');assert.deepEqual(priceExperimentTags({paywall_test_id:'other',paywall_variant:'B'}),{})});
test('actual SQL cohort analytics ignore failed/test/unlinked orders and never sum repeated observations',async()=>{
 const {PGlite}=require('@electric-sql/pglite');const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create table payments(id text primary key,amount bigint,currency text,type text,payment_status text,fulfilled_at timestamptz,payment_mode text,is_internal_order boolean,is_test boolean,utm_source text,utm_id text,utm_campaign text,meta_campaign_id text,meta_adset_id text,meta_ad_id text,utm_term text,utm_content text);`);
 const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261209190000_bundle_price_experiment.sql'),'utf8');await db.exec(migration);await db.exec(migration);
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 await db.exec(`insert into bundle_price_assignments(id,visitor_id,variant,prices,route,created_at,exposed_at) values ('${a}','${a}','A','{}','/onboarding/bundle-pricing','2026-12-09T10:00:00Z',now()),('${b}','${b}','B','{}','/onboarding/bundle-pricing','2026-12-10T10:00:00Z',now());`);
 for(const [id,assignment,status,amount,mode,internal,type]of [['paid-a',a,'paid',65962,'live',false,'bundle'],['paid-b',b,'paid',86022,'live',false,'bundle'],['pending-b',b,'pending',86022,'live',false,'bundle'],['test-b',b,'paid',86022,'test',false,'bundle'],['internal-b',b,'paid',86022,'live',true,'bundle'],['addon-b',b,'paid',49900,'live',false,'upsell']])await db.query(`insert into payments(id,price_assignment_id,payment_status,amount,payment_mode,is_internal_order,type,currency,fulfilled_at,utm_source,utm_campaign,meta_campaign_id,meta_adset_id,meta_ad_id) values ($1,$2,$3,$4,$5,$6,$7,'INR',now(),'meta','Saved campaign','campaign-id','adset-id','ad-id')`,[id,assignment,status,amount,mode,internal,type]);
 const read=async()=> (await db.query('select bundle_price_test_analytics() as result')).rows[0].result;
 const one=await read(),two=await read();assert.deepEqual(two,one);const v=one.variants.find(v=>v.variant==='B');assert.equal(v.buyers,1);assert.equal(v.paid_orders,1);assert.equal(v.checkout_attempts,2);assert.equal(v.revenue_minor,86022);assert.equal(one.attribution.find(r=>r.variant==='B').ad_id,'ad-id');
 const filtered=(await db.query("select bundle_price_test_analytics('2026-12-09T00:00:00+05:30','2026-12-10T00:00:00+05:30') as result")).rows[0].result;assert.equal(filtered.variants.find(v=>v.variant==='B').assigned,0);assert.equal(filtered.variants.find(v=>v.variant==='A').paid_orders,1);
 await db.close();
});
