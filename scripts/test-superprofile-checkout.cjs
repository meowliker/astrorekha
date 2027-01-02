const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,parent,...rest)};
const {verifySuperProfileSale}=require('../src/lib/superprofile-sales');
const {validateSuperProfilePage,selectSuperProfileOffer,superProfileReference}=require('../src/lib/superprofile-checkout');
const {sealSuperProfileTokens,superProfileRead}=require('../src/lib/superprofile-api');
const {openPaytmCheckout}=require('../src/lib/payment-checkout-browser');
const pageId='a'.repeat(24),creator='b'.repeat(24),saleId='c'.repeat(24),orderId='ARSP'+'d'.repeat(32);
const receipt={payment_id:'order_fixture',page_id:pageId,amount_minor:100,provider_date:'2026-01-01T00:00:00.000Z'};
const sales=()=>({amountUnit:'major_units',items:[{saleId,orderId:receipt.payment_id,currency:'INR',createdAt:receipt.provider_date,grossCollected:'1',processedRefunds:'0',refundCoverageComplete:true}],nextCursor:null});
const offer={type:'bundle',productIds:['palm-birth'],coupon:'astroisone',amountMinor:100,pageId,title:'Test bundle',itemId:'e'.repeat(24),itemTitle:'Palm and Birth'};
test('bundled catalog requires an explicit version, rejects unknown versions and isolates returned mappings',()=>{
 const {superProfileOffers}=require('../src/lib/superprofile-checkout');
 const oldJson=process.env.SUPERPROFILE_OFFERS_JSON,oldVersion=process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION;
 try{
  delete process.env.SUPERPROFILE_OFFERS_JSON;delete process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION;
  assert.throws(()=>superProfileOffers(),/not configured/);
  process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION='unknown';assert.throws(()=>superProfileOffers(),/not configured/);
  process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION='2026-12-08';
  const catalog=superProfileOffers();assert.equal(catalog.length,79);assert.equal(new Set(catalog.map(o=>o.pageId)).size,79);
  // Keep original page and item identities so existing receipts still resolve.
  const bundles=catalog.filter(o=>o.type==='bundle' && !o.coupon);
  assert.deepEqual(Object.fromEntries(bundles.map(o=>[o.productIds[0],[o.amountMinor,o.pageId,o.itemId]])),{
    'palm-reading':[65962,'6b17db15b12f1e000903ce27','6b17db15b12f1e000903ce2a'],
    'palm-birth':[99002,'6b17dbaa09e2bb000785787e','6b17dbaa09e2bb0007857881'],
    'palm-birth-sketch':[188682,'6b17dbc409e2bb0007857e10','6b17dbc409e2bb0007857e13'],
  });
  const original=catalog[0].amountMinor;catalog[0].amountMinor=1;assert.equal(superProfileOffers()[0].amountMinor,original);
  process.env.SUPERPROFILE_OFFERS_JSON='invalid';assert.throws(()=>superProfileOffers(),/not configured/);
 }finally{
  if(oldJson===undefined)delete process.env.SUPERPROFILE_OFFERS_JSON;else process.env.SUPERPROFILE_OFFERS_JSON=oldJson;
  if(oldVersion===undefined)delete process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION;else process.env.SUPERPROFILE_OFFERS_CATALOG_VERSION=oldVersion;
 }
});
const page=()=>({productId:pageId,state:'published',gst:{gstRequired:false},spec:{title:offer.title,selling:true,currency:'INR',internationalPricingEnabled:false,internationalCurrencies:[],discounts:[],products:[{_id:offer.itemId,title:offer.itemTitle,priceType:1,isMandatory:true,price:'1',hasDiscountedPrice:false}],inputFields:[{fieldName:'AstroRekha order reference',mandatory:true,status:1}]}});
test('real sales response verifies exact payment, page, amount, currency and refund coverage without inventing paid time',()=>{
 const e=verifySuperProfileSale(sales(),receipt,creator,pageId);assert.equal(e.amountMinor,100);assert.equal(e.paidAt,null);assert.equal(e.providerCreatedAt,receipt.provider_date);
 for(const patch of [{currency:'USD'},{grossCollected:'0.99'},{grossCollected:'1.001'},{processedRefunds:'0.01'},{refundCoverageComplete:false},{createdAt:'2026-01-02T00:00:00Z'},{saleId:''}])assert.throws(()=>verifySuperProfileSale({...sales(),items:[{...sales().items[0],...patch}]},receipt,creator,pageId));
 assert.equal(verifySuperProfileSale({...sales(),items:[]},receipt,creator,pageId),null);
 assert.throws(()=>verifySuperProfileSale({...sales(),items:[...sales().items,...sales().items]},receipt,creator,pageId));
 assert.throws(()=>verifySuperProfileSale(sales(),receipt,creator,'f'.repeat(24)));
});
test('server quote chooses exactly one fixed-price page; browser supplied price or unmapped selection is rejected',()=>{
 Object.assign(process.env,{SUPERPROFILE_OFFERS_JSON:JSON.stringify([offer]),SUPERPROFILE_RECEIPT_CAPTURE_ENABLED:'true',SUPERPROFILE_RELAY_SECRET:'a'.repeat(43),SUPERPROFILE_ACCOUNT_ID:'fixture',SUPERPROFILE_PAGE_IDS:pageId,SUPERPROFILE_RECEIPT_MODE:'live'});
 const q={type:'bundle',productIds:['palm-birth'],amount:100,currency:'INR'};
 assert.deepEqual(selectSuperProfileOffer(q,'astroisone'),offer);
 for(const patch of [{amount:1},{currency:'USD'},{type:'report'},{productIds:['palm-reading']}])assert.throws(()=>selectSuperProfileOffer({...q,...patch},'astroisone'));
 assert.throws(()=>selectSuperProfileOffer(q,null));
 process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([offer,offer]);assert.throws(()=>selectSuperProfileOffer(q,'astroisone'));
});
test('hosted catalog changes fail closed before returning checkout',()=>{
 validateSuperProfilePage(page(),offer);
 for(const spec of [{selling:false},{currency:'USD'},{internationalPricingEnabled:true},{discounts:[{}]},{products:[]},{products:[{...page().spec.products[0],isMandatory:false}]},{products:[{...page().spec.products[0],isMandatory:undefined}]},{inputFields:[]},{title:'Other page'},{products:[{...page().spec.products[0],price:'2'}]},{bumpOffer:{items:[{}]}}])assert.throws(()=>validateSuperProfilePage({...page(),spec:{...page().spec,...spec}},offer));
 assert.throws(()=>validateSuperProfilePage({...page(),gst:{gstRequired:true}},offer));
});
test('only a new chat-pass receipt with its exact order amount uses the Rekha display label', () => {
 const { orderProductDisplayName, REKHA_CHAT_PASS_NAME, CHAT_UNLIMITED_PASS_NAME } = require('../src/lib/chat-unlimited-pass');
 const historic = { type: 'chat_pass', amount: 34900, product_name: CHAT_UNLIMITED_PASS_NAME };
 const receipt_items = [{ name: REKHA_CHAT_PASS_NAME, amount_minor: 34900 }];
 assert.equal(orderProductDisplayName(historic), CHAT_UNLIMITED_PASS_NAME);
 assert.equal(orderProductDisplayName({ ...historic, receipt_items }), REKHA_CHAT_PASS_NAME);
 assert.equal(orderProductDisplayName({ ...historic, amount: 35000, receipt_items }), CHAT_UNLIMITED_PASS_NAME);
 assert.equal(orderProductDisplayName({ ...historic, type: 'report', receipt_items }), CHAT_UNLIMITED_PASS_NAME);
});
test('Rekha checkout keeps the existing chat pass, price and receipt binding',()=>{
  const {SUPERPROFILE_REKHA_CHAT:chat}=require('../src/lib/superprofile-chat-titles');
  const {parseSuperProfileNotification}=require('../src/lib/superprofile-notifications');
  const chatOffer={type:'chat_pass',productIds:['elysia-unlimited-20m'],coupon:null,amountMinor:34900,
    pageId:chat.pageId,title:chat.legacyPageTitle,itemId:chat.itemId,itemTitle:chat.legacyItemTitle,referenceTransport:'utm_content'};
  const item={_id:chat.itemId,title:chat.itemTitle,priceType:1,isMandatory:true,price:'349',hasDiscountedPrice:false};
  const renamed={...page(),productId:chat.pageId,spec:{...page().spec,title:chat.pageTitle,inputFields:[],products:[item]}};
  validateSuperProfilePage(renamed,chatOffer);
  validateSuperProfilePage({...renamed,spec:{...renamed.spec,title:chat.legacyPageTitle,products:[{...item,title:chat.legacyItemTitle}]}},chatOffer);
  for(const spec of [{title:chat.legacyPageTitle},{products:[{...item,title:'Different chat'}]},
    {products:[{...item,_id:offer.itemId}]},{products:[{...item,price:'350'}]}]){
    assert.throws(()=>validateSuperProfilePage({...renamed,spec:{...renamed.spec,...spec}},chatOffer));
  }
  const receipt={version:3,status:'Payment Completed',payment_id:'rekha_fixture',amount_rupees:'349',
    provider_date:null,page_url_hint:`https://superprofile.bio/vp/${chat.pageId}`,product_title:chat.pageTitle,
    selected_product_titles:[chat.itemTitle],checkout_reference:'arsp_'+'x'.repeat(43)};
  const config={accountId:'fixture',mode:'live',pageIds:[chat.pageId,pageId]};
  const saved=parseSuperProfileNotification(receipt,config);
  assert.deepEqual([saved.product_title,saved.selected_product_titles,saved.amount_minor],
    [chat.legacyPageTitle,[chat.legacyItemTitle],34900]);
  assert.equal(parseSuperProfileNotification({...receipt,page_url_hint:`https://superprofile.bio/vp/${pageId}`},config).product_title,chat.pageTitle);
  assert.deepEqual(parseSuperProfileNotification({...receipt,selected_product_titles:['Different chat']},config).selected_product_titles,['Different chat']);
});
test('opaque reference survives retries, binds the saved order and never embeds customer details',()=>{
 process.env.SUPERPROFILE_CHECKOUT_SIGNING_KEY='a'.repeat(64);const ref=superProfileReference(orderId);
 assert.match(ref,/^arsp_[A-Za-z0-9_-]{43}$/);assert.equal(ref,superProfileReference(orderId));assert.notEqual(ref,superProfileReference('ARSP'+'f'.repeat(32)));
 assert.throws(()=>superProfileReference('arbitrary-id'));process.env.SUPERPROFILE_CHECKOUT_SIGNING_KEY='b'.repeat(64);assert.notEqual(ref,superProfileReference(orderId));
});
test('browser opens only the owned local checkout route and ignores an injected destination',()=>{
 let url;global.window={location:{assign:v=>url=v}};
 assert.equal(openPaytmCheckout({gateway:'superprofile',txnId:orderId,action:'https://evil.invalid'}),true);assert.equal(url,`/payment/superprofile?txnid=${orderId}`);
 assert.throws(()=>openPaytmCheckout({gateway:'superprofile',txnId:'../evil'}));delete global.window;
});
test('a verified hosted cart opens directly with its opaque reference and return pointer',()=>{
 const {superProfileCheckoutResponse}=require('../src/lib/superprofile-checkout');
 const reference='arsp_'+'b'.repeat(43);
 const direct=superProfileCheckoutResponse(orderId,pageId,reference,'utm_content',true);
 const fallback='/payment/superprofile?txnid='+orderId;
 const destinations=[],saved=[];
 global.window={location:{assign:value=>destinations.push(value)}};
 global.sessionStorage={setItem:(key,value)=>saved.push([key,value])};
 try {
  assert.equal(openPaytmCheckout(direct),true);
  assert.deepEqual(destinations,[direct.action]);
  assert.deepEqual(saved,[['astrorekha_superprofile_return_order',orderId]]);
  assert.equal(superProfileCheckoutResponse(orderId,pageId,reference,'utm_content',false).action,fallback);
  assert.equal(superProfileCheckoutResponse(orderId,pageId,reference,'manual',true).action,fallback);
  for (const action of [direct.action.replace(reference,'arsp_'+'c'.repeat(43)),direct.action+'&checkout=true',direct.action+'&email=foo@bar.test',direct.action.replace('superprofile.bio','superprofile.bio.evil.test')]) {
   openPaytmCheckout({...direct,action});
   assert.equal(destinations.at(-1),fallback);
  }
  openPaytmCheckout({...direct,pending:true});
  assert.equal(destinations.at(-1),fallback);
  openPaytmCheckout({...direct,checkPaymentStatus:true});
  assert.equal(destinations.at(-1),'/payment/processing?txnid='+orderId);
  assert.equal(saved.length,1);
 } finally {delete global.window;delete global.sessionStorage;}
});
test('MCP client allows read operations only, sends credentials only to official endpoint and handles provider failure privately',async()=>{
 const original=global.fetch;try{
 let calls=0;global.fetch=async(url,options)=>{calls++;assert.equal(url,'https://mcp.superprofile.bio/mcp');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.headers.Authorization,'Bearer fixture-private-token');return Response.json({result:{structuredContent:sales()}})};
 assert.deepEqual(await superProfileRead('get_product_sales',{},'fixture-private-token'),sales());
 await assert.rejects(superProfileRead('publish_product',{},'fixture-private-token'));assert.equal(calls,1);
 global.fetch=async()=>new Response('private failure',{status:401});await assert.rejects(superProfileRead('get_product_sales',{},'fixture-private-token'),e=>!e.message.includes('private failure'));
 global.fetch=async()=>Response.json({result:{isError:true,content:[{text:'private failure'}]}});await assert.rejects(superProfileRead('get_product_sales',{},'fixture-private-token'));
 }finally{global.fetch=original}
});
test('credential storage is randomized authenticated encryption, not plaintext',()=>{
 process.env.SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY='a'.repeat(64);const value={access_token:'private-access',refresh_token:'private-refresh',expires_at:Date.now()};
 const a=sealSuperProfileTokens(value),b=sealSuperProfileTokens(value);assert.notEqual(a,b);assert.ok(!a.includes('private'));delete process.env.SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY;assert.throws(()=>sealSuperProfileTokens(value));
});

