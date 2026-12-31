const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, parent, ...rest) {
  return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...rest);
};
const { normalizeSuperProfileRelay } = require('./superprofile-zapier-relay.cjs');
let tables, unavailable, operations;
const db = { from(table) {
  assert.ok(['superprofile_receipts', 'superprofile_checkout_bindings', 'payments'].includes(table));
  const filters = {};
  const query = {
    async insert(row) {
      assert.notEqual(table, 'payments', 'Notifications may not alter commerce records');
      operations.push(['insert', table]);
      if (unavailable === table) return { error: { code: 'db_error', message: 'private DB credentials' } };
      const duplicate = tables[table].some(r => table === 'superprofile_receipts'
        ? r.account_id === row.account_id && r.mode === row.mode && r.payment_id === row.payment_id
        : r.reference_hash === row.reference_hash || r.order_id === row.order_id);
      if (duplicate) return { error: { code: '23505' } };
      tables[table].push(structuredClone(row)); return { error: null };
    },
    select() { return query; }, eq(key, value) { filters[key] = value; return query; },
    async maybeSingle() {
      operations.push(['read', table]);
      if (unavailable === table) return { error: { message: 'private DB credentials' } };
      return { data: tables[table].find(r => Object.entries(filters).every(([k, v]) => r[k] === v)) || null, error: null };
    },
  };
  return query;
} };
const adminPath = require.resolve('../src/lib/supabase-admin');
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getSupabaseAdmin: () => db } };
const { POST } = require('../src/app/api/superprofile/notifications/route');
const { createSuperProfileBinding, parseSuperProfileNotification } = require('../src/lib/superprofile-notifications');
const { receiptConfig } = require('../src/lib/superprofile-receipts');
const secret = 'fixture-secret-not-for-real-delivery-123456789012345678';
const native = () => ({ status: 'Payment Completed', payment_Id: 'order_fixture2', amount: 1,
  date: '2026-01-01T09:21:23.057Z', productTitle: 'Internal verification', productType: 'Payment Page',
  PrimaryEmail: 'private@example.invalid', PrimaryPhone: '9999999999', email: 'private@example.invalid', phone: '9999999999',
  queryParams: { referrer: 'https://superprofile.bio/vp/fixture-page' }, querystring: {},
  selectedProducts: [{ title: 'Internal test' }], 'astrorekha test reference': 'fixture-reference',
});
const envelope = event => JSON.parse(normalizeSuperProfileRelay(JSON.stringify(event || native())).payload_json);
const request = (body = envelope(), auth = `Bearer ${secret}`) => new Request('http://localhost/api/superprofile/notifications', {
  method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const savedOrder = () => ({ id: 'saved-app-order', gateway: 'superprofile', app_id: 'astrorekha', funnel_id: 'main',
  payment_mode: 'test', gateway_merchant_id: 'fixture-account', amount: 100, currency: 'INR', payment_status: 'pending' });
beforeEach(() => {
  tables = { superprofile_receipts: [], superprofile_checkout_bindings: [], payments: [] }; unavailable = null; operations = [];
  Object.assign(process.env, { SUPERPROFILE_RECEIPT_CAPTURE_ENABLED: 'true', SUPERPROFILE_RELAY_SECRET: secret,
    SUPERPROFILE_ACCOUNT_ID: 'fixture-account', SUPERPROFILE_PAGE_IDS: 'fixture-page', SUPERPROFILE_RECEIPT_MODE: 'test' });
});

test('real-shaped event relay drops buyer data and keeps date as evidence, not paid_at', async () => {
  const payload = envelope();
  assert.doesNotMatch(JSON.stringify(payload), /private@example|9999999999|PrimaryEmail|PrimaryPhone/);
  const response = await POST(request(payload));
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { received: true, duplicate: false, state: 'awaiting_verification',
    match: 'unmatched', payment_verified: false, fulfilled: false });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const receipt = tables.superprofile_receipts[0].receipt;
  assert.equal(receipt.amount_minor, 100); assert.equal(receipt.currency, null);
  assert.equal(receipt.provider_date, native().date); assert.equal(receipt.paid_at, undefined);
  assert.equal(receipt.checkout_reference, undefined); assert.match(receipt.checkout_reference_hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(tables.payments, []);
});
test('handles actual JSON and the editor wrapper without eval', () => {
  const raw = JSON.stringify(native());
  assert.deepEqual(normalizeSuperProfileRelay(raw), normalizeSuperProfileRelay(`Object.to_json(${raw})`));
  for (const raw of ['{}); process.exit(); ({}', '[]', 'null', 'x'.repeat(65537)]) assert.throws(() => normalizeSuperProfileRelay(raw));
});
test('disabled and unauthorized requests never reach database', async () => {
  delete process.env.SUPERPROFILE_RECEIPT_CAPTURE_ENABLED;
  assert.equal((await POST(request())).status, 503);
  process.env.SUPERPROFILE_RECEIPT_CAPTURE_ENABLED = 'true';
  assert.equal((await POST(request(envelope(), 'Bearer wrong'))).status, 401);
  assert.deepEqual(operations, []);
});
test('rejects other events, unrelated pages, PII and spoofed scope/currency', async () => {
  for (const patch of [{ status: 'Payment Pending' }, { email: 'private@example.invalid' }, { account_id: 'another-account' },
    { currency: 'INR' }, { page_url_hint: 'https://superprofile.bio/vp/astro-page' },
    { page_url_hint: 'https://superprofile.bio.evil.invalid/vp/fixture-page' },
    { page_url_hint: 'https://user:pass@superprofile.bio/vp/fixture-page' },
    { page_url_hint: 'https://superprofile.bio/vp/fixture-page?email=private' }]) {
    assert.ok([400, 403].includes((await POST(request({ ...envelope(), ...patch }))).status));
  }
  assert.deepEqual(operations, []);
  assert.throws(() => envelope({ ...native(), status: 'Payment Status' }));
  assert.throws(() => envelope({ ...native(), 'astrorekha order reference': 'different' }));
});
test('preserves exact decimal amounts; rejects rounding, coercion and zero', async () => {
  for (const amount_rupees of ['1.001', '1e2', ' 1', '+1', '-1', '0', 'NaN', '10000000.01', 1]) {
    assert.equal((await POST(request({ ...envelope(), amount_rupees }))).status, 400);
  }
  for (const [amount_rupees, minor] of [['582', 58200], ['990.02', 99002], ['0.01', 1]]) {
    assert.equal(parseSuperProfileNotification({ ...envelope(), amount_rupees }, receiptConfig()).amount_minor, minor);
  }
});
test('missing provider date remains null; invalid/future dates fail without inventing payment times', () => {
  const config = receiptConfig();
  assert.equal(parseSuperProfileNotification({ ...envelope(), provider_date: null }, config).provider_date, null);
  for (const provider_date of ['2026-02-30T00:00:00Z', '2026-01-01', '2099-01-01T00:00:00Z']) {
    assert.throws(() => parseSuperProfileNotification({ ...envelope(), provider_date }, config));
  }
});
test('simultaneous retries insert once; conflicting same-ID evidence never overwrites the original', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => POST(request())));
  const results = await Promise.all(responses.map(r => r.json()));
  assert.equal(results.filter(r => !r.duplicate).length, 1);
  for (const patch of [{ amount_rupees: '2' }, { checkout_reference: 'another-reference' },
    { provider_date: '2026-01-02T00:00:00Z' }, { product_title: 'Other product' }]) {
    assert.equal((await POST(request({ ...envelope(), ...patch }))).status, 409);
  }
  assert.equal(tables.superprofile_receipts.length, 1);
  assert.equal(tables.superprofile_receipts[0].receipt.amount_minor, 100);
});
test('server binding uses a saved order price and matches without granting access', async () => {
  tables.payments.push(savedOrder());
  const reference = await createSuperProfileBinding(db, 'saved-app-order', 'fixture-page', 'Internal verification', ['Internal test'], receiptConfig());
  assert.match(reference, /^arsp_[A-Za-z0-9_-]{43}$/);
  assert.ok(!JSON.stringify(tables.superprofile_checkout_bindings).includes(reference));
  const body = { ...envelope(), checkout_reference: reference };
  const response = await POST(request(body));
  assert.equal((await response.json()).match, 'order_matched_awaiting_verification');
  assert.deepEqual(tables.payments, [savedOrder()]);
  assert.equal(tables.superprofile_receipts.length, 1);
  await assert.rejects(createSuperProfileBinding(db, 'saved-app-order', 'fixture-page', 'Internal verification', ['Internal test'], receiptConfig()), /Unable to save/);
});
test('unmatched/wrong amount, product, gateway, scope and changed orders cannot obtain a match', async () => {
  tables.payments.push(savedOrder());
  const reference = await createSuperProfileBinding(db, 'saved-app-order', 'fixture-page', 'Internal verification', ['Internal test'], receiptConfig());
  for (const [index, patch] of [{ amount_rupees: '2' }, { product_title: 'Other' }, { selected_product_titles: ['Other'] }].entries()) {
    const response = await POST(request({ ...envelope(), checkout_reference: reference, payment_id: `payment_${index}`, ...patch }));
    assert.equal((await response.json()).match, 'mismatch');
  }
  for (const patch of [{ gateway: 'payu' }, { app_id: 'vedicrekha' }, { funnel_id: 'other' }, { amount: 101 },
    { gateway_merchant_id: 'other' }, { payment_mode: 'live' }, { currency: 'USD' }, { payment_status: 'refunded' }]) {
    Object.assign(tables.payments[0], savedOrder(), patch);
    const r = await POST(request({ ...envelope(), checkout_reference: reference }));
    assert.equal((await r.json()).match, 'mismatch');
  }
});
test('matching failure returns retryable error after evidence is saved; retry recovers', async () => {
  unavailable = 'superprofile_checkout_bindings';
  const failed = await POST(request());
  assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /credentials/);
  assert.equal(tables.superprofile_receipts.length, 1);
  unavailable = null;
  const retried = await POST(request());
  assert.equal(retried.status, 202); assert.equal((await retried.json()).duplicate, true);
});
test('binding issuance refuses existing non-SuperProfile and paid orders', async () => {
  for (const patch of [{ gateway: 'pinelabs' }, { payment_status: 'paid' }, { app_id: 'vedicrekha' }, { amount: 0 }]) {
    tables.payments = [{ ...savedOrder(), ...patch }];
    await assert.rejects(createSuperProfileBinding(db, 'saved-app-order', 'fixture-page', 'Internal verification', ['Internal test'], receiptConfig()));
  }
  assert.equal(tables.superprofile_checkout_bindings.length, 0);
});
test('actual SQL migrations enforce private immutable bindings and preserve existing sales', async () => {
  const { PGlite } = require('@electric-sql/pglite'); const pg = new PGlite();
  try {
    await pg.exec("create role anon; create role authenticated; create role service_role; create table payments(id text primary key, amount bigint); insert into payments values ('existing',58200)");
    for (const file of ['20261208100100_superprofile_receipt_inbox.sql', '20261208100200_superprofile_checkout_bindings.sql']) {
      await pg.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations', file), 'utf8'));
    }
    for (const role of ['anon', 'authenticated']) {
      await pg.exec(`set role ${role}`);
      await assert.rejects(pg.exec('select * from superprofile_checkout_bindings'), /permission denied/);
      await assert.rejects(pg.exec('insert into superprofile_checkout_bindings default values'), /permission denied/);
      await pg.exec('reset role');
    }
    await pg.exec('set role service_role');
    const insert = (id = 'existing') => pg.query(`insert into superprofile_checkout_bindings
      (reference_hash,order_id,account_id,mode,page_id,amount_minor,currency,product_title,selected_product_titles)
      values ($1,$2,'account','test','page',58200,'INR','Report','["Report"]')`, ['a'.repeat(64), id]);
    await assert.rejects(insert('missing'), /foreign key/);
    await insert(); await assert.rejects(insert(), /duplicate key/);
    await assert.rejects(pg.exec('delete from superprofile_checkout_bindings'), /permission denied/);
    await assert.rejects(pg.exec('update superprofile_checkout_bindings set amount_minor=1'), /permission denied/);
    await pg.exec('reset role');
    assert.deepEqual((await pg.query('select id,amount::int from payments')).rows, [{ id: 'existing', amount: 58200 }]);
  } finally { await pg.close(); }
});

