const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,...r)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {setup,adapter}=require('./fixtures/purchase-email-db.cjs');
const admin=require('../src/lib/supabase-admin'),whatsapp=require('../src/lib/whatsapp-invoice'),{sendPurchaseAccessEmails}=require('../src/lib/purchase-access/email');
async function harness(t){
 const pg=await setup(),messages=[],whatsappInvoices=[];
 const prior={...process.env};Object.assign(process.env,{VERCEL_ENV:'production',BREVO_API_KEY:'offline-fixture',REPORT_SESSION_SECRET:'offline-fixture',SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED:'true'});
 t.after(async()=>{for(const k of ['VERCEL_ENV','BREVO_API_KEY','REPORT_SESSION_SECRET','SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED'])if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];await pg.close()});
 t.mock.method(admin,'getSupabaseAdmin',()=>adapter(pg));
 t.mock.method(whatsapp,'sendInvoiceDeliveryWhatsapp',async(invoice,ids)=>{whatsappInvoices.push({invoice,ids});return {status:'sent',success:true}});
 t.mock.method(global,'fetch',async(url,init)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email','No unexpected network request');const body=JSON.parse(init.body);messages.push(body);assert.equal(body.to[0].email,'buyer@example.invalid');assert.equal(body.attachment.length,1);assert.equal(Buffer.from(body.attachment[0].content,'base64').subarray(0,4).toString(),'%PDF');return Response.json({messageId:'fixture-'+messages.length},{status:201})});
 return {pg,messages,whatsappInvoices};
}
async function payment(pg,{id='ARSPbundle',type='bundle',amount=65962,parent=null,gateway='superprofile',status='paid',landing='https://astrorekha.com/welcome',internal=false,testOrder=false}={}){
 await pg.query(`insert into payments(id,user_id,customer_email,amount,total_amount,type,bundle_id,feature,receipt_parent_order_id,gateway,payment_status,fulfilled_at,created_at,landing_url,is_internal_order,is_test)
 values($1,'buyer','buyer@example.invalid',$2,$2,$3,$4,$5,$6,$7,$8,case when $8='paid' then now() else null end,now()-interval '2 minutes',$9,$10,$11)`,[id,amount,type,type==='bundle'?'palm-reading':type==='coins'?'coins-50':'soulmate-sketch',type==='bundle'?'palmReading':type==='coins'?null:'soulmateSketch',parent,gateway,status,landing,internal,testOrder]);
 if(type==='bundle')await pg.query("update payments set tax_mode='exclusive_gst',base_amount=55900,gst_amount=10062,gst_rate=18 where id=$1",[id]);
}
const complete=pg=>pg.query("select complete_purchase_receipt('IN','ARSPbundle','buyer','buyer@example.invalid')");
const ledger=async pg=>(await pg.query('select * from purchase_access_emails order by created_at,order_id')).rows;

