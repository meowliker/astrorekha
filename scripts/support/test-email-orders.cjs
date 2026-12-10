const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const original = Module._resolveFilename;
Module._resolveFilename = function(id,parent,...rest){return original.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,parent,...rest)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const auth = require('../../src/lib/support/auth');
const {colourPurchase,findEmailOrders} = require('../../src/lib/support/email-orders');
const standard = {id:'sm_test',customer_email:'buyer_name@example.com',payment_status:'paid',payment_mode:'live',paid_at:'2026-12-09T17:56:11Z',base_amount:99900,gst_amount:17982,amount:117882,line_items:[{id:'soulmate_standard',includes:['black_and_white_sketch'],quantity:1,amount_paise:99900}],add_ons:[],entitlements:{sketch:'black_and_white'}};
assert.equal(colourPurchase(standard).status,'not_purchased');
const addon = {...standard,base_amount:129800,gst_amount:23364,amount:153164,line_items:[...standard.line_items,{id:'colour',includes:['colour'],quantity:1,amount_paise:29900}],add_ons:['colour'],entitlements:{sketch:'colour'}};
assert.equal(colourPurchase(addon).status,'purchased');
assert.equal(colourPurchase({...standard,line_items:[{...standard.line_items[0],includes:['colour_sketch'],id:'soulmate_express'}],entitlements:{sketch:'colour'}}).status,'purchased');
for(const patch of [{line_items:null},{entitlements:{sketch:'colour'}},{add_ons:['colour']},{amount:100},{line_items:[null]}])assert.equal(colourPurchase({...standard,...patch}).status,'needs_review');
for(const patch of [{payment_status:'pending'},{payment_mode:'test'},{paid_at:null}])assert.equal(colourPurchase({...standard,...patch}).status,'unverified');
// Real search implementation: exact escaped email, projection, bounded matches,
// delivery records separated from payments, empty and database-error handling.
let databaseFailure=false, empty=false, large=false, queries=[];
auth.db=()=>({from(table){let fields='',filter='',limit;const q={select(v){fields=v;return q},or(v){filter=v;return q},order(){return q},limit(v){limit=v;return q},in(){return q},then(resolve,reject){queries.push({table,fields,filter,limit});return Promise.resolve({error:databaseFailure?new Error('private database detail'):null,data:empty?[]:table==='soulmate_orders'?(large?Array.from({length:51},(_,i)=>({...standard,id:'sm_'+i})):[standard]):table==='soulmate_email_deliveries'?[{order_id:'sm_test',status:'sent',sent_at:'2026-12-10T01:56:24Z',delivered_at:null}]:[{order_id:'sm_test',kind:'sketch',filename:'sketch.pdf'}]}).then(resolve,reject)}};return q}});
(async()=>{
const result=await findEmailOrders('BUYER_NAME@example.com');
assert.equal(result.emailOrders[0].colourPurchase.status,'not_purchased');
assert.equal(result.emailOrders[0].emailDelivery.status,'sent');
assert.equal(result.emailOrders[0].emailDelivery.delivered_at,null);
assert.equal(result.emailOrders[0].deliveryChannel,'email');
assert.match(queries[0].filter,/customer_email.ilike.buyer\\_name@example.com/);
for(const query of queries)assert.doesNotMatch(query.fields,/\*|token|secret|storage_path|answers|url|last_error/);
assert.equal(queries[0].limit,51);
large=true;const many=await findEmailOrders('buyer@example.com');assert.equal(many.emailOrdersTruncated,true);assert.equal(many.emailOrders.length,50);
large=false;empty=true;assert.deepEqual((await findEmailOrders('missing@example.com')).emailOrders,[]);
empty=false;databaseFailure=true;await assert.rejects(findEmailOrders('buyer@example.com'),/Support database operation failed/);
await assert.rejects(findEmailOrders('x,role.eq.owner'),/Invalid identifier/);
console.log('PASS: paid colour/add-on/bundle/black-white, conflicts, pending/test, exact search, safe fields, truncation and query errors');
})().catch(e=>{console.error(e);process.exit(1)});