test('automatic relay preserves opaque correlation, removes URL buyer data and rejects conflicting references',()=>{
 const ref='arsp_'+'A'.repeat(43),other='arsp_'+'B'.repeat(43);
 const event=native();delete event['astrorekha test reference'];
 event.queryParams.referrer+='?utm_content='+ref+'&email=private@example.invalid';
 const auto=envelope(event);assert.equal(auto.version,3);assert.equal(auto.checkout_reference,ref);
 assert.equal(auto.page_url_hint,'https://superprofile.bio/vp/fixture-page');
 assert.doesNotMatch(JSON.stringify(auto),/private@example|9999999999/);
 assert.equal(parseSuperProfileNotification(auto,receiptConfig()).version,3);
 for(const extra of [other,'bad',{},[ref]]) assert.throws(()=>envelope({...event,querystring:{utm_content:extra}}));
 assert.throws(()=>envelope({...event,queryParams:{referrer:event.queryParams.referrer+'&utm_content='+other}}));
 assert.throws(()=>parseSuperProfileNotification({...auto,checkout_reference:'bad'},receiptConfig()));
});
test('automatic bindings reject a downgraded manual notification',async()=>{
 tables.payments.push(savedOrder());const ref='arsp_'+'A'.repeat(43);
 await createSuperProfileBinding(db,'saved-app-order','fixture-page','Internal verification',['Internal test'],receiptConfig(),{reference:ref,creatorId:'a'.repeat(24),referenceTransport:'utm_content'});
 const response=await POST(request({...envelope(),checkout_reference:ref}));
 assert.equal((await response.json()).match,'mismatch');
 const automatic=await POST(request({...envelope(),version:3,payment_id:'auto-fixture',checkout_reference:ref}));
 assert.equal((await automatic.json()).match,'order_matched_awaiting_verification');
 assert.deepEqual(tables.payments,[savedOrder()]);
});

