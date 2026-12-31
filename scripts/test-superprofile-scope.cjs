const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name,parent,...args) {
  return resolve.call(this,name.startsWith('@/') ? path.join(__dirname,'../src',name.slice(2)) : name,parent,...args);
};
const { memoryDb } = require('./fixtures/pinelabs-memory-db.cjs');
let db;
function stub(name,exports) {
  const id = require.resolve(name);
  require.cache[id] = {id,filename:id,loaded:true,exports};
}
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>db});
stub('../src/lib/payments/providers',{paymentProvider:id=>({id,assertReady:async()=>{}})});
const { NextRequest } = require('next/server');
const { normalIndiaCheckout } = require('../src/lib/superprofile-scope');
const { activePaymentGateway } = require('../src/lib/payment-gateway');
const { createReportSession } = require('../src/lib/report-session');
const { GET } = require('../src/app/api/superprofile/onboarding/route');
const request = (referer='/onboarding/bundle-pricing',cookie='') => new NextRequest('https://astrorekha.com/api/payments/initiate',{
  headers:{cookie,...(referer ? {referer:'https://astrorekha.com'+referer} : {})}
});
const bundle={type:'bundle',hostedContact:true};
const provider=(req,body=bundle,...touches)=>activePaymentGateway({...body,
  normalIndia:client=>normalIndiaCheckout(client,req,body,...touches)});
const visit=(where,kind='last')=>'ar_utm_'+kind+'='+encodeURIComponent(JSON.stringify({landing_path:where}));
beforeEach(()=>{
  db=memoryDb();
  db.tables.settings.push({key:'payment_gateway',value:{active:'superprofile',fallback:'pinelabs'}});
  process.env.REPORT_SESSION_SECRET='test-only-scope';
  process.env.SUPERPROFILE_EXTENDED_CATALOG_ENABLED='true';
  delete process.env.LOCAL_PAYMENT_GATEWAY;
});
test('only a normal hosted bundle uses Cosmofeed, including Meta and Taboola',async()=>{
  for(const src of ['facebook','taboola',undefined])assert.equal(await provider(request(),bundle,{utm_source:src}),'superprofile');
  assert.equal(await provider(request(null),{type:'bundle'}),'pinelabs');
  assert.equal(await provider(request(),{...bundle,priceExperiment:true}),'pinelabs');
  assert.equal(await activePaymentGateway(),'pinelabs');
  assert.equal(await (await GET(request())).json().then(r=>r.hosted),true);
});
test('Google stays on Pine even with stale hosted state or a missing referrer',async()=>{
  for(const req of [request('/discover/onboarding/bundle-pricing'),request('/',visit('/discover')),
    request(null,visit('/?gclid=abc')),request(null,visit('/discover','first'))]){
    assert.equal(await provider(req),'pinelabs');
    const r=await GET(req);
    assert.deepEqual(await r.json(),{hosted:false});
    assert.equal(r.cookies.has('ar_sp_guest'),false);
  }
  for(const touch of [{gclid:'a'},{wbraid:'b'},{gbraid:'c'},{google_campaign_id:'a'},{utm_source:'google_ads'},
    {landing_path:'/discover/onboarding'},{landing_url:'https://astrorekha.com/?gad_campaignid=1'}])
    assert.equal(await provider(request(null),bundle,touch),'pinelabs');
  assert.equal(await provider(request('/',visit('/discover','first')+'; '+visit('/'))),'superprofile');
});
test('shared add-ons retain the correct checkout family and do not alter earlier payments',async()=>{
  const req=request('/onboarding/bundle-upsell');
  for(const [parent,expected] of [['pnl123','pinelabs'],[undefined,'pinelabs'],['ARSP'+'c'.repeat(32),'superprofile']])
    assert.equal(await provider(req,{type:'upsell',receiptParentOrderId:parent,productIds:['one']}),expected);
  assert.equal(db.calls.some(c=>c.operation!=='select'),false);
});
test('dashboard purchases respect saved Google origin after cookies expire',async()=>{
  const req=request('/dashboard','ar_report_session='+createReportSession('buyer'));
  const row={user_id:'buyer',type:'bundle',payment_status:'paid',last_touch:{landing_path:'/discover'}};
  db.tables.payments.push(row);
  for(const type of ['report','chat_pass','coins']){
    row.last_touch.landing_path='/discover';
    assert.equal(await provider(req,{type}),'pinelabs');
    row.last_touch.landing_path='/';
    assert.equal(await provider(req,{type}),'superprofile');
    assert.equal(await provider(request(),{type}),'pinelabs');
  }
});
test('when Pine is active the scope does not run and the hosted step stays off',async()=>{
  db.tables.settings[0].value={active:'pinelabs'};
  assert.equal(await activePaymentGateway({type:'bundle',normalIndia:async()=>assert.fail()}),'pinelabs');
  assert.deepEqual(await (await GET(request())).json(),{hosted:false});
});
