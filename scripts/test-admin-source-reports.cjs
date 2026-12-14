const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {filterSourcePayments,filterSourceEvents,parseAdSource}=require('../src/lib/admin-acquisition');
const {readAdSourceFinance}=require('../src/lib/admin-source-finance');
const paid=(id,source,at,amount=10000)=>({id,payu_txn_id:id,amount,currency:'INR',payment_status:'paid',type:'bundle_payment',created_at:at,fulfilled_at:at,utm_source:source,utm_medium:'cpc'});
function db(tables,fail=false){return {from(name){let rows=[...(tables[name]||[])];const q={select(){return q},or(condition){assert.equal(condition,'gateway.is.null,gateway.neq.superprofile');rows=rows.filter(r=>r.gateway!=='superprofile');return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},in(k,vs){rows=rows.filter(r=>vs.includes(r[k]));return q},is(k,v){rows=rows.filter(r=>(r[k]??null)===v);return q},gte(k,v){rows=rows.filter(r=>r[k]>=v);return q},lte(k,v){rows=rows.filter(r=>r[k]<=v);return q},lt(k,v){rows=rows.filter(r=>r[k]<v);return q},like(k,v){rows=rows.filter(r=>String(r[k]).startsWith(v.replace(/%$/,'')));return q},order(){return q},range(a,b){rows=rows.slice(a,b+1);return q},then(ok,no){return Promise.resolve({data:rows,error:fail?{message:'timeout'}:null}).then(ok,no)}};return q}}}
test('source filtering includes each purchase and its refunds, never a different source or callback tags',()=>{
 const rows=[paid('meta','facebook','2026-11-10T08:00:00Z'),paid('google','google','2026-11-10T08:00:00Z'),paid('direct','','2026-11-10T08:00:00Z'),{id:'pay_refund_1',payu_txn_id:'meta',amount:-500,payment_status:'refund',utm_source:'google',utm_medium:'cpc'}];
 assert.deepEqual(filterSourcePayments(rows,'meta').map(r=>r.id),['meta','direct','pay_refund_1']);assert.deepEqual(filterSourcePayments(rows,'google').map(r=>r.id),['google']);assert.equal(filterSourcePayments(rows,'all'),rows);
 const first={...rows[0],first_touch:{utm_source:'google',utm_medium:'cpc'}};
 assert.equal(filterSourcePayments([first],'google','first').length,1);assert.equal(filterSourcePayments([first],'meta','first').length,0);
});
test('session source follows initial tagged arrival for all steps and retains untagged sessions in the normal workspace',()=>{
 const rows=[{session_id:'a',event_name:'landing',url:'https://astrorekha.com/discover?gclid=123'},{session_id:'a',event_name:'checkout'},{session_id:'b',event_name:'landing',url:'https://astrorekha.com/unknown'}];
 assert.deepEqual(filterSourceEvents(rows,'google').map(r=>r.event_name),['landing','checkout']);assert.equal(filterSourceEvents(rows,'meta').length,1);
 assert.throws(()=>parseAdSource(new URLSearchParams('adSource=both')));
});
test('source profit preserves business-day boundary, includes direct receipts, and refunds from older purchases',async()=>{
 const rows=[paid('a','facebook','2026-11-10T05:59:59Z'),paid('b','facebook','2026-11-10T06:00:00Z',20000),paid('c','google','2026-11-11T05:59:59Z',30000),paid('d','','2026-11-10T12:00:00Z'),{...paid('old','facebook','2026-10-01T07:00:00Z'),payu_txn_id:'gateway-old'},{id:'pay_refund_1',payu_txn_id:'gateway-old',amount:-1000,payment_status:'refund',created_at:'2026-11-10T09:00:00Z'}];
 const meta=(await readAdSourceFinance(db({payments:rows}),'astrorekha','meta','2026-11-10','2026-11-10'))[0];
 assert.equal(meta.received,30000);assert.equal(meta.orders,2);assert.equal(meta.refund,1000);assert.equal(meta.bundleRefund,1000);
 const google=(await readAdSourceFinance(db({payments:rows}),'astrorekha','google','2026-11-10','2026-11-10'))[0];assert.equal(google.received,30000);assert.equal(google.refund,0);
 const indian=(await readAdSourceFinance(db({payments:rows}),'astrorekha','meta','2026-11-10','2026-11-10','calendar_ist'))[0];assert.equal(indian.received,40000);
});
test('source financial reads fail closed and never accept mixed currencies or partial failed queries',async()=>{
 await assert.rejects(readAdSourceFinance(db({},true),'astrorekha','meta','2026-11-10','2026-11-10'));
 await assert.rejects(readAdSourceFinance(db({payments:[{...paid('a','google','2026-11-10T07:00:00Z'),currency:'USD'}]}),'astrorekha','google','2026-11-10','2026-11-10'));
 await assert.rejects(readAdSourceFinance(db({}),'astrorekha','google','2026-11-31','2026-11-31'));
});
test('main source finance excludes standalone purchases and their refunds',async()=>{
 const rows=[paid('us_sm_1','google','2026-11-10T08:00:00Z'),paid('sm_2','google','2026-11-10T08:00:00Z'),paid('main','google','2026-11-10T08:00:00Z'),{id:'pay_refund_standalone',payu_txn_id:'us_sm_1',amount:-1000,payment_status:'refund',created_at:'2026-11-10T09:00:00Z'}];
 const result=(await readAdSourceFinance(db({payments:rows}),'astrorekha','google','2026-11-10','2026-11-10'))[0];assert.equal(result.orders,1);assert.equal(result.received,10000);assert.equal(result.refund,0);
});
test('hourly totals keep unavailable spend unknown instead of showing zero',()=>{
 const {buildTrackingHourlyTable}=require('../src/lib/tracking-hourly-table');
 const summary={spendUnavailable:true,hourly:[{date:'2026-11-10',campaignKey:'google',hour:2,orders:1,revenue:100}],hourlySpendInr:{},hourlyUtmVisits:{google:{'2026-11-10':[0,0,10]}},utmVisitsAvailable:true};
 const result=buildTrackingHourlyTable(summary,[{key:'google',campaignName:'Google campaign',accountId:null,spendInr:null}],'2026-11-10','orders');
 assert.equal(result.totalDetails[2].orders,1);assert.equal(result.totalDetails[2].revenue,100);assert.equal(result.totalDetails[2].spend,null);assert.equal(result.totalDetails[2].roas,null);assert.equal(result.totalDetails[2].cvr,10);
});
test('US main keeps USD cents and refunds isolated from both standalone funnels',async()=>{
 const us={id:'us_ar_one',paid_at:'2026-11-12T08:00:00Z',amount_cents:1999,paid_amount_cents:100,type:'bundle',payment_status:'paid',payment_mode:'live','attribution->>trackingEnvironment':'production',attribution:{marketing:{landing_path:'/us'}}};
 const tables={us_main_orders:[us],us_main_refund_events:[{event_id:'refund-one',order_id:us.id,date:'2026-11-12',amount_paise:50,gst_paise:0}],payments:[paid('india','facebook','2026-11-12T08:00:00Z')],us_soulmate_orders:[{...us,amount:5000}]};
 const result=(await readAdSourceFinance(db(tables),'us-main','meta','2026-11-12','2026-11-12'))[0];assert.equal(result.orders,1);assert.equal(result.received,100);assert.equal(result.refund,50);
 assert.equal((await readAdSourceFinance(db(tables),'us-main','google','2026-11-12','2026-11-12'))[0].orders,0);
});
test('source gateway breakdown reconciles receipts and inherited refunds without standalone or test leakage',async()=>{
 const rows=[{...paid('pnl_one','google','2026-11-10T08:00:00Z',65962),gateway:'pinelabs'}, {...paid('ptm_one','google','2026-11-10T09:00:00Z',99002),gateway:'paytm'}, {...paid('test','google','2026-11-10T09:00:00Z'),payment_mode:'test'}, {...paid('pay_sm_mirror','google','2026-11-10T09:00:00Z'),payu_txn_id:'alternate'}, {id:'pay_refund_1',payu_txn_id:'pnl_one',amount:-1000,payment_status:'refund',created_at:'2026-11-10T10:00:00Z'}];
 const day=(await readAdSourceFinance(db({payments:rows}),'astrorekha','google','2026-11-10','2026-11-10'))[0];
 assert.equal(day.orders,2);assert.equal(day.received,164964);assert.equal(day.refund,1000);
 assert.deepEqual(day.gateways.pinelabs,{received:65962,refunds:1000,salesCount:1,refundCount:1});
 assert.deepEqual(day.gateways.paytm,{received:99002,refunds:0,salesCount:1,refundCount:0});
});