test('automatic bundle pipeline creates invoice/code without prebuilt ledger, releases on completion and sends exactly once',async t=>{
 const {pg,messages,whatsappInvoices}=await harness(t);await payment(pg);const before=(await pg.query('select * from payments')).rows;
 assert.equal((await sendPurchaseAccessEmails()).processed,0);await complete(pg);
 assert.equal((await sendPurchaseAccessEmails()).sent,1);await complete(pg);assert.equal((await sendPurchaseAccessEmails()).processed,0);
 assert.equal(messages.length,1);assert.equal(whatsappInvoices.length,1);assert.deepEqual(whatsappInvoices[0].ids,['ARSPbundle']);
 assert.equal(whatsappInvoices[0].invoice.total,659.62);const row=(await ledger(pg))[0];assert.equal(row.status,'sent');assert.equal(row.include_access_code,true);assert.ok(row.code_hash);assert.equal(row.invoice_snapshot.total,659.62);assert.deepEqual(row.invoice_snapshot.displayLines.map(x=>x.amount),[559,100.62]);assert.equal(row.invoice_snapshot.payment.paidAt,'');
 assert.ok(messages[0].htmlContent.includes('padding:8px 0 8px 20px'));assert.ok(messages[0].htmlContent.includes('one-time sign-in code'));assert.deepEqual((await pg.query('select * from payments')).rows,before);
});
test('disabled Cosmofeed never burns attempts or blocks other gateway emails, then merges add-ons when enabled',async t=>{
 const {pg,messages,whatsappInvoices}=await harness(t);process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED='false';await payment(pg);await complete(pg);
 await payment(pg,{id:'legacy-report',type:'report',amount:58200,gateway:'shiprocket'});
 assert.equal((await sendPurchaseAccessEmails()).sent,1);
 assert.equal(whatsappInvoices.length,0);
 for(let i=0;i<8;i++)assert.equal((await sendPurchaseAccessEmails()).processed,0);
 let row=(await ledger(pg)).find(r=>r.order_id==='ARSPbundle');assert.equal(row.status,'queued');assert.equal(row.attempts,0);assert.equal(row.first_attempt_at,null);assert.equal(row.invoice_snapshot,null);
 await payment(pg,{id:'ARSPaddon1',type:'upsell',amount:58882,parent:'ARSPbundle'});await payment(pg,{id:'ARSPaddon2',type:'upsell',amount:50088,parent:'ARSPbundle'});
 process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED='true';assert.equal((await sendPurchaseAccessEmails()).sent,1);assert.equal((await sendPurchaseAccessEmails()).processed,0);
 row=(await ledger(pg)).find(r=>r.order_id==='ARSPbundle');assert.equal(row.amount_minor,174932);assert.equal(row.order_ids.length,3);assert.equal(row.invoice_snapshot.total,1749.32);assert.equal(row.invoice_snapshot.items.length,3);assert.equal(messages.length,2);
 assert.deepEqual(whatsappInvoices.map(job=>job.ids),[row.order_ids]);
});
test('pending add-on holds the bundle; fulfillment merges it once; reports and coins remain invoice-only',async t=>{
 const {pg,messages}=await harness(t);await payment(pg);await payment(pg,{id:'ARSPaddon',type:'upsell',amount:58882,parent:'ARSPbundle',status:'pending'});await complete(pg);assert.equal((await sendPurchaseAccessEmails()).processed,0);
 await pg.exec("update payments set payment_status='paid',fulfilled_at=now() where id='ARSPaddon'");assert.equal((await sendPurchaseAccessEmails()).sent,1);
 for(const type of ['report','coins'])await payment(pg,{id:'ARSP'+type,type,amount:49900});
 assert.equal((await sendPurchaseAccessEmails()).sent,2);assert.equal(messages.length,3);
 for(const row of (await ledger(pg)).filter(r=>r.order_id!=='ARSPbundle')){assert.equal(row.include_access_code,false);assert.equal(row.code_hash,null);assert.equal(row.order_ids.length,1);}
 for(const message of messages.slice(1))assert.ok(!message.htmlContent.includes('one-time sign-in'));
});
test('abandoned browser falls back after grace period; local, internal, test and unfulfilled orders never send',async t=>{
 const {pg,messages}=await harness(t);await payment(pg);
 await pg.exec("update payments set fulfilled_at=now()-interval '31 minutes'");
 await payment(pg,{id:'ARSPlocal',landing:'http://localhost:3033/'});await payment(pg,{id:'ARSPinternal',internal:true});await payment(pg,{id:'ARSPtest',testOrder:true});await payment(pg,{id:'ARSPunpaid',status:'pending'});
 assert.equal((await sendPurchaseAccessEmails()).sent,1);assert.equal((await sendPurchaseAccessEmails()).processed,0);assert.equal((await ledger(pg)).length,1);assert.equal(messages.length,1);
});
test('ambiguous delivery retries the same immutable payload/key and stops past the retry window',async t=>{
 const {pg}=await harness(t);await payment(pg);await complete(pg);const attempts=[];
 t.mock.method(global,'fetch',async(url,init)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');attempts.push(JSON.parse(init.body));throw Error('timeout after unknown delivery')});
 assert.equal((await sendPurchaseAccessEmails()).retry,1);
 await pg.exec("update purchase_access_emails set next_attempt_at=now()");assert.equal((await sendPurchaseAccessEmails()).retry,1);
 assert.deepEqual(attempts[0],attempts[1]);
 await pg.exec("update purchase_access_emails set claimed_at=now()-interval '3 minutes',first_attempt_at=now()-interval '11 minutes',next_attempt_at=now()");
 assert.equal((await sendPurchaseAccessEmails()).processed,0);assert.equal((await ledger(pg))[0].status,'needs_review');assert.equal(attempts.length,2);
});
test('new claim RPC is private and null flag excludes provider; preview worker makes no database or network calls',async t=>{
 const {pg,messages}=await harness(t);await payment(pg);await complete(pg);
 assert.equal((await pg.query("select * from claim_purchase_access_emails_for_delivery('00000000-0000-4000-8000-000000000001',5,null)")).rows.length,0);
 await pg.exec('set role anon');await assert.rejects(pg.query("select * from claim_purchase_access_emails_for_delivery('00000000-0000-4000-8000-000000000001',5,true)"),/permission denied/);await pg.exec('reset role');
 process.env.VERCEL_ENV='preview';t.mock.method(admin,'getSupabaseAdmin',()=>{throw Error('Preview must not connect')});assert.deepEqual(await sendPurchaseAccessEmails(),{skipped:true});assert.equal(messages.length,0);
});

test('more than a batch of disabled receipts cannot starve Fastrr; gateway identity works without an ARSP prefix',async t=>{
 const {pg,messages}=await harness(t);process.env.SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED='false';
 for(let i=0;i<7;i++)await payment(pg,{id:'legacy-provider-id-'+i,type:'report',amount:49900});
 await payment(pg,{id:'fastrr-after-disabled',type:'report',gateway:'shiprocket',amount:49900});
 const before=(await pg.query('select * from payments order by id')).rows;
 assert.equal((await sendPurchaseAccessEmails()).sent,1);assert.equal(messages.length,1);assert.ok(messages[0].htmlContent.includes('fastrr-after-disabled'));
 const held=(await ledger(pg)).filter(r=>r.order_id!=='fastrr-after-disabled');assert.equal(held.length,7);assert.ok(held.every(r=>r.attempts===0&&r.first_attempt_at===null&&r.status==='queued'));
 assert.deepEqual((await pg.query('select * from payments order by id')).rows,before);
});
