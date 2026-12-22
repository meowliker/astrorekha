// Browser and server contracts, with no provider calls or database writes.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path"), Module = require("node:module");
require("ts-node").register({ transpileOnly: true, compilerOptions: {
  module: "CommonJS", moduleResolution: "node", jsx: "react-jsx",
} });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...args) {
  return resolve.call(this, id.startsWith("@/") ? path.join(__dirname, "../src", id.slice(2)) : id, ...args);
};
const React = require("react");
const { create, act } = require("react-test-renderer");
const { NextRequest } = require("next/server");
global.IS_REACT_ACT_ENVIRONMENT = true;
const host = "https://astrorekha.com";
const root = "/us/astro-map";
const measurement = "G-FIXTURE";
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub("next/navigation", { usePathname: () => location.pathname });
stub("next/script", { __esModule: true, default: (props) => React.createElement("tracking-script", props) });
stub("../src/hooks/useCustomerCommerce", { useCustomerCommerce() { throw Error("Unexpected account tracking"); } });
const { AppTelemetry } = require("../src/components/AppTelemetry");
const tracking = require("../src/lib/astro-map/tracking-client");
const { eventMapping, eventNames } = require("../src/lib/astro-map/tracking-events");
const { readMapAttribution } = require("../src/lib/astro-map/attribution");
const { readFunnelGaIdentity } = require("../src/lib/ga-browser-identity");
const { readUsMainGaIdentity } = require("../src/lib/us-main/ga-client");
const server = require("../src/lib/astro-map/server");
const { flushMapTracking } = require("../src/lib/astro-map/tracking-server");

function storage() {
  const values = new Map();
  return { getItem: k => values.get(k) || null, setItem: (k,v) => values.set(k,v) };
}
function page(route) {
  global.location = new URL(route, host);
  global.window = { location, fbq() {} };
  global.document = { cookie: "", referrer: "", addEventListener() {}, removeEventListener() {} };
  global.sessionStorage = storage();
}
process.env.NODE_ENV = "production";
process.env.VERCEL_ENV = "production";
process.env.NEXT_PUBLIC_US_MAIN_GA_ID = measurement;
process.env.NEXT_PUBLIC_ASTRO_MAP_META_PIXEL_ID = "456789";
global.localStorage = storage();
global.fetch = async () => { throw Error("Unexpected request"); };
const calls = () => window.dataLayer?.map(a => Array.from(a)) || [];

test("real app boundary mounts one isolated Google loader and pixel only on public Astro Map screens", async () => {
  for (const suffix of ["", "/welcome", "/review", "/quiz?step=1", "/email", "/promo-code", "/offer", "/checkout",
    "/payment?order=private", "/privacy-policy", "/legal/terms", "/unrecognized"]) {
    page(root + suffix);
    const allowed = !/payment|privacy|legal|unrecognized/.test(suffix);
    let component;
    await act(async () => { component = create(React.createElement(AppTelemetry, {}, "content")); });
    const scripts = component.root.findAllByType("tracking-script").map(node => node.props);
    assert.equal(scripts.length, allowed ? 2 : 0, suffix);
    if (allowed) {
      assert.equal(scripts.filter(s => s.src?.endsWith("gtag/js?id=" + measurement)).length, 1);
      assert.equal(scripts.filter(s => s.id === "astro-map-pixel").length, 1);
      tracking.configureMapGa();
      const configs = calls().filter(c => c[0] === "config");
      assert.equal(configs.length, 1);
      assert.equal(configs[0][2].cookie_prefix, "astro_map");
      assert.equal(configs[0][2].funnel, "us_astro_map");
      assert.equal(configs[0][2].send_page_view, true);
    } else assert.equal(calls().length, 0);
    await act(async () => component.unmount());
  }
});

test("Google-ready sync joins the original session without replaying the landing or submitting answers", async t => {
  page(root);
  const requests = [];
  t.mock.method(global, "fetch", async (url, opts) => {
    requests.push(JSON.parse(opts.body));
    return Response.json({ ok: true });
  });
  window.gtag = (op, id, field, callback) => {
    assert.equal(op, "get"); assert.equal(id, measurement);
    callback(field === "client_id" ? "123.456" : 789);
  };
  await Promise.all([tracking.saveMapProgress({event:"landing"}), tracking.syncMapGaIdentity()]);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].event, undefined);
  assert.equal(requests[1].answers, undefined);
  assert.deepEqual(requests[1].context, { referrer:"", gaClientId:"123.456", gaSessionId:"789" });
  const request = new NextRequest(host + "/api/us/astro-map/session", {
    headers: { cookie: "astro_map_ga=GA1.1.11.22; astro_map_ga_FIXTURE=GS2.1.s333" },
  });
  assert.equal(readMapAttribution(request, requests[1].context).gaSessionId, "789");
  assert.equal(readMapAttribution(request, { gaClientId:"123.456" }).gaSessionId, null);
  assert.equal(readMapAttribution(request, { gaClientId:"invalid" }).gaClientId, "11.22");
});

