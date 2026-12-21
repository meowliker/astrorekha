const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,...args)};
let savedReceipt=null;
let paymentReads=0,failPayment=false;
const payment={id:'pay_original',payu_payment_id:'30669700142',payu_txn_id:'TXN_original',user_id:'buyer',payment_status:'paid',type:'coins',coins:45,amount:19900,currency:'INR',created_at:'2026-09-13T07:51:42Z',fulfilled_at:'2026-09-13T07:51:42Z'};
const load=Module._load;Module._load=function(id,...args){
 if(id==='@/lib/payu-api')throw new Error('Invoice must not load PayU transaction history');
 if(id==='@/lib/supabase-admin'||id==='./supabase-admin')return{getSupabaseAdmin:()=>({from(table){
 if(table==='payments')paymentReads++;
 let data=table==='purchase_access_emails'?[savedReceipt]:table==='payments'?[payment]:table==='admin_workspace_members'?[{admin_id:'fixture',active:true,is_administrator:true,workspaces:[]}]:table==='users'?[{id:'buyer',email:'buyer@example.com',name:'Buyer'}]:table==='settings'?[{value:null}]:table==='admin_sessions'?[{admin_id:'fixture',id:'fixture',expires_at:'2099-01-01'}]:[];
 const q={in(){return q},select(){return q},eq(){return q},gte(){return q},order(){return q},limit(){return q},or(){return q},maybeSingle(){data=data[0]||null;return q},then(ok,no){return Promise.resolve({data,count:0,error:failPayment&&table==='payments'?new Error('unavailable'):null}).then(ok,no)}};return q;}})};
 return load.call(this,id,...args);
};
const {GET}=require('../src/app/api/admin/invoice/route');const {NextRequest}=require('next/server');
const request=(format='json',txn=payment.payu_payment_id||payment.id,owner='buyer')=>new NextRequest(`http://local/api/admin/invoice?txnId=${txn}&userId=${owner}&format=${format}`,{headers:{'x-admin-session':'a'.repeat(64)}});
test('exact payment invoice uses one payment read, saved details and authenticated header',async()=>{
 paymentReads=0;const response=await GET(request());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');
 const {invoice}=await response.json();assert.equal(invoice.total,199);assert.equal(invoice.customer.userId,'buyer');assert.equal(invoice.orderMetadata.primaryPaymentId,'30669700142');assert.equal(invoice.creditEvidence.coins,45);assert.equal(paymentReads,1);
 const pdf=await GET(request('pdf'));assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf');assert.ok((await pdf.arrayBuffer()).byteLength>1000);
 const denied=await GET(new NextRequest('http://local/api/admin/invoice?txnId=30669700142'));assert.equal(denied.status,401);
});
test('payment query errors fail rather than displaying unrelated fallback purchases',async()=>{
 failPayment=true;const response=await GET(request());assert.equal(response.status,500);failPayment=false;
});
test('Cosmofeed invoice identifies its own transaction and leaves unknown payment time empty',async()=>{
 const previous={...payment};
 try{
  Object.assign(payment,{id:'ARSP'+'a'.repeat(32),gateway:'superprofile',payu_payment_id:null,payu_txn_id:null,gateway_transaction_id:'provider-sale',paid_at:null,payment_verified_at:'2026-12-09T06:00:00Z',invoice_issued_at:'2026-12-09T06:00:00Z'});
  const response=await GET(request());assert.equal(response.status,200);
  const {invoice}=await response.json();assert.equal(invoice.payment.gateway,'Cosmofeed (SuperProfile)');assert.equal(invoice.payment.paidAt,'');assert.equal(invoice.payment.txnId,payment.id);assert.equal(invoice.payment.paymentId,'provider-sale');assert.equal(invoice.total,199);
  const pdf=await GET(request('pdf'));assert.equal(pdf.status,200);assert.ok((await pdf.arrayBuffer()).byteLength>1000);
 }finally{for(const key of Object.keys(payment))delete payment[key];Object.assign(payment,previous);}
});

