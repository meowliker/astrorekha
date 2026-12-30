const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module'),path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){
 return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,...args);
};
function stub(name,exports){
 const id=require.resolve(name);
 require.cache[id]={id,filename:id,loaded:true,exports};
}
process.env.REPORT_SESSION_SECRET='isolated-checkout-ownership-test';
const txnid='ARSP'+'b'.repeat(32),email='buyer@example.invalid',origin='https://astrorekha.com';
const next=require('next/server'), recovery=require('../src/lib/superprofile-recovery');
const {SupportError}=require('../src/lib/support/policy');
const {verifyCheckoutSession}=require('../src/lib/checkout-session');
const used=new Set(),queue=[];
let signedIn=null,code='';
stub('next/server',{...next,after:fn=>queue.push(fn)});
stub('../src/lib/supabase-admin',{getSupabaseAdmin:()=>({})});
stub('../src/lib/report-session',{reportSessionUser:()=>signedIn});
stub('../src/lib/support/auth',{rateLimit:async key=>{
 if(key.includes(':used:')){
  if(used.has(key))throw new SupportError('Replay',429);
  used.add(key);
 }
}});
stub('../src/lib/brevo',{sendEmail:async(to,subject,html)=>{
 assert.equal(to.email,email);
 code=html.match(/<strong>(\d{6})<\/strong>/)[1];
}});
stub('../src/lib/superprofile-recovery',{...recovery,findSuperProfileRecovery:async(_,to)=>to===email?{userId:'owner',orders:[{id:txnid}],hasPassword:true}:null});
const {POST}=require('../src/app/api/superprofile/recover/route');
async function request(action,cookie='',from=origin){
 return POST(new next.NextRequest(origin+'/api/superprofile/recover',{method:'POST',
  headers:{origin:from,'content-type':'application/json',cookie},body:JSON.stringify({email,action,code})}));
}
async function challenge(){
 code='';
 const response=await request('send');
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true});
 await queue.shift()();
 assert.match(code,/^\d{6}$/);
 const saved=response.cookies.get(recovery.RECOVERY_COOKIE);
 assert.ok(saved.httpOnly);
 return saved.name+'='+saved.value;
}
test('email challenge only issues an owner cookie once, without report access or actual email',async()=>{
 assert.equal((await request('send','','https://other.invalid')).status,403);
 const cookie=await challenge();
 assert.equal((await request('verify')).status,400);
 const response=await request('verify',cookie);
 assert.equal(response.status,200);
 assert.equal((await response.json()).orders[0].id,txnid);
 assert.equal(verifyCheckoutSession(response.cookies.get('ar_superprofile_owner').value),'owner');
 assert.equal(response.cookies.get('ar_report_session'),undefined);
 assert.equal((await request('verify',cookie)).status,429);
 signedIn='different-user';
 const refused=await request('verify',await challenge());
 assert.equal(refused.status,400);
 assert.equal(refused.cookies.get('ar_superprofile_owner'),undefined);
});

test('missing owner stops the Cosmofeed watcher without a paid or failed event',async()=>{
 const {watchPayUPayment,fetchPayUStatus}=require('../src/lib/payu-checkout-recovery');
 const save=global.fetch;
 let calls=0;
 global.fetch=async()=>{calls++;return Response.json({error:'Sign in'},{status:401})};
 try{
  await assert.rejects(fetchPayUStatus('ordinary-checkout'));
  const events=[];
  await new Promise(resolve=>{
   const finish=e=>()=>{events.push(e);resolve()};
   watchPayUPayment({txnid,onOwnerRequired:finish('owner'),onPaid:finish('paid'),onFailed:finish('failed'),
    onWaiting:finish('waiting'),onExpired:finish('expired'),maxWaitMs:100});
  });
  assert.deepEqual(events,['owner']);assert.equal(calls,2);
 }finally{global.fetch=save}
});
