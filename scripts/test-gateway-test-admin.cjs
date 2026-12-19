const { test } = require('node:test'),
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
const { memoryDb } = require('./fixtures/pinelabs-memory-db.cjs'),
  db = memoryDb(),
  { NextRequest } = require('next/server');
function stub(name, value) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports: value };
}
let auth = false,
  range;
stub('../src/lib/supabase-admin', { getSupabaseAdmin: () => db });
stub('../src/lib/payments/providers', { paymentProvider: () => ({ assertReady: async () => {} }) });
stub('../src/lib/pinelabs-api', {
  pineLabsCallbackOrigin: () => 'https://astrorekha.com',
  pineLabsAccessToken: async () => {
    if (!auth) throw Error('not connected');
  },
});
db.rpc = async (name, args) => {
  range = args;
  return { data: { variants: [] } };
};
const { GET, POST } = require('../src/app/api/admin/gateway-test/route');
const token = 'd'.repeat(64);
db.tables.admin_sessions = [{ id: token, admin_id: 'tester', expires_at: '2099-01-01' }];
db.tables.admin_workspace_members = [
  { admin_id: 'tester', active: true, is_administrator: false, workspaces: ['astrorekha'] },
];
db.tables.settings = [{ key: 'payment_gateway', value: { active: 'shiprocket' } }];
db.tables.gateway_test_config = [
  { id: 'in-bundle-gateway-v1', status: 'paused', b_percent: 30, updated_at: 'initial' },
];
db.tables.bundle_price_test_config = [{ status: 'completed' }];
const url = 'https://astrorekha.com/api/admin/gateway-test';
const headers = {
  cookie: 'ar_admin_session=' + token,
  origin: 'https://astrorekha.com',
  'content-type': 'application/json',
};
const config = () => db.tables.gateway_test_config[0];
const save = (status, fields = {}) =>
  POST(
    new NextRequest(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ status, bPercent: 30, version: config().updated_at, ...fields }),
    }),
  );
test('real admin access, IST filters, readiness, stale write protection and completion without changing gateways', async () => {
  assert.equal((await GET(new NextRequest(url))).status, 401);
  const result = await GET(new NextRequest(url + '?start=2026-12-19&end=2026-12-19', { headers }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).canManage, false);
  assert.deepEqual(range, { p_start: '2026-12-18T18:30:00.000Z', p_end: '2026-12-19T18:30:00.000Z' });
  assert.equal((await save('active')).status, 403);
  db.tables.admin_workspace_members[0].is_administrator = true;
  assert.equal((await save('active')).status, 409);
  assert.equal(config().status, 'paused');
  auth = true;
  assert.equal((await save('active', { bPercent: 101 })).status, 400);
  assert.equal((await save('active')).status, 200);
  assert.equal(config().status, 'active');
  assert.equal((await save('paused', { version: 'initial' })).status, 409);
  assert.equal((await save('paused')).status, 200);
  assert.equal((await save('completed', { winner: 'B' })).status, 200);
  assert.equal((await save('active')).status, 409);
  assert.equal(config().winner, 'B');
  assert.deepEqual(db.tables.settings, [{ key: 'payment_gateway', value: { active: 'shiprocket' } }]);
  assert.deepEqual(db.tables.payments, []);
});
