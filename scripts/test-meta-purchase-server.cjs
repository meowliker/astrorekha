// Offline CAPI checks: exercise the actual sender with a conditional-claim DB fixture.
const assert=require('node:assert/strict'),{test,beforeEach}=require('node:test'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,...args)};
let row,requests,fail;
const db={from(table){assert.equal(table,'payments');let update,filters=[];const q={update(v){update=v;return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},is(k,v){filters.push(r=>(r[k]??null)===v);return q},or(s){const [a,b]=s.split(',');const key=a.split('.')[0],cutoff=b.split('.lt.')[1];filters.push(r=>!r[key]||r[key]<cutoff);return q},select(){return q},maybeSingle(){return run()},then(a,b){return run().then(a,b)}};async function run(){const matches=row&&filters.every(f=>f(row));if(matches)Object.assign(row,update);return {data:matches?{id:row.id}:null,error:null}}return q}};
const admin=require.resolve('../src/lib/supabase-admin');require.cache[admin]={id:admin,filename:admin,loaded:true,exports:{getSupabaseAdmin:()=>db}};
const {sendMetaPurchase}=require('../src/lib/meta-purchase');
beforeEach(()=>{row={id:'src-fixture',payment_status:'paid',amount:65962,fulfilled_at:'2026-11-27T12:00:00Z'};requests=[];fail=false;process.env.NEXT_PUBLIC_META_PIXEL_ID='fixture';process.env.META_CAPI_ACCESS_TOKEN='fixture';global.fetch=async(url,options)=>{requests.push(JSON.parse(options.body));return {ok:!fail,status:fail?503:200,json:async()=>fail?{}:{events_received:1}}}});
test('concurrent callbacks and repeated verification send one server Purchase',async()=>{
 const input={...row};await Promise.all([sendMetaPurchase(input),sendMetaPurchase(input)]);await sendMetaPurchase(input);
 assert.equal(requests.length,1);assert.ok(row.meta_purchase_sent_at);assert.equal(row.meta_purchase_claimed_at,null);assert.equal(requests[0].data[0].event_id,row.id);assert.equal(requests[0].data[0].custom_data.value,659.62);
});
test('failed delivery retries with the same ID, amount and original event time',async()=>{
 const input={...row};fail=true;await assert.rejects(sendMetaPurchase(input));assert.equal(row.meta_purchase_claimed_at,null);assert.equal(row.meta_purchase_sent_at,undefined);
 fail=false;await sendMetaPurchase(input);assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.ok(row.meta_purchase_sent_at);
});
test('pending, failed, already sent and zero-value orders never emit a Purchase',async()=>{
 for(const change of [{payment_status:'pending'},{payment_status:'failed'},{meta_purchase_sent_at:'already-sent'},{amount:0}])await sendMetaPurchase({...row,...change});assert.equal(requests.length,0);
});
