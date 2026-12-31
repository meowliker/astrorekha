const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {financialValues,combineRow,totalRows,filterConsolidatedSource,reportingWindowLabel,roundMoney}=require('../src/lib/consolidated-profit');
const {googleAccountDayWindow}=require('../src/lib/google-ads-reporting');
function fixture(country) {
 const currency=country==='india'?'INR':'USD';
 const rows=['2026-12-01','2026-12-02'].map((date,day)=>{
  const contributions=['normal:meta','normal:google','soulmate:meta','soulmate:google'].map((key,i)=>({key,label:key,note:'Original scope',accounts:[{id:key,name:key,adsUsd:10+i,adsInr:(10+i)*90}],values:financialValues({received:1000+(i+day)*100,refund:20+i,adsUsd:10+i,adsInr:(10+i)*90,gst:50+i,platformFee:2+i,topUpCharge:i===0?35:0,orders:10+i,bundles:5+i},currency)}));
  const balance={id:'shared-meta',name:'Shared Meta',value:500+day*100,capturedAt:date+'T00:00:00Z',sources:['normal:meta','soulmate:meta']};
  return {...combineRow(date,contributions,[balance,balance],currency),topUps:[{id:date,accountId:balance.id,accountName:balance.name,occurredAt:balance.capturedAt,currency,rechargeMinor:11800,agencyFeeMinor:3500}]};
 });
 return {country,currency,dayMode:country==='india'?'calendar_ist':'calendar_new_york',window:'test',rows,total:{...totalRows(rows,currency),topUps:rows.flatMap(row=>row.topUps)},fetchedAt:'2026-12-02T12:00:00Z',exchangeRate:90,unassignedOrders:3,complete:true,refreshing:true};
}
for(const country of ['india','us'])test(`${country}: every selected figure and breakdown reconciles; fees and shared balances count once`,()=>{
 const original=fixture(country),before=JSON.stringify(original);
 const all=filterConsolidatedSource(original,'all'),meta=filterConsolidatedSource(original,'meta'),google=filterConsolidatedSource(original,'google');
 assert.equal(all,original);
 for(let i=0;i<=all.rows.length;i++){
  const [a,m,g]=[all,meta,google].map(report=>i===all.rows.length?report.total:report.rows[i]);
  for(const metric of ['received','refund','revenue','adsUsd','adsInr','gst','topUpCharge','platformFee','profit','orders','bundles'])assert.equal(roundMoney(m.values[metric]+g.values[metric]),a.values[metric],metric);
  for(const [row,source] of [[m,'meta'],[g,'google']]){
   assert.equal(row.contributions.length,2);
   assert.ok(row.contributions.every(part=>part.key.endsWith(':'+source)));
   assert.equal(row.values.roas,row.values.revenue/row.values[country==='india'?'adsInr':'adsUsd']);
   assert.equal(row.values.margin,row.values.profit/row.values.revenue*100);
  }
  assert.equal(g.values.topUpCharge,0);assert.deepEqual(g.topUps,[]);assert.equal(g.balances.length,0);assert.equal(g.values.balance,null);
  assert.equal(m.balances.length,1);assert.equal(m.values.balance,a.values.balance);
  assert.deepEqual(m.topUps,a.topUps);
 }
 assert.equal(meta.total.values.balance,600); // latest snapshot, not 500 + 600
 assert.equal(meta.total.values.topUpCharge,country==='india'?70:0);
 assert.equal(meta.total.topUps.length,2);
 assert.equal(meta.unassignedOrders,0);assert.equal(google.unassignedOrders,3);
 assert.equal(meta.refreshing,true);assert.equal(JSON.stringify(original),before);
 assert.deepEqual(filterConsolidatedSource(original,'meta'),meta); // switching never compounds
});
test('unknown Google cost stays unknown without poisoning complete Meta source',()=>{
 const report=fixture('india'),row=report.rows[0];
 row.contributions[1].values=financialValues({...row.contributions[1].values,adsInr:null,gst:null},'INR');
 report.rows[0]={...row,...combineRow(row.date,row.contributions,row.balances,'INR')};
 report.total={...report.total,...totalRows(report.rows,'INR')};report.complete=false;
 assert.equal(filterConsolidatedSource(report,'all').total.values.profit,null);
 assert.equal(filterConsolidatedSource(report,'google').total.values.profit,null);
 assert.equal(filterConsolidatedSource(report,'google').complete,false);
 assert.equal(filterConsolidatedSource(report,'meta').complete,true);
 assert.notEqual(filterConsolidatedSource(report,'meta').total.values.profit,null);
});
test('zero activity stays real zero; no Google account balance is invented',()=>{
 const report=fixture('india');
 for(const row of report.rows)for(const part of row.contributions)if(part.key.endsWith(':google'))part.values=financialValues({received:0,refund:0,adsUsd:0,adsInr:0,gst:0,topUpCharge:0,platformFee:0,orders:0,bundles:0},'INR');
 const google=filterConsolidatedSource(report,'google');
 assert.equal(google.total.values.profit,0);assert.equal(google.total.values.orders,0);assert.equal(google.total.values.roas,null);assert.equal(google.total.values.balance,null);
});
test('reporting labels match actual backend day windows, including DST transition days',()=>{
 const ist=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true});
 for(const date of ['2026-12-12','2026-07-01','2026-03-08','2026-11-01']){
  const {start,end}=googleAccountDayWindow(date,'America/New_York');
  assert.equal(reportingWindowLabel('us',date),`12:00 AM–11:59 PM New York time · ${ist.format(start)}–${ist.format(end-60000)} next day IST`);
 }
 assert.match(reportingWindowLabel('us','2026-12-01','2026-12-12'),/10:30 AM–10:29 AM next day IST$/);
 assert.match(reportingWindowLabel('us','2026-07-01'),/9:30 AM–9:29 AM next day IST$/);
 assert.match(reportingWindowLabel('us','2026-10-31','2026-11-02'),/varies by date with daylight saving/);
 assert.equal(reportingWindowLabel('india','2026-12-12'),'12:00 AM–11:59 PM IST');
 assert.equal(reportingWindowLabel('us','',''),'12:00 AM–11:59 PM New York time');
});
for(const country of ['india','us'])for(const source of ['all','meta','google'])test(`${country}/${source}: one or multiple funnels reconcile, scope top-ups and deduplicate balances`,()=>{
 const report=fixture(country),ids=country==='india'?['astrorekha','soulmate']:['us-main','us-soulmate'];
 for(const row of report.rows){
  row.contributions=row.contributions.map((part,i)=>({...part,key:ids[Math.floor(i/2)]+':'+part.key.split(':')[1]}));
  row.balances=row.balances.map(b=>({...b,sources:ids.map(id=>id+':meta')}));
  row.topUpSourceKey=ids[0]+':meta';
 }
 report.unassignedOrdersByFunnel={[ids[0]]:1,[ids[1]]:2};
 const before=JSON.stringify(report);
 const combined=filterConsolidatedSource(report,source,ids);
 const first=filterConsolidatedSource(report,source,[ids[0]]),second=filterConsolidatedSource(report,source,[ids[1]]);
 for(let i=0;i<=report.rows.length;i++){
  const [a,b,c]=[combined,first,second].map(r=>i===r.rows.length?r.total:r.rows[i]);
  for(const metric of ['received','refund','revenue','adsUsd','adsInr','gst','platformFee','topUpCharge','profit','bundles','orders'])assert.equal(roundMoney(b.values[metric]+c.values[metric]),a.values[metric],metric);
  assert.ok(b.contributions.every(p=>p.key.startsWith(ids[0]+':')));
  assert.ok(c.contributions.every(p=>p.key.startsWith(ids[1]+':')));
  assert.equal(c.values.topUpCharge,0);assert.deepEqual(c.topUps,[]);
  if(source!=='google'){
   assert.equal(a.balances.length,1);assert.equal(b.balances.length,1);assert.equal(c.balances.length,1);
   assert.equal(a.values.balance,b.values.balance); // shared balance is not added per funnel
   assert.deepEqual(b.topUps,a.topUps);
  }
 }
 assert.equal(first.unassignedOrders,source==='meta'?0:1);assert.equal(second.unassignedOrders,source==='meta'?0:2);
 assert.equal(JSON.stringify(report),before);
});
test('an unknown fee in an excluded funnel does not block selected funnel profit',()=>{
 const report=fixture('india');
 for(const row of report.rows){row.contributions[2].values.platformFee=null;row.contributions[3].values.platformFee=null;}
 assert.notEqual(filterConsolidatedSource(report,'all',['normal']).total.values.profit,null);
 assert.equal(filterConsolidatedSource(report,'all',['soulmate']).total.values.profit,null);
});

