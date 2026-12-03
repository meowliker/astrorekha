// Offline regression fixtures. No real payments, analytics, messages or provider writes.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const Module=require('node:module'),resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,...args)};
const {NextRequest}=require('next/server'),{middleware}=require('../src/middleware');
const {attributionFromQuery,resolvePaymentAttribution}=require('../src/lib/attribution');
const {parseTouch}=require('../src/lib/order-attribution'),{retainNormalCampaignTouch}=require('../src/lib/normal-campaign-touch');
const {campaignNameKey,campaignNameMatches}=require('../src/lib/tracking-dashboard');
const {checkoutAdTouch}=require('../src/lib/checkout-attribution'),{parseTrackedUtmVisit}=require('../src/lib/tracking-utm-visits');
const {matchGoogleCampaign}=require('../src/lib/google-ads-reporting');
async function visit(url,jar={}){const response=await middleware(new NextRequest(url,{headers:{cookie:Object.entries(jar).map(([k,v])=>`${k}=${encodeURIComponent(v)}`).join('; ')}}));for(const c of response.cookies.getAll())jar[c.name]=c.value;return jar;}
const base='https://astrorekha.com';
test('every supported campaign ID alias reaches server order, checkout and visit attribution',async()=>{
 for(const alias of ['meta_campaign_id','campaign_id','campaignid','utm_campaign_id','cid']){
  const url=`${base}/?utm_source=facebook&utm_medium=paid&${alias}=123456789&adsetid=987654321&adid=987654322&utm_id=stable-utm`;
  const jar=await visit(url),touch=parseTouch(jar.ar_utm_last),final=resolvePaymentAttribution(touch,{});
  for(const value of [final,checkoutAdTouch(url,base)]){assert.equal(value.utm_id,'stable-utm');assert.equal(value.meta_campaign_id,'123456789');assert.equal(value.meta_adset_id,'987654321');assert.equal(value.meta_ad_id,'987654322')}
  assert.equal(parseTrackedUtmVisit({url,created_at:new Date().toISOString()}).campaignId,'123456789');
 }
 const t=attributionFromQuery(new URLSearchParams('meta_campaign_id={{campaign.id}}&campaign_id=123456789'));
 assert.equal(t.meta_campaign_id,'123456789');
});
test('untagged return preserves latest campaign, not first; placeholder/new paid visit never revives it',async()=>{
 const jar={};await visit(`${base}/onboarding/step-13?utm_source=facebook&utm_medium=paid&campaign_id=111111111`,jar);
 await visit(`${base}/onboarding/step-13?utm_source=facebook&utm_medium=paid&campaignid=222222222`,jar);
 await visit(base+'/',jar);
 assert.equal(parseTouch(jar.ar_utm_first).campaign_id,'111111111');assert.equal(parseTouch(jar.ar_utm_last).campaign_id,null);
 assert.equal(retainNormalCampaignTouch(parseTouch(jar.ar_utm_campaign),parseTouch(jar.ar_utm_last)).campaign_id,'222222222');
 await visit(base+'/?campaign_id={{campaign.id}}',jar);
 assert.equal(parseTouch(jar.ar_utm_campaign).campaign_id,null);
 assert.equal(parseTouch(jar.ar_utm_last).tagged_arrival,true);
 await visit(base+'/?utm_source=ig&utm_medium=social&utm_content=link_in_bio',jar);
 assert.equal(parseTouch(jar.ar_utm_campaign).campaign_id,null);
});
test('Google entry, new click-only visit and external source do not inherit an old campaign',async()=>{
 for(const suffix of ['/discover','/?fbclid=new-unresolved-click','/?utm_source=newsletter&utm_medium=email']){
  const jar={};await visit(base+'/?utm_source=meta&utm_medium=paid&campaign_id=123456789',jar);await visit(base+suffix,jar);
  assert.equal(parseTouch(jar.ar_utm_campaign).campaign_id,null);
 }
 const paid={landing_path:'/',captured_at:'2026-10-01T00:00:00Z',utm_source:'meta',utm_medium:'paid',campaign_id:'123456789'};
 const direct={landing_path:'/',captured_at:'2026-12-03T00:00:00Z'};
 assert.equal(retainNormalCampaignTouch(paid,direct,Date.parse(direct.captured_at)),direct);
});
test('browser capture handles alias-only new ads without stale identifiers in all four funnels',()=>{
 for(const [file,getter,landing] of [['attribution-client','getPaymentAttributionPayload','/'],['soulmate-attribution-client','getSoulmateAttributionPayload','/soulmate'],['us-soulmate-attribution-client','getSoulmateAttributionPayload','/us/soulmate'],['us-main/attribution-client','getPaymentAttributionPayload','/us']]){
  const storage=new Map();global.window={location:{href:base+landing+'?utm_source=meta&utm_medium=paid&campaign_id=111111111&ad_id=111111112',pathname:landing},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:()=>null,setItem(){}}};global.document={cookie:'',referrer:''};
  const capture=require('../src/lib/'+file)[getter];assert.equal(capture().meta_campaign_id,'111111111');
  window.location.href=base+landing+'?cid=222222222';let result=capture();assert.equal(result.meta_campaign_id,'222222222');assert.equal(result.meta_ad_id,undefined);assert.equal(result.utm_campaign,undefined);
  window.location.href=base+landing+'?gclid=new-google';result=capture();assert.equal(result.gclid,'new-google');assert.equal(result.meta_campaign_id,undefined);
 }
 delete global.window;delete global.document;
});
test('browser fallback retains normal paid attribution across bio/direct, but expires after 30 days',()=>{
 const storage=new Map();global.window={location:{href:base+'/onboarding/step-13?utm_source=meta&utm_medium=paid&campaign_id=123456789'},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}};global.document={cookie:'',referrer:''};const capture=require('../src/lib/attribution-client').getPaymentAttributionPayload;
 assert.equal(capture().meta_campaign_id,'123456789');window.location.href=base+'/';assert.equal(capture().meta_campaign_id,'123456789');window.location.href=base+'/?utm_source=ig&utm_medium=social&utm_content=link_in_bio';assert.equal(capture().meta_campaign_id,'123456789');
 const old=JSON.parse(storage.get('astrorekha_attribution'));old.captured_at=new Date(Date.now()-31*86400000).toISOString();storage.set('astrorekha_attribution',JSON.stringify(old));window.location.href=base+'/';assert.equal(capture().meta_campaign_id,undefined);
 delete global.window;delete global.document;
});
test('fallback order attribution never merges browser and referrer campaigns',()=>{
 const browser={utm_source:'google',gclid:'new-google'};const ref={utm_source:'meta',utm_campaign:'Old',meta_campaign_id:'123456789'};
 let t=resolvePaymentAttribution(null,browser,ref);assert.equal(t.gclid,'new-google');assert.equal(t.meta_campaign_id,undefined);assert.equal(t.utm_campaign,undefined);
 t=resolvePaymentAttribution(null,ref,browser);assert.equal(t.meta_campaign_id,'123456789');assert.equal(t.gclid,undefined);
 t=resolvePaymentAttribution(null,{fbp:'browser-cookie'},ref);assert.equal(t.fbp,'browser-cookie');assert.equal(t.meta_campaign_id,'123456789');
});
test('encoded names match uniquely; literal plus signs and ambiguous campaign names remain safe',()=>{
 const a={id:'a'},b={id:'b'},c={id:'c'};const map=new Map([[campaignNameKey('CBO | Alex'),[a]],[campaignNameKey('A+B'),[b]],[campaignNameKey('A B'),[c]]]);
 for(const name of ['CBO+%7C+Alex','CBO%20%7C%20Alex','CBO%2520%257C%2520Alex'])assert.deepEqual(campaignNameMatches(map,name),[a]);
 assert.deepEqual(campaignNameMatches(map,'A+B'),[b]);map.set(campaignNameKey('CBO | Alex'),[a,b]);assert.equal(campaignNameMatches(map,'CBO+%7C+Alex').length,2);
 assert.deepEqual(campaignNameMatches(map,'{{campaign.name}}'),[]);
});
test('Google auto-tagged campaign IDs match only Google and do not fallback from a conflicting ID',()=>{
 const google={network:'google',campaignId:'987654321',campaignName:'Search A'},meta={network:'meta',campaignId:'987654321',campaignName:'Search A'};
 const visit=parseTrackedUtmVisit({url:base+'/discover?gclid=click&gad_campaignid=987654321',created_at:new Date().toISOString()});
 assert.equal(visit.channel,'google');assert.equal(visit.googleCampaignId,'987654321');assert.equal(matchGoogleCampaign([google,meta],visit.campaignName,visit.googleCampaignId),google);
 assert.equal(matchGoogleCampaign([google,meta],'Search A','other-id'),undefined);
 assert.equal(matchGoogleCampaign([google,{...google}],'Search A','987654321'),undefined);
});
