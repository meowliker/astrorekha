const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const { memoryDb } = require('./fixtures/pinelabs-memory-db.cjs');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, ...args) {
  return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, ...args);
};
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
let db, order, receipt, sale, grant, rateAllowed, reads;
const txnId = 'ARSP' + 'd'.repeat(32), pageId = 'b'.repeat(24), creatorId = 'f'.repeat(24);
const paymentId = 'a123bc456def';
const origin = 'https://astrorekha.com';
const { verifySuperProfileSale } = require('../src/lib/superprofile-sales');
stub('../src/lib/supabase-admin', { getSupabaseAdmin: () => db });
stub('../src/lib/superprofile-api', { verifySuperProfilePayment: async r => {
  reads++;
  return verifySuperProfileSale({ amountUnit: 'major_units', items: [sale] }, r, creatorId, pageId);
} });
const { NextRequest } = require('next/server');
const { POST } = require('../src/app/api/superprofile/payment-id/route');
const { createCheckoutSession } = require('../src/lib/checkout-session');
const { superProfileReference } = require('../src/lib/superprofile-checkout');
const { customerIdentityHashes } = require('../src/lib/customer-access-revocation');
const { providerPaymentId, recoverOwnerReceipt } = require('../src/lib/superprofile-payment-id');
function check(value = paymentId, owner = 'owner', from = origin) {
  const headers = { origin: from, 'content-type': 'application/json' };
  if (owner) headers.cookie = 'ar_superprofile_owner=' + createCheckoutSession(owner);
  return POST(new NextRequest(origin + '/api/superprofile/payment-id', { method: 'POST', headers,
    body: JSON.stringify({ txnId, paymentId: value, amount: 1, userId: 'untrusted', paid: true }) }));
}

beforeEach(() => {
  Object.assign(process.env, { REPORT_SESSION_SECRET: 'fixture', SUPERPROFILE_CHECKOUT_SIGNING_KEY: 'c'.repeat(64),
    SUPERPROFILE_CREATOR_ID: creatorId, SUPERPROFILE_ACCOUNT_ID: 'merchant', SUPERPROFILE_RECEIPT_MODE: 'live',
    SUPERPROFILE_PAGE_IDS: pageId, SUPERPROFILE_RECEIPT_CAPTURE_ENABLED: 'true', SUPERPROFILE_RELAY_SECRET: 'a'.repeat(43),
    SUPERPROFILE_FULFILLMENT_ENABLED: 'true' });
  db = memoryDb(); grant = null; rateAllowed = true; reads = 0;
  const createdAt = new Date(Date.now() - 30000).toISOString();
  order = { id: txnId, user_id: 'owner', gateway: 'superprofile', app_id: 'astrorekha', funnel_id: 'main',
    payment_mode: 'live', gateway_merchant_id: 'merchant', type: 'bundle', payment_status: 'pending', amount: 99002,
    currency: 'INR', created_at: new Date(Date.now() - 60000).toISOString(), is_test: false, is_internal_order: false };
  receipt = { event: 'purchase.notification', version: 2, payment_id: 'order_' + paymentId,
    account_id: 'merchant', mode: 'live', status: 'Payment Completed', page_id: pageId, amount_minor: 99002,
    product_title: 'Bundle', selected_product_titles: ['Palm and Birth'], provider_date: createdAt, checkout_reference_hash: null };
  sale = { saleId: 'e'.repeat(24), orderId: receipt.payment_id, currency: 'INR', createdAt, grossCollected: '990.02',
    refundCoverageComplete: true, processedRefunds: '0', utm: null };
  db.tables.payments = [order];
  db.tables.superprofile_receipts = [{ id: 71, payment_id: receipt.payment_id, app_id: 'astrorekha', funnel_id: 'main',
    account_id: 'merchant', mode: 'live', receipt }];
  db.tables.superprofile_checkout_bindings = [{ order_id: txnId, reference_transport: 'utm_content', creator_id: creatorId,
    reference_hash: createHash('sha256').update(superProfileReference(txnId)).digest('hex'), account_id: 'merchant', mode: 'live',
    page_id: pageId, amount_minor: 99002, currency: 'INR', product_title: 'Bundle', selected_product_titles: ['Palm and Birth'] }];
  db.rpc = async (name, params) => {
    if (name === 'support_rate_limit') return { data: rateAllowed };
    assert.equal(name, 'fulfill_superprofile_payment');
    assert.equal(grant, null); grant = params;
    Object.assign(order, { payment_status: 'paid', fulfilled_at: new Date().toISOString() });
    return { data: true };
  };
  global.fetch = async () => { throw Error('No external requests allowed'); };
});