test('verified Paytm refunds retain their saved source without a PayU parent ID', async () => {
 const refund = {id:'pay_refund_ptm_verified',amount:-65962,currency:'INR',type:'bundle',payment_status:'refunded',gateway:'paytm',payment_mode:'live',created_at:'2026-11-03T08:30:54Z',last_touch:{landing_path:'/'}};
 const tables={payments:[refund,{...refund,id:'pay_refund_test',payment_mode:'test'},{...refund,id:'pay_refund_unverified',payment_mode:null}]};
 const meta=(await readAdSourceFinance(db(tables),'astrorekha','meta','2026-11-03','2026-11-03'))[0];
 assert.equal(meta.refund,65962);assert.equal(meta.bundleRefund,65962);assert.equal(meta.refunds,1);
 assert.equal((await readAdSourceFinance(db(tables),'astrorekha','google','2026-11-03','2026-11-03'))[0].refund,0);
});

test('normal and Google finance partition paid receipts and refunds exactly',async()=>{
 const at='2026-11-12T08:00:00Z';
 const rows=[
 {...paid('meta','facebook',at,6556874),gateway:'pinelabs'},
 {...paid('instagram','ig',at,1217954),utm_medium:'social',last_touch:{landing_path:'/',utm_source:'ig',utm_medium:'social',utm_content:'link_in_bio'},gateway:'pinelabs'},
 {...paid('google','ig',at,99002),last_touch:{landing_path:'/discover',utm_source:'ig',utm_medium:'social'},gateway:'pinelabs'},
 {id:'pay_refund_ig',payu_txn_id:'instagram',amount:-10000,payment_status:'refund',created_at:at},
 {...paid('sm_not_main','facebook',at,10000),gateway:'pinelabs'},
 {...paid('test','facebook',at,10000),payment_mode:'test'}];
 const get=async s=>(await readAdSourceFinance(db({payments:rows}),'astrorekha',s,'2026-11-12','2026-11-12'))[0];
 const all=await get('all'),normal=await get('meta'),google=await get('google');
 assert.equal(normal.received,7774828);assert.equal(normal.refund,10000);assert.equal(google.received,99002);
 for(const key of ['received','refund','orders','refunds','bundleReceived','bundleRefund','bundleOrders'])assert.equal(all[key],normal[key]+google[key],key);
 assert.equal(normal.gateways.pinelabs.received,normal.received);assert.equal(normal.gateways.pinelabs.refunds,normal.refund);
});