test("blocked scripts time out with isolated cookie fallback and no invented IDs", async () => {
  page(root);
  window.gtag = () => {};
  document.cookie = "us_main_ga=GA1.1.11.22; us_main_ga_FIXTURE=GS1.1.333.1; _ga=GA1.1.12.34";
  assert.deepEqual(await readUsMainGaIdentity(5), {gaClientId:"11.22",gaSessionId:"333"});
  assert.deepEqual(await readFunnelGaIdentity(measurement,"astro_map",5), {gaClientId:null,gaSessionId:null});
  document.cookie += "; astro_map_ga=GA1.1.55.66; astro_map_ga_FIXTURE=GS2.1.s777$o1";
  assert.deepEqual(await readFunnelGaIdentity(measurement,"astro_map",5), {gaClientId:"55.66",gaSessionId:"777"});
  page("http://localhost:3018/us/astro-map");
  assert.deepEqual(await tracking.readMapGaIdentity(), {gaClientId:null,gaSessionId:null});
});

test("all browser events are sent once per server ID across retries and tabs, never purchase", async () => {
  page(root + "?utm_source=fb&email=private&order=secret");
  const send = client => {
    for (const event of eventNames) {
      const payload = { event, eventId: "am_" + event, environment:"production", step:"" };
      client.emitMapTrackingResult(payload);
      client.emitMapTrackingResult(payload);
      client.emitMapTrackingResult({...payload, eventId:"preview_" + event, environment:"preview"});
    }
  };
  send(tracking);
  const events = calls().filter(c=>c[0]==="event");
  assert.deepEqual(events.map(c=>c[1]),eventNames.filter(e=>e!=="purchase").map(e=>eventMapping[e].ga));
  for (const [, name, params] of events) {
    assert.notEqual(name, "page_view");
    assert.equal(params.send_to, measurement);
    assert.equal(params.funnel, "us_astro_map");
    assert.equal(params.page_location, host + root + "?utm_source=fb");
  }
  page(root);
  delete require.cache[require.resolve("../src/lib/astro-map/tracking-client")];
  send(require("../src/lib/astro-map/tracking-client"));
  assert.equal(calls().length, 0);
});

test("GA dispatcher accepts client-only checkout, blocks missing clients and browser events, and retries with stable order ID", async t => {
  delete process.env.ASTRO_MAP_META_CAPI_ACCESS_TOKEN;
  process.env.US_MAIN_GA4_API_SECRET = "offline-only";
  const id = "us_am_01234567890123456789";
  const job = {plan_id:"map",order_amount_cents:2700,event_id:id, lease_id:"lease", event:{event_id:id, order_id:id, event:"purchase",
    amount_cents:2700, created_at:new Date().toISOString(), environment:"production", attribution:{}}};
  const sent = [], status = [];
  t.mock.method(server,"database",()=>({rpc:async (name,args)=>{
    if(name==="claim_us_astro_map_tracking") return {data:[job]};
    status.push(args.p_status);
    return {};
  }}));
  t.mock.method(global,"fetch",async (_url,opts)=>{
    sent.push(JSON.parse(opts.body));
    return new Response(null,{status:sent.length===1?503:204});
  });
  await flushMapTracking();
  job.event.attribution = {gaClientId:"111.222"};
  job.event.event = "landing";
  await flushMapTracking();
  job.event.event = "purchase";
  await flushMapTracking();
  await flushMapTracking();
  assert.deepEqual(status,["blocked","blocked","retry","accepted"]);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0],sent[1]);
  const purchase = sent[0].events[0];
  assert.equal(purchase.name,"purchase");
  assert.equal(purchase.params.transaction_id,id);
  assert.equal(purchase.params.value,27);
  assert.equal(purchase.params.currency,"USD");
  assert.equal(purchase.params.session_id,undefined);
});

require.extensions[".css"] = ()=>{};
test("Actual StripeFields checkout uses current SDK data, without requiring cookies, and ignores duplicate click",async t=>{
  page(root + "/offer");
  window.setTimeout=setTimeout;
  window.clearTimeout=clearTimeout;
  process.env.NEXT_PUBLIC_US_SOULMATE_STRIPE_PUBLISHABLE_KEY = "pk_test_placeholder";
  const getCalls=[],posts=[],handlers={};
  window.gtag=(cmd,id,key,cb)=>{
    if(cmd==="get") {getCalls.push(key);cb(key==="client_id"?"123.456":12345);}
  };
  const payments={
    loadUSStripe:async()=>()=>({elements:({amount})=>(assert.equal(amount,3700),{create:()=>({on:(k,f)=>{handlers[k]=f},destroy(){}})})}),
    collectDeferredPayment:async()=>({}),confirmInlinePayment:async()=>{}
  };
  stub("../src/app/us/soulmate/stripe-inline-client",payments);
  const {StripeFields}=require("../src/app/us/astro-map/stripe-fields");
  t.mock.method(global,"fetch",async(url,options)=>{
    if(url.endsWith("/session")) return Response.json({ok:true});
    posts.push(JSON.parse(options.body));
    return Response.json({checkStatus:true,receiptUrl:"/us/astro-map/payment?order=us_am_00000000000000000000"});
  });
  let action,component;
  await act(async()=>{component=create(React.createElement(StripeFields,{plan:require("../src/lib/astro-map/catalog").getMapPlan("love"),onChange:x=>{action=x}}))});
  await act(async()=>{handlers.ready();handlers.change({complete:true})});
  assert.equal(action.ready,true);
  const first=action.pay("qa@example.invalid","one");
  await assert.rejects(action.pay("qa@example.invalid","one"));
  await first;
  assert.deepEqual(getCalls,["client_id","session_id"]);
  assert.deepEqual(posts,[{checkoutKey:"one",plan:"love",context:{gaClientId:"123.456",gaSessionId:"12345"}}]);
  await act(async()=>component.unmount());
});