test('payment-ID rescue requires owner, same origin, revocation and rate checks', async () => {
  assert.equal((await check(paymentId, '')).status, 401);
  assert.equal((await check(paymentId, 'other')).status, 401);
  assert.equal((await check(paymentId, 'owner', 'https://other.invalid')).status, 403);
  db.tables.settings = [{ key: 'customer_access_revocations', value: { identityHashes: customerIdentityHashes({ userId: 'owner' }) } }];
  assert.equal((await check()).status, 401);
  rateAllowed = false;
  assert.equal((await check()).status, 429);
  assert.equal(reads, 0); assert.equal(grant, null);
});

test('owner polling recovers one signed receipt automatically and cannot issue a second grant',async()=>{
 receipt.recovery_reference_hash=db.tables.superprofile_checkout_bindings[0].reference_hash;
 assert.equal(await recoverOwnerReceipt(db,order,'other'),false);
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),true);
 assert.equal(grant.p_evidence.paymentIdSource,'signed_receipt');
 assert.equal(grant.p_evidence.appOrderId,txnId);
 assert.equal(grant.p_evidence.checkoutReferenceHash,undefined);
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),false);
 assert.equal(reads,1);
});

test('automatic receipt recovery rejects missing, conflicting, ambiguous or revoked evidence',async()=>{
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),false);
 receipt.recovery_reference_hash='f'.repeat(64);
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),false);
 assert.equal((await check()).ok,false);
 receipt.recovery_reference_hash=db.tables.superprofile_checkout_bindings[0].reference_hash;
 db.tables.superprofile_receipts.push({...db.tables.superprofile_receipts[0],payment_id:'order_b123bc456def'});
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),false);
 db.tables.superprofile_receipts.pop();
 db.tables.settings=[{key:'customer_access_revocations',value:{identityHashes:customerIdentityHashes({userId:'owner'})}}];
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),false);
 assert.equal(reads,0);assert.equal(grant,null);
});

test('exact unlinked receipt and matching provider sale resume once without relabeling native evidence', async () => {
  const response = await check();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { confirmed: true });
  assert.equal(grant.p_receipt, 71); assert.equal(grant.p_evidence.amountMinor, 99002);
  assert.equal(grant.p_evidence.appOrderId, txnId); assert.equal(grant.p_evidence.recoveryMethod, 'buyer_payment_id');
  assert.equal(grant.p_evidence.checkoutReferenceHash, undefined);
  assert.equal(receipt.checkout_reference_hash, null);
  assert.equal((await check('order_' + paymentId)).status, 200);
  assert.equal(reads, 1);
});

test('wrong, previously claimed, numeric bank and unknown identifiers cannot fulfill', async () => {
  for (const value of ['123456789012', txnId, 'x', 'order_' + paymentId + 'x', paymentId + '?', 123]) {
    assert.equal(providerPaymentId(value), null);
  }
  assert.equal((await check('b123bc456def')).status, 409);
  db.tables.superprofile_grants = [{ creator_id: creatorId, provider_order_id: sale.orderId, order_id: 'other' }];
  assert.equal((await check()).status, 409);
  assert.equal(reads, 0); assert.equal(grant, null);
});

test('invalid or conflicting native evidence cannot become a paid checkout', async () => {
  for (const patch of [{ version: 3 }, { amount_minor: 99001 }, { checkout_reference_hash: 'f'.repeat(64) },
    { page_id: 'a'.repeat(24) }, { selected_product_titles: ['Other'] }, { account_id: 'other' },
    { provider_date: new Date(Date.now() - 90000).toISOString() }]) {
    db.tables.superprofile_receipts[0].receipt = { ...receipt, ...patch };
    assert.equal((await check()).status, 409);
  }
  assert.equal(reads, 0); assert.equal(grant, null);
});

test('tagged, missing, refunded and unverifiable provider sales block recovery', async () => {
  const original = sale;
  for (const patch of [{ utm: { utm_content: superProfileReference(txnId) } }, { utm: { utm_content: 'unrelated' } },
    { refundCoverageComplete: false }, { processedRefunds: '0.01' }, { orderId: 'different' }, { currency: 'USD' }]) {
    sale = { ...original, ...patch };
    assert.equal((await check()).ok, false);
  }
  assert.equal(grant, null);
});

for(const type of ['coins','chat_pass','report'])test(type+' requires a signed hint and verified ownership',async()=>{
 order.type=type;
 assert.equal((await check()).status,409);
 receipt.recovery_reference_hash=db.tables.superprofile_checkout_bindings[0].reference_hash;
 assert.equal(await recoverOwnerReceipt(db,order,'owner'),true);
 assert.equal(grant.p_evidence.paymentIdSource,'signed_receipt');
});
