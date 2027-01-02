const {test}=require('node:test'), assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {fastrrAirpayCommission,summarizePlatformFees}=require('../src/lib/platform-fees');
const p={id:'order1',paymentKey:'shiprocket:capture1',gateway:'shiprocket',amountMinor:188682,currency:'INR',occurredAt:'2026-12-07T06:00:00Z'};
test('Fastrr wallet examples match separate commission and GST rounding',()=>{
 for(const [amount,fee] of [[188682,4453],[65962,1556],[58200,1374],[117882,2782],[19900,470]])assert.equal(fastrrAirpayCommission(amount),fee);
 assert.equal(fastrrAirpayCommission(100),118);assert.equal(fastrrAirpayCommission(10000000),59000);
});
test('duplicates never add another fee and confirmed Fastrr/Airpay has no second charge',()=>{
 const result=summarizePlatformFees([p,{...p,id:'copy'}]);assert.equal(result.knownPlatformFee,4453);assert.equal(result.missingFeePayments,0);assert.equal(result.platformFee,4453);assert.equal(result.gatewayFee,0);assert.equal(result.platformFeeGst,679);
 assert.throws(()=>summarizePlatformFees([p,{...p,amountMinor:1}]),/Conflicting/);
});
test('actual imported checkout fee replaces calculation; explicit gateway zero is valid',()=>{
 const evidence=[{paymentKey:p.paymentKey,component:'checkout',amountMinor:4400,evidenceId:'wallet1'},{paymentKey:p.paymentKey,component:'gateway',amountMinor:0,evidenceId:'settlement1'}];
 const result=summarizePlatformFees([p], [...evidence,...evidence]);assert.equal(result.platformFee,4400);assert.equal(result.gatewayFee,0);
 assert.throws(()=>summarizePlatformFees([p],[...evidence,{...evidence[0],amountMinor:4500}]),/Conflicting/);
});
test('gateway fee is counted once, including its inclusive-tax actual value',()=>{
 const result=summarizePlatformFees([p],[{paymentKey:p.paymentKey,component:'gateway',amountMinor:500,evidenceId:'actual'}]);assert.equal(result.platformFee,4953);assert.equal(result.platformFeeGst,null);
});
test('refund principal is rejected rather than assumed to refund fees',()=>assert.throws(()=>summarizePlatformFees([{...p,amountMinor:-188682}]),/Invalid/));
test('no paid orders means zero fees; other gateways do not inherit Fastrr pricing',()=>{
 assert.equal(summarizePlatformFees([]).platformFee,0);
 const r=summarizePlatformFees([{...p,gateway:'payu',paymentKey:'payu:order1'}]);
 assert.equal(r.fastrrCommission,0);assert.equal(r.platformFee,null);
});
test('Pine Labs applies the 2.30% reporting rate without adding GST',()=>{
 const pine={...p,gateway:'pinelabs',paymentKey:'pinelabs:order1',amountMinor:199600};
 const estimate=summarizePlatformFees([pine,{...pine,id:'duplicate'}]);
 assert.equal(estimate.platformFee,4591);
 assert.equal(estimate.platformFeeGst,0);
 assert.equal(estimate.estimatedFeePayments,1);
 assert.equal(estimate.missingFeePayments,0);
 assert.match(estimate.platformFeeNote,/2\.30% of the order value/);
 const superProfile={...p,gateway:'superprofile',paymentKey:'superprofile:order1',amountMinor:100000};
 const mixed=summarizePlatformFees([pine,superProfile]);
 assert.equal(mixed.platformFee,10491);
 assert.equal(mixed.platformFeeGst,900);
 const settlement={paymentKey:pine.paymentKey,component:'gateway',amountMinor:0,gstMinor:0,evidenceId:'batch1'};
 const posted=summarizePlatformFees([pine],[settlement]);
 assert.equal(posted.platformFee,0);
 assert.equal(posted.platformFeeGst,0);
 assert.equal(posted.estimatedFeePayments,0);
});
test('one inclusive provider charge cannot be imported twice as checkout and gateway fees',()=>assert.throws(()=>summarizePlatformFees([p],[{paymentKey:p.paymentKey,component:'checkout',amountMinor:4453,evidenceId:'same-charge'},{paymentKey:p.paymentKey,component:'gateway',amountMinor:4453,evidenceId:'same-charge'}]),/reused/));
