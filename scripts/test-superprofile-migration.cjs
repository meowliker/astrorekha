const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const dir=path.join(__dirname,'../supabase/migrations');
const orderId='ARSP'+'a'.repeat(32),reference='b'.repeat(64),creator='c'.repeat(24),pageId='d'.repeat(24);
const evidence={creatorId:creator,pageId,orderId:'provider-fixture',saleId:'e'.repeat(24),amountMinor:100,currency:'INR',providerCreatedAt:'2026-01-01T00:00:00.000Z',paidAt:null,refundMinor:0};
async function setup(automatic=false,purchase=null){const pg=new PGlite();await pg.exec(`
create role anon;create role authenticated;create role service_role;create role supabase_admin;
create table users(id text primary key,unlocked_features jsonb,coins integer,payment_status text,purchase_type text,bundle_purchased text,updated_at timestamptz);
create table payments(id text primary key,user_id text references users(id),gateway text,app_id text,funnel_id text,payment_mode text,gateway_merchant_id text,
amount bigint,currency text,type text,bundle_id text,feature text,customer_email text,fulfillment_features jsonb,fulfillment_coins integer,
refund_parent_id text,payu_txn_id text,total_amount bigint,base_amount bigint,gst_amount bigint,checkout_attempt_id text,report_inputs jsonb,consent_snapshot jsonb,is_internal_order boolean,coupon_code text,
payment_status text,fulfilled_at timestamptz,invoice_issued_at timestamptz,paid_at timestamptz,gateway_order_id text,gateway_transaction_id text);
alter table payments enable row level security;
grant select,insert,update on payments to anon,authenticated;
create policy existing_payment_access on payments for all to anon,authenticated using(true) with check(true);

insert into users values('owner','{"existing":true}',3,'pending',null,null,now());
insert into payments(id,gateway,amount) values('old-sale','payu',58200);
`);for(const file of ['20261208100000_superprofile_prerequisites.sql','20261208100100_superprofile_receipt_inbox.sql','20261208100200_superprofile_checkout_bindings.sql','20261208100300_superprofile_verified_checkout.sql'])await pg.exec(fs.readFileSync(path.join(dir,file),'utf8'));
await pg.exec(fs.readFileSync(path.join(dir,'20261208100400_superprofile_automatic_reference.sql'),'utf8'));
await pg.exec(fs.readFileSync(path.join(dir,'20261208100500_superprofile_extended_catalog.sql'),'utf8'));
await pg.query(`insert into payments(id,user_id,gateway,app_id,funnel_id,payment_mode,gateway_merchant_id,amount,currency,type,bundle_id,fulfillment_features,fulfillment_coins,payment_status,is_internal_order,coupon_code) values($1,'owner','superprofile','astrorekha','main','live','relay-account',100,'INR',$2,$3,$4,$5,'pending',$6,$7)`,[orderId,purchase?.type||'bundle',purchase?.id||'palm-birth',JSON.stringify(purchase?.features||['palmReading','birthChart']),purchase?.coins??15,!purchase,purchase?null:'astroisone']);
await pg.query(`insert into superprofile_checkout_bindings(reference_hash,order_id,account_id,mode,page_id,amount_minor,currency,product_title,selected_product_titles,creator_id) values($1,$2,'relay-account','live',$3,100,'INR','Test bundle','["Palm and Birth"]',$4)`,[reference,orderId,pageId,creator]);
if(automatic) await pg.query("update superprofile_checkout_bindings set reference_transport='utm_content' where order_id=$1",[orderId]);
const receipt={version:automatic?3:2,status:'Payment Completed',amount_minor:100,page_id:pageId,product_title:'Test bundle',selected_product_titles:['Palm and Birth'],checkout_reference_hash:reference,provider_date:evidence.providerCreatedAt};
await pg.query(`insert into superprofile_receipts(app_id,funnel_id,account_id,mode,payment_id,payload_hash,receipt) values('astrorekha','main','relay-account','live','provider-fixture',$1,$2)`,['f'.repeat(64),JSON.stringify(receipt)]);
return pg;}
async function grant(pg,e=evidence){return (await pg.query('select fulfill_superprofile_payment(1,$1) as granted',[JSON.stringify(e)])).rows[0].granted;}
test('actual SQL grants saved features and credits once, queues follow-up once and preserves unknown payment time',async()=>{const pg=await setup();try{
const results=await Promise.all([grant(pg),grant(pg),grant(pg)]);assert.equal(results.filter(Boolean).length,1);
const user=(await pg.query('select * from users')).rows[0];assert.equal(user.coins,18);assert.deepEqual(user.unlocked_features,{existing:true,palmReading:true,birthChart:true});
const payment=(await pg.query('select * from payments where id=$1',[orderId])).rows[0];assert.equal(payment.paid_at,null);assert.ok(payment.payment_verified_at);assert.ok(payment.fulfilled_at);assert.equal(payment.gateway_transaction_id,'provider-fixture');
assert.equal((await pg.query('select count(*)::int n from superprofile_outbox')).rows[0].n,4);assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,1);
assert.equal((await pg.query("select amount from payments where id='old-sale'")).rows[0].amount,58200);
await assert.rejects(grant(pg,{...evidence,saleId:'f'.repeat(24)}));
await assert.rejects(pg.query("update payments set amount=101 where id=$1",[orderId]));await assert.rejects(pg.query("update payments set payment_status='pending' where id=$1",[orderId]));
}finally{await pg.close()}});
test('mismatched provider evidence never modifies a customer, payment or queue',async()=>{const pg=await setup();try{
for(const patch of [{amountMinor:99},{currency:'USD'},{creatorId:'f'.repeat(24)},{pageId:'f'.repeat(24)},{orderId:'other'},{refundMinor:1},{paidAt:'2026-01-01T00:00:00Z'},{providerCreatedAt:'2026-01-02T00:00:00Z'}])await assert.rejects(grant(pg,{...evidence,...patch}));
assert.equal((await pg.query('select coins from users')).rows[0].coins,3);assert.equal((await pg.query('select count(*)::int n from superprofile_outbox')).rows[0].n,0);
assert.equal((await pg.query('select payment_status from payments where id=$1',[orderId])).rows[0].payment_status,'pending');
}finally{await pg.close()}});
test('public roles cannot see new payment evidence, credentials, grants or execute fulfillment; old access is unchanged',async()=>{const pg=await setup();try{
for(const role of ['anon','authenticated']){await pg.exec(`set role ${role}`);
assert.deepEqual((await pg.query('select id from payments')).rows,[{id:'old-sale'}]);
for(const table of ['superprofile_api_credentials','superprofile_checkout_bindings','superprofile_receipts','superprofile_grants'])await assert.rejects(pg.query('select * from '+table),/permission denied/);
await assert.rejects(grant(pg),/permission denied/);
await assert.rejects(pg.query(`insert into payments(id,gateway) values('bad','superprofile')`));await pg.exec('reset role');}
await pg.exec('set role service_role');assert.equal(await grant(pg),true);assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,1);
await assert.rejects(pg.query('delete from superprofile_grants'),/permission denied/);
}finally{await pg.close()}});

