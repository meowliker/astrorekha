const {test} = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const resolve = Module._resolveFilename;
Module._resolveFilename = function(id, ...args) { return resolve.call(this, id.startsWith('@/') ? path.join(__dirname, '../src', id.slice(2)) : id, ...args); };
require('ts-node').register({transpileOnly:true, compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const {metaReportingPages, metaReportingFetch, MetaReportingRateLimitError} = require('../src/lib/meta-reporting-fetch');
const {authorizeNormalMetaEdit} = require('../src/lib/normal-meta-campaigns');
const {changeMetaBudget} = require('../src/lib/tracking-meta-budget');
const {applyVerifiedTrackingBudget} = require('../src/lib/tracking-budget-display');

function database({active=true, assignments=[], settingsError=false, assignmentError=false}={}) {
  return {from(table) {
    const result = table==='settings' ? {data:{value:{accounts:[{accountId:'123456789',accessToken:'edit-test-token',active},{accountId:'222222222',accessToken:'unrelated',active:true}]}},error:settingsError} : {data:{accounts:assignments},error:assignmentError};
    const q={select(){return q},eq(){return q},single(){return Promise.resolve(result)},maybeSingle(){return Promise.resolve(result)}};
    return q;
  }};
}

test('pagination retains original Bearer credential when next URL omits or replaces token', async t => {
  let calls=0;
  t.mock.method(global,'fetch',async (input,init) => {
    const url=new URL(input);
    assert.equal(url.hostname,'graph.facebook.com');
    assert.equal(url.searchParams.has('access_token'),false);
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer page-test');
    calls++;
    return Response.json(calls===1 ? {data:[{id:'1'}],paging:{next:'https://graph.facebook.com/v21.0/123/activities?after=one'}} : calls===2 ? {data:[{id:'2'}],paging:{next:'https://graph.facebook.com/v21.0/123/activities?after=two&access_token=wrong'}} : {data:[{id:'3'}]});
  });
  assert.deepEqual(await metaReportingPages('https://graph.facebook.com/v21.0/123/activities?access_token=page-test'),{rows:[{id:'1'},{id:'2'},{id:'3'}],truncated:false});
  assert.equal(calls,3);
});

test('pagination rejects foreign hosts and fails on incomplete pages instead of silently losing rows', async t => {
  let calls=0;
  t.mock.method(global,'fetch',async ()=>{calls++;return Response.json({data:[],paging:{next:'https://untrusted.example/data'}})});
  await assert.rejects(metaReportingPages('https://graph.facebook.com/v21.0/123/activities?access_token=foreign-test'),/Graph API GET/);
  assert.equal(calls,1);
  t.mock.method(global,'fetch',async ()=>Response.json({unexpected:true}));
  await assert.rejects(metaReportingPages('https://graph.facebook.com/v21.0/123/activities?access_token=incomplete-test'),/incomplete reporting/);
});

test('four sequential budget edits succeed during reporting cooldown, with fresh ownership and amount checks', async t => {
  let writes=0, amount=100000, authReads=0, reportingCalls=0;
  t.mock.method(global,'fetch',async(input,init={})=>{
    const url=new URL(input);
    assert.equal(url.hostname,'graph.facebook.com');
    if(url.pathname.endsWith('/insights')) {reportingCalls++;return Response.json({error:{code:4,message:'Too many calls'}},{status:429});}
    assert.ok(!url.pathname.includes('222222222'),'Must not query unrelated account');
    assert.ok(!url.pathname.endsWith('/campaigns'),'Must not list reporting campaigns to authorize an edit');
    if(init.method==='POST') {writes++;amount=Number(new URLSearchParams(String(init.body)).get('daily_budget'));return Response.json({success:true});}
    if(url.pathname.endsWith('/act_123456789')) return Response.json({currency:'INR'});
    if(url.searchParams.get('fields')==='id,account_id,objective') authReads++;
    return Response.json({id:'987654321',account_id:'123456789',name:'Mock campaign',objective:'OUTCOME_SALES',daily_budget:String(amount)});
  });
  await assert.rejects(metaReportingFetch('https://graph.facebook.com/v21.0/act_123456789/insights?access_token=edit-test-token'),MetaReportingRateLimitError);
  for(let i=0;i<4;i++) {
    const credential=await authorizeNormalMetaEdit(database(),'123456789','campaign','987654321');
    const result=await changeMetaBudget(credential,'campaign','987654321',{type:'daily',amountMinor:amount},amount+10000);
    assert.equal(result.amountMinor,110000+i*10000);
  }
  assert.equal(writes,4);assert.equal(authReads,4);assert.equal(reportingCalls,1);
  const credential=await authorizeNormalMetaEdit(database(),'123456789','campaign','987654321');
  await assert.rejects(changeMetaBudget(credential,'campaign','987654321',{type:'daily',amountMinor:100000},200000),e=>e.status===409);
  assert.equal(writes,4,'Stale editors must not write');
});

test('edit authorization fails closed for inactive accounts, reserved campaigns/adsets, ownership and settings failures', async t=>{
  let object={id:'987654321',account_id:'123456789',campaign_id:'555555555',objective:'OUTCOME_SALES'};
  t.mock.method(global,'fetch',async(_url,init)=>{assert.notEqual(init?.method,'POST');return Response.json(object)});
  await assert.rejects(authorizeNormalMetaEdit(database({active:false}),'123456789','campaign','987654321'));
  await assert.rejects(authorizeNormalMetaEdit(database({assignments:[{accountId:'123456789',campaignIds:['987654321']}]}),'123456789','campaign','987654321'));
  await assert.rejects(authorizeNormalMetaEdit(database({assignments:[{accountId:'123456789',campaignIds:['555555555']}]}),'123456789','adset','987654321'));
  await assert.rejects(authorizeNormalMetaEdit(database({assignmentError:true}),'123456789','campaign','987654321'));
  await assert.rejects(authorizeNormalMetaEdit(database({settingsError:true}),'123456789','campaign','987654321'));
  delete object.objective;
  await assert.rejects(authorizeNormalMetaEdit(database(),'123456789','campaign','987654321'),'Ad set IDs cannot be passed as campaign IDs');
  object.objective='OUTCOME_SALES';
  object.account_id='222222222';
  await assert.rejects(authorizeNormalMetaEdit(database(),'123456789','campaign','987654321'));
});

test('verified budget display updates only target budget fields, preserving all sales and attribution totals',()=>{
  const row={accountId:'123456789',campaignId:'987654321',dailyBudget:1000,lifetimeBudget:null,orders:5,revenue:500,spendInr:100,utmSources:['facebook'],orderBreakdown:[{id:'receipt'}]};
  const summary={campaigns:[row,{...row,accountId:'222222222'},{...row,network:'google'}],totals:{orders:15,revenue:1500},hourly:[{orders:15}],fetchedAt:'unchanged'};
  const budget={accountId:'123456789',id:'987654321',level:'campaign',type:'daily',amountMinor:200000,fractionDigits:2};
  const updated=applyVerifiedTrackingBudget(summary,budget);
  assert.equal(updated.campaigns[0].dailyBudget,2000);
  assert.deepEqual({...updated.campaigns[0],dailyBudget:1000},row);
  assert.equal(updated.totals,summary.totals);assert.equal(updated.hourly,summary.hourly);
  assert.equal(updated.campaigns[1],summary.campaigns[1]);assert.equal(updated.campaigns[2],summary.campaigns[2]);
  assert.equal(summary.campaigns[0].dailyBudget,1000);
});
