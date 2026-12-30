const assert = require('node:assert/strict');
const { test } = require('node:test');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const { createRecoveryCode, verifyRecoveryCode, recoveryOrders, recoveryEmail, RECOVERY_SECONDS } = require('../src/lib/superprofile-recovery');
process.env.REPORT_SESSION_SECRET = 'superprofile-recovery-fixture-secret';
const email = 'buyer@example.invalid';
const now = Date.parse('2026-12-29T10:38:00Z');
const timestamp = (seconds) => new Date(now + seconds * 1000).toISOString();
const row = (id, fields = {}) => ({
  id: 'ARSP' + id.repeat(32), product_name: 'Palm Reading', type: 'bundle', amount: 65962,
  payment_status: 'paid', created_at: timestamp(-90), payment_verified_at: timestamp(-60), fulfilled_at: timestamp(-60), ...fields,
});

test('email challenge is bound to the exact buyer and code and expires', () => {
  const { code, challenge } = createRecoveryCode(email, now);
  assert.match(code, /^\d{6}$/);
  assert.match(verifyRecoveryCode(challenge, email, code, now), /^[a-f0-9]{48}$/);
  assert.equal(verifyRecoveryCode(challenge, 'other@example.invalid', code, now), null);
  assert.equal(verifyRecoveryCode(challenge, email, code === '000000' ? '000001' : '000000', now), null);
  assert.equal(verifyRecoveryCode(challenge + 'a', email, code, now), null);
  assert.equal(verifyRecoveryCode(challenge, email, code, now + RECOVERY_SECONDS * 1000), null);
  assert.equal(recoveryEmail(' Buyer@EXAMPLE.invalid '), email);
  assert.equal(recoveryEmail('not an email'), '');
});

test('recovery prefers the newest verified checkout and skips stale or refunded attempts', () => {
  const main = row('a');
  const addon = row('b', { type: 'upsell', product_name: 'Numerology Add-on', amount: 49900, created_at: timestamp(-50), payment_verified_at: timestamp(-20), fulfilled_at: timestamp(-20) });
  const abandoned = row('c', { payment_status: 'pending', created_at: timestamp(-80) });
  const refunded = row('d', { payment_status: 'refunded', payment_verified_at: timestamp(-5) });
  const stale = row('e', { payment_status: 'pending', created_at: timestamp(-86401) });
  assert.deepEqual(recoveryOrders([main, addon, abandoned, refunded], now),
    [{ id: addon.id, title: addon.product_name, amount: 499, paid: true, createdAt: addon.created_at }]);
  assert.deepEqual(recoveryOrders([stale], now), []);
});

test('a newer pending add-on stays distinguishable from a paid bundle', () => {
  const main = row('a');
  const addon = row('b', { type: 'upsell', payment_status: 'pending', created_at: timestamp(-10), payment_verified_at: null, fulfilled_at: null });
  assert.deepEqual(recoveryOrders([main, addon], now).map(order => [order.id, order.paid]), [[addon.id, false], [main.id, true]]);
  assert.deepEqual(recoveryOrders([addon], now).map(order => order.paid), [false]);
});