test('automatic link carries only an opaque reference and hosted checkout cannot require copy/paste',()=>{
 const {superProfileCheckoutUrl}=require('../src/lib/superprofile-checkout');
 process.env.SUPERPROFILE_CHECKOUT_SIGNING_KEY='a'.repeat(64);
 const ref=superProfileReference(orderId),url=new URL(superProfileCheckoutUrl(pageId,ref,'utm_content'));
 assert.equal(url.origin,'https://superprofile.bio');assert.equal(url.searchParams.get('utm_content'),ref);
 assert.deepEqual([...url.searchParams.keys()],['utm_source','utm_medium','utm_campaign','utm_content','ar_checkout','checkout']);
 assert.equal(url.searchParams.get('ar_checkout'),ref);assert.equal(url.searchParams.get('checkout'),'true');
 assert.equal(new URL(superProfileCheckoutUrl(pageId,ref,'manual')).search,'');
 assert.throws(()=>superProfileCheckoutUrl('../bad',ref,'utm_content'));
 const automatic={...offer,referenceTransport:'utm_content'};
 assert.throws(()=>validateSuperProfilePage(page(),automatic));
 validateSuperProfilePage({...page(),spec:{...page().spec,inputFields:[]}},automatic);
});
test('automatic notification must independently match the paid sale UTM reference',()=>{
 const {createHash}=require('node:crypto'),reference='arsp_'+'A'.repeat(43);
 const hash=createHash('sha256').update(reference).digest('hex');
 const r={...receipt,version:3,checkout_reference_hash:hash};
 const result={...sales(),items:[{...sales().items[0],utm:{utm_content:reference}}]};
 assert.equal(verifySuperProfileSale(result,r,creator,pageId).checkoutReferenceHash,hash);
 for(const utm of [null,{}, {utm_content:'arsp_'+'B'.repeat(43)}, {utm_content:reference+'extra'}]) {
  assert.throws(()=>verifySuperProfileSale({...result,items:[{...result.items[0],utm}]},r,creator,pageId));
 }
});

