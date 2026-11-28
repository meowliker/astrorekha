// Isolated fixtures only: never contact a gateway or write customer records.
const assert=require('node:assert/strict'),{test,beforeEach}=require('node:test'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...rest){return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,...rest)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
Object.assign(process.env,{SHIPROCKET_CHECKOUT_API_KEY:'fixture-key',SHIPROCKET_CHECKOUT_API_SECRET:'fixture-secret',SHIPROCKET_CHECKOUT_ENVIRONMENT:'production',SHIPROCKET_CHECKOUT_ORIGIN:'https://astrorekha.com'});
const api=require('../src/lib/shiprocket-checkout-api'),{NextRequest}=require('next/server');
const id='src'+'a'.repeat(24),state=api.shiprocketState(id),fallback='/payment/processing?txnid='+id;
let order,session,sessionReads,unavailable;
const stub=(name,exports)=>{const id=require.resolve(name);require.cache[id]={id,filename:id,loaded:true,exports}};
stub('../src/lib/shiprocket-reconciliation',{reconcileShiprocketOrder:async()=>{if(unavailable)throw Error('offline');return order}});
stub('../src/lib/shiprocket-checkout',{shiprocketSession:async()=>session,shiprocketBrowserSession:async()=>{sessionReads++;if(Date.parse(session.expires_at)<=Date.now())throw Error('expired');return {token:'fixture1234567890',session}}});
const checkout=require('../src/app/api/shiprocket/checkout/route'),status=require('../src/app/api/payu/status/route');
beforeEach(()=>{order={payment_status:'pending',amount:65962,type:'bundle',fulfilled_at:null};session={return_state:state,token_encrypted:'fixture',expires_at:new Date(Date.now()+60000).toISOString()};sessionReads=0;unavailable=false});
const request=()=>new NextRequest('https://astrorekha.com/api/shiprocket/checkout?state='+state);
test('resume opens only the existing verified pending session, with back/close recovery',async()=>{const r=await checkout.GET(request()),html=await r.text();assert.equal(r.status,200);assert.equal(sessionReads,1);assert.match(html,/Back from secure checkout/);assert.match(html,/popstate/);assert.match(html,/sr-headless-close/);assert.ok(html.includes(fallback));assert.equal(html.includes('fixture-secret'),false)});
test('already-paid or failed order never reopens the payment gateway',async()=>{for(const s of ['paid','failed']){order.payment_status=s;const r=await checkout.GET(request());assert.equal(r.status,303);assert.equal(r.headers.get('location'),'https://astrorekha.com'+fallback)}assert.equal(sessionReads,0)});
test('expired or temporarily unavailable checkout has a same-order exit, never silently recreates',async()=>{session.expires_at=new Date(0).toISOString();let r=await checkout.GET(request());assert.equal(r.status,503);assert.ok((await r.text()).includes(fallback));unavailable=true;r=await checkout.GET(request());assert.equal(r.status,503);assert.ok((await r.text()).includes('Back to your order'))});
test('tampered signatures cannot reveal a checkout token',async()=>{const r=await checkout.GET(new NextRequest('https://astrorekha.com/api/shiprocket/checkout?state='+state+'bad'));assert.equal(r.status,400);assert.equal(sessionReads,0)});
test('status offers the existing session to old pending orders but never paid/unfulfilled, failed or expired orders',async()=>{const get=async()=>await(await status.GET(new NextRequest('https://astrorekha.com/api/payu/status?txnid='+id))).json();let r=await get();assert.equal(r.checkoutUrl,'/api/shiprocket/checkout?state='+encodeURIComponent(state));for(const s of ['paid','failed']){order.payment_status=s;r=await get();assert.equal(r.checkoutUrl,undefined)}order.payment_status='pending';session.expires_at=new Date(0).toISOString();assert.equal((await get()).checkoutUrl,undefined)});
test('browser resume links reject external destinations, mismatched orders and duplicate state',()=>{global.window={location:{origin:'https://astrorekha.com'}};const {validShiprocketCheckoutPath:valid}=require('../src/lib/shiprocket-checkout-recovery');const good='/api/shiprocket/checkout?state='+state;assert.equal(valid(good,id),good);for(const value of ['https://evil.example'+good,good+'&state='+state,good+'#unexpected','/login?state='+state])assert.equal(valid(value,id),null);assert.equal(valid(good,'src'+'b'.repeat(24)),null)});

test('verified Fastrr status exposes the canonical Purchase ID and original payment time without reopening checkout',async()=>{
  const paidAt='2026-11-27T12:00:00Z';
  Object.assign(order,{id,payment_status:'paid',paid_at:paidAt,fulfilled_at:'2026-11-27T12:00:05Z'});
  const r=await(await status.GET(new NextRequest('https://astrorekha.com/api/payu/status?txnid='+id))).json();
  assert.equal(r.status,'paid');assert.equal(r.purchaseEventId,id);assert.equal(r.paidAt,paidAt);assert.equal(r.amount,659.62);assert.equal(r.checkoutUrl,undefined);assert.equal(sessionReads,0);
});
