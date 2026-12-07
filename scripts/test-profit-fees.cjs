const {test}=require('node:test');
const assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {agencyTopUpCharge,summarizeProfitFees,profitAfterFees}=require('../src/lib/profit-fees');
const entry=(id,kind,at,amountMinor)=>({id,kind,occurredAt:at,amountMinor,currency:'INR',label:id});
const window=(start,end)=>({startMillis:Date.parse(start),endMillis:Date.parse(end),currency:'INR'});
test('agency charge is 3.5% before GST, rounded once per top-up',()=>{
 assert.equal(agencyTopUpCharge(4093900),143287);
 assert.equal(agencyTopUpCharge(1000000),35000);
 assert.throws(()=>agencyTopUpCharge(-1));assert.throws(()=>agencyTopUpCharge(1.5));
});
test('repeated provider imports count once; conflicting evidence is rejected',()=>{
 const a=entry('meta:1:event:1','top_up','2026-12-06T13:52:55Z',143287);
 const w=window('2026-12-05T18:30:00Z','2026-12-06T18:30:00Z');
 assert.equal(summarizeProfitFees([a,a],w).topUpChargeMinor,143287);
 assert.throws(()=>summarizeProfitFees([a,{...a,amountMinor:1}],w),/Conflicting/);
});
test('same event belongs to exactly one day in either reporting timing',()=>{
 const a=entry('1','top_up','2026-12-06T06:00:00Z',35000);
 assert.equal(summarizeProfitFees([a],window('2026-12-05T06:00:00Z','2026-12-06T06:00:00Z')).entries.length,0);
 assert.equal(summarizeProfitFees([a],window('2026-12-06T06:00:00Z','2026-12-07T06:00:00Z')).entries.length,1);
 assert.equal(summarizeProfitFees([a],window('2026-12-05T18:30:00Z','2026-12-06T18:30:00Z')).entries.length,1);
});
test('Fastrr and gateway are separate components; explicit fee credits reduce deductions',()=>{
 const at='2026-12-06T06:00:00Z';
 const result=summarizeProfitFees([entry('fastrr:1','platform',at,4453),entry('airpay:1','platform',at,2000),entry('airpay:credit:1','platform',at,-1000)],window('2026-12-06T06:00:00Z','2026-12-07T06:00:00Z'));
 assert.equal(result.platformFeeMinor,5453);assert.equal(profitAfterFees(100000,35000,result.platformFeeMinor),59547);
});
test('missing fees and mismatched currencies never masquerade as zero or valid profit',()=>{
 assert.equal(profitAfterFees(10000,0,null),null);
 assert.equal(profitAfterFees(null,0,0),null);
 assert.throws(()=>summarizeProfitFees([{...entry('1','platform','2026-12-06T06:00:00Z',100),currency:'USD'}],window('2026-12-06T06:00:00Z','2026-12-07T06:00:00Z')),/currency/);
});
