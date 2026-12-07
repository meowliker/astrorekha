const {test}=require('node:test'),assert=require('node:assert/strict');require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {profitWindowEnd,incompleteProfitSnapshot,dueProfitDates,profitRefreshBatches}=require('../src/lib/profit-completion');
test('midnight and 11:30 days finalize only after their own closing boundary',()=>{
 assert.equal(new Date(profitWindowEnd('2026-12-03','calendar_ist')).toISOString(),'2026-12-03T18:30:00.000Z');
 assert.equal(new Date(profitWindowEnd('2026-12-03','business_1130_ist')).toISOString(),'2026-12-04T06:00:00.000Z');
 const row={date:'2026-12-03',synced_at:'2026-12-03T20:00:00Z'};const now=Date.parse('2026-12-07T07:00Z');
 assert.equal(incompleteProfitSnapshot(row,'calendar_ist',now),false);assert.equal(incompleteProfitSnapshot(row,'business_1130_ist',now),true);
});
test('existing zero balance-only rows and old partial days are retried, final zero spend is retained',()=>{
 const now=Date.parse('2026-12-07T07:00Z');const rows=[{date:'2026-12-01',synced_at:'2026-12-02T07:00Z'},{date:'2026-12-02',synced_at:'2026-12-02T09:37Z'},{date:'2026-12-03',synced_at:'2026-12-03T06:00:34Z',source:'meta_balance_snapshot'},{date:'2026-12-04',synced_at:'invalid'}];
 assert.deepEqual(dueProfitDates(rows,'2026-12-01','2026-12-05','business_1130_ist',now),['2026-12-02','2026-12-03','2026-12-04','2026-12-05']);
 assert.equal(incompleteProfitSnapshot({date:'2026-12-07',synced_at:'2026-12-07T06:59Z'},'business_1130_ist',now),false);
 assert.equal(incompleteProfitSnapshot({date:'2026-12-07',synced_at:'2026-12-07T06:59Z',source:'meta_balance_snapshot'},'business_1130_ist',now),true);
});
test('recent dates refresh at five minutes, closed historical dates do not refetch forever',()=>{
 const now=Date.parse('2026-12-07T07:00Z');assert.deepEqual(dueProfitDates([{date:'2026-12-05',synced_at:'2026-12-06T06:01Z'},{date:'2026-12-06',synced_at:'2026-12-07T06:59Z'},{date:'2026-12-07',synced_at:'2026-12-07T06:54Z'}],'2026-12-05','2026-12-08','business_1130_ist',now),['2026-12-07']);
});
test('backfill chunks are bounded and dates cannot be counted twice',()=>{
 const dates=Array.from({length:10},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'));assert.deepEqual(profitRefreshBatches([...dates,dates[0]]),[{start:'2026-12-01',end:'2026-12-07'},{start:'2026-12-08',end:'2026-12-10'}]);
});
