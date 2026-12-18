const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,...args){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,...args)};
const React=require('react'),{create,act}=require('react-test-renderer');global.IS_REACT_ACT_ENVIRONMENT=true;
const Component=require('../src/components/admin/BundlePriceExperiment').default;
const text=n=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):(n?.children||[]).map(text).join('');
test('variant bundle rows show buyers and orders separately, follow applied dates/refresh and handle unavailable data',async()=>{
 const original=global.fetch;const calls=[];
 const prices={'palm-reading':729,'palm-birth':999,'palm-birth-sketch':1769};
 const variants=['A','B'].map(variant=>({variant,assigned:10,exposures:10,checkout_visitors:5,checkout_attempts:6,buyers:4,paid_orders:5,revenue_minor:500000}));
 let multiplier=1,available=true,missingCell=false;
 global.fetch=async(url,init)=>{assert.ok(!init.method||init.method==='GET');calls.push(url);return {ok:true,json:async()=>({config:{status:'active',b_percent:30,revision:1,activated_at:null},currentPrices:prices,newPrices:prices,stats:{variants,attribution:[],daily:[],excluded:0,...(available?{bundles:['A','B'].flatMap((variant,v)=>Object.keys(prices).map((bundle_id,i)=>({variant,bundle_id,buyers:(v*3+i)*multiplier,paid_orders:(v*3+i)*multiplier+1,revenue_minor:(v*3+i)*multiplier*86022}))).filter(row=>!missingCell||row.variant!=='B'||row.bundle_id!=='palm-birth')}:{})}})}};
 let view;
 try{
  await act(async()=>{view=create(React.createElement(Component));});
  const table=()=>view.root.findByProps({'aria-labelledby':'bundle-purchases-heading'});
  assert.deepEqual(table().findByType('thead').findAllByType('th').map(text),['Bundle','Variant A','Variant B']);
  const rows=()=>table().findByType('tbody').findAllByType('tr');
  assert.equal(rows().length,3);
  const headings=view.root.findAllByType('h2').map(text);assert.equal(headings.indexOf('Bundles purchased'),headings.indexOf('Variant B - Variant B Prices')+1);assert.equal(headings.indexOf('Side-by-Side Comparison'),headings.indexOf('Bundles purchased')+1);
  assert.equal(table().parent.props.className,'overflow-x-auto');assert.ok(table().findByType('thead').findAllByType('th').every(h=>h.props.scope==='col'));assert.ok(rows().every(r=>r.findByType('th').props.scope==='row'));
  assert.deepEqual(rows().map(row=>text(row.findByType('th'))),['Palm Reading','Palm + Birth Chart','Palm + Birth Chart + Soulmate Sketch + Future Partner Report']);
  for(const [i,row] of rows().entries()){
   assert.equal(row.findAllByType('td').length,2);
   for(const [v,cell] of row.findAllByType('td').entries()){
    assert.equal(text(cell.findAllByType('span')[0]),`${v*3+i} ${v*3+i===1?'buyer':'buyers'}`);
    assert.equal(text(cell.findAllByType('span')[2]),`${new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((v*3+i)*860.22)} revenue`);
    assert.equal(text(cell.findAllByType('span')[1]),`${v*3+i+1} paid ${v*3+i+1===1?'order':'orders'}`);
   }
  }
  assert.equal(view.root.findAllByType('h3').filter(h=>text(h).startsWith('Bundles purchased')).length,0);
  const dates=view.root.findAllByType('input').filter(i=>i.props.type==='date');
  await act(async()=>{dates[0].props.onChange({target:{value:'2026-12-09'}});dates[1].props.onChange({target:{value:'2026-12-10'}});});
  multiplier=2;await act(async()=>view.root.findAllByType('button').find(b=>text(b)==='Apply').props.onClick());
  assert.match(calls.at(-1),/start=2026-12-09&end=2026-12-10/);assert.equal(text(rows()[0].findAllByType('td')[1].findAllByType('span')[0]),'6 buyers');assert.equal(text(rows()[0].findAllByType('td')[1].findAllByType('span')[2]),'₹5,161.32 revenue');
  missingCell=true;await act(async()=>view.root.findByProps({'aria-label':'Refresh analytics'}).props.onClick());assert.equal(text(rows()[1].findAllByType('td')[1]),'—Unavailable— revenue');
  available=false;await act(async()=>view.root.findByProps({'aria-label':'Refresh analytics'}).props.onClick());
  assert.equal(view.root.findAllByProps({'aria-labelledby':'bundle-purchases-heading'}).length,0);assert.match(text(view.toJSON()),/Bundle breakdown unavailable/);
  assert.equal(calls.length,4);
 }finally{if(view)await act(async()=>view.unmount());global.fetch=original;}
});
test('completed experiment shows winner B, retains historical prices and cannot resume',async()=>{
 const original=global.fetch;
 global.fetch=async()=>({ok:true,json:async()=>({config:{status:'completed',winner:'B',b_percent:100},currentPrices:{'palm-reading':559,'palm-birth':839,'palm-birth-sketch':1599},newPrices:{'palm-reading':729,'palm-birth':999,'palm-birth-sketch':1769},stats:{variants:[],attribution:[],daily:[],bundles:[]}})});
 let summary,detail;
 try {await act(async()=>{summary=create(React.createElement(Component,{summary:true}));detail=create(React.createElement(Component));});
  assert.match(text(summary.toJSON()),/Completed · Winner B/);assert.match(text(detail.toJSON()),/Completed · Winner B/);
  assert.ok(!detail.root.findAllByType('button').some(b=>text(b)==='Resume'));
  assert.ok(detail.root.findAllByType('button').some(b=>text(b).includes('Edit Weights')&&b.props.disabled));
  assert.match(text(detail.toJSON()),/₹559\.00/);assert.match(text(detail.toJSON()),/₹729\.00/);
 } finally {global.fetch=original;await act(async()=>{summary?.unmount();detail?.unmount()})}
});