test('multi-product notification retains every selected title, one total and one receipt on duplicate delivery',async()=>{
 const e=native();e.amount=998;e.productTitle='Combined reports';e.selectedProducts=[{title:'Numerology Report'},{title:'Birth Chart Report'}];
 const payload=envelope(e);assert.deepEqual(payload.selected_product_titles,['Numerology Report','Birth Chart Report']);
 const first=await POST(request(payload));assert.equal(first.status,202);const again=await POST(request(payload));assert.equal((await again.json()).duplicate,true);
 assert.equal(tables.superprofile_receipts.length,1);assert.equal(tables.superprofile_receipts[0].receipt.amount_minor,99800);
 assert.deepEqual(tables.superprofile_receipts[0].receipt.selected_product_titles,['Birth Chart Report','Numerology Report']);assert.deepEqual(tables.payments,[]);
});

test('missing UTM never leaks contact fields or converts a receipt into an automatic match',async()=>{
 const event=native();delete event['astrorekha test reference'];
 const page=event.queryParams.referrer;
 const prefilled=page+'?utm_medium=checkout&utm_source=astrorekha&utm_campaign=main_bundle&email=private%40example.invalid&phone=9999999999';
 event.queryParams.referrer=prefilled;
 const raw=envelope(event);
 assert.equal(raw.page_url_hint,page);assert.equal(raw.checkout_reference,null);
 assert.doesNotMatch(JSON.stringify(raw),/private|9999999999/);
 // Older deployed relays may include the full referrer for v2.
 const legacy={...raw,page_url_hint:prefilled};
 const result=await POST(request(legacy));assert.equal(result.status,202);
 assert.equal((await result.json()).match,'unmatched');
 assert.doesNotMatch(JSON.stringify(tables.superprofile_receipts),/private|9999999999/);
 assert.equal(tables.superprofile_receipts[0].receipt.checkout_reference_hash,null);
 assert.equal((await (await POST(request(raw))).json()).duplicate,true);
 for(const extra of ['&utm_content=unknown','&redirect=foo','&utm_source=other','#x']){
  assert.throws(()=>parseSuperProfileNotification({...legacy,page_url_hint:prefilled+extra},receiptConfig()));
 }
});