test('Google account midnight scopes sales and refunds without changing the Meta business day',async()=>{
 const rows=[paid('before','google','2026-11-12T04:59:59Z'),paid('inside','google','2026-11-12T05:00:00Z'),paid('next','google','2026-11-13T05:00:00Z'),paid('india','google','2026-11-12T10:00:00Z'),{...paid('old','google','2026-10-01T07:00:00Z'),payu_txn_id:'old'}, {id:'pay_refund_test',payu_txn_id:'old',amount:-1000,payment_status:'refund',created_at:'2026-11-13T04:59:59Z'}];
 const scope={timezone:'America/New_York',include:r=>r.id!=='india',unknownRefundTime:()=>assert.fail('timestamp exists')};
 const [day]=await readAdSourceFinance(db({payments:rows}),'astrorekha','google','2026-11-12','2026-11-12','account_day',scope);
 assert.equal(day.orders,1);assert.equal(day.received,10000);assert.equal(day.refund,1000);
 const [ist]=await readAdSourceFinance(db({payments:rows}),'astrorekha','google','2026-11-12','2026-11-12','account_day',{...scope,timezone:'Asia/Calcutta'});
 assert.equal(ist.orders,2);assert.equal(ist.refund,0);
});

test('account-local nonmain refunds use the actual timestamp, not the saved 11:30 business date',async()=>{
 const order={id:'us_order',amount_cents:10000,paid_amount_cents:10000,type:'bundle',paid_at:'2026-11-01T12:00:00Z',payment_status:'paid',payment_mode:'live','attribution->>trackingEnvironment':'production',attribution:{trackingEnvironment:'production',marketing:{utm_source:'google',utm_medium:'cpc',gad_campaignid:'100'}}};
 const refund={event_id:'r',order_id:'us_order',date:'2026-11-11',amount_paise:500,gst_paise:0,occurred_at:'2026-11-12T05:30:00Z'};
 let unknown=0;const scope={timezone:'America/New_York',include:()=>true,unknownRefundTime:()=>unknown++};
 const [day]=await readAdSourceFinance(db({us_main_orders:[order],us_main_refund_events:[refund]}),'us-main','google','2026-11-12','2026-11-12','account_day',scope);
 assert.equal(day.refund,500);assert.equal(unknown,0);
 const [legacy]=await readAdSourceFinance(db({us_main_orders:[order],us_main_refund_events:[{...refund,occurred_at:null}]}),'us-main','google','2026-11-12','2026-11-12','account_day',scope);
 assert.equal(legacy.refund,0);assert.equal(unknown,1,'no invented timestamp');
});