test('automatic SQL fulfillment requires independent reference evidence and rejects downgrade before granting once',async()=>{
 const pg=await setup(true);try{
  for(const patch of [{},{checkoutReferenceHash:'f'.repeat(64)}])await assert.rejects(grant(pg,{...evidence,...patch}));
  assert.equal((await pg.query('select coins from users')).rows[0].coins,3);
  await pg.exec(`update superprofile_receipts set receipt=jsonb_set(receipt,'{version}','2')`);
  await assert.rejects(grant(pg,{...evidence,checkoutReferenceHash:reference}));
  await pg.exec(`update superprofile_receipts set receipt=jsonb_set(receipt,'{version}','3')`);
  assert.equal(await grant(pg,{...evidence,checkoutReferenceHash:reference}),true);
  assert.equal(await grant(pg,{...evidence,checkoutReferenceHash:reference}),false);
  assert.equal((await pg.query('select coins from users')).rows[0].coins,18);
 }finally{await pg.close()}
});

for(const purchase of [{type:'coins',id:'coins-50',features:[],coins:50},{type:'chat_pass',id:'elysia-unlimited-20m',features:[],coins:0}]) {
 test(`${purchase.type} fulfills exactly once without report jobs or fabricated paid time`,async()=>{
  const pg=await setup(true,purchase);try {
   await pg.exec("update users set purchase_type='one-time'");
   const e={...evidence,checkoutReferenceHash:reference};
   const result=await Promise.all([grant(pg,e),grant(pg,e)]);assert.equal(result.filter(Boolean).length,1);
   const u=(await pg.query('select * from users')).rows[0];assert.equal(u.coins,3+purchase.coins);assert.deepEqual(u.unlocked_features,{existing:true});
   if(purchase.type==='chat_pass')assert.equal(u.purchase_type,'one-time');
   const p=(await pg.query('select * from payments where id=$1',[orderId])).rows[0];assert.ok(p.fulfilled_at);assert.equal(p.paid_at,null);
   assert.equal((await pg.query('select count(*)::int n from superprofile_outbox')).rows[0].n,2);
   assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,1);
   assert.equal((await pg.query('select superprofile_catalog_schema_version() n')).rows[0].n,1);
  }finally{await pg.close()}
 });
}

