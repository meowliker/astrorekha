const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const resolve=Module._resolveFilename;
Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {paymentItemNames,splitPaymentAmount}=require('../src/lib/payment-item-names');
const {DEFAULT_PRICING:pricing}=require('../src/lib/pricing');
const admin=require('../src/lib/supabase-admin');
const {shouldIncludeAccessCode}=require('../src/lib/purchase-access/email-policy');
const {renderPurchaseAccessEmail,sendPurchaseAccessEmails}=require('../src/lib/purchase-access/email');
const row={id:'receipt',source:'IN',order_id:'test-report',user_id:'buyer',email:'buyer@example.invalid',amount_minor:58200,currency:'INR',code_nonce:'fixture',code_hash:null};
const invoice={invoiceNumber:'TEST-RECEIPT',invoiceDate:'2026-12-02T00:00:00Z',customer:{userId:row.user_id,email:row.email},payment:{type:'report',gateway:'Fastrr (Airpay)',status:'paid',paidAt:'2026-12-02T00:00:00Z',txnId:row.order_id},items:[{name:'Soulmate Sketch',quantity:1,amount:582}],total:582,subtotal:582,currency:'INR',taxLines:[]};

test('report and feature aliases represent one purchase at full captured price',()=>{
 for(const type of ['report','upsell']){
  const names=paymentItemNames({type,bundle_id:'report-soulmate-sketch',feature:'soulmateSketch'},pricing);
  assert.deepEqual(names,['Soulmate Sketch']);assert.deepEqual(splitPaymentAmount(582,names.length),[582]);
 }
 for(const p of [...pricing.reports,...pricing.upsells]) assert.equal(paymentItemNames({type:'report',bundle_id:p.id,feature:p.feature},pricing).length,1,p.id);
});
test('distinct products, repeated explicit entries and bundles survive; rounded totals reconcile',()=>{
 assert.equal(paymentItemNames({type:'upsell',bundle_id:'report-soulmate-sketch,report-birth-chart',feature:'soulmateSketch,birthChart'},pricing).length,2);
 assert.equal(paymentItemNames({type:'report',bundle_id:'report-soulmate-sketch,report-soulmate-sketch',feature:'soulmateSketch'},pricing).length,2);
 assert.equal(paymentItemNames({type:'bundle_payment',bundle_id:'palm-reading',feature:'palmReading,birthChart'},pricing).length,1);
 const sameName={...pricing,reports:[...pricing.reports,{id:'distinct-sku',feature:'distinct-feature',name:'Soulmate Sketch'}]};
 assert.equal(paymentItemNames({type:'report',bundle_id:'report-soulmate-sketch,distinct-sku',feature:'soulmateSketch,distinct-feature'},sameName).length,2);
 assert.deepEqual(splitPaymentAmount(1,3),[.33,.34,.33]);
});
function policyDb({password=null,used=false,bundle=true,error=false}={}){
 return {from(table){const data=table==='users'?{id:row.user_id,email:row.email,password_hash:password}:table==='purchase_access_emails'?(used?[{id:'used'}]:[]):(bundle?[{id:'bundle'}]:[]);
 const q={select(){return q},eq(){return q},in(){return q},not(){return q},lte(){return q},limit(){return q},maybeSingle(){return q},then(ok,no){return Promise.resolve({data,error:error?{message:'unavailable'}:null}).then(ok,no)}};return q}};
}
test('codes only for unregistered bundle buyers and their onboarding add-ons, IN and US',async t=>{
 for(const source of ['IN','US']){
  for(const type of ['bundle','bundle_payment','upsell']){
   t.mock.method(admin,'getSupabaseAdmin',()=>policyDb());
   assert.equal(await shouldIncludeAccessCode({...row,source},{...invoice,payment:{...invoice.payment,type}}),true);
   for(const state of [{password:'hash'},{used:true}]){
    t.mock.method(admin,'getSupabaseAdmin',()=>policyDb(state));
    assert.equal(await shouldIncludeAccessCode({...row,source},{...invoice,payment:{...invoice.payment,type}}),false);
   }
  }
 }
 t.mock.method(admin,'getSupabaseAdmin',()=>policyDb({bundle:false}));
 assert.equal(await shouldIncludeAccessCode(row,{...invoice,payment:{...invoice.payment,type:'upsell'}}),false);
 t.mock.method(admin,'getSupabaseAdmin',()=>policyDb({error:true}));
 await assert.rejects(()=>shouldIncludeAccessCode(row,{...invoice,payment:{...invoice.payment,type:'bundle'}}),/registration state/);
 for(const type of ['report','coins','chat_pass']){
  assert.equal(await shouldIncludeAccessCode({...row,include_access_code:true},{...invoice,payment:{...invoice.payment,type}}),false);
 }
});
test('invoice-only rendering contains one full-price item, no code instructions, and digital disclaimer',()=>{
 const html=renderPurchaseAccessEmail(row,null,invoice);
 assert.equal((html.match(/Soulmate Sketch/g)||[]).length,1);assert.ok(html.includes('582.00'));
 for(const text of ['one-time sign-in','password field','choose a new password','no expiry'])assert.ok(!html.includes(text),text);
 assert.ok(html.includes('No physical product will be shipped or delivered.'));
 const onboarding=renderPurchaseAccessEmail(row,'TESTCODE',invoice);
 assert.ok(onboarding.includes('TESTCODE'));assert.ok(onboarding.includes('password field'));
});
test('prepared onboarding and invoice-only decisions stay stable on retries',async t=>{
 t.mock.method(admin,'getSupabaseAdmin',()=>{throw Error('Retry must reuse its prepared decision')});
 for(const include_access_code of [true,false]){
  assert.equal(await shouldIncludeAccessCode({...row,include_access_code},{...invoice,payment:{...invoice.payment,type:'bundle'}}),include_access_code);
 }
});
test('saved payment builds a single ₹582 line in the actual downloadable invoice and email',async t=>{
 const paid={id:row.order_id,user_id:row.user_id,customer_email:row.email,type:'report',bundle_id:'report-soulmate-sketch',feature:'soulmateSketch',amount:58200,currency:'INR',payment_status:'paid',gateway:'shiprocket',paid_at:'2026-11-28T05:36:10Z'};
 t.mock.method(admin,'getSupabaseAdmin',()=>({from(table){let data=table==='payments'?[paid]:table==='settings'?{value:pricing}:{id:row.user_id,email:row.email};const q={select(){return q},or(){return q},order(){return q},limit(){return q},eq(){return q},maybeSingle(){return q},then(ok,no){return Promise.resolve({data,error:null}).then(ok,no)}};return q}}));
 const {buildCombinedOrderInvoice,generateOrderInvoicePdf}=require('../src/lib/order-invoice');
 const actual=await buildCombinedOrderInvoice([row.order_id,row.order_id]);
 assert.equal(actual.items.length,1);assert.equal(actual.items[0].name,'Soulmate Sketch');assert.equal(actual.items[0].amount,582);
 assert.equal(actual.subtotal,582);assert.equal(actual.total,582);
 assert.ok(generateOrderInvoicePdf(actual).length>1000);
 assert.equal((renderPurchaseAccessEmail(row,null,actual).match(/Soulmate Sketch/g)||[]).length,1);
});
test('invoice-only worker creates no code, saves no hash and sends only the current purchase',async t=>{
 const oldEnv=process.env.VERCEL_ENV,oldKey=process.env.BREVO_API_KEY;
 process.env.VERCEL_ENV='production';process.env.BREVO_API_KEY='offline-fixture';
 t.after(()=>{if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv;if(oldKey===undefined)delete process.env.BREVO_API_KEY;else process.env.BREVO_API_KEY=oldKey});
 const security=require('../src/lib/purchase-access/security');
 t.mock.method(security,'purchaseCode',()=>{throw Error('Invoice-only purchase must never generate a code')});
 let updates=[],sent=[];
 t.mock.method(admin,'getSupabaseAdmin',()=>({rpc:async name=>({data:name==='claim_purchase_access_emails_for_delivery'?[{...row,invoice_snapshot:invoice}]:0,error:null}),from(table){assert.equal(table,'purchase_access_emails');const q={update(v){updates.push(v);return q},eq(){return q},select(){return q},maybeSingle:async()=>({data:{id:row.id},error:null}),then(ok,no){return Promise.resolve({error:null}).then(ok,no)}};return q}}));
 t.mock.method(global,'fetch',async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');sent.push(JSON.parse(options.body));return new Response('{"messageId":"offline"}',{status:201})});
 // Exercise all invoice-only product types, including a legacy prepared code hash.
 for(const type of ['report','coins','chat_pass']){
  invoice.payment.type=type;
  const result=await sendPurchaseAccessEmails();assert.equal(result.sent,1);
 }
 invoice.payment.type='report';
 assert.equal(sent.length,3);
 for(const update of updates.filter(x=>'code_hash' in x)){assert.equal(update.code_hash,null);assert.equal(update.include_access_code,false);assert.equal(update.invoice_snapshot.total,582)}
 for (const mail of sent) {
   assert.equal(mail.headers.idempotencyKey,row.id);
   assert.equal(mail.attachment.length,1);
   assert.ok(!mail.htmlContent.includes('one-time sign-in'));
   const attachment=Buffer.from(mail.attachment[0].content,'base64').toString('latin1');
   for (const label of ['%PDF-', 'ISSUED BY', 'BILLED TO', '/Subtype /Image', 'GSTIN: 22DCMPP5674L1ZY', 'Total: INR 582.00']) {
     assert.ok(attachment.includes(label),label);
   }
   assert.doesNotMatch(attachment,/Visionary Era|Payment Gateway|Fastrr|Airpay|IGST|\+91 /);
 }
});

test('combined receipt lists bundle base, GST, unequal saved add-ons and a single reconciled total',async t=>{
 const base={user_id:row.user_id,customer_email:row.email,currency:'INR',payment_status:'paid',gateway:'shiprocket',fulfilled_at:'2026-12-02T10:00:00Z',paid_at:'2026-12-02T10:00:00Z'};
 const payments=[{...base,id:'bundle',type:'bundle',bundle_id:'palm-birth',amount:99002,total_amount:99002,base_amount:83900,gst_amount:15102,gst_rate:18,tax_mode:'exclusive_gst'},
 {...base,id:'addon',type:'upsell',bundle_id:'soulmate-sketch,aura',feature:'soulmateSketch,aura',amount:108970,total_amount:108970,receipt_items:[{name:'Soulmate Sketch',amount_minor:58882},{name:'Aura Reading',amount_minor:50088}]}];
 t.mock.method(admin,'getSupabaseAdmin',()=>({from(table){let data=table==='settings'?{value:pricing}:table==='users'?{id:row.user_id,email:row.email}:null;const q={select(){return q},or(filter){data=payments.filter(p=>filter.includes(`id.eq.${p.id}`));return q},order(){return q},limit(){return q},eq(){return q},maybeSingle(){return q},then(ok,no){return Promise.resolve({data,error:null}).then(ok,no)}};return q}}));
 const {buildCombinedOrderInvoice,generateOrderInvoicePdf}=require('../src/lib/order-invoice');
 const combined=await buildCombinedOrderInvoice(['bundle','addon','addon']);
 assert.deepEqual(combined.displayLines.map(i=>i.amount),[839,151.02,588.82,500.88]);
 assert.equal(combined.displayLines[1].name,'IGST (18%)');assert.equal(combined.total,2079.72);assert.equal(combined.subtotal,1928.70);
 const html=renderPurchaseAccessEmail({...row,order_id:'bundle',amount_minor:207972},'DEMO1234',combined);
 assert.equal((html.match(/IGST \(18%\)/g)||[]).length,1);assert.equal((html.match(/Soulmate Sketch/g)||[]).length,1);
 assert.ok(html.indexOf('IGST (18%)')<html.indexOf('Soulmate Sketch'));assert.ok(html.includes('2,079.72'));
 const pdf=generateOrderInvoicePdf(combined).toString('latin1');assert.ok(pdf.includes('IGST'));assert.ok(pdf.includes('839.00'));assert.ok(pdf.includes('2079.72'));
 assert.ok(pdf.includes('Subtotal: INR 1928.70'));
 assert.equal(pdf.match(/IGST/g)?.length,1);
 assert.equal(pdf.match(/INR 151.02/g)?.length,1);
 assert.doesNotMatch(pdf,/Payment Gateway|Fastrr|Airpay/);
 await assert.rejects(()=>buildCombinedOrderInvoice(['bundle','missing']),/not verified paid/);
 payments[1].receipt_items[1].amount_minor=1;await assert.rejects(()=>buildCombinedOrderInvoice(['bundle','addon']),/item prices/);
});

test('US combined invoice uses captured USD across parent and add-ons with no invented GST',async t=>{
 const paid=[{id:'us-bundle',user_id:row.user_id,customer_email:row.email,type:'bundle',currency:'USD',payment_status:'paid',fulfilled_at:'2026-12-02T10:00:00Z',amount_cents:4366,paid_amount_cents:100,line_items:[{name:'Bundle',cents:4366}]},
 {id:'us-addon',user_id:row.user_id,customer_email:row.email,type:'upsell',parent_order_id:'us-bundle',currency:'USD',payment_status:'paid',fulfilled_at:'2026-12-02T10:01:00Z',amount_cents:2000,paid_amount_cents:1500,line_items:[{name:'Sketch',cents:1200},{name:'Aura',cents:800}]}];
 t.mock.method(admin,'getSupabaseAdmin',()=>({from(){let selected;const q={select(){return q},eq(k,v){if(k==='id')selected=paid.find(p=>p.id===v);return q},maybeSingle:async()=>({data:selected,error:null})};return q}}));
 const {purchaseInvoice}=require('../src/lib/purchase-access/invoice');
 const input={...row,source:'US',order_id:'us-bundle',order_ids:['us-bundle','us-addon'],amount_minor:1600,currency:'USD'};
 const combined=await purchaseInvoice(input);assert.equal(combined.total,16);assert.deepEqual(combined.items.map(i=>i.amount),[1,9,6]);assert.deepEqual(combined.taxLines,[]);
 paid[1].parent_order_id='different';await assert.rejects(()=>purchaseInvoice(input),/group mismatch/);
});