test('consolidated scope filters account ownership without overriding midnight or 11:30 IST; refunds use occurrence time',async()=>{
 const at='2026-11-20T19:00:00Z'; // 00:30 IST on 21 November
 const sale={...paid('a','google',at),payment_mode:'live'};
 const scope={timezone:'Asia/Kolkata',reportingMode:'business_1130_ist',include:()=>true,unknownRefundTime:()=>assert.fail('timestamp exists')};
 const [us]=await readAdSourceFinance(db({payments:[sale]}),'astrorekha','google','2026-11-20','2026-11-20','business_1130_ist',scope);
 assert.equal(us.orders,1);
 const [india]=await readAdSourceFinance(db({payments:[sale]}),'astrorekha','google','2026-11-21','2026-11-21','calendar_ist',{...scope,reportingMode:'calendar_ist'});
 assert.equal(india.orders,1);
 const [excluded]=await readAdSourceFinance(db({payments:[sale]}),'astrorekha','google','2026-11-21','2026-11-21','calendar_ist',{...scope,reportingMode:'calendar_ist',include:()=>false});assert.equal(excluded.orders,0);
 const order={id:'sm1',amount:11800,gst_amount:1800,paid_at:'2026-11-20T12:00:00Z',payment_status:'paid',payment_mode:'live','attribution->>trackingEnvironment':'production',funnel:'soulmate_standalone',attribution:{utm_source:'google',utm_medium:'cpc'}};
 const refund={event_id:'r1',order_id:'sm1',date:'2026-11-20',occurred_at:at,amount_paise:11800,gst_paise:1800};
 const [refunded]=await readAdSourceFinance(db({soulmate_orders:[order],soulmate_refund_events:[refund]}),'soulmate','google','2026-11-21','2026-11-21','calendar_ist',{...scope,reportingMode:'calendar_ist'});
 assert.equal(refunded.refund,11800);assert.equal(refunded.salesTax,-1800);
});

test('India order GST reconciles across the calendar Profit Sheet without taxing gross receipts again',async()=>{
 const date='2026-12-13',at='2026-12-13T08:00:00Z';
 const tables={payments:[{...paid('ship','facebook',at,6077708),gst_amount:927108,tax_mode:'exclusive_gst',gst_rate:18}],
   soulmate_orders:[{id:'sm1',amount:1567984,gst_amount:239184,paid_at:at,payment_status:'paid',payment_mode:'live',
   'attribution->>trackingEnvironment':'production',funnel:'soulmate_standalone',attribution:{marketing:{utm_source:'google',utm_medium:'cpc'}}}]};
 const [main]=await readAdSourceFinance(db(tables),'astrorekha','meta',date,date,'calendar_ist');
 const [sketch]=await readAdSourceFinance(db(tables),'soulmate','google',date,date,'calendar_ist');
 assert.equal(main.received+sketch.received,7645692);
 assert.equal(main.salesTax+sketch.salesTax,1166292);
 assert.equal(Math.round(main.received*.18)+Math.round(sketch.received*.18)-main.salesTax-sketch.salesTax,209932);
});
test('order tax preserves zero, deduplicates, and reverses only the refunded share of earlier tax',async()=>{
 const date='2026-12-13',at=date+'T08:00:00Z';
 const sale={...paid('paid','google',at,11800),gst_amount:1800};
 const orders=[sale,sale,{...paid('zero','google',at,11800),gst_amount:0},
  {...paid('old','google','2026-12-01T08:00:00Z',11800),gst_amount:1800},
  {id:'pay_refund_part',payu_txn_id:'old',amount:-5900,payment_status:'refund',created_at:at}];
 const [day]=await readAdSourceFinance(db({payments:orders}),'astrorekha','google',date,date);
 assert.equal(day.orders,2);assert.equal(day.refund,5900);assert.equal(day.salesTax,900);
});
