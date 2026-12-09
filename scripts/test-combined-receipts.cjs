const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
async function setup(){const db=new PGlite();await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create table users(id text primary key,email text,password_hash text,updated_at timestamptz);
create table payments(id text primary key,user_id text,customer_email text,amount bigint,currency text default 'INR',type text default 'bundle',payment_status text default 'paid',fulfilled_at timestamptz default now(),created_at timestamptz default now(),payment_mode text default 'live',gateway text default 'shiprocket',utm_source text,landing_url text);
create table us_main_orders(id text primary key,user_id text,customer_email text,amount_cents bigint,paid_amount_cents bigint,type text default 'bundle',parent_order_id text,payment_status text default 'paid',fulfilled_at timestamptz default now(),created_at timestamptz default now(),payment_mode text default 'live',attribution jsonb default '{"trackingEnvironment":"production"}');
insert into users(id,email) values('buyer','buyer@example.invalid'),('other','other@example.invalid');
`);
for(const file of ['20261116020000_purchase_access_email.sql','20261125160000_gateway_purchase_emails.sql','20261202120000_purchase_email_access_policy.sql','20261202170000_combined_purchase_receipts.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
await db.exec("alter table payments add column is_internal_order boolean default false, add column is_test boolean default false");
await db.exec(fs.readFileSync('supabase/migrations/20261208100600_superprofile_receipt_queue.sql','utf8'));
await db.exec(fs.readFileSync('supabase/migrations/20261209120000_purchase_email_delivery_gate.sql','utf8'));
await db.exec("update purchase_access_config set combined_receipts_enabled=true,starts_at=now()-interval '2 days',combined_receipts_starts_at=now()-interval '1 day'");return db;}
const rows=async(db)=> (await db.query('select * from purchase_access_emails order by order_id')).rows;
const enqueue=db=>db.query('select enqueue_purchase_access_emails()');
const claim=db=>db.query("select * from claim_purchase_access_emails('00000000-0000-4000-8000-000000000001',5)");
const complete=(db,source='IN',id='bundle',user='buyer')=>db.query('select complete_purchase_receipt($1,$2,$3,$4) as ok',[source,id,user,user+'@example.invalid']);
async function bundle(db){await db.exec("insert into payments(id,user_id,customer_email,amount,created_at) values('bundle','buyer','buyer@example.invalid',99002,now()-interval '2 minutes')");}
async function addon(db,id='addon',parent='bundle',status='paid',user='buyer'){await db.query(`insert into payments(id,user_id,customer_email,amount,type,receipt_parent_order_id,payment_status,fulfilled_at) values($1,$2,$3,108970,'upsell',$4,$5,case when $5='paid' then now() else null end)`,[id,user,user+'@example.invalid',parent,status]);}

test('bundle waits, two add-ons form one receipt; completion/reload/retry never duplicates or mutates payments',async()=>{const db=await setup();try{
 await bundle(db);await enqueue(db);assert.equal((await claim(db)).rows.length,0);
 await addon(db);const before=(await db.query('select * from payments order by id')).rows;
 await complete(db);await complete(db);let all=await rows(db);assert.equal(all.length,1);assert.deepEqual(all[0].order_ids,['bundle','addon']);assert.equal(all[0].amount_minor,207972);
 assert.equal((await claim(db)).rows.length,1);assert.equal((await claim(db)).rows.length,0);
 await enqueue(db);assert.equal((await rows(db)).length,1);assert.deepEqual((await db.query('select * from payments order by id')).rows,before);
 await db.exec("update purchase_access_emails set status='retry',next_attempt_at=now(),claimed_at=null");assert.equal((await claim(db)).rows.length,1);assert.equal((await rows(db))[0].amount_minor,207972);
 }finally{await db.close()}});
test('skip sends bundle-only; abandoned checkout gets bounded fallback; pending add-on delays until verified',async()=>{const db=await setup();try{
 await bundle(db);await complete(db);assert.equal((await claim(db)).rows.length,1);
 await db.exec('delete from purchase_receipt_completions;delete from purchase_access_emails;delete from payments');await bundle(db);
 await db.exec("update payments set fulfilled_at=now()-interval '31 minutes'");assert.equal((await claim(db)).rows.length,1);
 await db.exec('delete from purchase_access_emails');await addon(db,'pending','bundle','pending');await complete(db);assert.equal((await claim(db)).rows.length,0);
 await db.exec("update payments set payment_status='paid',fulfilled_at=now() where id='pending'");const c=(await claim(db)).rows;assert.equal(c.length,1);assert.deepEqual(c[0].order_ids,['bundle','pending']);
 }finally{await db.close()}});
test('unrelated buyers, reports, coins and late add-ons never get folded into an already prepared receipt',async()=>{const db=await setup();try{
 await bundle(db);await complete(db);await claim(db);await db.exec("update purchase_access_emails set status='sent',sent_at=now()");
 await addon(db,'late');await addon(db,'wrong-owner','bundle','paid','other');
 await db.exec("insert into payments(id,user_id,customer_email,amount,type) values('report','buyer','buyer@example.invalid',58200,'report'),('coins','buyer','buyer@example.invalid',49088,'coins')");await enqueue(db);
 const all=await rows(db);assert.equal(all.length,5);assert.equal(all.find(r=>r.order_id==='bundle').amount_minor,99002);assert.ok(all.every(r=>r.order_ids.length===1));assert.equal(all.find(r=>r.order_id==='late').include_access_code,false);
 assert.equal((await complete(db,'IN','bundle','other')).rows[0].ok,false);
 }finally{await db.close()}});
test('US uses explicit parent and actual discounted captured totals; sandbox and unfulfilled orders excluded',async()=>{const db=await setup();try{
 await db.exec(`insert into us_main_orders(id,user_id,customer_email,amount_cents,paid_amount_cents,type,parent_order_id,created_at) values
 ('us-bundle','buyer','buyer@example.invalid',4366,100,'bundle',null,now()-interval '1 minute'),
 ('us-addon','buyer','buyer@example.invalid',2000,1500,'upsell','us-bundle',now());
 insert into payments(id,user_id,customer_email,amount,type,payment_mode) values('test','buyer','buyer@example.invalid',100,'report','test');
 insert into payments(id,user_id,customer_email,amount,fulfilled_at) values('unfulfilled','buyer','buyer@example.invalid',100,null);`);
 assert.equal((await claim(db)).rows.length,0);await complete(db,'US','us-bundle');const c=(await claim(db)).rows;
 assert.equal(c.length,1);assert.equal(c[0].amount_minor,1600);assert.equal(c[0].currency,'USD');assert.deepEqual(c[0].order_ids,['us-bundle','us-addon']);
 await db.exec('set role anon');await assert.rejects(()=>complete(db,'US','us-bundle'),/permission denied/);
 }finally{await db.close()}});
test('a sent legacy receipt is preserved and cannot be resent or changed during rollout',async()=>{const db=await setup();try{
 await bundle(db);await db.exec("update payments set created_at=now()-interval '2 days'");await enqueue(db);assert.equal((await claim(db)).rows.length,1);
 await db.exec("update purchase_access_emails set status='sent',sent_at=now(),invoice_snapshot='{\"legacy\":true}'");await addon(db);await complete(db);await enqueue(db);
 const all=await rows(db);assert.equal(all.length,2);const original=all.find(r=>r.order_id==='bundle');assert.deepEqual(original.invoice_snapshot,{legacy:true});assert.equal(original.amount_minor,99002);
 }finally{await db.close()}});

test('migration is safe before application rollout; grouping remains off until explicitly enabled',async()=>{const db=await setup();try{
 await db.exec('update purchase_access_config set combined_receipts_enabled=false');await bundle(db);await addon(db);
 const claimed=(await claim(db)).rows;assert.equal(claimed.length,2);assert.ok(claimed.every(r=>!r.is_combined_receipt && r.order_ids.length===1));
 }finally{await db.close()}});


test('US pending add-ons without a user assignment still hold the parent receipt until fulfillment',async()=>{const db=await setup();try{
 await db.exec(`insert into us_main_orders(id,user_id,customer_email,amount_cents,type,parent_order_id,created_at,payment_status,fulfilled_at) values
 ('us-bundle','buyer','buyer@example.invalid',4366,'bundle',null,now()-interval '2 minutes','paid',now()),
 ('us-pending',null,'buyer@example.invalid',1500,'upsell','us-bundle',now(),'pending',null)`);
 await complete(db,'US','us-bundle');assert.equal((await claim(db)).rows.length,0);
 await db.exec("update us_main_orders set user_id='buyer',payment_status='paid',fulfilled_at=now() where id='us-pending'");
 const ready=(await claim(db)).rows;assert.equal(ready.length,1);assert.equal(ready[0].amount_minor,5866);assert.deepEqual(ready[0].order_ids,['us-bundle','us-pending']);
 }finally{await db.close()}});

test('SuperProfile bundle/add-ons share one existing receipt; individual and coins stay separate and internal tests excluded',async()=>{const db=await setup();try{
 await bundle(db);await addon(db);await db.exec("update payments set gateway='superprofile'");
 await complete(db);await enqueue(db);await enqueue(db);
 let all=await rows(db);assert.equal(all.length,1);assert.equal(all[0].amount_minor,207972);assert.deepEqual(all[0].order_ids,['bundle','addon']);
 await db.exec("insert into payments(id,user_id,customer_email,amount,type,gateway,is_internal_order) values('report','buyer','buyer@example.invalid',49900,'report','superprofile',false),('coins','buyer','buyer@example.invalid',19900,'coins','superprofile',false),('internal','buyer','buyer@example.invalid',100,'bundle','superprofile',true)");
 await enqueue(db);all=await rows(db);assert.equal(all.length,3);assert.ok(!all.some(r=>r.order_id==='internal'));
 assert.deepEqual(all.find(r=>r.order_id==='report').order_ids,['report']);assert.deepEqual(all.find(r=>r.order_id==='coins').order_ids,['coins']);
}finally{await db.close()}});