test('a missing UTM can retain a hashed, independent checkout hint without storing personal information',()=>{
 const event=native();delete event['astrorekha test reference'];
 const ref='arsp_'+'A'.repeat(43);
 event.queryParams.referrer+='?checkout=true&ar_checkout='+ref+'&email=private%40example.invalid&phone=9999999999';
 const raw=envelope(event);
 for(const hint of [raw.page_url_hint,event.queryParams.referrer]){
  const receipt=parseSuperProfileNotification({...raw,page_url_hint:hint},receiptConfig());
  assert.equal(receipt.version,2);assert.equal(receipt.checkout_reference_hash,null);
  assert.equal(receipt.recovery_reference_hash,require('node:crypto').createHash('sha256').update(ref).digest('hex'));
  assert.doesNotMatch(JSON.stringify(receipt),/private|9999999999|arsp_/);
  for(const suffix of ['&ar_checkout='+ref,'&utm_content=wrong','#x','&unexpected=1'])
   assert.throws(()=>parseSuperProfileNotification({...raw,page_url_hint:hint+suffix},receiptConfig()));
 }
 event.queryParams.referrer+='&utm_content='+ref;
 const standard=parseSuperProfileNotification(envelope(event),receiptConfig());
 assert.equal(standard.version,3);assert.ok(standard.checkout_reference_hash);assert.equal(standard.recovery_reference_hash,undefined);
});

