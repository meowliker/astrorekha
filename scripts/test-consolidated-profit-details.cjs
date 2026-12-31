const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {gstExplanation,platformFeeExplanation}=require('../src/lib/consolidated-profit-details');
const {financialValues,combineRow,totalRows}=require('../src/lib/consolidated-profit');
const part=(key,salesTax,adTax)=>({key,label:key,salesTax,adTax,values:financialValues({received:100,refund:0,adsInr:50,adsUsd:1,gst:salesTax+adTax,platformFee:2.36,orders:1},key.startsWith('us-')?'USD':'INR')});
test('each region, funnel and source describes its own existing GST formula and amounts',()=>{
 for(const source of ['meta','google']) {
  if(source==='meta') assert.match(gstExplanation(part('astrorekha:'+source,18,-9),'india'),/18% of revenue after refunds − 18% of direct Meta spend − estimated Shiprocket top-up GST\. ₹18.00 − ₹9.00 − ₹0.00 = ₹9.00/);
  if(source==='meta') assert.match(gstExplanation(part('soulmate:'+source,18,-9),'india'),/18% of revenue after refunds − 18% of direct Meta spend\. ₹18.00 − ₹9.00 = ₹9.00/);
  if(source==='google') for(const funnel of ['astrorekha','soulmate']) assert.match(gstExplanation(part(funnel+':google',18,-9),'india'),/18% of revenue after refunds − 18% of Google ad spend\. ₹18.00 − ₹9.00 = ₹9.00/);
  for(const funnel of ['us-main','us-soulmate']) assert.match(gstExplanation(part(funnel+':'+source,2,0),'us'),/No tax or fee deductions\. Profit = revenue − ad spend/);
 }
 const unavailable=part('astrorekha:meta',18,-9);unavailable.values.gst=null;
 assert.ok(!gstExplanation(unavailable,'india').includes('₹'),'unknown tax does not invent numeric detail');
});
test('period tax explanations sum daily components without changing financial totals',()=>{
 const a=part('astrorekha:meta',18,-9),b=part('astrorekha:meta',36,-13);
 const rows=[combineRow('2026-12-01',[a],[],'INR'),combineRow('2026-12-02',[b],[],'INR')];
 const total=totalRows(rows,'INR').contributions[0];
 assert.equal(total.salesTax,54);assert.equal(total.adTax,-22);assert.equal(total.values.gst,32);
 assert.match(gstExplanation(total,'india'),/₹54.00 − ₹22.00 − ₹0.00 = ₹32.00/);
 assert.equal(total.values.profit,rows.reduce((sum,row)=>sum+row.values.profit,0));
 delete b.salesTax;assert.equal(totalRows(rows,'INR').contributions[0].salesTax,null);
});
test('fee descriptions distinguish calculated rate, actual fee, zero activity and missing evidence',()=>{
 const p=part('soulmate:google',0,0);p.platformFeeNote='Fastrr: 2% fee + 18% GST on the fee = 2.36% total.';
 assert.match(platformFeeExplanation(p),/2\.36% total/);assert.ok(!platformFeeExplanation(p).includes('Airpay'));assert.ok(!platformFeeExplanation(p).includes('evidence'));
 p.values.orders=0;p.values.received=0;p.values.platformFee=0;assert.equal(platformFeeExplanation(p),'No paid orders; no platform fee.');
 p.values.platformFee=null;assert.equal(platformFeeExplanation(p),'Platform fee is not yet available for all payments.');
 p.values.orders=1;p.values.received=100;p.values.platformFee=3;p.platformFeeNote=undefined;
 assert.equal(platformFeeExplanation(p),'Actual recorded provider fees; no extra percentage added.');
 p.platformFeeNote='Fastrr: 2.36% total. 1 Cosmofeed fee estimated at 5% plus GST.';
 assert.match(platformFeeExplanation(p),/Cosmofeed fee estimated/);
});
