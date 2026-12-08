const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...rest);
};

let rows, calls, failWrite, failRead;
const key = r => [r.account_id, r.mode, r.payment_id].join('/');
const db = { from(table) {
  calls++;
  // A regression attempting fulfillment, customer changes or analytics is a test failure.
  assert.equal(table, 'superprofile_receipts');
  const filters = {};
  const query = {
    async insert(row) {
      if (failWrite) return { error: { code: 'DB_UNAVAILABLE', message: 'secret connection details' } };
      if (rows.has(key(row))) return { error: { code: '23505' } };
      rows.set(key(row), structuredClone(row));
      return { error: null };
    },
    select() { return query; },
    eq(k, v) { filters[k] = v; return query; },
    async maybeSingle() {
      if (failRead) return { error: {} };
      return { data: [...rows.values()].find(row => Object.entries(filters).every(([k, v]) => row[k] === v)) || null, error: null };
    },
  };
  return query;
} };
const adminPath = require.resolve('../src/lib/supabase-admin');
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getSupabaseAdmin: () => db } };
const { POST } = require('../src/app/api/superprofile/receipts/route');
const { parseReceipt, receiptConfig } = require('../src/lib/superprofile-receipts');
const { isPaymentGateway } = require('../src/lib/payments/providers');
const secret = 'fixture-secret-not-a-real-credential-123456789012345';
const sample = () => ({ version: 1, event: 'purchase.paid', account_id: 'fixture-account', page_id: 'fixture-vedic-page',
  payment_id: 'fixture-payment', order_id: 'fixture-provider-order', mode: 'test', currency: 'INR',
  amount_minor: 58200, paid_at: '2026-01-01T12:30:00Z', checkout_reference: null });
const req = (body = sample(), headers = {}) => new Request('http://localhost/api/superprofile/receipts', {
  method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
beforeEach(() => {
  rows = new Map(); calls = 0; failWrite = false; failRead = false;
  Object.assign(process.env, { SUPERPROFILE_RECEIPT_CAPTURE_ENABLED: 'true', SUPERPROFILE_RELAY_SECRET: secret,
    SUPERPROFILE_ACCOUNT_ID: 'fixture-account', SUPERPROFILE_PAGE_IDS: 'fixture-vedic-page', SUPERPROFILE_RECEIPT_MODE: 'test' });
});

test('receipt capture and customer checkout remain disabled by default', async () => {
  delete process.env.SUPERPROFILE_RECEIPT_CAPTURE_ENABLED;
  assert.equal((await POST(req())).status, 503);
  assert.equal(calls, 0);
  assert.equal(isPaymentGateway('superprofile'), true);
  delete process.env.SUPERPROFILE_ENABLED;
  await assert.rejects(require('../src/lib/payments/providers').paymentProvider('superprofile').assertReady({},true), /disabled/);
});
test('requires complete explicit configuration and strong relay secret', async () => {
  for (const field of ['SUPERPROFILE_RELAY_SECRET', 'SUPERPROFILE_ACCOUNT_ID', 'SUPERPROFILE_PAGE_IDS', 'SUPERPROFILE_RECEIPT_MODE']) {
    const saved = process.env[field]; process.env[field] = '';
    assert.equal((await POST(req())).status, 503);
    process.env[field] = saved;
  }
  process.env.SUPERPROFILE_RELAY_SECRET = 'short';
  assert.equal((await POST(req())).status, 503);
  assert.equal(calls, 0);
});
test('rejects missing/incorrect authentication before reading or storing body', async () => {
  for (const authorization of ['', 'Bearer wrong', `Basic ${secret}`, 'x'.repeat(300)]) {
    const r = await POST(req('not json', { authorization }));
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('vary'), 'Authorization');
  }
  assert.equal(calls, 0);
});
test('records a scoped receipt without treating it as verified or fulfilled', async () => {
  const response = await POST(req());
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { received: true, duplicate: false, state: 'awaiting_verification', fulfilled: false });
  assert.equal(rows.size, 1);
  const stored = [...rows.values()][0];
  assert.equal(stored.app_id, 'astrorekha'); assert.equal(stored.funnel_id, 'main');
  assert.equal(stored.receipt.amount_minor, 58200);
  assert.equal(stored.receipt.paid_at, '2026-01-01T12:30:00.000Z');
});
test('rejects other account, other app page and live/test crossover', async () => {
  for (const patch of [{ account_id: 'astro-account' }, { page_id: 'astro-page' }, { mode: 'live' }]) {
    assert.equal((await POST(req({ ...sample(), ...patch }))).status, 403);
  }
  assert.equal(calls, 0);
});
test('rejects abandoned/refund/partial receipts, PII and unrecognized fields', async () => {
  for (const patch of [{ event: 'purchase.abandoned' }, { event: 'purchase.refunded' }, { currency: 'USD' },
    { version: 2 }, { email: 'should-not-store@example.invalid' }, { status: 'paid' },
    { payment_id: '' }, { order_id: null }, { checkout_reference: 'https://example.com/?email=private' }]) {
    assert.equal((await POST(req({ ...sample(), ...patch }))).status, 400);
  }
  const missing = sample(); delete missing.paid_at;
  assert.equal((await POST(req(missing))).status, 400);
  assert.equal(calls, 0);
});
test('amount must be positive integer paise; no inferred rupee conversion', async () => {
  for (const amount_minor of [0, -1, 582.12, '58200', null, 1_000_000_001]) {
    assert.equal((await POST(req({ ...sample(), amount_minor }))).status, 400);
  }
  assert.equal(calls, 0);
});
test('requires an actual timestamp, rejects invalid calendar dates and future timestamps', () => {
  const config = receiptConfig(); const now = Date.parse('2026-11-26T00:00:00Z');
  for (const paid_at of ['2026-02-30T00:00:00Z', 'not a date', '2026-11-27T00:00:00Z', '2026-01-01', '2026-01-01T00:00:00']) {
    assert.throws(() => parseReceipt({ ...sample(), paid_at }, config, now));
  }
});
test('simultaneous retries store one record, independent of JSON field order or timestamp precision', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => POST(req())));
  const bodies = await Promise.all(responses.map(r => r.json()));
  assert.equal(bodies.filter(b => !b.duplicate).length, 1);
  assert.equal(rows.size, 1);
  const reversed = Object.fromEntries(Object.entries({ ...sample(), paid_at: '2026-01-01T12:30:00.000Z' }).reverse());
  assert.equal((await (await POST(req(reversed))).json()).duplicate, true);
});
test('same payment with altered amount/page/reference/time cannot overwrite original receipt', async () => {
  process.env.SUPERPROFILE_PAGE_IDS += ',fixture-second-vedic-page';
  await POST(req());
  for (const patch of [{ amount_minor: 100 }, { page_id: 'fixture-second-vedic-page' },
    { checkout_reference: 'another-order' }, { order_id: 'another-provider-order' }, { paid_at: '2026-01-01T12:31:00Z' }]) {
    assert.equal((await POST(req({ ...sample(), ...patch }))).status, 409);
  }
  assert.equal(rows.size, 1);
  assert.equal([...rows.values()][0].receipt.amount_minor, 58200);
});
test('storage failures are retryable, do not acknowledge receipt and hide database details', async () => {
  failWrite = true; let r = await POST(req());
  assert.equal(r.status, 503); assert.doesNotMatch(await r.text(), /secret connection/);
  failWrite = false; assert.equal((await POST(req())).status, 202);
  failRead = true; assert.equal((await POST(req())).status, 503);
  failRead = false; assert.equal((await POST(req())).status, 202);
});
test('rejects malformed, non-JSON and oversized bodies including chunked streams', async () => {
  assert.equal((await POST(req('{'))).status, 400);
  assert.equal((await POST(req(sample(), { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await POST(req(sample(), { 'content-length': '9000' }))).status, 413);
  assert.equal((await POST(req(' '.repeat(9000)))).status, 413);
  const streamed = new Request('http://localhost/api/superprofile/receipts', { method: 'POST', duplex: 'half',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(5000)); controller.enqueue(new Uint8Array(5000)); controller.close(); } }),
  });
  assert.equal((await POST(streamed)).status, 413);
  assert.equal(calls, 0);
});

