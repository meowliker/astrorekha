const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...rest){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'../src',id.slice(2)):id,...rest)};
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const admin=require('../src/lib/supabase-admin'),provider=require('../src/lib/soulmate-fulfillment'),{persistSoulmateSketchImage}=require('../src/lib/soulmate-sketch-storage'),{resolveSketchImage}=require('../src/lib/sketch-image');
test('provider result is stored privately and duplicate polls reuse immutable object; signed access binds owner',async t=>{
 let uploaded=[],duplicate=false;
 t.mock.method(provider,'downloadImage',async()=>({buffer:Buffer.from('fixture'),contentType:'image/jpeg',extension:'jpg'}));
 t.mock.method(admin,'getSupabaseAdmin',()=>({storage:{from(bucket){assert.equal(bucket,'palm-images');return {upload:async(p,b,o)=>{uploaded.push({p,o});return {error:duplicate?{message:'The resource already exists'}:null}},download:async()=>({data:{size:7},error:null}),createSignedUrl:async(p,ttl)=>{assert.equal(ttl,3600);return {data:{signedUrl:'https://example.invalid/signed'},error:null}}}}} }));
 const first=await persistSoulmateSketchImage('https://provider.invalid/temporary.jpg','customer-one','job-one');assert.match(first,/^storage:\/\/palm-images\/recovered_sketches\/customer-one\/provider-/);assert.equal(uploaded[0].o.upsert,false);
 duplicate=true;assert.equal(await persistSoulmateSketchImage('https://provider.invalid/temporary.jpg','customer-one','job-one'),first);assert.equal(uploaded[0].p,uploaded[1].p);
 assert.equal(await resolveSketchImage(first,'customer-one'),'https://example.invalid/signed');await assert.rejects(resolveSketchImage(first,'customer-two'));
});
test('storage failure cannot be mistaken for a durable completion',async t=>{
 t.mock.method(provider,'downloadImage',async()=>({buffer:Buffer.from('fixture'),contentType:'image/jpeg',extension:'jpg'}));t.mock.method(admin,'getSupabaseAdmin',()=>({storage:{from:()=>({upload:async()=>({error:{message:'service unavailable'}})})}}));
 await assert.rejects(persistSoulmateSketchImage('https://provider.invalid/image.jpg','customer-one','job-one'),/Unable to store/);
});
