const assert=require('node:assert/strict'),{test}=require('node:test'),path=require('node:path'),Module=require('node:module');require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...args)};
for(const funnel of ['us-main','us-soulmate'])test(funnel+': backfilled sales without a configured account never imply zero ad cost or profit',async()=>{
 const account={accountId:'123456',campaignIds:['222222'],startDate:'2026-11-26',startTime:'11:30',active:true};
 const stored=['2026-11-25','2026-11-26'].map(date=>({date,config_revision:3,synced_at:'2026-12-01T06:00Z',data:{date,orders:1,received:4366,revenue:4366,adsUsd:0,adsInr:0,adGst:0,profit:3700,roas:0,adScope:'selected_campaigns_v1'}}));
 const db={from(table){const q={select(){return q},eq(){return q},gte(){return q},lte(){return q},order(){return q},single:async()=>({data:{accounts:[account],exchange_rate:1,revision:3}}),then(a,b){return Promise.resolve({data:stored}).then(a,b)}};return q}};
 const r=await require('../src/lib/'+funnel+'-profit-ledger').readSoulmateProfitLedger(db,'2026-11-25','2026-11-26');
 assert.deepEqual(r.missing,[]);assert.equal(r.rows[0].stale,false);assert.equal(r.rows[0].received,4366);assert.equal(r.rows[0].adsUsd,null);assert.equal(r.rows[0].profit,null);assert.match(r.rows[0].spendUnavailableReason,/No configured/);
 assert.equal(r.rows[1].adsUsd,0);assert.equal(r.rows[1].profit,4366);assert.equal(r.rows[1].spendUnavailableReason,undefined);
});
