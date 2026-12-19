const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const React=require('react'), {create,act}=require('react-test-renderer');
const {renderToStaticMarkup}=require('react-dom/server');
const {readProfitTopUps}=require('../src/lib/profit-topups');
const {ConsolidatedGstDetails}=require('../src/components/admin/ShiprocketGstDetails');
const GstButton=require('../src/components/admin/GstBreakdownButton').default;
const event={id:'one',kind:'limit_change',accountId:'1824756195370935',accountName:'Shiprocket',at:'2026-12-11T06:00:00Z',before:100000,after:140939,amount:40939,currency:'INR'};
const usd={...event,id:'two',accountId:'1123080110423751',at:'2026-12-11T11:00:00Z',currency:'USD',amount:100,before:40,after:140};
async function day(events,mode='calendar_ist',complete=true){
 const db={from(table){
  assert.ok(['admin_balance_runs','admin_balance_history'].includes(table));
  const q={select(){return q},not(){return q},is(){return q},order(){return q},limit(){return q},in(){return q},gte(){return q},lt(){return q},
    async maybeSingle(){return {data:{started_at:complete?'2026-12-15T00:00Z':'2026-12-01T00:00Z'}}},
    async range(){return {data:events.map(payload=>({payload}))}}};
  return q;
 }};
 return (await readProfitTopUps(db,['2026-12-11'],'astrorekha','meta',mode,'INR',92.55)).get('2026-12-11');
}
async function popup(top){
 const breakdown={revenueGst:12448.62,adGstCredit:0,indianAdSpendInr:45049,indianAdAccounts:[{accountId:event.accountId,accountName:event.accountName,spendInr:45049}],topUpGstCredit:top.topUpGstCredit===null?null:top.topUpGstCredit/100};
 const props={date:'2026-12-11',revenue:69159,rate:18,topUps:top.topUps,breakdown};
 const dom=require('react-dom'),portal=dom.createPortal;
 global.IS_REACT_ACT_ENVIRONMENT=true;
 global.document={body:{}};
 dom.createPortal=node=>node;
 let view;
 try{
  await act(async()=>{view=create(React.createElement(GstButton,props),{createNodeMock:()=>({showModal(){},close(){},focus(){}})});});
  await act(async()=>view.root.findByType('button').props.onClick());
  const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('');
  return text(view.root.findByType('dialog'));
 }finally{
  if(view)await act(async()=>view.unmount());
  dom.createPortal=portal;
  delete global.document;
 }
}
function consolidated(top,key='astrorekha:meta',country='india'){
 const part={key,salesTax:12448.62,adTax:0,topUpGstCredit:top.topUpGstCredit==null?null:top.topUpGstCredit/100,values:{gst:top.topUpGstCredit==null?null:12448.62-top.topUpGstCredit/100}};
 return renderToStaticMarkup(React.createElement(ConsolidatedGstDetails,{country,part,row:top})).replace(/<[^>]*>/g,'');
}
test('both reporting windows show one fee and one credit for duplicate imports, without mutating money',async()=>{
 for(const mode of ['calendar_ist','business_1130_ist']){
  const top=await day([event,{...event,id:'duplicate'}],mode);
  const original=structuredClone(top);
  assert.equal(top.topUpCharge,143287);
  assert.equal(top.topUpGstCredit,762694);
  for(const s of [await popup(top),consolidated(top)]){
   assert.match(s,/Direct INR spend.*Ad funds credited₹40,939.00Agency fee \(3.5%\)\+₹1,432.87₹42,371.87 × 18% GST= ₹7,626.94Estimated Shiprocket recharge GST−₹7,626.94GST deducted from revenue₹4,821.68/);
   assert.equal(s.split('−₹7,626.94').length,2);
   assert.doesNotMatch(s,/Recharge 1/);
  }
  assert.deepEqual(top,original);
 }
});
test('multi-recharge details use each saved exchange rate and reconcile to a single credit',async()=>{
 const top=await day([usd,event]);
 for(const s of [await popup(top),consolidated(top)]){
  assert.match(s,/Recharge 1Ad funds credited₹40,939.00.*Recharge 2Ad funds credited\$100.00Agency fee \(3.5%\)\+\$3.50\$103.50 × 18% GST= \$18.63/);
  assert.match(s,/\$18.63 × 92.55 = ₹1,724.21Estimated Shiprocket recharge GST−₹9,351.15/);
 }
 delete top.topUps[1].exchangeRate;
 assert.doesNotMatch(consolidated(top),/Ad funds credited/);
});
test('incomplete, missing, zero and unrelated evidence cannot produce a recharge calculation',async()=>{
 const missing=await day([event],'calendar_ist',false);
 const top=await day([event]);
 for(const t of [missing,await day([]),{...top,topUps:[]},{...top,topUpGstCredit:427},{...top,topUps:[{...top.topUps[0],gstMinor:null}]}]){
  assert.doesNotMatch((await popup(t))+consolidated(t),/Ad funds credited/);
 }
 assert.match(await popup(missing),/Estimated Shiprocket recharge GSTUnavailable/);
 for(const key of ['astrorekha:google','soulmate:meta','soulmate:google'])assert.doesNotMatch(consolidated(top,key),/Shiprocket|Ad funds credited/);
 assert.doesNotMatch(consolidated(top,'us-main:meta','us'),/Shiprocket|Ad funds credited/);
});