test('order download requires the exact paid transaction and matching customer', async () => {
  assert.equal((await GET(request('pdf','missing'))).status,404);
  assert.equal((await GET(request('pdf',payment.id,'other'))).status,404);
  const oldStatus=payment.payment_status;
  try {
    payment.payment_status='pending';
    assert.equal((await GET(request('pdf'))).status,404);
  } finally { payment.payment_status=oldStatus; }
});

test('order and invoice use IST payment date, saved number and IGST without delivery evidence',async()=>{
  const previous={...payment};
  try {
    Object.assign(payment,{
      id:'src_paid123456',gateway:'shiprocket',payu_payment_id:null,payu_txn_id:null,
      gateway_transaction_id:'gateway-payment',customer_phone:'910000000000',type:'bundle',bundle_id:'palm-birth-sketch',
      paid_at:'2026-12-20T18:35:42Z',fulfilled_at:'2026-12-22T02:00:00Z',
      amount:188682,total_amount:188682,base_amount:159900,gst_amount:28782,gst_rate:18,tax_mode:'exclusive_gst'
    });
    const {invoice}=await (await GET(request())).json();
    assert.equal(invoice.invoiceNumber,'AR-INV-20261221-123456');
    assert.equal(Date.parse(invoice.invoiceDate),Date.parse(payment.paid_at));
    assert.deepEqual(invoice.taxLines,[{label:'IGST',ratePercent:18,amount:287.82}]);
    assert.equal(invoice.subtotal,1599);
    assert.equal(invoice.total,1886.82);
    const saved={...invoice,invoiceNumber:'AR-INV-20261222-legacy',invoiceDate:'2026-12-22T02:05:00Z',
      displayLines:[...invoice.items,{kind:'tax',name:'GST (18%)',quantity:1,amount:287.82}],
      taxLines:[{label:'GST',ratePercent:18,amount:287.82}]};
    savedReceipt={user_id:'buyer',order_ids:[payment.id],amount_minor:188682,invoice_snapshot:saved};
    const res=await GET(request('pdf','gateway-payment'));
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-disposition'),'attachment; filename="AR-INV-20261222-legacy.pdf"');
    const bytes=Buffer.from(await res.arrayBuffer());
    const pdf=bytes.toString('latin1');
    for(const text of ['%PDF-','GSTIN: 22DCMPP5674L1ZY','IGST','Invoice Date: 21 Dec 2026','12:05:42 am IST','INR 1599.00','INR 287.82','INR 1886.82','gateway-payment'])assert.ok(pdf.includes(text),text);
    assert.doesNotMatch(pdf,/Visionary Era|Account Created|Delivery & Access|Last Updated|\(GST |Payment Gateway|Fastrr|Airpay|VedicRekha/);
    assert.equal(invoice.payment.gateway,'Fastrr (Airpay)');
    for (const label of ['BILLED TO','ISSUED BY','/Subtype /Image','team.astrorekha@gmail.com','+91 0000000000','Payment Status: paid','Subtotal: INR 1599.00','Total: INR 1886.82']) {
      assert.ok(pdf.includes(label),label);
    }
    assert.equal(pdf.match(/IGST/g)?.length,1);
    assert.ok(pdf.indexOf('Subtotal:') < pdf.indexOf('IGST') && pdf.indexOf('IGST') < pdf.indexOf('Total:'));
    assert.deepEqual(bytes,Buffer.from(await (await GET(request('pdf'))).arrayBuffer()));
    assert.equal(saved.taxLines[0].label,'GST');
    assert.equal(saved.invoiceDate,'2026-12-22T02:05:00Z');
    saved.displayLines[0].txnId='different-order';
    assert.equal((await GET(request('pdf'))).status,500);
    saved.displayLines[0].txnId=payment.id;
    savedReceipt.amount_minor=101;
    assert.equal((await GET(request('pdf'))).status,500);
    savedReceipt.order_ids.push('other-payment');
    const single=await (await GET(request())).json();
    assert.equal(single.invoice.total,1886.82);
    assert.equal(single.invoice.invoiceNumber,invoice.invoiceNumber);
  } finally {
    savedReceipt=null;
    for(const key of Object.keys(payment))delete payment[key];
    Object.assign(payment,previous);
  }
});
