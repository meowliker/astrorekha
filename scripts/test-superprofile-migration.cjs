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
payment_status text,created_at timestamptz not null default now(),fulfilled_at timestamptz,invoice_issued_at timestamptz,paid_at timestamptz,gateway_order_id text,gateway_transaction_id text);
alter table payments enable row level security;
grant select,insert,update on payments to anon,authenticated;
create policy existing_payment_access on payments for all to anon,authenticated using(true) with check(true);

insert into users values('owner','{"existing":true}',3,'pending',null,null,now());
insert into payments(id,gateway,amount) values('old-sale','payu',58200);
`);for(const file of ['20261208100000_superprofile_prerequisites.sql','20261208100100_superprofile_receipt_inbox.sql','20261208100200_superprofile_checkout_bindings.sql','20261208100300_superprofile_verified_checkout.sql'])await pg.exec(fs.readFileSync(path.join(dir,file),'utf8'));
await pg.exec(fs.readFileSync(path.join(dir,'20261208100400_superprofile_automatic_reference.sql'),'utf8'));
await pg.exec(fs.readFileSync(path.join(dir,'20261208100500_superprofile_extended_catalog.sql'),'utf8'));
await pg.exec(fs.readFileSync(path.join(dir,'20261230130000_superprofile_payment_id_recovery.sql'),'utf8'));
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

async function lostReference(pg) {
 const providerCreatedAt=new Date(Date.now()-30000).toISOString();
 const payment_id='order_1b3d5f7h9jkl';
 const receipt={version:2,status:'Payment Completed',payment_id,mode:'live',account_id:'relay-account',
   event:'purchase.notification',amount_minor:100,page_id:pageId,product_title:'Test bundle',
   selected_product_titles:['Palm and Birth'],checkout_reference_hash:null,provider_date:providerCreatedAt};
 await pg.query("update payments set created_at=now()-interval '1 minute' where id=$1",[orderId]);
 await pg.query("update superprofile_checkout_bindings set created_at=now()-interval '50 seconds' where order_id=$1",[orderId]);
 await pg.query('update superprofile_receipts set receipt=$1,payment_id=$2',[JSON.stringify(receipt),payment_id]);
 return {...evidence,providerCreatedAt,orderId:payment_id,appOrderId:orderId,savedReferenceHash:reference,recoveryMethod:'buyer_payment_id'};
}
test('lost reference requires independent proof, rejects downgrades and competing orders, and grants exactly once',async()=>{
 const pg=await setup(true,{type:'bundle',id:'palm-birth',coins:15});
 try {
  const e=await lostReference(pg);
  for(const patch of [{recoveryMethod:'merchant_review'},{savedReferenceHash:'0'.repeat(64)},{checkoutReferenceHash:reference},
   {appOrderId:'ARSP'+'5'.repeat(32)},{orderId:'order_zzzzzzzzzzzz'},{refundMinor:50},{amountMinor:200},{creatorId:'5'.repeat(24)}]){
   await assert.rejects(grant(pg,{...e,...patch}));
  }
  await pg.exec("update superprofile_receipts set receipt=jsonb_set(receipt,'{version}','3')");
  await assert.rejects(grant(pg,e));
  await pg.exec("update superprofile_receipts set receipt=jsonb_set(receipt,'{version}','2')");
  await pg.query("update payments set created_at=now() where id=$1",[orderId]);
  await assert.rejects(grant(pg,e));
  await pg.query("update payments set created_at=now()-interval '1 minute' where id=$1",[orderId]);
  await pg.exec("update superprofile_checkout_bindings set created_at=now()");
  await assert.rejects(grant(pg,e),/unique checkout/);
  await pg.exec("update superprofile_checkout_bindings set created_at=now()-interval '50 seconds'");
  await pg.exec("update payments set payment_status='pending',created_at=now()-interval '10 minutes' where id='old-sale'");
  await pg.query("insert into superprofile_checkout_bindings(reference_hash,order_id,account_id,mode,page_id,amount_minor,currency,product_title,selected_product_titles,creator_id) values($1,'old-sale','relay-account','live',$2,100,'INR','Test bundle','[\"Palm and Birth\"]',$3)",['9'.repeat(64),pageId,creator]);
  await assert.rejects(grant(pg,e),/unique checkout/);
  await pg.exec("delete from superprofile_checkout_bindings where order_id='old-sale'");
  assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,0);
  await pg.exec('set role service_role');
  await assert.rejects(grant(pg,{...e,paymentIdSource:'referrer'}));
  const results=await Promise.all([grant(pg,e),grant(pg,e),grant(pg,e)]);
  assert.deepEqual(results.sort(),[false,false,true]);
  await pg.exec('reset role');
  assert.equal((await pg.query('select coins from users')).rows[0].coins,18);
  assert.equal((await pg.query('select count(*)::int n from superprofile_grants')).rows[0].n,1);
  assert.equal((await pg.query("select count(*)::int n from superprofile_outbox where kind='ga4'")).rows[0].n,1);
  assert.equal((await pg.query('select receipt from superprofile_receipts')).rows[0].receipt.checkout_reference_hash,null);
 } finally {await pg.close()}
});

test('extended catalog recovery requires a unique signed hint even with a genuine provider ID',async()=>{
 const pg=await setup(true,{type:'report',id:'birth-chart',features:['birthChart'],coins:0});
 try{
  const e=await lostReference(pg);
  await assert.rejects(grant(pg,e),/unique checkout/);
  await pg.query("update superprofile_receipts set receipt=jsonb_set(receipt,'{recovery_reference_hash}',to_jsonb($1::text))",[reference]);
  await pg.exec("set role service_role");
  assert.equal(await grant(pg,{...e,paymentIdSource:'signed_receipt'}),true);
  assert.equal(await grant(pg,{...e,paymentIdSource:'signed_receipt'}),false);
  assert.equal((await pg.query("select count(*)::int n from superprofile_outbox where kind='report:birthChart'")).rows[0].n,1);
 }finally{await pg.close()}
});

test('late contact delivery, snapshot integrity, opt-out, retries and returning buyer verification',async()=>{
 const pg=await setup(true);try{
 await pg.exec(`
 alter table payments add column customer_phone text, add column birth_details_snapshot jsonb;
 alter table users add column email text unique, add column password_hash text,add column whatsapp_number text,
 add column whatsapp_opt_in boolean,add column whatsapp_opt_in_source text,add column whatsapp_opt_in_at timestamptz,
 add column gender text,add column relationship_status text,add column birth_day text,add column birth_month text,add column birth_year text,
 add column sun_sign text,add column moon_sign text,add column ascendant_sign text,add column timezone text,add column onboarding_flow text,add column ab_variant text;
 create table leads(id text primary key,email text,gender text,birth_month text,birth_day text,birth_year text,zodiac_sign text,subscription_status text,
 onboarding_flow text,ab_variant text,whatsapp_number text,whatsapp_opt_in boolean,whatsapp_opt_in_at timestamptz,whatsapp_opt_in_source text);
 create table whatsapp_subscribers(user_id text,email text,whatsapp_e164 text unique,whatsapp_number text,whatsapp_opt_in boolean,
 whatsapp_opt_in_source text,whatsapp_opt_in_at timestamptz,unlocked_features jsonb,status text,updated_at timestamptz,sun_sign text,birth_day text,birth_month text,birth_year text,timezone text);`);
 await pg.exec(fs.readFileSync(path.join(dir,'20261230180000_superprofile_checkout_contact.sql'),'utf8'));
 await pg.exec(fs.readFileSync(path.join(dir,'20261231150000_superprofile_form_contact_and_review.sql'),'utf8'));
 const sql=fs.readFileSync(path.join(__dirname,'test-superprofile-checkout-contact.sql'),'utf8');
 await pg.exec(sql);
 await assert.rejects(pg.exec("update payments set customer_email='wrong@example.invalid' where customer_email is not null"),/identity/);
 await pg.exec(sql.replace('"whatsapp":true','"whatsapp":false').replace('and whatsapp_opt_in and coins','and not whatsapp_opt_in and coins').replace('not exists(select from public.whatsapp_subscribers','exists(select from public.whatsapp_subscribers'));
 await pg.exec(sql.split(' if not public.fulfill')[0]+`
 insert into users(id,email,password_hash,coins) values('returning',email1,'existing',0);
 if public.fulfill_superprofile_payment(rid,ev) or public.confirm_superprofile_contact(oid,'other@example.invalid') then raise exception 'Account linked without proof'; end if;
 if not public.confirm_superprofile_contact(oid,email1) then raise exception 'Verified email link failed'; end if;
 if not exists(select from users where id='returning' and coins=1 and password_hash='existing' and whatsapp_number is null) then raise exception 'Account changed'; end if;
 end $test$;`);
 const reviewed=sql.split(' if public.fulfill_superprofile_payment(rid,ev)')[0]
   .replace('page text:=left(ref,24)',"page text:='6b17db15b12f1e000903ce27'")
   .replace("'version',3,'status'","'version',2,'event','purchase.notification','account_id','fixture','mode','live','payment_id',pid,'status'")
   .replace("'checkout_reference_hash',ref","'checkout_reference_hash',null")
   .replace("'provider_date','2026-12-01T00:00:00.000Z'","'provider_date',(clock_timestamp()+interval '1 second')::text")
   .replace("'providerCreatedAt','2026-12-01T00:00:00.000Z','checkoutReferenceHash',ref","'providerCreatedAt',(select receipt->>'provider_date' from superprofile_receipts where id=rid),'appOrderId',oid,'savedReferenceHash',ref,'recoveryMethod','operator_review'");
 await pg.exec(reviewed+`
 update payments set created_at=now()-interval '3 seconds' where id=oid;
 update superprofile_checkout_bindings set created_at=now()-interval '2 seconds' where order_id=oid;
 update superprofile_receipts set receipt=jsonb_set(receipt,'{provider_date}',to_jsonb((now()-interval '1 second')::text)) where id=rid;
 ev:=jsonb_set(ev,'{providerCreatedAt}',to_jsonb((now()-interval '1 second')::text));
 perform public.record_superprofile_form_contact('fixture',pid,email1,phone1,true);
 begin perform public.fulfill_superprofile_payment(rid,ev); raise exception 'Untagged receipt granted without review';
 exception when raise_exception then if SQLERRM<>'Cannot establish a unique checkout' then raise; end if; end;
 insert into superprofile_reviewed_links(order_id,receipt_id,review_note) values(oid,rid,'Review confirmed both exact transaction identifiers');
 if not public.fulfill_superprofile_payment(rid,ev) then raise exception 'Reviewed checkout could not be fulfilled'; end if;
 if public.fulfill_superprofile_payment(rid,ev) then raise exception 'Duplicate grant'; end if;
 if not exists(select from payments where id=oid and customer_email=email1 and payment_status='paid')
    or not exists(select from superprofile_contacts where order_id=oid and whatsapp_opt_in and bound_user=guest) then raise exception 'Incorrect verified form delivery'; end if;
 end $test$;`);
 await pg.exec("set role anon");await assert.rejects(pg.query("select * from superprofile_contacts"),/permission denied/);
 }finally{await pg.close()}
});
