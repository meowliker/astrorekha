const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
const {destinationFunnel,classifyCreative}=require('../src/lib/us-ad-destinations');
const {planUsAdDiscovery}=require('../src/lib/us-ad-discovery');
const {fetchUsAds}=require('../src/lib/us-ad-catalog');
const classify=(...urls)=>classifyCreative({asset_feed_spec:{link_urls:urls.map(website_url=>({website_url}))}});
const base={accountId:'123456',campaignIds:['111111'],adIds:[],active:true,startDate:'2026-11-26',startTime:'11:30',accessToken:'fixture'};
const settings=()=>({us_main:{accounts:[structuredClone(base)],revision:1},us_soulmate:{accounts:[structuredClone(base)],revision:1}});
const ad=(id='222222',destination='us_soulmate')=>({id,accountId:'123456',campaignId:'111111',adsetId:'888888',name:'neutral name',destination});
test('only exact known Astro US routes classify, with query/trailing slash support',()=>{
 assert.equal(destinationFunnel('https://www.astrorekha.com/us/soulmate/?utm_source=facebook'),'us_soulmate');
 assert.equal(destinationFunnel('https://astrorekha.com/us/discover'),'us_main');
 for(const url of ['https://astrorekha.com.evil.test/us','https://evil.test/us/soulmate','https://astrorekha.com/soulmate','https://astrorekha.com/us/soulmate-fake','https://astrorekha.com/us/payment','https://astrorekha.com:8443/us','javascript:alert(1)','https://user@astrorekha.com/us','https://astrorekha.com/%75s','https://short.test/redirect?url=https://astrorekha.com/us'])assert.equal(destinationFunnel(url),null,url);
});
test('carousel, CTA and dynamic alternatives must ALL agree; display URLs and missing post links are not proof',()=>{
 assert.equal(classify('https://astrorekha.com/us','https://astrorekha.com/us/discover').destination,'us_main');
 assert.equal(classify('https://astrorekha.com/us','https://astrorekha.com/us/soulmate').destination,null);
 assert.equal(classify('https://astrorekha.com/us','https://other.test/us').destination,null);
 assert.equal(classifyCreative({link_url:'https://astrorekha.com/us',effective_object_story_id:'1_2'}).destination,null);
 assert.equal(classifyCreative({object_story_spec:{video_data:{call_to_action:{value:{link:'https://astrorekha.com/us/soulmate'}}}}}).destination,'us_soulmate');
 assert.equal(classifyCreative({object_story_spec:{link_data:{link:'https://astrorekha.com/us',child_attachments:[{link:'https://astrorekha.com/us/soulmate'}]}}}).destination,null);
 assert.equal(classifyCreative({object_url:'https://astrorekha.com/us',product_set_id:'catalog'}).destination,null);
});
test('auto assignment partitions shared campaigns, discovers new campaigns, and is idempotent',()=>{
 const rows=[ad(),ad('333333','us_main'),{...ad('444444'),campaignId:'999999'},ad('555555',null)];
 const s=settings(),p=planUsAdDiscovery(s,rows);
 assert.deepEqual(p.added,{us_main:['333333'],us_soulmate:['222222','444444']});
 assert.deepEqual(p.next.us_soulmate.accounts[0].campaignIds,['111111','999999']);
 assert.deepEqual(s.us_soulmate.accounts[0].adIds,[],'input is not mutated');
 assert.deepEqual(planUsAdDiscovery(p.next,rows).added,{us_main:[],us_soulmate:[]});
 assert.equal(p.next.us_main.accounts[0].adIds.filter(x=>p.next.us_soulmate.accounts[0].adIds.includes(x)).length,0);
});
test('manual assignments, exclusions, frozen accounts and full-campaign claims are respected',()=>{
 let s=settings();s.us_main.accounts[0].adIds=['222222'];assert.equal(planUsAdDiscovery(s,[ad()]).added.us_soulmate.length,0);
 s=settings();s.us_soulmate.accounts[0].excludedAdIds=['222222'];assert.equal(planUsAdDiscovery(s,[ad()]).added.us_soulmate.length,0);
 s=settings();s.us_soulmate.accounts[0].active=false;assert.equal(planUsAdDiscovery(s,[ad()]).added.us_soulmate.length,0);
 s=settings();s.us_soulmate.accounts[0].startDate='2099-01-01';assert.equal(planUsAdDiscovery(s,[ad()]).added.us_soulmate.length,0);
 s=settings();delete s.us_main.accounts[0].adIds;assert.equal(planUsAdDiscovery(s,[ad()]).added.us_soulmate.length,0);
});
for(const f of ['us-main','us-soulmate'])test(f+' manual removal stays excluded and selecting again clears exclusion',()=>{
 const {validateSoulmateAccounts}=require('../src/lib/'+f+'-profit-settings');
 let existing={...base,adIds:['222222']};
 let saved=validateSoulmateAccounts([{...base,adIds:[]}],[existing])[0];assert.deepEqual(saved.excludedAdIds,['222222']);
 saved=validateSoulmateAccounts([{...saved,adIds:['222222']}],[saved])[0];assert.equal(saved.excludedAdIds,undefined);
});
test('Meta reads paginate without secrets in URLs; missing pagination or ownership fails closed',async()=>{
 const row={id:'222222',account_id:'123456',campaign_id:'111111',adset_id:'888888',created_time:'2026-12-04T13:00:00-0600',effective_status:'CAMPAIGN_PAUSED',creative:{object_url:'https://astrorekha.com/us/soulmate'}};
 let calls=0;
 global.fetch=async(url,opts)=>{assert.equal(opts.method,undefined);assert.equal(opts.headers.Authorization,'Bearer fixture');assert.equal(new URL(url).searchParams.has('access_token'),false);calls++;return Response.json(calls===1?{data:[row],paging:{next:'ignored',cursors:{after:'next'}}}:{data:[{...row,id:'333333'}]});};
 const ads=await fetchUsAds('123456','fixture');assert.equal(ads.length,2);assert.equal(ads[0].status,'CAMPAIGN_PAUSED');assert.equal(ads[0].destination,'us_soulmate');
 global.fetch=async()=>Response.json({data:[row],paging:{next:'missing-cursor'}});await assert.rejects(fetchUsAds('123456','fixture'),/incomplete/);
 global.fetch=async()=>Response.json({data:[{...row,account_id:'654321'}]});await assert.rejects(fetchUsAds('123456','fixture'),/ownership/);
 global.fetch=async()=>Response.json({error:{message:'secret upstream error'}},{status:400});await assert.rejects(fetchUsAds('123456','fixture'),/Saved selections/);
});