test('combined add-on SQL fulfills both reports atomically once and rejects partial item evidence',async()=>{
 const pg=await setup(true,{type:'upsell',id:'numerology,birth-chart',features:['numerologyReport','birthChart'],coins:0});
 try {
  const titles=['Birth Chart Report','Numerology Report'];
  await pg.query('update superprofile_checkout_bindings set selected_product_titles=$1',[JSON.stringify(titles)]);
  await assert.rejects(grant(pg,{...evidence,checkoutReferenceHash:reference}));
  assert.deepEqual((await pg.query('select unlocked_features from users')).rows[0].unlocked_features,{existing:true});
  await pg.query("update superprofile_receipts set receipt=jsonb_set(receipt,'{selected_product_titles}',$1::jsonb)",[JSON.stringify(titles)]);
  const results=await Promise.all([grant(pg,{...evidence,checkoutReferenceHash:reference}),grant(pg,{...evidence,checkoutReferenceHash:reference})]);assert.equal(results.filter(Boolean).length,1);
  assert.deepEqual((await pg.query('select unlocked_features from users')).rows[0].unlocked_features,{existing:true,numerologyReport:true,birthChart:true});
  assert.equal((await pg.query('select coins from users')).rows[0].coins,3);
  assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,1);
 }finally{await pg.close()}
});

test('analytics choice finalizes once before payment and never changes the purchase snapshot',async()=>{const pg=await setup(true);try{
 await pg.query("update payments set consent_snapshot='{\"analytics\":true,\"marketing\":false}',superprofile_consent_finalized=true where id=$1",[orderId]);
 await assert.rejects(pg.query("update payments set consent_snapshot='{\"analytics\":false}' where id=$1",[orderId]),/already finalized/);
 await assert.rejects(pg.query("update payments set superprofile_consent_finalized=false where id=$1",[orderId]),/already finalized/);
 assert.equal(await grant(pg,{...evidence,checkoutReferenceHash:reference}),true);
 await assert.rejects(pg.query("update payments set consent_snapshot='{}' where id=$1",[orderId]),/already finalized/);
 assert.equal((await pg.query('select coins from users')).rows[0].coins,18);
}finally{await pg.close()}});
