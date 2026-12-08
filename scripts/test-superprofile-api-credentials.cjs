const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const {memoryDb}=require('./fixtures/pinelabs-memory-db.cjs');let db,requests;
const moduleId=require.resolve('../src/lib/supabase-admin');require.cache[moduleId]={id:moduleId,filename:moduleId,loaded:true,exports:{getSupabaseAdmin:()=>db}};
const {superProfileRead,sealSuperProfileTokens}=require('../src/lib/superprofile-api');
const creator='a'.repeat(24);
beforeEach(()=>{db=memoryDb();requests=[];Object.assign(process.env,{SUPERPROFILE_CREATOR_ID:creator,SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY:'a'.repeat(64)});
 db.tables.superprofile_api_credentials=[{creator_id:creator,client_id:'client-fixture',revision:0,encrypted_tokens:sealSuperProfileTokens({access_token:'expired-fixture',refresh_token:'refresh-fixture',expires_at:0})}];
 global.fetch=async(url,options)=>{requests.push({url,options});return url.endsWith('/token')?Response.json({access_token:'next-fixture',refresh_token:'rotated-fixture',expires_in:3600}):Response.json({result:{structuredContent:{creatorId:creator}}})};
});
test('rotating refresh is saved encrypted before use and reused for subsequent reads',async()=>{
 assert.deepEqual(await superProfileRead('get_product_context',{}),{creatorId:creator});
 assert.equal(db.tables.superprofile_api_credentials[0].revision,1);
 assert.ok(!db.tables.superprofile_api_credentials[0].encrypted_tokens.includes('fixture'));
 assert.equal(requests[1].options.headers.Authorization,'Bearer next-fixture');
 await superProfileRead('get_product_context',{});assert.equal(requests.filter(r=>r.url.endsWith('/token')).length,1);
});
test('concurrent expired-token requests consume the rotating token only once',async()=>{
 const results=await Promise.allSettled([superProfileRead('get_product_context',{}),superProfileRead('get_product_context',{})]);
 assert.equal(requests.filter(r=>r.url.endsWith('/token')).length,1);assert.ok(results.some(r=>r.status==='fulfilled'));
 await superProfileRead('get_product_context',{});assert.equal(requests.filter(r=>r.url.endsWith('/token')).length,1);
});
test('uncertain refresh stops future reuse and requires reauthorization',async()=>{
 global.fetch=async()=>{requests.push(1);throw Error('timeout with private details')};
 await assert.rejects(superProfileRead('get_product_context',{}),/reauthorized/);
 assert.equal(db.tables.superprofile_api_credentials[0].needs_reconnect,true);
 await assert.rejects(superProfileRead('get_product_context',{}),/reauthorized/);assert.equal(requests.length,1);
});
test('altered encrypted credentials fail closed without contacting the provider',async()=>{
 db.tables.superprofile_api_credentials[0].encrypted_tokens+='corrupt';
 await assert.rejects(superProfileRead('get_product_context',{}),/attention/);assert.equal(requests.length,0);
});
test('checkout preparation with an expired OAuth token refreshes once and completes both account and page reads',async()=>{
 const {prepareSuperProfileCheckout}=require('../src/lib/superprofile-checkout');
 const pageId='b'.repeat(24),itemId='c'.repeat(24),orderId='ARSP'+'d'.repeat(32);
 Object.assign(process.env,{SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'fixture',SUPERPROFILE_PAGE_IDS:pageId,SUPERPROFILE_RECEIPT_MODE:'live',SUPERPROFILE_CHECKOUT_SIGNING_KEY:'a'.repeat(64)});
 const offer={type:'bundle',productIds:['palm-birth'],coupon:'astroisone',amountMinor:100,pageId,itemId,title:'Test page',itemTitle:'Palm + Birth'};
 db.tables.payments=[{id:orderId,gateway:'superprofile',app_id:'astrorekha',funnel_id:'main',payment_mode:'live',gateway_merchant_id:'fixture',currency:'INR',amount:100,payment_status:'pending'}];
 const page={productId:pageId,state:'published',gst:{gstRequired:false},spec:{selling:true,currency:'INR',title:offer.title,products:[{_id:itemId,title:offer.itemTitle,priceType:1,isMandatory:true,price:'1'}],inputFields:[{fieldName:'AstroRekha order reference',mandatory:true,status:1}]}};
 global.fetch=async(url,options)=>{requests.push({url,options});return url.endsWith('/token')?Response.json({access_token:'next-fixture',refresh_token:'rotated-fixture',expires_in:3600}):Response.json({result:{structuredContent:JSON.parse(options.body).params.name==='get_product_context'?{creatorId:creator}:page}})};
 assert.equal((await prepareSuperProfileCheckout(orderId,offer)).gateway,'superprofile');assert.equal(requests.length,3);assert.equal(requests.filter(r=>r.url.endsWith('/token')).length,1);assert.equal(db.tables.superprofile_checkout_bindings.length,1);
});
