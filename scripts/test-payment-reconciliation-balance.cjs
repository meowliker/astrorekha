// Regression: refreshing paid access must not restore already-spent questions.
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
process.env.TS_NODE_COMPILER_OPTIONS = JSON.stringify({module:'CommonJS',moduleResolution:'node'});
require('ts-node/register');
const resolve=Module._resolveFilename;
Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.resolve(__dirname,'../src',id.slice(2)):id,...args)};
const {reconcilePaidPaymentsForEmail}=require('../src/lib/payment-reconciliation');
async function check(initial, concurrent) {
  const user={coins:initial,unlocked_features:{},bundle_purchased:null};let updates=[];
  const paid=[{id:'bundle',user_id:'u',type:'bundle',bundle_id:'palm-birth-sketch',coins:30,payment_status:'paid'},
    {id:'topup',user_id:'u',type:'coins',coins:150,payment_status:'paid'},
    {id:'retired',user_id:'old-account',type:'bundle',bundle_id:'palm-birth-sketch',payment_status:'paid',account_reset_at:'2026-12-31T00:00:00Z'}];
  const db={from(table){let mutation,activeOrders=false;const q={select(){return q},eq(){return q},in(){return q},is(k,v){assert.equal(k,'account_reset_at');assert.equal(v,null);activeOrders=true;return q},
    update(data){mutation=data;return q},upsert(data){mutation=data;return q},
    async maybeSingle(){return {data:table==='users'?{...user}:null}},
    then(ok,fail){assert.ok(table!=='payments'||!mutation,'Retired payment must keep its original owner');if(mutation&&table==='users'){user.coins+=concurrent;Object.assign(user,mutation);updates.push(mutation)}return Promise.resolve({data:table==='payments'?paid.filter(p=>!activeOrders||!p.account_reset_at):null,error:null}).then(ok,fail)}};return q}};
  await reconcilePaidPaymentsForEmail({supabase:db,userId:'u',email:'person@example.invalid'});
  assert.equal(user.coins,initial+concurrent);
  assert.equal(user.unlocked_features.soulmateSketch,true);
  assert.ok(updates.every(x=>!Object.hasOwn(x,'coins')));
  await reconcilePaidPaymentsForEmail({supabase:db,userId:'u',email:'person@example.invalid'});
  assert.equal(user.coins,initial+concurrent*2);
}
(async()=>{await check(0,0);await check(126,0);await check(126,150);console.log('PASS: spent/zero balances survive repeated reconciliation; concurrent top-ups preserved; paid reports remain unlocked.')})().catch(e=>{console.error(e);process.exitCode=1});
