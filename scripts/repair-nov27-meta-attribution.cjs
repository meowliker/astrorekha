// Explicit eight-order metadata-only repair. Default is read-only; --apply is idempotent.
// No fulfillment, provider writes, email, GA4, or Meta conversion calls.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
require('@next/env').loadEnvConfig(process.cwd());
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const Module=require('node:module'),resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,...args)};
const {createClient}=require('@supabase/supabase-js');
const {normalMetaCredentials}=require('../src/lib/normal-meta-campaigns');
const {retainNormalCampaignTouch}=require('../src/lib/normal-campaign-touch');
const {resolvePaymentAttribution}=require('../src/lib/attribution');
const {paymentAttributionPatch}=require('../src/lib/checkout-attribution');
const ORDERS=[
 'src2b3584a984c03fd5b7601ff9','src311056deb1e04b26ca8d3a76','src32d703216d29209dde310358','src48adfef90cd25eda731f18a0',
 'srcbd783ce1ce257b5dc05d2616','srcef36646bc20c17e75274f502','srcf7b6e9e8efaf22ca6583ae27','srcfff1c12fe20ebdef085b7272',
];
const CAMPAIGNS={
 '120249853066800470':'CBO | Soulmate New Concepts | 29 Oct | Astro Rekha',
 '120250629269420113':'ABO | CPR Scaling | 1-1 | 19 Oct',
 '120250125110630113':'CBO | Soulmate | 14 Sep | Astro Rekha',
};
const ORIGIN='verified_nov27_meta_first_touch_repair';
const START='2026-11-26T18:30:00Z',END='2026-11-27T18:30:00Z';
(async()=>{
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const readDay=async()=>{const r=await db.from('payments').select('*').eq('gateway','shiprocket').eq('payment_status','paid').eq('payment_mode','live').gte('created_at','2026-11-25T00:00:00Z').lt('created_at','2026-11-30T00:00:00Z');if(r.error)throw r.error;return r.data.filter(x=>Date.parse(x.paid_at)>=Date.parse(START)&&Date.parse(x.paid_at)<Date.parse(END))};
 const day=await readDay();assert.equal(day.length,59);assert.equal(day.reduce((s,r)=>s+r.amount,0),10054952);
 assert.equal(new Set(day.map(r=>r.gateway_transaction_id)).size,59,'Unique provider captures required');
 const rows=ORDERS.map(id=>day.find(r=>r.id===id));assert.ok(rows.every(Boolean));assert.equal(rows.reduce((s,r)=>s+r.amount,0),1370674);
 const credentials=await normalMetaCredentials(db,{startMillis:Date.parse(START),endMillis:Date.parse(END)});
 const verified={};for(const [id,name]of Object.entries(CAMPAIGNS)){
  const owners=credentials.filter(c=>c.campaignIds.includes(id));assert.equal(owners.length,1,'Campaign must belong to exactly one normal account');
  const response=await fetch(`https://graph.facebook.com/v21.0/${id}?fields=id,name,account_id`,{headers:{Authorization:`Bearer ${owners[0].accessToken}`},signal:AbortSignal.timeout(20000)});
  const c=await response.json();assert.ok(response.ok&&!c.error,'Campaign verification failed');assert.equal(c.name,name);assert.equal(c.account_id,owners[0].accountId);verified[id]=c;
 }
 const plans=[];for(const row of rows){
  assert.equal(row.currency,'INR');assert.ok(row.fulfilled_at);
  const already=row.last_touch?.attribution_origin===ORIGIN;
  const observed=already?row.last_touch.observed_last_touch:row.last_touch;
  assert.equal(observed.utm_source,'ig');assert.equal(observed.utm_medium,'social');assert.equal(observed.utm_content,'link_in_bio');
  const first=row.first_touch;assert.equal(retainNormalCampaignTouch(first,observed,Date.parse(row.paid_at)),first,'Require eligible saved first touch before payment');
  const normalized=resolvePaymentAttribution(first,{});assert.ok(verified[normalized.meta_campaign_id]);assert.equal(normalized.utm_campaign,verified[normalized.meta_campaign_id].name);
  const patch=paymentAttributionPatch(normalized,first.captured_at);
  patch.last_touch={...patch.last_touch,attribution_origin:ORIGIN,observed_last_touch:observed,attribution_account_id:verified[normalized.meta_campaign_id].account_id};
  const {data:events,error}=await db.from('marketing_events').select('*').eq('payment_id',row.id).eq('event_name','purchase_success');if(error)throw error;
  assert.equal(events.length,1,'Require exactly one existing internal purchase event');
  const fields=['utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','click_id','fbclid','meta_campaign_id','meta_adset_id','meta_ad_id','landing_path','landing_url','attribution_captured_at'];
  const eventPatch=Object.fromEntries(fields.map(k=>[k,patch[k]]));
  plans.push({row,patch,events,eventPatch,already});
 }
 const apply=process.argv.includes('--apply');let updated=0;
 if(apply){
  const backup=`/tmp/astro-nov27-meta-attribution-backup-${Date.now()}.json`;fs.writeFileSync(backup,JSON.stringify({day,plans},null,2),{mode:0o600});console.log('Private backup:',backup);
  for(const p of plans){
   if(!p.already){
    const result=await db.from('payments').update(p.patch).eq('id',p.row.id).eq('payment_status','paid').eq('amount',p.row.amount).eq('last_touch',JSON.stringify(p.row.last_touch)).select('id');
    if(result.error)throw result.error;assert.equal(result.data.length,1,'Order changed concurrently');updated++;
   }
   if(Object.entries(p.eventPatch).some(([k,v])=>JSON.stringify(p.events[0][k])!==JSON.stringify(v))){
    const r=await db.from('marketing_events').update(p.eventPatch).eq('id',p.events[0].id).eq('payment_id',p.row.id).eq('event_name','purchase_success').select('id');if(r.error)throw r.error;assert.equal(r.data.length,1);
   }
  }
  const after=await readDay();assert.equal(after.length,day.length);assert.equal(after.reduce((s,r)=>s+r.amount,0),10054952);assert.equal(new Set(after.map(r=>r.gateway_transaction_id)).size,59);
  for(const original of day){
   const row=after.find(r=>r.id===original.id),plan=plans.find(p=>p.row.id===row.id);
   for(const k of Object.keys(original))if(!plan||!(k in plan.patch))assert.deepEqual(row[k],original[k],`Unexpected payment change: ${k}`);
   if(plan)for(const [k,v]of Object.entries(plan.patch))assert.deepEqual(k === "attribution_captured_at" ? Date.parse(row[k]) : row[k],k === "attribution_captured_at" ? Date.parse(v) : JSON.parse(JSON.stringify(v)),`Attribution patch mismatch: ${k}`);
  }
  for(const p of plans){const r=await db.from('marketing_events').select('*').eq('payment_id',p.row.id).eq('event_name','purchase_success');if(r.error)throw r.error;assert.equal(r.data.length,1);for(const k of Object.keys(p.events[0]))if(!(k in p.eventPatch))assert.deepEqual(r.data[0][k],p.events[0][k],`Unexpected event change: ${k}`);}
 }
 console.log(JSON.stringify({mode:apply?'applied':'dry-run',orders:8,updated,amountInr:13706.74,dayOrders:59,dayRevenueInr:100549.52,existingPurchaseEvents:8,alreadyRepaired:plans.filter(p=>p.already).length,verifiedCampaigns:Object.values(verified),unchanged:'amounts, payment IDs/status, fulfillment, first touch, GA4/Meta delivery markers; no conversion replay'},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1});
