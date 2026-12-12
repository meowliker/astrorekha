const assert = require('node:assert/strict');
const { test } = require('node:test');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const { profitPanelColumns, profitPanelValue, summarizeProfitColumn: total } = require('../src/lib/profit-panel-display');
const row = (values = {}) => ({ date: '2026-11-28', orders: 1, bundles: 1, received: 10000, refund: 0, revenue: 10000, adsUsd: 2500, adsInr: 2500, adGst: 0, salesGst: 0, balance: 50000, profit: 7500, roas: 4, ...values });
test('available US spend and profit remain visible when another date has no configured account', () => {
 const rows = [row(), row({ date: '2026-11-29', received: 20000, revenue: 20000, adsUsd: null, adsInr: null, adGst: null, profit: null, roas: null })];
 assert.deepEqual(total(rows, 'adsInr'), { value: 2500, knownDays: 1, missingDays: 1 });
 assert.deepEqual(total(rows, 'profit'), { value: 7500, knownDays: 1, missingDays: 1 });
 assert.equal(total(rows, 'revenue').value, 30000);
 assert.deepEqual(total(rows, 'roas'), { value: 4, knownDays: 1, missingDays: 1 });
 assert.equal(total(rows, 'margin').value, 75);
});
test('ratios are weighted from totals, not averaged daily percentages', () => {
 const rows = [row(), row({ revenue: 20000, adsInr: 10000, profit: 10000, roas: 2 })];
 assert.equal(total(rows, 'roas').value, 2.4);
 assert.equal(total(rows, 'margin').value, 17500 / 30000 * 100);
});
test('missing values never become zero and account balances are never summed across dates', () => {
 const rows = [row({ adsInr: null, profit: null }), row({ adsInr: null, profit: null })];
 assert.equal(total(rows, 'adsInr').value, null);
 assert.equal(total(rows, 'profit').value, null);
 assert.equal(total(rows, 'balance').value, null);
 assert.equal(total([row({ adsInr: 0, profit: 0 })], 'adsInr').value, 0);
 assert.equal(total([], 'adsInr').value, null);
});
test('unverified attribution still suppresses aggregate ratios', () => {
 assert.equal(total([row()], 'roas', false).value, null);
 assert.equal(total([row()], 'margin', false).value, null);
});
test('filtering rows changes totals and retains legitimate zero-spend sales in ratios', () => {
 const rows = [row(), row({ date: '2026-11-29', adsInr: 0, profit: 10000 })];
 assert.equal(total(rows, 'roas').value, 8);
 assert.equal(total(rows.filter(r => r.date === '2026-11-29'), 'orders').value, 1);
 assert.equal(total(rows.filter(r => r.date === '2026-11-29'), 'roas').value, null);
});
test('non-finite data is unavailable and no revenue produces a finite margin', () => {
 assert.equal(total([row({ adsInr: NaN })], 'adsInr').value, null);
 assert.equal(total([row({ revenue: 0, profit: -2500 })], 'margin').value, 0);
 assert.equal(profitPanelValue(row({ profit: null }), 'margin'), null);
});
test('regional columns follow requested order with source-specific tax and currency fields', () => {
 for (const usd of [false, true]) {
  const keys = profitPanelColumns(usd).map(c => c.key);
  assert.deepEqual(keys, ['date', 'day', 'received', 'refund', 'revenue', ...(usd ? [] : ['adsUsd']), 'adsInr', ...(!usd ? ['gst', 'topUpCharge', 'platformFee'] : []), 'balance', 'profit', 'margin', 'roas', 'bundles', 'orders']);
 }
});

test('GST display combines the existing deductions without changing profit', () => {
 const r = row({ salesGst: 1000, adGst: 450, profit: 6050 });
 assert.equal(profitPanelValue(r, 'gst'), 1450);
 assert.equal(r.revenue - r.adsInr - profitPanelValue(r, 'gst'), r.profit);
 assert.equal(profitPanelValue(row({ adGst: null }), 'gst'), null);
});