test('the checkout form takes priority over the provider profile on the three hosted bundles',()=>{
 const bundles=require('../artifacts/superprofile/offers-2026-12-08.json').filter(o=>o.type==='bundle'&&!o.coupon);
 assert.equal(bundles.length,3);
 const event=native();delete event['astrorekha test reference'];
 const ref='arsp_'+'A'.repeat(43);
 for(const {pageId} of bundles){
  const base='https://superprofile.bio/vp/'+pageId;
  event.queryParams.referrer=base;
  event.Email='entered@example.invalid';delete event.email;
  event.Phone='9876543210';delete event.phone;
  event['AstroRekha WhatsApp updates']='Yes, send me AstroRekha order updates on WhatsApp';
  const expected={email:'entered@example.invalid',phone:'9876543210',whatsapp:true,source:'checkout_form'};
  assert.deepEqual(envelope(event).buyer,expected);
  for(const param of ['utm_content','ar_checkout']){
   event.queryParams.referrer=base+'?'+param+'='+ref+'&email=fake@example.invalid&phone=123';
   const {buyer,...proof}=envelope(event);
   assert.deepEqual(buyer,expected);
   assert.doesNotMatch(JSON.stringify(proof),/fake@example|phone=|9999999999/);
   assert.equal(envelope({...event,Email:null}).buyer,undefined);
  }
  event.queryParams.referrer='https://example.invalid/vp/'+pageId+'?utm_content='+ref;
  assert.equal(envelope(event).buyer,undefined);
 }
});