test('migration: private append-only inbox, database uniqueness, no changes to existing commerce tables', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role;
      create table payments (id text primary key, amount int); insert into payments values ('existing-sale', 58200);
      create table users (id text primary key, unlocked_features jsonb); insert into users values ('existing-user', '{"numerologyReport":true}');`);
    await pg.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261208100100_superprofile_receipt_inbox.sql'), 'utf8'));
    for (const role of ['anon', 'authenticated']) {
      await pg.exec(`set role ${role}`);
      await assert.rejects(pg.exec('select * from superprofile_receipts'), /permission denied/);
      await assert.rejects(pg.exec("insert into superprofile_receipts default values"), /permission denied/);
      await pg.exec('reset role');
    }
    await pg.exec('set role service_role');
    const insert = (payment = 'p1', app = 'astrorekha', state = 'awaiting_verification') => pg.query(`insert into superprofile_receipts
      (app_id,funnel_id,account_id,mode,payment_id,payload_hash,receipt,state) values ($1,'main','account','test',$2,$3,'{}',$4)`,
    [app, payment, 'a'.repeat(64), state]);
    await insert();
    await assert.rejects(insert(), /duplicate key/);
    await assert.rejects(insert('p2', 'vedicrekha'), /row-level security/);
    await assert.rejects(insert('p2', 'astrorekha', 'fulfilled'), /check constraint/);
    await assert.rejects(pg.exec("update superprofile_receipts set receipt='{}'"), /permission denied/);
    await assert.rejects(pg.exec('delete from superprofile_receipts'), /permission denied/);
    assert.equal((await pg.query('select count(*)::int as n from superprofile_receipts')).rows[0].n, 1);
    await pg.exec('reset role');
    assert.deepEqual((await pg.query('select * from payments')).rows, [{ id: 'existing-sale', amount: 58200 }]);
    assert.deepEqual((await pg.query('select * from users')).rows, [{ id: 'existing-user', unlocked_features: { numerologyReport: true } }]);
  } finally { await pg.close(); }
});