test('multi-item pages require the exact cart, mandatory item prices and one total',()=>{
 const items=[{productId:'numerology',itemId:'1'.repeat(24),title:'Numerology Report',amountMinor:49900},{productId:'birth-chart',itemId:'2'.repeat(24),title:'Birth Chart Report',amountMinor:49900}];
 const combo={...offer,type:'upsell',coupon:null,productIds:items.map(i=>i.productId),amountMinor:99800,items,referenceTransport:'utm_content'};
 const p={...page(),spec:{...page().spec,inputFields:[],products:items.map(i=>({_id:i.itemId,title:i.title,priceType:1,isMandatory:true,price:'499'}))}};
 validateSuperProfilePage(p,combo);validateSuperProfilePage({...p,spec:{...p.spec,products:[...p.spec.products].reverse()}},combo);
 Object.assign(process.env,{SUPERPROFILE_OFFERS_JSON:JSON.stringify([combo]),SUPERPROFILE_PAGE_IDS:pageId});
 assert.deepEqual(selectSuperProfileOffer({type:'upsell',productIds:['birth-chart','numerology'],amount:99800,currency:'INR'},null),combo);
 for(const products of [p.spec.products.slice(1),[...p.spec.products,p.spec.products[0]],p.spec.products.map((x,i)=>({...x,price:i?'498':'500'})),p.spec.products.map(x=>({...x,isMandatory:false})),p.spec.products.map(x=>({...x,priceType:2})),p.spec.products.map(x=>({...x,_id:'f'.repeat(24)}))])assert.throws(()=>validateSuperProfilePage({...p,spec:{...p.spec,products}},combo));
 for(const patch of [{items:undefined},{items:[items[0],items[0]]},{items:[null,null]},{items:{}},{amountMinor:99799},{type:'bundle'}]){
  process.env.SUPERPROFILE_OFFERS_JSON=JSON.stringify([{...combo,...patch}]);assert.throws(()=>selectSuperProfileOffer({type:'upsell',productIds:combo.productIds,amount:99800,currency:'INR'},null));
 }
});

