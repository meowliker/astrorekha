const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,...args){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,...args)};
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;
const {financialValues,combineRow,totalRows}=require('../src/lib/consolidated-profit');
const Page=require('../src/app/(app)/admin/consolidated-profit/page').default;
const text=n=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):(n?.children||[]).map(text).join('');
test('source switches show both regions without refetch; refresh and dates retain selected source',async()=>{
 const originalFetch=global.fetch,originalStorage=global.localStorage,originalWindow=global.window,originalSelf=global.self;
 global.self={setTimeout,clearTimeout};global.window={addEventListener(){},removeEventListener(){}};
 global.localStorage={getItem:()=>null,setItem:()=>{}};
 const calls=[];
 global.fetch=async url=>{
  calls.push(url);const params=new URL(url,'http://localhost').searchParams,country=params.get('country'),currency=country==='india'?'INR':'USD';
  const row=combineRow(params.get('start'),['meta','google'].map((source,i)=>({key:'normal:'+source,label:source,values:financialValues({received:country==='india'?100*(i+1):10*(i+1),refund:0,adsUsd:1,adsInr:10,gst:0,topUpCharge:0,platformFee:0,orders:i+1,bundles:i+1},currency)})),[],currency);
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
  assert.equal(calls.length,3);assert.ok(total().includes('$20.00'));assert.equal(button('Google').props['aria-pressed'],true);
  await act(async()=>view.root.findByProps({'aria-label':'Start date'}).props.onChange({target:{value:'2026-12-02'}}));
  assert.equal(calls.length,4);assert.match(calls.at(-1),/start=2026-12-02/);assert.ok(total().includes('$20.00'));
  await act(async()=>button('India').props.onClick());assert.equal(calls.length,5);assert.ok(total().includes('₹200.00'));
  assert.ok(!text(view.toJSON()).includes('New York time'));
 }finally{if(view)await act(async()=>view.unmount());global.fetch=originalFetch;global.localStorage=originalStorage;global.window=originalWindow;global.self=originalSelf;}
});
