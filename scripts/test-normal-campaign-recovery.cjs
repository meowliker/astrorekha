// Offline only: no payments, messages, or analytics events are sent.
const test=require('node:test'), assert=require('node:assert/strict'), path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const Module=require('node:module'), resolve=Module._resolveFilename;
Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,...args)};
const {sanitizePaymentAttribution,resolvePaymentAttribution}=require('../src/lib/attribution');
const {retainNormalCampaignTouch}=require('../src/lib/normal-campaign-touch');
const {parseTouch}=require('../src/lib/order-attribution');
const {middleware}=require('../src/middleware'),{NextRequest}=require('next/server');
const now=Date.parse('2026-11-27T15:00:00Z');
const paid={utm_source:'facebook',utm_medium:'paid',utm_campaign:'Original campaign',campaign_id:'123456789',adset_id:'123456790',ad_id:'123456791',landing_path:'/',captured_at:'2026-11-27T14:00:00Z'};
const bio={utm_source:'ig',utm_medium:'social',utm_content:'link_in_bio',landing_path:'/',captured_at:'2026-11-27T14:30:00Z'};
test('retain one complete verified Meta touch across a campaign-less bio visit',()=>{
 const result=retainNormalCampaignTouch(paid,bio,now);assert.equal(result,paid);
 const final=resolvePaymentAttribution(result,{gclid:'stale-google'});
 assert.equal(final.meta_campaign_id,'123456789');assert.equal(final.utm_campaign,'Original campaign');assert.equal(final.gclid,undefined);
 assert.equal(bio.utm_source,'ig'); // input history is not mutated
});
test('new campaigns, Google, other funnels and expired/future history never inherit old Meta',()=>{
 for(const patch of [{utm_campaign:'New campaign'},{meta_campaign_id:'222'},{gclid:'google-click'},{utm_source:'google',utm_medium:'cpc'},{utm_source:'newsletter',utm_medium:'email'},{landing_path:'/discover'},{landing_path:'/us'},{landing_path:'/soulmate'},{utm_content:'another-link'}]){
  const latest={...bio,...patch};assert.equal(retainNormalCampaignTouch(paid,latest,now),latest);
 }
 for(const patch of [{landing_path:'/soulmate'},{landing_path:'/us'},{landing_path:'/discover'},{captured_at:'2026-10-01T00:00:00Z'},{captured_at:'2026-11-28T00:00:00Z'},{utm_campaign:'{{campaign.name}}',campaign_id:'campaign.id'}])assert.equal(retainNormalCampaignTouch({...paid,...patch},bio,now),bio);
});
test('reject literal, encoded and previously stripped macros at cookie and payment boundaries',()=>{
 for(const value of ['{{campaign.id}}','%7B%7Bcampaign.id%7D%7D','%257B%257Bcampaign.id%257D%257D','campaign.id']){
  assert.equal(sanitizePaymentAttribution({meta_campaign_id:value}).meta_campaign_id,undefined);
  assert.equal(parseTouch(JSON.stringify({campaign_id:value})).campaign_id,null);
 }
 const t=sanitizePaymentAttribution({utm_campaign:'{{campaign.name}}',utm_term:'{{adset.name}}',utm_content:'{{ad.name}}',meta_adset_id:'adset.id',meta_ad_id:'ad.id',utm_source:'facebook',utm_medium:'paid'});
 for(const k of ['utm_campaign','utm_term','utm_content','meta_adset_id','meta_ad_id'])assert.equal(t[k],undefined);
 assert.equal(t.utm_source,'facebook');
 assert.equal(sanitizePaymentAttribution({utm_campaign:'CBO | Soulmate | 14 Sep',meta_campaign_id:'120250125110630113'}).utm_campaign,'CBO | Soulmate | 14 Sep');
});
function jarHeader(jar){return Object.entries(jar).map(([k,v])=>`${k}=${encodeURIComponent(v)}`).join('; ')}
async function visit(url,jar){const r=await middleware(new NextRequest(url,{headers:{cookie:jarHeader(jar)}}));for(const c of r.cookies.getAll())jar[c.name]=c.value;return r;}
test('server keeps latest Meta campaign separately from bio history; later Google cannot revive it',async()=>{
 const jar={};
 await visit('https://astrorekha.com/?utm_source=facebook&utm_medium=paid&meta_campaign_id=123456789&utm_campaign=First',jar);
 await visit('https://astrorekha.com/?utm_source=facebook&utm_medium=paid&meta_campaign_id=222222222&utm_campaign=Second',jar);
 await visit('https://astrorekha.com/?utm_source=ig&utm_medium=social&utm_content=link_in_bio',jar);
 assert.equal(JSON.parse(jar.ar_utm_first).utm_campaign,'First');assert.equal(JSON.parse(jar.ar_utm_last).utm_source,'ig');assert.equal(JSON.parse(jar.ar_utm_campaign).utm_campaign,'Second');
 assert.equal(retainNormalCampaignTouch(parseTouch(jar.ar_utm_campaign),parseTouch(jar.ar_utm_last)).campaign_id,'222222222');
 await visit('https://astrorekha.com/discover?gclid=google-click',jar);
 await visit('https://astrorekha.com/?utm_source=ig&utm_medium=social&utm_content=link_in_bio',jar);
 assert.equal(JSON.parse(jar.ar_utm_campaign).utm_source,'ig');assert.equal(JSON.parse(jar.ar_utm_campaign).meta_campaign_id,null);
});
test('middleware rejects placeholder IDs and does not create a campaign cookie for them',async()=>{
 const jar={};await visit('https://astrorekha.com/?utm_source=facebook&utm_medium=paid&meta_campaign_id=%7B%7Bcampaign.id%7D%7D&utm_campaign=%7B%7Bcampaign.name%7D%7D',jar);
 assert.equal(JSON.parse(jar.ar_utm_last).meta_campaign_id,null);assert.equal(JSON.parse(jar.ar_utm_last).utm_campaign,null);assert.equal(jar.ar_utm_campaign,undefined);
});

test('legacy first-touch Meta cookie cannot revive after a new Google visit',async()=>{
 const jar={ar_utm_first:JSON.stringify({...paid,captured_at:new Date().toISOString()}),ar_utm_last:JSON.stringify({...paid,captured_at:new Date().toISOString()})};
 await visit('https://astrorekha.com/discover?gclid=google-click',jar);
 await visit('https://astrorekha.com/?utm_source=ig&utm_medium=social&utm_content=link_in_bio',jar);
 assert.equal(JSON.parse(jar.ar_utm_campaign).utm_source,'ig');
 assert.equal(JSON.parse(jar.ar_utm_campaign).meta_campaign_id,null);
});
