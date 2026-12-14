const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const Module = require('node:module');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node', jsx: 'react-jsx' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, parent, ...rest) { return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...rest); };
require.extensions['.css'] = (module) => { module.exports = {}; };
const React = require('react');
const { renderToStaticMarkup: render } = require('react-dom/server');
function stub(file, exports) { const id = require.resolve(file); require.cache[id] = { id, filename: id, loaded: true, exports }; }
let pathname = '/';
stub('next/navigation', { usePathname: () => pathname });
stub('next/script', ({ children, id, src }) => React.createElement('script', { id, src }, children));
stub('next/image', ({ unoptimized, priority, ...props }) => React.createElement('img', props));
for (const component of ['MetaPixel','GoogleAnalytics','Clarity']) stub('../src/components/'+component, { [component]: () => React.createElement('span', null, 'existing-'+component) });
// GTM coverage lives in test-google-tag-manager; isolate the existing vendor assertions here.
stub('../src/components/GoogleTagManager', { GoogleTagManager: () => null });
const { MarketingBoundary } = require('../src/components/MarketingBoundary');
test('normal and India pages retain exactly the original marketing components', () => {
  for (pathname of ['/', '/welcome', '/soulmate', '/soulmate/checkout']) {
    const html = render(React.createElement(MarketingBoundary));
    assert.equal(html, '<span>existing-MetaPixel</span><span>existing-GoogleAnalytics</span><span>existing-Clarity</span>');
  }
});
test('US pages load only dedicated tracking properties', () => {
  process.env.NEXT_PUBLIC_US_SOULMATE_META_PIXEL_ID='123456789';
  process.env.NEXT_PUBLIC_US_SOULMATE_GA_ID='G-USFIXTURE';
  process.env.NEXT_PUBLIC_US_SOULMATE_CLARITY_ID='usfixture';
  for (pathname of ['/us/soulmate','/us/soulmate/checkout','/us/soulmate/payment']) {
    const html = render(React.createElement(MarketingBoundary));
    assert.doesNotMatch(html, /existing-/);
    assert.match(html, /trackSingle/); assert.match(html, /G-USFIXTURE/); assert.match(html, /cookie_prefix:'us_soulmate'/);
  }
});
test('both checkout packages render with valid original artwork and final USD prices', () => {
  const { SoulmateCheckout } = require('../src/app/us/soulmate/soulmate-checkout');
  for (const planId of ['standard','express']) {
    const html = render(React.createElement(SoulmateCheckout,{planId}));
    assert.match(html, planId === 'standard' ? /Pay Now · \$37</ : /Pay Now · \$67</);
    assert.doesNotMatch(html, /<dt>Tax|\$43\.66|\$79\.06/i);
    assert.match(html, /Payments are securely processed by Stripe/);
    assert.doesNotMatch(html, /₹|PayU|NaN|GST|18%|sketch-phone|name="phone"|type="tel"|secure window/);
    assert.match(html, /Secure card payments will be available soon/);
    assert.match(html, /us-soulmate-lander\/stories\/astrorekha-clean-5.png/);
    assert.doesNotMatch(html, /astrorekha-us-soulmate-description.png/);
    if(planId==='standard') assert.match(html, /checkout\/astrorekha-soulmate-description.png/);
    assert.match(html, /<button[^>]+disabled=""/);
  }
});
test('US tagged landings never overwrite the original UTM cookies', async () => {
  const { middleware } = require('../src/middleware');
  const { NextRequest } = require('next/server');
  for (const route of ['/us/soulmate','/us/soulmate/checkout']) {
    assert.equal((await middleware(new NextRequest('https://example.com'+route+'?utm_campaign=US'))).cookies.get('ar_utm_last'),undefined);
  }
  for (const [route,prefix] of [['/','ar_utm'],['/soulmate','ar_soulmate_utm'],['/us','ar_us_main_utm'],['/us/onboarding/birthday','ar_us_main_utm']]) {
    const response=await middleware(new NextRequest('https://example.com'+route+'?utm_campaign=Original'));
    assert.match(response.cookies.get(`${prefix}_last`).value,/Original/);
    if(prefix!=='ar_utm')assert.equal(response.cookies.get('ar_utm_last'),undefined);
  }
});
test('US checkout analytics queues before GA loads and targets only the US property', () => {
  const previousEnv = process.env.NODE_ENV, previousFetch = global.fetch;
  const requests = [], store = new Map();
  stub('../src/lib/us-soulmate-attribution-client', { getSoulmateAttributionPayload: () => ({ utm_source: 'meta' }) });
  process.env.NODE_ENV = 'production'; process.env.NEXT_PUBLIC_US_SOULMATE_GA_ID = 'G-USFIXTURE';
  global.window = { fbq() {}, location: { pathname: '/us/soulmate/checkout', hostname: 'astrorekha.com', href: 'https://astrorekha.com/us/soulmate/checkout' } };
  global.sessionStorage = { getItem: k => store.get(k)||null, setItem: (k,v) => store.set(k,v) };
  global.fetch = async (url, init) => { assert.equal(url, '/api/us/soulmate/events'); requests.push(init); return {}; };
  try {
    const { trackSoulmate } = require('../src/lib/us-soulmate-tracking');
    trackSoulmate('checkout_view', { plan: 'standard', value: 19.95, once: 'checkout' });
    trackSoulmate('checkout_view', { plan: 'standard', value: 19.95, once: 'checkout' });
    assert.equal(window.dataLayer.length, 1); assert.equal(requests.length, 1);
    const event = window.dataLayer[0]; assert.equal(event[1], 'begin_checkout');
    assert.equal(event[2].send_to, 'G-USFIXTURE'); assert.equal(event[2].currency, 'USD');
    assert.equal(event[2].items[0].item_id, 'us_soulmate_standard');
    window.location.hostname='127.0.0.1'; trackSoulmate('chat_start'); assert.equal(requests.length,1);
  } finally { process.env.NODE_ENV = previousEnv; global.fetch = previousFetch; delete global.window; delete global.sessionStorage; }
});

