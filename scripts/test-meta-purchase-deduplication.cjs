// Offline regression tests: all SDK calls are recorded locally; no Meta events are sent.
const assert = require('node:assert/strict');
const { test, beforeEach, afterEach } = require('node:test');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
process.env.NEXT_PUBLIC_META_PIXEL_ID = 'main-fixture-pixel';
let events, storage;
const pixelPath = require.resolve('../src/lib/pixel-events');
const verifiedPath = require.resolve('../src/lib/verified-payment-pixel');
function fresh() {
  delete require.cache[pixelPath]; delete require.cache[verifiedPath];
  return { ...require(pixelPath), ...require(verifiedPath) };
}
beforeEach(() => {
  events = []; storage = new Map();
  global.window = { location: { hostname: 'astrorekha.com' },
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
    fbq: (...args) => events.push(args) };
});
afterEach(() => { delete global.window; });
test('repeat completion, module reload and a second tab retain one Purchase per order', () => {
  let { pixelEvents } = fresh();
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'src-fixture');
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'src-fixture');
  ({ pixelEvents } = fresh());
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'src-fixture');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], ['trackSingle', 'main-fixture-pixel', 'Purchase',
    { value: 659.62, currency: 'INR', content_ids: ['palm'], content_type: 'product', content_name: 'Palm' }, { eventID: 'src-fixture' }]);
  pixelEvents.purchase(990.02, 'birth', 'Birth', 'src-second');
  assert.equal(events.length, 2);
});
test('missing transaction IDs and non-production hosts cannot emit purchases; other events remain enabled', () => {
  const { pixelEvents } = fresh();
  pixelEvents.purchase(659.62, 'palm', 'Palm');
  window.location.hostname = 'localhost';
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'local-order');
  assert.equal(events.length, 0);
  pixelEvents.initiateCheckout(659.62, ['palm']);
  assert.equal(events[0][1], 'InitiateCheckout');
});
test('SDK initialization delay coalesces repeated attempts without losing the Purchase', () => {
  const { pixelEvents } = fresh(); const timers = [], oldTimeout = global.setTimeout;
  global.setTimeout = fn => (timers.push(fn), 1); delete window.fbq;
  try {
    pixelEvents.purchase(659.62, 'palm', 'Palm', 'delayed');
    pixelEvents.purchase(659.62, 'palm', 'Palm', 'delayed');
    assert.equal(timers.length, 1);
    window.fbq = (...args) => events.push(args); timers.shift()();
    assert.equal(events.length, 1);
  } finally { global.setTimeout = oldTimeout; }
});
test('blocked storage still deduplicates in memory and a failed SDK call can be retried', () => {
  const { pixelEvents } = fresh();
  window.localStorage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  window.fbq = () => { throw Error('SDK blocked'); };
  assert.doesNotThrow(() => pixelEvents.purchase(659.62, 'palm', 'Palm', 'retry'));
  window.fbq = (...args) => events.push(args);
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'retry');
  pixelEvents.purchase(659.62, 'palm', 'Palm', 'retry');
  assert.equal(events.length, 1);
});
test('only recent verified payments emit, using the server canonical ID and tax-inclusive amount', () => {
  const { trackVerifiedPaymentPurchase } = fresh();
  const now = Date.parse('2026-11-28T12:00:00Z');
  const good = { success: true, status: 'paid', purchaseEventId: 'canonical-server-order', paidAt: '2026-11-28T11:59:00Z', amount: 659.62 };
  for (const change of [{ success: false }, { status: 'pending' }, { status: 'failed' }, { paidAt: null }, { paidAt: 'bad' }, { paidAt: '2026-11-26T12:00:00Z' }, { paidAt: '2026-11-29T12:00:00Z' }, { purchaseEventId: undefined }, { amount: 0 }, { amount: NaN }]) {
    trackVerifiedPaymentPurchase({ ...good, ...change }, 'palm', now);
  }
  assert.equal(events.length, 0);
  trackVerifiedPaymentPurchase(good, 'palm', now);
  trackVerifiedPaymentPurchase(good, 'palm', now);
  assert.equal(events.length, 1); assert.equal(events[0][4].eventID, good.purchaseEventId);
  assert.equal(events[0][3].value, 659.62);
});
