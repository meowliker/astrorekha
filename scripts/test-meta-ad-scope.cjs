// Offline regression checks. No production writes or conversion events.
const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const scope=require('../src/lib/meta-ad-scope');
const base={accountId:'123456',accessToken:'fixture',campaignIds:['111111'],startDate:'2026-11-26',startTime:'11:30',active:true};
const first={...base,adIds:['222222']},second={...base,adIds:['333333']};
test('invalid selections fail closed; existing full-campaign selection remains unchanged',()=>{
 for(const adIds of [null,['bad'],Array(501).fill('222222')])assert.throws(()=>scope.selectedAdIds({adIds}));
 assert.deepEqual(scope.selectedAdIds({adIds:['222222','222222']}),['222222']);
 assert.deepEqual(JSON.parse(scope.scopedCampaignFilter(base.campaignIds,{adIds:[]}))[1].value,['0']);
 assert.deepEqual(JSON.parse(scope.scopedCampaignFilter(base.campaignIds,base)),[{field:'campaign.id',operator:'IN',value:['111111']}]);
 assert.equal(JSON.parse(scope.scopedCampaignFilter(base.campaignIds,first))[1].field,'ad.id');
 assert.equal(scope.profitAdScope([base]),'selected_campaigns_v1');assert.equal(scope.profitAdScope([base,first]),'selected_ads_v1');
});
test('consolidation permits disjoint ads but rejects duplicate and full-campaign overlap in either order',()=>{
 const map=new Map();scope.claimCampaignScope(map,first);scope.claimCampaignScope(map,second);
 assert.throws(()=>scope.claimCampaignScope(map,first),/Overlapping/);
 for(const pair of [[first,base],[base,first],[first,{...second,adIds:['222222','333333']}]] ){
  const claims=new Map();scope.claimCampaignScope(claims,pair[0]);assert.throws(()=>scope.claimCampaignScope(claims,pair[1]),/Overlapping/);
 }
});
test('selected ads must belong to the account and campaign; missing or paginated results fail closed',async()=>{
 for(const data of [{data:[]},{data:[{id:'222222',account_id:'999999',campaign_id:'111111'}]},{data:[{id:'222222',account_id:'123456',campaign_id:'999999'}]},{data:[{id:'222222',account_id:'123456',campaign_id:'111111'}],paging:{next:'more'}}]){
  global.fetch=async()=>Response.json(data);await assert.rejects(scope.assertSelectedAds(first));
 }
 global.fetch=async(url,options)=>{const u=new URL(url);assert.equal(u.pathname,'/v21.0/act_123456/ads');assert.equal(options.headers.Authorization,'Bearer fixture');assert.equal(u.searchParams.has('access_token'),false);return Response.json({data:[{id:'222222',account_id:'123456',campaign_id:'111111'}]})};
 await scope.assertSelectedAds(first);
});
for(const funnel of ['us-main','us-soulmate']){
 test(funnel+' settings retain the selection when an older client omits it',()=>{
  const settings=require('../src/lib/'+funnel+'-profit-settings');const [saved]=settings.validateSoulmateAccounts([base],[first]);assert.deepEqual(saved.adIds,first.adIds);
  assert.deepEqual(settings.validateSoulmateAccounts([{...base,adIds:[]}],[first])[0].adIds,[]);
  assert.ok(!JSON.stringify(settings.publicSoulmateSettings({accounts:[saved],revision:1,exchange_rate:1})).includes('fixture'));
 });
 test(funnel+' daily and hourly readers request only selected ads and split totals exactly',async()=>{
  let insights=0;
  global.fetch=async(url,options)=>{assert.ok(!options?.method||options.method==='GET');const u=new URL(url);if(u.pathname.endsWith('/insights')){
   insights++;const f=JSON.parse(u.searchParams.get('filtering'));assert.deepEqual(f[0],{field:'campaign.id',operator:'IN',value:['111111']});const ids=f[1].value;
   return Response.json({data:[{campaign_id:'111111',date_start:'2026-11-26',spend:ids[0]==='222222'?'27.50':'577.24',hourly_stats_aggregated_by_advertiser_time_zone:'00:00:00 - 00:59:59'}]});
  }return Response.json({name:'Shared account',currency:'USD',timezone_name:'America/Costa_Rica'});};
  const {fetchSoulmateMetaSpend}=require('../src/lib/'+funnel+'-meta-spend');
  const a=await fetchSoulmateMetaSpend([first],'2026-11-26','2026-11-26',1,Date.parse('2026-11-27T12:00Z'));
  const b=await fetchSoulmateMetaSpend([second],'2026-11-26','2026-11-26',1,Date.parse('2026-11-27T12:00Z'));
  assert.equal(a[0].adsUsd,2750);assert.equal(b[0].adsUsd,57724);assert.equal(a[0].adsUsd+b[0].adsUsd,60474);assert.equal(insights,4);
 });
}
