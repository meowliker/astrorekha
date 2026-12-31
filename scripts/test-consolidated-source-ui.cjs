const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,...args){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,...args)};
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;
const {financialValues,combineRow,totalRows}=require('../src/lib/consolidated-profit');
const Page=require('../src/app/(app)/admin/consolidated-profit/page').default;
const text=n=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):(n?.children||[]).map(text).join('');
test('source switches show both regions without refetch; refresh and dates retain selected source',async()=>{
 const originalFetch=global.fetch,originalStorage=global.localStorage,originalWindow=global.window,originalSelf=global.self,originalDocument=global.document;
 global.document={addEventListener(){},removeEventListener(){}};
 global.self={setTimeout,clearTimeout};global.window={addEventListener(){},removeEventListener(){}};
 global.localStorage={getItem:()=>null,setItem:()=>{}};
 const calls=[];
 global.fetch=async url=>{
  calls.push(url);const params=new URL(url,'http://localhost').searchParams,country=params.get('country'),currency=country==='india'?'INR':'USD';
  const row=combineRow(params.get('start'),['meta','google'].map((source,i)=>({key:(country==='india'?'astrorekha':'us-main')+':'+source,label:source,values:financialValues({received:country==='india'?100*(i+1):10*(i+1),refund:0,adsUsd:1,adsInr:10,gst:0,topUpCharge:0,platformFee:0,orders:i+1,bundles:i+1},currency)})),[],currency);
  return {ok:true,json:async()=>({country,currency,rows:[row],total:totalRows([row],currency),fetchedAt:'2026-12-12T08:00:00Z',exchangeRate:90,complete:true,unassignedOrders:0})};
 };
 let view;
 try{
  await act(async()=>{view=create(React.createElement(Page));});
  const button=name=>view.root.findAllByType('button').find(b=>text(b)===name);
  const total=()=>text(view.root.findByType('tfoot'));
  assert.match(total(),/₹300.00/);assert.equal(calls.length,1);
  for(const [source,amount] of [['Meta','₹100.00'],['Google','₹200.00'],['All','₹300.00']]){
   await act(async()=>button(source).props.onClick());assert.ok(total().includes(amount));assert.equal(button(source).props['aria-pressed'],true);assert.equal(calls.length,1);
  }
  await act(async()=>button('US').props.onClick());assert.equal(calls.length,2);
  assert.match(text(view.toJSON()),/New York time · 10:30 AM–10:29 AM next day IST/);
  for(const [source,amount] of [['Meta','$10.00'],['Google','$20.00'],['All','$30.00']]){
   await act(async()=>button(source).props.onClick());assert.ok(total().includes(amount));assert.equal(calls.length,2);
  }
  await act(async()=>button('Google').props.onClick());
  await act(async()=>view.root.findByProps({'aria-label':'Refresh profit sheet'}).props.onClick());
  assert.equal(calls.length,3);assert.match(calls.at(-1),/refresh=1/);assert.ok(total().includes('$20.00'));assert.equal(button('Google').props['aria-pressed'],true);
  assert.equal(view.root.findAllByType('input').filter(n=>n.props.type==='date').length,0,'one collapsed date-range control');
  await act(async()=>view.root.findByProps({'aria-label':'Choose reporting date range'}).props.onClick());
  await act(async()=>view.root.findByProps({'aria-label':'Range start date'}).props.onChange({target:{value:'2026-12-02'}}));
  assert.equal(calls.length,3,'editing the draft does not fetch');
  await act(async()=>button('Apply Range').props.onClick());
  assert.equal(calls.length,4);assert.doesNotMatch(calls.at(-1),/refresh=/);assert.match(calls.at(-1),/start=2026-12-02/);assert.ok(total().includes('$20.00'));
  await act(async()=>button('India').props.onClick());assert.equal(calls.length,5);assert.ok(total().includes('₹200.00'));
  assert.ok(!text(view.toJSON()).includes('New York time'));
 }finally{if(view)await act(async()=>view.unmount());global.fetch=originalFetch;global.localStorage=originalStorage;global.window=originalWindow;global.self=originalSelf;global.document=originalDocument;}
});
test('funnel buttons switch directly, retain region choices and show concise fee and tax explanations',async()=>{
 const saved={fetch:global.fetch,localStorage:global.localStorage,window:global.window,self:global.self};
 global.self={setTimeout,clearTimeout};global.window={addEventListener(){},removeEventListener(){}};global.localStorage={getItem:()=>null,setItem:()=>{}};
 const calls=[];
 global.fetch=async url=>{
  calls.push(url);const country=new URL(url,'http://localhost').searchParams.get('country'),currency=country==='india'?'INR':'USD';
  const ids=country==='india'?['astrorekha','soulmate']:['us-main','us-soulmate'];
  const parts=ids.flatMap((id,f)=>['meta','google'].map((source,s)=>({key:id+':'+source,label:id+' '+source,note:'Includes direct and organic sales assigned to this workspace. Spend uses its selected Meta campaigns.',approximate:true,platformFeeNote:'Fastrr: 2% fee + 18% GST on the fee = 2.36% total.',platformFeeGst:0.3,salesTax:f===0?18:7,adTax:f===0?-13:-2,values:financialValues({received:(f*2+s+1)*100,refund:0,adsInr:10,adsUsd:1,gst:5,topUpCharge:f===0&&s===0?7:0,platformFee:2,orders:1,bundles:1},currency)})));
  const row=combineRow('2026-12-01',parts,[],currency);
  return {ok:true,json:async()=>({country,currency,rows:[row],total:totalRows([row],currency),fetchedAt:'2026-12-12T08:00:00Z',exchangeRate:90,complete:true,unassignedOrders:0})};
 };
 let view;
 try{
  await act(async()=>{view=create(React.createElement(Page));});
  const button=name=>view.root.findAllByType('button').find(b=>text(b)===name||b.props['aria-label']===name);
  assert.equal(view.root.findAllByType('input').filter(n=>n.props.type==='checkbox').length,0);
  const total=()=>text(view.root.findByType('tfoot'));
  assert.ok(total().includes('₹1,000.00'));
  await act(async()=>button('Soulmate').props.onClick());assert.ok(total().includes('₹700.00'));assert.equal(button('Soulmate').props['aria-pressed'],true);
  await act(async()=>button('Meta').props.onClick());assert.ok(total().includes('₹300.00'));assert.equal(calls.length,1);
  await act(async()=>button('GST · Table total').props.onClick());assert.ok(!text(view.toJSON()).includes('Fastrr:'));assert.match(text(view.toJSON()),/Included GST \(18 ÷ 118\)/);assert.match(text(view.toJSON()),/₹45.76/);assert.ok(!text(view.toJSON()).includes('Includes direct and organic'));assert.ok(!text(view.toJSON()).includes('Meta hourly spend'));
  await act(async()=>button('Close details').props.onClick());
  await act(async()=>button('Platform Fees · Table total').props.onClick());assert.match(text(view.toJSON()),/2% fee \+ 18% GST on the fee = 2.36% total/);assert.ok(!text(view.toJSON()).includes('Includes direct and organic'));
  await act(async()=>button('Close details').props.onClick());
  await act(async()=>button('Platform Fees GST · Table total').props.onClick());assert.match(text(view.toJSON()),/Platform fees GST₹0.30.*Total fee deducted from profit₹2.00/);
  await act(async()=>button('All funnels').props.onClick());assert.ok(!text(view.toJSON()).includes('2.36% total'),'changing scope closes old breakdown');assert.ok(total().includes('₹400.00'));assert.equal(calls.length,1);
  await act(async()=>button('Google').props.onClick());assert.ok(total().includes('₹600.00'));
  await act(async()=>button('AstroRekha').props.onClick());assert.ok(total().includes('₹200.00'));
  await act(async()=>button('Soulmate').props.onClick());assert.ok(total().includes('₹400.00'),'one click switches from AstroRekha to Soulmate');
  await act(async()=>button('AstroRekha').props.onClick());assert.ok(total().includes('₹200.00'));
  await act(async()=>button('US').props.onClick());assert.equal(calls.length,2);assert.equal(button('All funnels').props['aria-pressed'],true);assert.ok(total().includes('$600.00'));
  await act(async()=>button('US Soulmate').props.onClick());assert.ok(total().includes('$400.00'));
  await act(async()=>button('India').props.onClick());assert.equal(button('AstroRekha').props['aria-pressed'],true);assert.equal(button('Soulmate').props['aria-pressed'],false);assert.ok(total().includes('₹200.00'));
  const before=calls.length;await act(async()=>button('Refresh profit sheet').props.onClick());assert.equal(calls.length,before+1);assert.ok(total().includes('₹200.00'));
 }finally{if(view)await act(async()=>view.unmount());Object.assign(global,saved);}
});
