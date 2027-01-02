const { test, beforeEach } = require('node:test'),
  assert = require('node:assert/strict'),
  Module = require('node:module'),
  path = require('node:path');
require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (n, p, ...r) {
  return resolve.call(this, n.startsWith('@/') ? path.join(__dirname, '../src', n.slice(2)) : n, p, ...r);
};
const { memoryDb } = require('./fixtures/pinelabs-memory-db.cjs');
let db, checkoutRequests, gaRequests;
function stub(name, value) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports: value };
}
stub('../src/lib/supabase-admin', { getSupabaseAdmin: () => db });
stub('../src/lib/order-attribution', {
  readOrderAttribution: async () => ({
    firstTouch: { utm_source: 'facebook' },
    lastTouch: { utm_source: 'facebook' },
    campaignTouch: {
      utm_source: 'facebook',
      utm_medium: 'paid_social',
      utm_campaign: 'saved-campaign',
      utm_term: 'saved-adset',
      utm_content: 'saved-ad',
      meta_campaign_id: '123456789',
      meta_adset_id: '234567890',
      meta_ad_id: '345678901',
    },
    gaClientId: '123.456',
    gaSessionId: '123',
  }),
});
stub('../src/lib/payment-gateway', { activePaymentGateway: async () => 'shiprocket' });
stub('../src/lib/payments/providers', {
  paymentProvider: (g) => ({
    assertReady: async () => {
      if (notReady) throw Error('disabled');
    },
    mode: () => 'live',
    createReportId: () =>
      (g === 'pinelabs' ? 'pnl' : 'src') + String(db.tables.payments.length + 1).padStart(24, '0'),
  }),
  createGatewayCheckout: async (g, r) => {
    checkoutRequests.push(r);
    if (fail) throw Error('timeout');
    return { gateway: g, action: '/fixture-checkout' };
  },
});
stub('../src/lib/payu-checkout-user', { ensurePaymentUser: async ({ onCreated }) => { onCreated?.('fixture-user'); return 'fixture-user'; } });
stub('../src/lib/checkout-report-inputs', { saveCheckoutReportInputs: async () => {} });
stub('../src/lib/whatsapp-subscriber', { upsertWhatsappSubscriber: async () => {} });
stub('../src/lib/marketing-events', { recordMarketingEvent: async () => {} });
stub('../src/lib/checkout-attribution', { withCheckoutAttribution: (r) => r });
const { NextRequest } = require('next/server'),
  { normalizePricing } = require('../src/lib/pricing');
const { GATEWAY_TEST_ID, GATEWAY_PAYWALL } = require('../src/lib/gateway-test');
const { buildMetaPurchaseEvent } = require('../src/lib/meta-purchase');
const assignRoute = require('../src/app/api/gateway-test/route'),
  checkoutRoute = require('../src/app/api/payu/initiate-payment/route');
const { sendGa4Purchase } = require('../src/lib/ga4-purchase');
const visitor = '11111111-1111-4111-8111-111111111111';
const request = (route, body, cookie = '', origin = 'https://astrorekha.com') =>
  new NextRequest('https://astrorekha.com' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, cookie },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  db = memoryDb();
  checkoutRequests = [];
  gaRequests = [];
  process.env.REPORT_SESSION_SECRET = 'fixture-only';
  process.env.GA4_MEASUREMENT_ID = 'G-FIXTURE';
  process.env.GA4_API_SECRET = 'fixture';
  db.tables.settings = [{ key: 'pricing', value: normalizePricing() }];
  db.tables.bundle_price_test_config = [{ status: 'completed' }];
  global.fetch = async (url, options) => {
    gaRequests.push(JSON.parse(options.body));
    return { ok: true };
  };
});
let variant, paused, fail, notReady;
beforeEach(() => {
  variant = 'B';
  paused = fail = notReady = false;
  db.rpc = async (name, args) => {
    assert.equal(name, 'gateway_test_visit');
    return { data: paused ? null : { id: visitor, variant } };
  };
});
const info = { route: GATEWAY_PAYWALL, visitorId: visitor, action: 'assign' };
const body = {
  gatewayAssignmentId: visitor,
  gatewayPaywall: GATEWAY_PAYWALL,
  type: 'bundle',
  bundleId: 'palm-reading',
  email: 'fixture@example.invalid',
  whatsappNumber: '9999999999',
  paywallTestId: GATEWAY_TEST_ID,
  paywallVariant: 'A',
  gateway: 'pinelabs',
  amount: 1,
};
const assign = (fields = {}) => assignRoute.POST(request('/api/gateway-test', { ...info, ...fields }));
const cookie = async () => (await assign()).headers.get('set-cookie').split(';')[0];
const pay = (c, overrides = {}) =>
  checkoutRoute.POST(request('/api/payments/initiate', { ...body, ...overrides }, c));
