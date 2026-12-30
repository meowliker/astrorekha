const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {superProfileWork}=require('../src/lib/superprofile-health');
const now=Date.parse('2026-12-30T06:00:00Z');
function database(counts){
 const calls={};
 const db={from(table){
  const filters=calls[table]=[];
  const q={then(ok,bad){return Promise.resolve({count:counts[table]??0,error:counts.error}).then(ok,bad)}};
  for(const method of ['select','eq','is','lt','gte','in']) q[method]=(...args)=>{filters.push([method,...args]);return q};
  return q;
 }};
 return {db,calls};
}
test('only unmatched completed receipts, overdue access and stuck work are actionable',async()=>{
 const {db,calls}=database({});
 assert.equal((await superProfileWork(db,now,'astro')).status,'ok');
 const has=(table,filter)=>assert.ok(calls[table].some(item=>JSON.stringify(item)===JSON.stringify(filter)));
 has('superprofile_receipts',['is','superprofile_grants',null]);
 has('superprofile_receipts',['eq','receipt->>status','Payment Completed']);
 has('superprofile_receipts',['lt','received_at','2026-12-30T05:58:00.000Z']);
 has('payments',['eq','payment_status','paid']);
 has('superprofile_outbox',['in','state',['pending','running']]);
 for(const table of Object.keys(calls))assert.equal((await superProfileWork(database({[table]:1}).db,now,'astro')).status,'warning');
 await assert.rejects(superProfileWork(database({error:true}).db,now,'astro'));
});