for (const country of ['india', 'us']) test(`${country}: unassigned Google-funnel receipts and their fees count only once in All`, () => {
  const report = fixture(country);
  const day = report.rows[0];
  const unassigned = {
    key: 'soulmate:google-unassigned',
    label: 'Soulmate · Google funnel (campaign unassigned)',
    values: financialValues({
      received: 200, refund: 50, orders: 1, bundles: 0, adsInr: 0, adsUsd: 0,
      gst: 30, platformFee: 5, topUpCharge: 0,
    }, report.currency),
  };
  const without = filterConsolidatedSource(report, 'all', ['soulmate']);
  const matchedGoogle = filterConsolidatedSource(report, 'google');
  report.rows[0] = combineRow(day.date, [...day.contributions, unassigned], day.balances, report.currency);
  report.total = totalRows(report.rows, report.currency);

  const allSoulmate = filterConsolidatedSource(report, 'all', ['soulmate']);
  assert.equal(allSoulmate.total.values.orders, without.total.values.orders + 1);
  assert.equal(allSoulmate.total.values.revenue, without.total.values.revenue + 150);
  assert.equal(allSoulmate.total.values.adsInr, without.total.values.adsInr);
  assert.equal(allSoulmate.total.values.platformFee, without.total.values.platformFee + (country === 'india' ? 5 : 0));
  assert.equal(allSoulmate.total.values.profit, without.total.values.profit + (country === 'india' ? 115 : 150));
  assert.equal(allSoulmate.total.contributions.filter(part => part.key === unassigned.key).length, 1);
  assert.deepEqual(filterConsolidatedSource(report, 'google').total, matchedGoogle.total);
  assert.ok(!filterConsolidatedSource(report, 'meta').total.contributions.some(part => part.key === unassigned.key));
});
