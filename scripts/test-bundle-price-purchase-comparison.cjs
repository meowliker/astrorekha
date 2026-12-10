const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const migration=name=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',name),'utf8');
const original=migration('20261209190000_bundle_price_experiment.sql');
const comparison=migration('20261210210000_bundle_price_purchase_comparison.sql');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const bundles=['palm-reading','palm-birth','palm-birth-sketch'];
async function setup(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table payments(id text primary key,amount bigint,currency text,type text,payment_status text,fulfilled_at timestamptz,created_at timestamptz,payment_mode text,is_internal_order boolean,is_test boolean,utm_source text,utm_id text,utm_campaign text,meta_campaign_id text,meta_adset_id text,meta_ad_id text,utm_term text,utm_content text,bundle_id text,coupon_code text,app_id text,funnel_id text,paywall_test_id text,paywall_variant text,gateway text,gateway_merchant_id text,gateway_transaction_id text,payu_payment_id text,razorpay_payment_id text);`);
 await db.exec(original);
 for(const [i,id]of ids.entries())await db.query(`insert into bundle_price_assignments(id,visitor_id,variant,prices,route,created_at,exposed_at) values ($1,$1,$2,'{}','/onboarding/bundle-pricing',$3,now())`,[id,i?'B':'A',i?'2026-12-10T10:00:00Z':'2026-12-09T10:00:00Z']);
 return db;
}
async function payment(db,id,overrides={}){
 const row={id,amount:65962,currency:'INR',type:'bundle',payment_status:'paid',fulfilled_at:'2026-12-12T00:00:00Z',created_at:'2026-12-11T00:00:00Z',payment_mode:'live',is_internal_order:false,is_test:false,price_assignment_id:ids[0],bundle_id:bundles[0],paywall_test_id:'bundle-prices-729-999-1769-v1',paywall_variant:'A',gateway:'shiprocket',gateway_transaction_id:id,utm_source:'meta',utm_campaign:'Saved campaign',meta_campaign_id:'campaign-1',meta_adset_id:'set-1',meta_ad_id:'ad-1',...overrides};
 const keys=Object.keys(row);await db.query(`insert into payments(${keys.join(',')}) values (${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(row));
}
const read=async(db,start='-infinity',end='infinity')=>(await db.query('select bundle_price_test_analytics($1,$2) result',[start,end])).rows[0].result;
function reconcile(stats){
 assert.equal(stats.bundles.length,6);
 for(const v of stats.variants){const rows=stats.bundles.filter(x=>x.variant===v.variant);assert.equal(rows.length,3);assert.equal(rows.reduce((s,r)=>s+r.paid_orders,0),v.paid_orders);assert.equal(rows.reduce((s,r)=>s+r.revenue_minor,0),v.revenue_minor);assert.equal(stats.attribution.filter(r=>r.variant===v.variant).reduce((s,r)=>s+r.paid_orders,0),v.paid_orders);assert.equal(stats.attribution.filter(r=>r.variant===v.variant).reduce((s,r)=>s+r.revenue_minor,0),v.revenue_minor);}
}
test('migration preserves clean existing analytics, returns all six cells, uses captured paise and never mutates business data',async()=>{
 const db=await setup();try{
 for(const [i,id]of bundles.entries())for(const [j,assignment]of ids.entries())await payment(db,`capture-${i}-${j}`,{price_assignment_id:assignment,paywall_variant:j?'B':'A',bundle_id:id,amount:10001+i*100+j});
 const before=await read(db),snapshot=await db.query('select to_jsonb(p) row from payments p order by id');
 const config=await db.query('select * from bundle_price_test_config');
 await db.exec(comparison);await db.exec(comparison);
 const after=await read(db),{bundles:rows,...rest}=after;assert.deepEqual(rest,before);reconcile(after);
 assert.deepEqual(rows.map(x=>[x.variant,x.bundle_id]),['A','B'].flatMap(v=>bundles.map(b=>[v,b])));
 for(const r of rows){assert.equal(r.buyers,1);assert.equal(r.paid_orders,1);assert.equal(r.revenue_minor,10001+bundles.indexOf(r.bundle_id)*100+(r.variant==='B'?1:0));}
 assert.deepEqual(await db.query('select to_jsonb(p) row from payments p order by id'),snapshot);assert.deepEqual(await db.query('select * from bundle_price_test_config'),config);
 const empty=await read(db,'2027-01-01','2027-01-02');reconcile(empty);assert.ok(empty.bundles.every(r=>r.buyers===0&&r.paid_orders===0&&r.revenue_minor===0));
 assert.deepEqual(await read(db),after);
 const access=(await db.query("select has_function_privilege('anon','bundle_price_test_analytics(timestamptz,timestamptz)','execute') anon,has_function_privilege('authenticated','bundle_price_test_analytics(timestamptz,timestamptz)','execute') authenticated,has_function_privilege('service_role','bundle_price_test_analytics(timestamptz,timestamptz)','execute') service")).rows[0];assert.deepEqual(access,{anon:false,authenticated:false,service:true});
 }finally{await db.close();}
});
test('duplicate capture counts once across variants and cohort dates; genuine repeat purchases remain separate',async()=>{
 const db=await setup();try{
 await payment(db,'first',{gateway_transaction_id:'same',created_at:'2026-12-10T00:00:00Z'});
 await payment(db,'duplicate',{gateway_transaction_id:'same',price_assignment_id:ids[1],paywall_variant:'B',utm_campaign:'Different attribution'});
 await payment(db,'second',{amount:67001});
 await payment(db,'other-bundle',{bundle_id:bundles[1],amount:99002,payment_status:'refunded'});
 await payment(db,'other-gateway',{gateway:'paytm',gateway_transaction_id:'same',amount:101});
 await payment(db,'other-merchant',{gateway_merchant_id:'separate',gateway_transaction_id:'same',amount:102});
 await payment(db,'legacy',{gateway:null,gateway_transaction_id:null,payu_payment_id:'payu-1',amount:103});
 await payment(db,'legacy-copy',{gateway:'payu',gateway_transaction_id:null,payu_payment_id:'payu-1',amount:103,created_at:'2026-12-12T00:00:00Z'});
 await payment(db,'no-reference',{gateway_transaction_id:null,amount:104});
 await db.exec(comparison);const all=await read(db);reconcile(all);
 const a=all.variants.find(v=>v.variant==='A');assert.equal(a.buyers,1);assert.equal(a.paid_orders,7);assert.equal(a.revenue_minor,232375);
 assert.deepEqual(all.bundles.find(r=>r.variant==='A'&&r.bundle_id===bundles[0]),{variant:'A',bundle_id:bundles[0],buyers:1,paid_orders:6,revenue_minor:133373});
 const filtered=await read(db,'2026-12-10T00:00:00+05:30','2026-12-11T00:00:00+05:30');reconcile(filtered);assert.equal(filtered.variants.find(v=>v.variant==='B').paid_orders,0);assert.equal(filtered.variants.find(v=>v.variant==='B').checkout_attempts,1);
 const aOnly=await read(db,'2026-12-09T00:00:00+05:30','2026-12-10T00:00:00+05:30');assert.equal(aOnly.variants.find(v=>v.variant==='A').paid_orders,7); // later payments stay in assignment cohort
 }finally{await db.close();}
});
test('excludes coupons, tests, unfulfilled/failed captures, add-ons, unrelated funnel/catalog and invalid bindings',async()=>{
 const db=await setup();try{
 await payment(db,'valid');
 const excluded=[{coupon_code:' PROMO '},{is_internal_order:true},{is_test:true},{payment_mode:'test'},{type:'upsell'},{bundle_id:'other'},{currency:'USD'},{amount:0},{price_assignment_id:null},{app_id:'vedicrekha'},{funnel_id:'us-main'},{paywall_test_id:'other'},{paywall_variant:'B'},{payment_status:'failed'},{fulfilled_at:null}];
 for(const [i,row]of excluded.entries())await payment(db,`excluded-${i}`,row);
 await db.exec(comparison);const result=await read(db);reconcile(result);assert.equal(result.variants[0].paid_orders,1);assert.equal(result.variants[0].revenue_minor,65962);assert.equal(result.variants[0].checkout_attempts,3);
 }finally{await db.close();}
});
