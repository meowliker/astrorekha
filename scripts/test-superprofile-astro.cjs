const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');let db,providerFail,providerAction,providerCalls,requests;
const stub=(name,exports)=>{const id=require.resolve(name);require.cache[id]={id,filename:id,loaded:true,exports}};
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../src/lib/payments/providers/superprofile',{superProfileProvider:{createCheckout:async()=>{providerCalls++;if(providerFail)throw Error('private provider error');return {action:providerAction}}}});
stub('../src/lib/checkout-report-inputs',{saveCheckoutReportInputs:async()=>{}});
stub('../src/lib/checkout-attribution',{withCheckoutAttribution:r=>r});
const {initiateSuperProfile}=require('../src/lib/superprofile-initiate');
const {superProfileCustomer,canReadSuperProfileOrder}=require('../src/lib/superprofile-customer');
const {createCheckoutSession,verifyCheckoutSession}=require('../src/lib/checkout-session');
const {createReportSession,verifyReportSession}=require('../src/lib/report-session');
const {normalizePricing}=require('../src/lib/pricing'),{quotePaymentOrder}=require('../src/lib/payment-quote');
const {NextRequest}=require('next/server');
const {sendGa4Purchase}=require('../src/lib/ga4-purchase'),{sendMetaPurchase}=require('../src/lib/meta-purchase');
const body={type:'bundle',bundleId:'palm-birth',email:'buyer@example.invalid'};
const req=(cookie='',attempt='00000000-0000-4000-8000-000000000001')=>new NextRequest('https://astrorekha.com/api/payments/initiate',{headers:{cookie,'x-checkout-attempt':attempt}});
beforeEach(()=>{db=memoryDb();providerFail=false;providerAction=undefined;providerCalls=0;requests=[];Object.assign(process.env,{REPORT_SESSION_SECRET:'fixture-secret-only',SUPERPROFILE_ENABLED:'true',SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED:'true',SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'astro-fixture',SUPERPROFILE_PAGE_IDS:'b'.repeat(24),SUPERPROFILE_RECEIPT_MODE:'live',SUPERPROFILE_CREATOR_ID:'c'.repeat(24),SUPERPROFILE_CHECKOUT_SIGNING_KEY:'d'.repeat(64),SUPERPROFILE_GA4_ENABLED:'true',GA4_MEASUREMENT_ID:'G-FIXTURE',GA4_API_SECRET:'fixture',META_CAPI_ACCESS_TOKEN:'fixture',NEXT_PUBLIC_META_PIXEL_ID:'fixture'});const pricing=normalizePricing();db.tables.settings=[{key:'pricing',value:pricing}];const quote=quotePaymentOrder(pricing,body);process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([{type:quote.type,productIds:quote.productIds,coupon:null,amountMinor:quote.amount,pageId:'b'.repeat(24),title:quote.productName,itemId:'e'.repeat(24),itemTitle:quote.productName,referenceTransport:'utm_content'}]);global.fetch=async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return {ok:true}};});
test('checkout capability is signed, expires and never acts as a report/login cookie',()=>{const token=createCheckoutSession('owner');assert.equal(verifyCheckoutSession(token),'owner');assert.equal(verifyReportSession(token),null);assert.equal(verifyCheckoutSession(createReportSession('owner')),null);assert.equal(verifyCheckoutSession(token,Date.now()+86401000),null);assert.equal(canReadSuperProfileOrder(req('ar_superprofile_owner='+token),{user_id:'owner'}),true);assert.equal(canReadSuperProfileOrder(req('ar_access=1'),{user_id:'owner'}),false)});
test('a typed email cannot acquire an existing paid account or its checkout',async()=>{db.tables.users=[{id:'owner',email:body.email,password_hash:'saved-hash'}];await assert.rejects(superProfileCustomer(req(),body.email),/Sign in/);assert.equal(await superProfileCustomer(req('ar_report_session='+createReportSession('owner')),body.email),'owner');assert.equal(db.calls.filter(c=>c.operation==='insert').length,0)});
test('an archived purchase does not stop a fresh checkout with the same email', async () => {
 const previous = {id:'retired',user_id:'old-account',customer_email:body.email,payment_status:'paid',account_reset_at:'2026-12-31T00:00:00Z'};
 db.tables.payments = [{...previous}];
 const userId = await superProfileCustomer(req(),body.email);
 assert.notEqual(userId,previous.user_id);
 assert.equal(db.tables.users[0].email,body.email);
 assert.deepEqual(db.tables.payments[0],previous);
 db.tables.users = [];
 db.tables.payments.push({id:'active',customer_email:body.email,payment_status:'paid'});
 await assert.rejects(superProfileCustomer(req(),body.email),/Sign in/);
});
test('payment state ignores old checkouts and still recognizes a new purchase', async () => {
 const {GET} = require('../src/app/api/user/payment-state/route');
 const state = async () => (await GET(new NextRequest(
   'https://astrorekha.com/api/user/payment-state?email=' + encodeURIComponent(body.email) + '&userId=old-account'
 ))).json();
 const prior = {user_id:'old-account',customer_email:body.email,type:'bundle',account_reset_at:'2026-12-31T00:00:00Z'};
 db.tables.payments = [
   {...prior,id:'old-paid',payment_status:'paid'},
   {...prior,id:'old-pending',payment_status:'pending'},
 ];
 const fresh = await state();
 assert.equal(fresh.success,true);
 assert.equal(fresh.hasPaidPayment,false);
 assert.equal(fresh.hasPendingPayment,false);
 assert.equal(fresh.hasRegisteredAccount,false);
 db.tables.payments.push({id:'new',customer_email:body.email,user_id:'new-account',type:'bundle',payment_status:'paid'});
 assert.equal((await state()).hasPaidBundlePayment,true);
});
test('repeat initiation reuses one server-priced order and retains original ad attribution through provider failure',async()=>{const pricing=normalizePricing(),tracking={attribution:{utm_source:'google',click_id:'gclid-fixture',utm_campaign:'original'},firstTouch:{gclid:'gclid-fixture'},lastTouch:{gclid:'gclid-fixture'}};providerFail=true;const a=await initiateSuperProfile(req(),body,pricing,tracking);assert.equal(a.status,200);const first=await a.json();assert.equal(first.pending,true);const owner=db.tables.users[0].id;const b=await initiateSuperProfile(req('ar_superprofile_owner='+createCheckoutSession(owner)),body,pricing,tracking);assert.equal((await b.json()).txnId,first.txnId);assert.equal(db.tables.payments.length,1);const p=db.tables.payments[0];assert.equal(p.amount,quotePaymentOrder(pricing,body).amount);assert.equal(p.click_id,'gclid-fixture');assert.equal(p.utm_campaign,'original');assert.equal(p.payment_status,'pending');assert.deepEqual(p.consent_snapshot,{analytics:false,marketing:false});assert.equal(requests.length,0)});
test('missing attempt and unrelated receipt parents fail without creating a payment',async()=>{assert.equal((await initiateSuperProfile(req('',''),body,normalizePricing(),{attribution:{},firstTouch:null,lastTouch:null})).status,400);assert.equal((await initiateSuperProfile(req(),{...body,receiptParentOrderId:'other'},normalizePricing(),{attribution:{},firstTouch:null,lastTouch:null})).status,400);assert.equal(db.tables.payments.length,0)});
test('GA4 sends exact gross amount once with labelled verification time; app Meta sends nothing',async()=>{const now=Date.now(),order={id:'ARSP'+'1'.repeat(32),gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',payment_mode:'live',payment_status:'paid',amount:99002,created_at:new Date(now-2000).toISOString(),payment_verified_at:new Date(now-1000).toISOString(),fulfilled_at:new Date(now-1000).toISOString(),paid_at:null,gateway_transaction_id:'provider-order',ga_client_id:'123.456',ga_session_id:'123',consent_snapshot:{analytics:true}};db.tables.payments=[{...order}];await Promise.all([sendGa4Purchase(order),sendGa4Purchase(order)]);await sendGa4Purchase(order);await sendMetaPurchase(order);assert.equal(requests.length,1);const event=requests[0].body.events[0];assert.equal(event.params.value,990.02);assert.equal(event.params.transaction_id,order.id);assert.equal(event.params.purchase_time_source,'payment_verification');assert.equal(requests[0].body.timestamp_micros,(now-1000)*1000);assert.equal(db.tables.payments[0].paid_at,null)});
test('missing consent, old orders or unverified purchases produce no Google or app Meta purchase',async()=>{for(const patch of [{consent_snapshot:{analytics:false}},{created_at:'2020-01-01'},{payment_status:'pending'},{ga_client_id:null}]){const now=new Date().toISOString(),order={id:'ARSP'+'2'.repeat(32),gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',payment_mode:'live',payment_status:'paid',amount:100,created_at:now,payment_verified_at:now,fulfilled_at:now,gateway_transaction_id:'p',ga_client_id:'1.2',consent_snapshot:{analytics:true},...patch};await sendGa4Purchase(order);await sendMetaPurchase(order);}assert.equal(requests.length,0)});

test('guest India bundle uses signed browser owner and ignores stale local contact and user IDs', async()=>{
 const pricing=normalizePricing(), tracking={attribution:{utm_source:'taboola'},firstTouch:null,lastTouch:null};
 const input={...body,hostedContact:true,userId:'existing',whatsappNumber:'9876543210'};
 const cookie='ar_sp_guest='+createCheckoutSession('guest_'+require('node:crypto').randomUUID());
 assert.equal((await initiateSuperProfile(req(),input,pricing,tracking)).status,409);
 const res=await initiateSuperProfile(req(cookie),input,pricing,tracking);
 assert.equal(res.status,200);
 const first=await res.json(), second=await (await initiateSuperProfile(req(cookie),input,pricing,tracking)).json();
 assert.equal(first.txnId,second.txnId);
 assert.equal(db.tables.payments.length,1);
 const row=db.tables.payments[0];
 assert.equal(row.customer_email,null);assert.match(row.user_id,/^anon_sp_/);
 assert.equal(row.consent_snapshot.hostedContact,true);assert.equal(row.utm_source,'taboola');
 assert.equal(canReadSuperProfileOrder(req('ar_superprofile_owner='+res.cookies.get('ar_superprofile_owner').value),row),true);
 assert.equal(canReadSuperProfileOrder(req(cookie),row),false);
 assert.equal((await initiateSuperProfile(req(cookie),{...input,type:'upsell',email:''},pricing,tracking)).status,400);
});
test('hosted paywall preserves preferences, returns one linked cart and checks already paid orders',async()=>{
 const pricing=normalizePricing(),tracking={attribution:{utm_source:'taboola'},firstTouch:null,lastTouch:null};
 const cookie='ar_sp_guest='+createCheckoutSession('guest_fixture');
 const cart='https://superprofile.bio/vp/'+'b'.repeat(24)+'?checkout=true';
 providerAction=cart;
 const input={...body,hostedContact:true,checkoutPreferences:{analytics:false,whatsapp:true}};
 providerFail=true;
 const pending=await (await initiateSuperProfile(req(cookie),input,pricing,tracking)).json();
 assert.equal(pending.pending,true);
 assert.equal(pending.action,'/payment/superprofile?txnid='+pending.txnId);
 providerFail=false;
 const retry=await (await initiateSuperProfile(req(cookie),{...input,checkoutPreferences:{analytics:true,whatsapp:false}},pricing,tracking)).json();
 assert.equal(retry.txnId,pending.txnId);
 assert.equal(retry.action,cart);
 assert.equal(retry.taboolaCheckout,true);
 assert.equal(db.tables.payments.length,1);
 const order=db.tables.payments[0];
 assert.equal(order.superprofile_consent_finalized,true);
 assert.deepEqual(order.consent_snapshot,{analytics:false,marketing:false,hostedContact:true,whatsapp:true});
 assert.equal(order.customer_email,null);
 order.payment_status='paid';
 order.fulfilled_at=new Date().toISOString();
 const paid=await (await initiateSuperProfile(req(cookie),input,pricing,tracking)).json();
 assert.equal(paid.txnId,order.id);
 assert.equal(paid.checkPaymentStatus,true);
 assert.equal(db.tables.payments.length,1);
 assert.equal(providerCalls,2);
});
test('WhatsApp sends one signed invoice to the verified opted-in phone, never follows an older subscriber',async()=>{
 Object.assign(process.env,{AISENSY_ENABLED:'true',AISENSY_API_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture-only',NEXT_PUBLIC_APP_URL:'https://astrorekha.com'});
 const {sendInvoiceDeliveryWhatsapp}=require('../src/lib/whatsapp-invoice');
 const id='ARSP'+'a'.repeat(32), user_id='anon_sp_'+'0'.repeat(32), customer_phone='+919876543210';
 const invoice={payment:{gateway:'Cosmofeed (SuperProfile)',txnId:id},customer:{userId:user_id,email:body.email},total:659.62,invoiceNumber:'AR-TEST'};
 const consent_snapshot={hostedContact:true,whatsapp:false};
 db.tables.payments=[{id,customer_email:body.email,user_id,customer_phone,consent_snapshot,gateway:'superprofile',payment_status:'paid'}];
 db.tables.whatsapp_subscribers=[{user_id,whatsapp_e164:'+919999999999',status:'active',whatsapp_opt_in:true}];
 assert.equal((await sendInvoiceDeliveryWhatsapp(invoice,[id])).status,'skipped');
 consent_snapshot.whatsapp=true;
 assert.equal((await sendInvoiceDeliveryWhatsapp(invoice,[id])).status,'skipped');
 db.tables.whatsapp_subscribers.push({user_id,whatsapp_e164:customer_phone,status:'active',whatsapp_opt_in:true});
 global.fetch=async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json({success:true})};
 assert.equal((await sendInvoiceDeliveryWhatsapp(invoice,[id])).status,'sent');
 assert.equal((await sendInvoiceDeliveryWhatsapp(invoice,[id])).status,'skipped');
 assert.equal(requests.length,1);
 assert.equal(requests[0].destination,'919876543210');assert.match(requests[0].media.url,/^https:\/\/astrorekha.com\/api\/invoice\/document\?token=/);
});
