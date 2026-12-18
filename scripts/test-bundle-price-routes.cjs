const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');let db,checkoutRequests,gaRequests;
function stub(name,value){const id=require.resolve(name);require.cache[id]={id,filename:id,loaded:true,exports:value}}
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../src/lib/order-attribution',{readOrderAttribution:async()=>({firstTouch:{utm_source:'facebook'},lastTouch:{utm_source:'facebook'},campaignTouch:{utm_source:'facebook',utm_medium:'paid_social',utm_campaign:'saved-campaign',utm_term:'saved-adset',utm_content:'saved-ad',meta_campaign_id:'123456789',meta_adset_id:'234567890',meta_ad_id:'345678901'},gaClientId:'123.456',gaSessionId:'123'})});
stub('../src/lib/payment-gateway',{activePaymentGateway:async()=> 'shiprocket'});
stub('../src/lib/payments/providers',{paymentProvider:()=>({mode:()=> 'live',createReportId:()=> 'src'+String(db.tables.payments.length+1).padStart(24,'0')}),createGatewayCheckout:async(g,r)=>{checkoutRequests.push(r);return {gateway:g,action:'/fixture-checkout'}}});
stub('../src/lib/payu-checkout-user',{ensurePaymentUser:async()=> 'fixture-user'});
stub('../src/lib/checkout-report-inputs',{saveCheckoutReportInputs:async()=>{}});
stub('../src/lib/whatsapp-subscriber',{upsertWhatsappSubscriber:async()=>{}});
stub('../src/lib/marketing-events',{recordMarketingEvent:async()=>{}});
stub('../src/lib/checkout-attribution',{withCheckoutAttribution:r=>r});
const {NextRequest}=require('next/server'),{normalizePricing}=require('../src/lib/pricing');
const {BUNDLE_PRICE_TEST_ID,BUNDLE_PRICE_TEST_PRICES}=require('../src/lib/bundle-price-test');
const {priceAssignmentToken}=require('../src/lib/bundle-price-test-server');
const assignRoute=require('../src/app/api/bundle-price-test/route'),checkoutRoute=require('../src/app/api/payu/initiate-payment/route');
const {sendGa4Purchase}=require('../src/lib/ga4-purchase');
const visitor='11111111-1111-4111-8111-111111111111';
const request=(route,body,cookie='',origin='https://astrorekha.com')=>new NextRequest('https://astrorekha.com'+route,{method:'POST',headers:{'content-type':'application/json',origin,cookie},body:JSON.stringify(body)});
beforeEach(()=>{db=memoryDb();checkoutRequests=[];gaRequests=[];process.env.REPORT_SESSION_SECRET='fixture-only';process.env.GA4_MEASUREMENT_ID='G-FIXTURE';process.env.GA4_API_SECRET='fixture';db.tables.settings=[{key:'pricing',value:normalizePricing()}];db.tables.bundle_price_test_config=[{id:BUNDLE_PRICE_TEST_ID,status:'active',b_percent:100}];global.fetch=async(url,options)=>{gaRequests.push(JSON.parse(options.body));return {ok:true}}});
test('concurrent assignment and repeat exposure persist one variant and one exposure; pause retains assignment',async()=>{
 const body={action:'assign',visitorId:visitor,route:'/onboarding/bundle-pricing'};
 const results=await Promise.all([assignRoute.POST(request('/api/bundle-price-test',body)),assignRoute.POST(request('/api/bundle-price-test',body))]);const data=await Promise.all(results.map(r=>r.json()));
 assert.equal(db.tables.bundle_price_assignments.length,1);assert.equal(data[0].assignment.id,data[1].assignment.id);assert.equal(data[0].assignment.variant,'B');
 const cookie=results[0].headers.get('set-cookie').split(';')[0];const id=data[0].assignment.id;
 const exposed=await Promise.all([assignRoute.POST(request('/api/bundle-price-test',{action:'exposure',assignmentId:id},cookie)),assignRoute.POST(request('/api/bundle-price-test',{action:'exposure',assignmentId:id},cookie))]);assert.equal((await Promise.all(exposed.map(r=>r.json()))).filter(r=>r.recorded).length,1);
 db.tables.bundle_price_test_config[0].status='paused';db.tables.bundle_price_test_config[0].b_percent=0;
 const reload=await (await assignRoute.POST(request('/api/bundle-price-test',body,cookie))).json();assert.equal(reload.assignment.variant,'B');
 assert.equal((await (await assignRoute.POST(request('/api/bundle-price-test',{...body,visitorId:'22222222-2222-4222-8222-222222222222'}))).json()).assignment,null);
});
test('forged exposure, cross-origin enrollment and other funnels are rejected',async()=>{
 assert.equal((await assignRoute.POST(request('/api/bundle-price-test',{action:'assign',visitorId:visitor,route:'/us/onboarding/bundle-pricing'}))).status,400);
 assert.equal((await assignRoute.POST(request('/api/bundle-price-test',{action:'assign'},'','https://other.invalid'))).status,403);
 assert.equal((await assignRoute.POST(request('/api/bundle-price-test',{action:'exposure',assignmentId:visitor}))).status,409);
 assert.equal(db.tables.bundle_price_assignments?.length||0,0);
});
test('real checkout route uses signed server assignment, preserves ad hierarchy and tags canonical payment',async()=>{
 db.tables.bundle_price_assignments=[{id:visitor,variant:'B',prices:BUNDLE_PRICE_TEST_PRICES}];
 const body={type:'bundle',bundleId:'palm-reading',email:'fixture@example.invalid',whatsappNumber:'9999999999',priceAssignmentId:visitor,amount:1,paywallVariant:'A',paywallTestId:'forged'};
 const cookie='ar_bundle_price_test='+priceAssignmentToken(visitor);
 const r=await checkoutRoute.POST(request('/api/payments/initiate',body,cookie));assert.equal(r.status,200);const result=await r.json();assert.equal(result.amount,'860.22');
 const p=db.tables.payments[0];assert.equal(p.price_assignment_id,visitor);assert.equal(p.paywall_test_id,BUNDLE_PRICE_TEST_ID);assert.equal(p.paywall_variant,'B');assert.equal(p.amount,86022);assert.equal(p.base_amount,72900);assert.equal(p.gst_amount,13122);assert.equal(p.meta_campaign_id,'123456789');assert.equal(p.meta_adset_id,'234567890');assert.equal(p.meta_ad_id,'345678901');assert.equal(p.utm_content,'saved-ad');assert.equal(p.ga_client_id,'123.456');assert.equal(checkoutRequests[0].order.amount,86022);assert.equal(gaRequests.length,0);
});
test('unverifiable displayed assignment refuses checkout; unassigned checkout retains original price',async()=>{
 const body={type:'bundle',bundleId:'palm-reading',email:'fixture@example.invalid',whatsappNumber:'9999999999'};
 assert.equal((await checkoutRoute.POST(request('/api/payments/initiate',{...body,priceAssignmentId:visitor}))).status,409);assert.equal(db.tables.payments.length,0);
 const r=await checkoutRoute.POST(request('/api/payments/initiate',body));assert.equal((await r.json()).amount,'659.62');assert.equal(db.tables.payments[0].price_assignment_id,undefined);
});
test('tagged GA4 purchase concurrent retries send one original transaction and gross amount',async()=>{
 const order={id:'src-fixture',payment_status:'paid',amount:208742,paywall_test_id:BUNDLE_PRICE_TEST_ID,paywall_variant:'B',ga_client_id:'123.456',ga_session_id:'123'};db.tables.payments=[order];
 await Promise.all([sendGa4Purchase({...order}),sendGa4Purchase({...order})]);await sendGa4Purchase({...order});assert.equal(gaRequests.length,1);const params=gaRequests[0].events[0].params;assert.equal(params.value,2087.42);assert.equal(params.transaction_id,'src-fixture');assert.equal(params.experiment_variant,'B');assert.equal(params.session_id,'123');assert.equal(params.campaign,undefined);
});
test('completed winner clears old assignments and charges standard B prices safely',async()=>{
 const {applyBundlePrices}=require('../src/lib/bundle-price-test');
 db.tables.settings[0].value=applyBundlePrices(normalizePricing(),BUNDLE_PRICE_TEST_PRICES);
 db.tables.bundle_price_test_config[0].status='completed';
 db.tables.bundle_price_assignments=[{id:visitor,variant:'A',prices:{'palm-reading':559,'palm-birth':839,'palm-birth-sketch':1599}}];
 const cookie='ar_bundle_price_test='+priceAssignmentToken(visitor);
 const response=await assignRoute.POST(request('/api/bundle-price-test',{action:'assign',visitorId:visitor,route:'/onboarding/bundle-pricing'},cookie));
 assert.equal((await response.json()).assignment,null);
 const common={type:'bundle',email:'fixture@example.invalid',whatsappNumber:'9999999999'};
 assert.equal((await checkoutRoute.POST(request('/api/payments/initiate',{...common,bundleId:'palm-reading',priceAssignmentId:visitor},cookie))).status,409);
 for(const [bundleId,amount] of [['palm-reading','860.22'],['palm-birth','1178.82'],['palm-birth-sketch','2087.42']]){
  const result=await checkoutRoute.POST(request('/api/payments/initiate',{...common,bundleId},cookie));
  assert.equal(result.status,200);assert.equal((await result.json()).amount,amount);
 }
 assert.equal(db.tables.bundle_price_assignments[0].variant,'A');
});