test('shared Reports, report detail and Elysia use account market tracking', t => {
  const commerce=require('../src/hooks/useCustomerCommerce'), us=require('../src/components/us-main/Marketing');
  let current={ready:true,isUS:true};
  t.mock.method(commerce,'useCustomerCommerce',()=>current);
  t.mock.method(us,'USMainMarketing',()=>React.createElement('span',null,'US-main-account'));
  for(pathname of ['/reports','/numerology','/birth-chart/report','/chat','/profile']){
    current={ready:true,isUS:true};assert.equal(render(React.createElement(MarketingBoundary)),'<span>US-main-account</span>');
    current={ready:true,isUS:false};assert.match(render(React.createElement(MarketingBoundary)),/existing-MetaPixel/);
    current={ready:false,isUS:false};assert.equal(render(React.createElement(MarketingBoundary)),'');
  }
});

test('US Discover and Meta charge the same final prices, India retains GST',()=>{
  const {discoverTotal}=require('../src/components/soulmate-discover/pricing');
  const {SoulmateDiscoverProvider}=require('../src/components/soulmate-discover/Experience');
  const {SoulmateCheckout}=require('../src/app/us/soulmate/soulmate-checkout');
  const {SketchOffer}=require('../src/app/us/soulmate/discover/discover-offer');
  const offer=render(React.createElement(SketchOffer,{onSelect:()=>{}}));
  assert.doesNotMatch(offer,/\btax\b/i);
  for(const [planId,price] of [['standard',37],['express',67]]){
    assert.equal(discoverTotal(price,'us'),price);
    assert.ok(offer.includes('$'+price+'.00'));
    const html=render(React.createElement(SoulmateDiscoverProvider,{region:'us'},React.createElement(SoulmateCheckout,{planId})));
    assert.ok(html.includes('Pay Now · $'+price));
    assert.doesNotMatch(html,/\btax\b|GST/i);
  }
  assert.equal(discoverTotal(999,'india'),1178.82);
});

test('admin price breakdown keeps discounts and legacy tax separate from the amount paid',()=>{
  const {SoulmateOrderDetails}=require('../src/app/(app)/admin/us-soulmate/order-details');
  for(const [base_amount,discount_amount,gst_amount,amount] of [[3700,0,0,3700],[6700,0,0,6700],[3700,370,0,3330],[3700,0,666,4366]]){
    const order={id:'us_sm_fixture',created_at:'2026-12-01T00:00:00Z',answers:{},assets:[],line_items:[],base_amount,discount_amount,gst_amount,amount};
    const html=render(React.createElement(SoulmateOrderDetails,{order,refresh:()=>{}}));
    assert.ok(html.includes('Total $'+(amount/100).toFixed(2)));
    assert.equal(html.includes('+ Tax'),gst_amount>0);
    assert.equal(html.includes('− Discount'),discount_amount>0);
  }
});