test('same server quotes and attribution across both gateways, one checkout per request, one purchase per order', async () => {
  const c = await cookie();
  for (variant of ['A', 'B']) {
    for (const [bundleId, price] of [
      ['palm-reading', 65962],
      ['palm-birth', 99002],
      ['palm-birth-sketch', 188682],
    ]) {
      const response = await pay(c, { bundleId }),
        data = await response.json();
      const row = db.tables.payments.at(-1);
      assert.equal(response.status, 200, JSON.stringify(data));
      assert.equal(row.gateway, variant === 'A' ? 'shiprocket' : 'pinelabs');
      assert.equal(row.amount, price);
      assert.equal(row.gateway_test_assignment_id, visitor);
      assert.equal(row.paywall_test_id, GATEWAY_TEST_ID);
      assert.equal(row.paywall_variant, variant);
      assert.equal(data.experiment_variant, variant);
      assert.equal(row.meta_ad_id, '345678901');
      assert.equal(row.meta_adset_id, '234567890');
      assert.equal(row.meta_campaign_id, '123456789');
      assert.equal(checkoutRequests.at(-1).order.amount, price);
      assert.equal(checkoutRequests.at(-1).order.id, row.id);
      const event = buildMetaPurchaseEvent(row);
      assert.equal(event.custom_data.experiment_id, GATEWAY_TEST_ID);
      assert.equal(event.event_id, row.id);
      assert.equal(event.custom_data.value, price / 100);
      row.payment_status = 'paid';
      await Promise.all([sendGa4Purchase({ ...row }), sendGa4Purchase({ ...row })]);
      assert.equal(gaRequests.at(-1).events[0].params.transaction_id, row.id);
      assert.equal(gaRequests.at(-1).events[0].params.experiment_variant, variant);
    }
  }
  assert.equal(checkoutRequests.length, 6);
  assert.equal(gaRequests.length, 6);
});
test('exclude Google even with an earlier cookie, missing signatures, paused and unavailable provider', async () => {
  const c = await cookie();
  const fields = [
    { gatewayPaywall: '/discover/onboarding/bundle-pricing' },
    ...['gclid', 'gbraid', 'wbraid', 'google_campaign_id', 'utm_source', 'landing_path'].map((k) => ({
      attribution: { [k]: k === 'landing_path' ? '/discover' : 'google' },
    })),
  ];
  for (const f of fields) {
    assert.equal(
      (await (await assign({ route: f.gatewayPaywall || info.route, attribution: f.attribution })).json())
        .assignment,
      null,
    );
    await pay(c, f);
  }
  await pay('');
  await pay(c + 'bad');
  await pay(c, { gatewayAssignmentId: undefined });
  paused = true;
  assert.equal((await (await assign()).json()).assignment, null);
  await pay(c);
  paused = false;
  notReady = true;
  await pay(c);
  assert.equal(db.tables.payments.length, fields.length + 5);
  for (const row of db.tables.payments) {
    assert.equal(row.gateway, 'shiprocket');
    assert.equal(row.gateway_test_assignment_id, undefined);
    assert.equal(row.paywall_test_id, null);
  }
});
test('origin and exposure identity enforced, no retry or gateway switch after a timeout', async () => {
  assert.equal(
    (await assignRoute.POST(request('/api/gateway-test', info, '', 'https://example.invalid'))).status,
    403,
  );
  assert.equal((await assign({ action: 'exposure', assignmentId: visitor })).status, 403);
  fail = true;
  const response = await pay(await cookie());
  assert.equal(response.status, 503);
  assert.equal(db.tables.payments.length, 1);
  assert.equal(db.tables.payments[0].gateway, 'pinelabs');
  assert.equal(checkoutRequests.length, 1);
});
