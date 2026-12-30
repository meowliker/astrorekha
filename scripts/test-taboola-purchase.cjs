const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const { taboolaPurchaseForOrder, reportTaboolaPurchase } = require('../src/lib/taboola-purchase');
const now = Date.parse('2026-12-25T12:00:00Z');
const paidAt = new Date(now - 1000).toISOString();
const order = {
  id: 'src0123456789abcdef01234567',
  type: 'bundle', amount: 65962, currency: 'INR', payment_mode: 'live',
  payment_status: 'paid', fulfilled_at: paidAt, paid_at: paidAt,
  is_internal_order: false, is_test: false,
};
const checkout = { txnid: order.id, checkoutPath: '/onboarding/bundle-pricing' };

let storage;
beforeEach(() => {
  process.env.NODE_ENV = 'production';
  storage = new Map();
  global.window = {
    location: { hostname: 'astrorekha.com', pathname: '/payment/processing' },
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    navigator: { locks: { request: async (_key, callback) => callback() } },
  };
});

test('verified paid normal India checkout queues one event with the real total and exact order ID', async () => {
  const purchase = taboolaPurchaseForOrder(order);
  await Promise.all([reportTaboolaPurchase(purchase, checkout, now), reportTaboolaPurchase(purchase, checkout, now)]);
  assert.deepEqual(window.dataLayer, [{
    event: 'astrorekha_purchase',
    arTaboola: { name: 'astrorekha_purchase', orderid: order.id, revenue: 659.62, currency: 'INR' },
  }]);
  assert.equal(window._tfa, undefined);
  window.dataLayer = [];
  await reportTaboolaPurchase(purchase, checkout, now + 100);
  assert.deepEqual(window.dataLayer, []);
});

test('pending, failed, unfulfilled, refunded, test, internal, other funnel, and other currency orders have no payload', () => {
  for (const change of [
    { payment_status: 'pending' }, { payment_status: 'failed' }, { fulfilled_at: null },
    { payment_status: 'refunded' }, { payment_mode: 'test' }, { amount: 0 },
    { amount: 199.2 }, { currency: 'USD' }, { type: 'upsell' }, { type: 'report' },
    { app_id: 'another-app' }, { funnel_id: 'soulmate' }, { is_test: true }, { is_internal_order: true },
  ]) assert.equal(taboolaPurchaseForOrder({ ...order, ...change }), undefined);
});

test('legacy PayU must be verified in live mode', () => {
  const legacy = { ...order, payment_mode: null };
  assert.equal(taboolaPurchaseForOrder(legacy), undefined);
  assert.equal(taboolaPurchaseForOrder(legacy, true).orderId, order.id);
});

test('wrong browser, mismatched order, Google Discover, and stale receipt cannot emit a conversion', async () => {
  const purchase = taboolaPurchaseForOrder(order);
  for (const session of [null, { ...checkout, txnid: 'another-order' }, { ...checkout, checkoutPath: '/discover/onboarding/bundle-pricing' }]) {
    await reportTaboolaPurchase(purchase, session, now);
  }
  await reportTaboolaPurchase(purchase, checkout, now + 48 * 3600000);
  for (const [hostname, pathname] of [
    ['localhost', '/payment/processing'], ['astrorekha.com', '/soulmate/payment'],
    ['astrorekha.com', '/us/payment'], ['preview.vercel.app', '/payment/processing'],
  ]) {
    window.location = { hostname, pathname };
    await reportTaboolaPurchase(purchase, checkout, now);
  }
  assert.equal(window.dataLayer, undefined);
});

test('blocked storage and a broken Taboola tag do not affect payment or mark an unqueued purchase', async () => {
  const purchase = taboolaPurchaseForOrder(order), original = window.localStorage;
  window.localStorage = { getItem: () => { throw Error('storage blocked'); } };
  await reportTaboolaPurchase(purchase, checkout, now);
  assert.equal(window._tfa, undefined);
  window.localStorage = original;
  window.dataLayer = { push: () => { throw Error('tag blocked'); } };
  await reportTaboolaPurchase(purchase, checkout, now);
  assert.equal(storage.size, 0);
  window.dataLayer = [];
  await reportTaboolaPurchase(purchase, checkout, now);
  assert.equal(window.dataLayer.length, 1);
});

test('a purchase already sent before moving to GTM is not replayed', async () => {
  storage.set(`ar_taboola_purchase_v1:${order.id}`, '1');
  await reportTaboolaPurchase(taboolaPurchaseForOrder(order), checkout, now);
  assert.equal(window.dataLayer, undefined);
});