test('hosted Meta diagnostic checks for exactly one native payment trigger on the correct pixel',()=>{
 const {checkSuperProfileMeta}=require('../src/lib/superprofile-meta');
 const item={pixelId:'example',metrics:['pageViews','paymentComplete']};
 const result=(items,internal=false)=>checkSuperProfileMeta({facebook:{isEnabled:true,items}},internal,'example');
 assert.equal(result([item]),'ok');
 assert.equal(result([item,item]),'multiple-pixels');
 assert.equal(result([{...item,pixelId:'other'}]),'pixel-mismatch');
 assert.equal(result([{...item,metrics:[]}]),'missing-purchase-trigger');
 assert.equal(result([{...item,metrics:['paymentComplete','paymentComplete']}]),'duplicate-purchase-trigger');
 assert.equal(result([item],true),'test-tracking-enabled');
});

test('private acceptance purchase extends provider verification only for its saved order', () => {
  const { privateSuperProfileCheck: check, privateSuperProfileReceiptConfig, authorizedPrivateSuperProfileCheck } =
    require('../src/lib/superprofile-private-check');
  const { isSuperProfileSetupPurchase } = require('../src/lib/superprofile-finance');
  const config = { mode: 'live', pageIds: [pageId] };
  const order = {
    id: check.orderId, amount: 100, type: 'bundle', bundle_id: 'palm-reading', customer_email: check.email,
    app_id: 'astrorekha', funnel_id: 'main', gateway: 'superprofile', payment_mode: 'live', currency: 'INR',
  };
  assert.deepEqual(privateSuperProfileReceiptConfig(config, order).pageIds, [pageId, check.pageId]);
  assert.deepEqual(config.pageIds, [pageId]);
  assert.equal(isSuperProfileSetupPurchase(order), true);
  assert.equal(isSuperProfileSetupPurchase({ ...order, id: orderId }), false);
  for (const change of [{ id: orderId }, { amount: 99 }, { type: 'report' }, { bundle_id: 'palm-birth' }, { customer_email: 'other@example.com' }]) {
    assert.equal(privateSuperProfileReceiptConfig(config, { ...order, ...change }), config);
  }
  assert.equal(authorizedPrivateSuperProfileCheck(null), false);
  assert.equal(authorizedPrivateSuperProfileCheck('Bearer ' + 'a'.repeat(64)), false);
});
