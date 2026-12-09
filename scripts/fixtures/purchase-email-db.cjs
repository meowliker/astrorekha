const fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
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
await db.exec("update purchase_access_config set combined_receipts_enabled=true,starts_at=now()-interval '2 days',combined_receipts_starts_at=now()-interval '1 day'");await db.exec(`alter table payments add column bundle_id text, add column feature text, add column coins integer,
add column payu_txn_id text, add column payu_payment_id text, add column gateway_transaction_id text,
add column tax_mode text, add column base_amount bigint, add column gst_amount bigint, add column gst_rate numeric,
add column total_amount bigint, add column paid_at timestamptz, add column invoice_issued_at timestamptz default now(),add column metadata jsonb;
alter table users add column name text, add column created_at timestamptz default now();
create table settings(key text,value jsonb);`);return db;}

// Real PostgreSQL migrations behind the application's Supabase interface.
// Test-only: no credentials, external database, provider or customer sends.
function adapter(pg){return {
 async rpc(name,args={}){
  const allowed=['enqueue_purchase_access_emails','claim_purchase_access_emails_for_delivery'];
  if(!allowed.includes(name))throw Error('Unexpected RPC '+name);
  const vals=Object.values(args),sql='select * from '+name+'('+vals.map((_,i)=>'$'+(i+1)).join(',')+')';
  const result=await pg.query(sql,vals);
  return {data:name==='enqueue_purchase_access_emails'?Object.values(result.rows[0])[0]:result.rows,error:null};
 },
 from(table){
  if(!['payments','users','settings','purchase_access_emails'].includes(table))throw Error('Unexpected table');
  let values,filters=[],one=false,max=10000,ordering;
  const params=[];const bind=v=>{params.push(v);return '$'+params.length};
  const field=k=>{if(!/^[a-z_]+$/.test(k))throw Error('Invalid column');return '"'+k+'"'};
  async function run(){
   let sql;
   if(values){const sets=Object.entries(values).map(([k,v])=>field(k)+'='+bind(v));sql='update '+table+' set '+sets.join(',');}
   else sql='select * from '+table;
   const clauses=filters.map(f=>f());if(clauses.length)sql+=' where '+clauses.join(' and ');
   if(values)sql+=' returning *';else {if(ordering)sql+=' order by '+field(ordering[0])+(ordering[1]?.ascending===false?' desc':' asc');sql+=' limit '+max;}
   const result=await pg.query(sql,params);return {data:one?(result.rows[0]||null):result.rows,error:null};
  }
  const q={select(){return q},update(v){values=v;return q},eq(k,v){filters.push(()=>field(k)+'='+bind(v));return q},
   not(k,op,v){if(op!=='is'||v!==null)throw Error('Unsupported not');filters.push(()=>field(k)+' is not null');return q},
   in(k,vs){filters.push(()=>field(k)+' in ('+vs.map(bind).join(',')+')');return q},
   lte(k,v){filters.push(()=>field(k)+'<='+bind(v));return q},
   or(s){const choices=s.split(',').map(x=>x.split('.eq.'));filters.push(()=>'('+choices.map(([k,v])=>field(k)+'='+bind(v)).join(' or ')+')');return q},
   order(k,v){ordering=[k,v];return q},limit(n){max=n;return q},maybeSingle(){one=true;return run()},single(){one=true;return run()},then(a,b){return run().then(a,b)}};return q;
 }
};}
module.exports={setup,adapter};
