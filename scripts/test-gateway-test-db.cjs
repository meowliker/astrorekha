const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite'),
  { readFileSync } = require('node:fs');
const sql = readFileSync(__dirname + '/../supabase/migrations/20261219130000_gateway_test.sql', 'utf8');
test('real migration, sticky 70/30, pause, deduplication, campaign and financial reconciliation', async () => {
  const db = new PGlite();
  const q = async (s, args = []) => (await db.query(s, args)).rows[0];
  const visit = async (action, id, bucket = null) =>
    (await q('select gateway_test_visit($1,$2,$3) v', [action, id, bucket])).v;
  const report = async (start = '-infinity', end = 'infinity') =>
    (await q('select gateway_test_analytics($1,$2) v', [start, end])).v;
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
 create table settings(key text,value jsonb);insert into settings values ('payment_gateway','{"active":"shiprocket"}');
 create table bundle_price_test_config(status text);insert into bundle_price_test_config values('completed');
 create table payments(price_assignment_id uuid,gateway_order_id text,id text primary key,amount bigint,currency text,type text,payment_status text,fulfilled_at timestamptz,created_at timestamptz,payment_mode text,is_internal_order boolean,is_test boolean,utm_source text,utm_id text,utm_campaign text,meta_campaign_id text,meta_adset_id text,meta_ad_id text,utm_term text,utm_content text,bundle_id text,coupon_code text,app_id text,funnel_id text,paywall_test_id text,paywall_variant text,gateway text,gateway_merchant_id text,gateway_transaction_id text,payu_payment_id text,razorpay_payment_id text);`);
    await db.exec(sql);
    await db.exec(sql);
    const uid = () => crypto.randomUUID(),
      visitor = uid();
    assert.equal(await visit('assign', visitor, 0), null);
    assert.deepEqual(
      (await report()).variants.map((x) => x.assigned),
      [0, 0],
    );
    assert.equal(
      (await q("select has_function_privilege('anon','gateway_test_visit(text,uuid,integer)','execute') p"))
        .p,
      false,
    );
    await db.exec("update gateway_test_config set status='active'");
    const b = await visit('assign', visitor, 2999),
      a = await visit('assign', uid(), 3000);
    assert.equal(b.variant, 'B');
    assert.equal(a.variant, 'A');
    assert.equal((await visit('assign', visitor, 9999)).id, b.id);
    assert.equal((await visit('exposure', a.id)).recorded, true);
    assert.equal((await visit('exposure', a.id)).recorded, false);
    await db.exec('update settings set value=\'{"active":"paytm"}\'');
    assert.equal(await visit('checkout', a.id), null);
    await db.exec(
      'update settings set value=\'{"active":"shiprocket"}\';update gateway_test_config set status=\'paused\'',
    );
    assert.equal(await visit('checkout', b.id), null);
    assert.equal(await visit('assign', uid(), 1), null);
    await db.exec(
      "update gateway_test_config set status='active';update bundle_price_test_config set status='active'",
    );
    assert.equal(await visit('assign', uid(), 0), null);
    await db.exec("update bundle_price_test_config set status='completed'");
    assert.equal((await visit('checkout', b.id)).variant, 'B');
    await db.exec(
      "update gateway_test_assignments set created_at=case when variant='A' then '2026-12-01 18:29Z'::timestamptz else '2026-12-01 18:30Z' end",
    );
    const order = async (assignment, overrides = {}) => {
      const row = {
        gateway_test_assignment_id: assignment.id,
        paywall_test_id: 'in-bundle-gateway-v1',
        paywall_variant: assignment.variant,
        id: uid(),
        amount: 65962,
        currency: 'INR',
        type: 'bundle',
        payment_status: 'paid',
        created_at: '2026-12-04',
        fulfilled_at: '2026-12-04',
        gateway: assignment.variant === 'A' ? 'shiprocket' : 'pinelabs',
        gateway_transaction_id: uid(),
        gateway_order_id: uid(),
        payment_mode: 'live',
        bundle_id: 'palm-reading',
        utm_source: 'meta',
        meta_ad_id: '123',
        ...overrides,
      };
      await db.query(
        'insert into payments(' +
          Object.keys(row) +
          ') values(' +
          Object.keys(row).map((_, i) => '$' + (i + 1)) +
          ')',
        Object.values(row),
      );
    };
    await order(a);
    await order(b, { gateway_transaction_id: 'first' });
    await order(b, { gateway_transaction_id: 'first', created_at: '2026-12-05' });
    await order(b, { amount: 99002, bundle_id: 'palm-birth' });
    await order(b, { payment_status: 'failed', fulfilled_at: null });
    await order(b, { payment_status: 'pending', fulfilled_at: null });
    await order(b, { payment_status: 'created', fulfilled_at: null, gateway_order_id: null });
    await order(b, { fulfilled_at: null });
    for (const x of [
      { payment_mode: 'test' },
      { type: 'upsell' },
      { coupon_code: 'SAVE' },
      { is_internal_order: true },
      { is_test: true },
      { currency: 'USD' },
      { funnel_id: 'soulmate' },
      { gateway: 'shiprocket' },
      { paywall_variant: 'A' },
      { price_assignment_id: uid() },
      { gateway_test_assignment_id: null },
    ])
      await order(b, x);
    const stats = await report();
    const v = stats.variants.find((x) => x.variant === 'B');
    assert.deepEqual(
      [v.assigned, v.checkout_visitors, v.checkout_attempts, v.buyers, v.paid_orders, v.revenue_minor],
      [1, 1, 7, 1, 2, 164964],
    );
    assert.deepEqual([v.failed, v.pending, v.unconfirmed, v.fulfilling, v.excluded], [1, 1, 1, 1, 1]);
    assert.equal(stats.bundles.length, 6);
    for (const k of ['daily', 'attribution', 'bundles'])
      assert.equal(
        stats[k].reduce((s, row) => s + row.revenue_minor, 0),
        230926,
      );
    assert.equal((await report('2026-12-01 18:30Z')).variants.find((x) => x.variant === 'A').assigned, 0);
    assert.equal(
      (await report('-infinity', '2026-12-01 18:30Z')).variants.find((x) => x.variant === 'B').assigned,
      0,
    );
    await db.exec("update gateway_test_config set status='completed'");
    assert.equal(await visit('checkout', b.id), null);
    assert.deepEqual(await report(), stats);
    await db.exec("update gateway_test_config set status='active'");
    const distribution = await q(
      "select count(*) filter(where a='A') a,count(*) filter(where a='B') b from (select gateway_test_visit('assign',gen_random_uuid(),i)->>'variant' a from generate_series(0,9999) i) x",
    );
    assert.deepEqual(distribution, { a: 7000, b: 3000 });
  } finally {
    await db.close();
  }
});
