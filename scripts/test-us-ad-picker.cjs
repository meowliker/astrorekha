const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const React=require('react'),{create,act}=require('react-test-renderer'),{UsAdPicker}=require('../src/components/admin/us-ad-picker');
global.IS_REACT_ACT_ENVIRONMENT=true;global.localStorage={getItem:()=> 'fixture'};
for(const funnel of ['us_main','us_soulmate'])test(funnel+' renders parent-paused ads and allows manual unclear selection without duplicates',async()=>{
 const ads=[{id:'111111',accountId:'999999',campaignId:'777777',campaignName:'Shared campaign',adsetId:'555555',adsetName:'Paused set',name:'Assigned ad',status:'ADSET_PAUSED',urls:[],destination:funnel,assignedToOther:false},
 {id:'222222',accountId:'999999',campaignId:'777777',campaignName:'Shared campaign',adsetId:'555555',adsetName:'Paused set',name:'Unclear ad',status:'ACTIVE',urls:[],destination:null,reason:'Destination unavailable',assignedToOther:false},
 {id:'333333',accountId:'999999',campaignId:'777777',campaignName:'Shared campaign',adsetId:'555555',adsetName:'Paused set',name:'Other funnel ad',status:'ACTIVE',urls:[],destination:null,assignedToOther:true}];
 const requests=[];global.fetch=async(url,opts)=>{requests.push({url,body:JSON.parse(opts.body)});return Response.json({ads,checkedAt:'2026-12-05T08:00Z'});};
 const changes=[];function App(){const [account,set]=React.useState({accountId:'999999',campaignIds:['777777'],adIds:['111111']});return React.createElement(UsAdPicker,{account,funnel,onChange:s=>{changes.push(s);set(a=>({...a,...s}));}});}
 let view;await act(async()=>{view=create(React.createElement(App));});
 assert.equal(requests[0].url,`/api/admin/${funnel.replace('_','-')}/ad-accounts/ads`);
 const checkbox=id=>view.root.findAllByType('input').find(x=>x.props['aria-label']?.endsWith(`(${id})`));
 assert.equal(checkbox('111111').props.checked,true);assert.equal(checkbox('333333').props.disabled,true);
 await act(async()=>checkbox('222222').props.onChange({target:{checked:true}}));assert.deepEqual(changes.at(-1).adIds,['111111','222222']);assert.deepEqual(changes.at(-1).campaignIds,['777777']);
 await act(async()=>checkbox('111111').props.onChange({target:{checked:false}}));assert.deepEqual(changes.at(-1).adIds,['222222']);assert.deepEqual(changes.at(-1).excludedAdIds,['111111']);
 await act(async()=>view.root.findByType('select').props.onChange({target:{value:'paused'}}));assert.ok(checkbox('111111'));assert.equal(checkbox('222222'),undefined);
 await act(async()=>view.unmount());
});
