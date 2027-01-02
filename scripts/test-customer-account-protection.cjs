const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { test } = require("node:test");

const base = path.join(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  return resolve.call(this, id.startsWith("@/") ? path.join(base, "src", id.slice(2)) : id, ...rest);
};
require("ts-node").register({ transpileOnly: true, compilerOptions: { module: "CommonJS", moduleResolution: "node" } });
const { PGlite } = require("@electric-sql/pglite");
const { NextRequest } = require("next/server");
const { createReportSession } = require("../src/lib/report-session");
const { createCheckoutSession } = require("../src/lib/checkout-session");
const { memoryDb } = require("./fixtures/pinelabs-memory-db.cjs");
const adminFile = require.resolve("../src/lib/supabase-admin");
let db;
require.cache[adminFile] = { id: adminFile, filename: adminFile, loaded: true, exports: { getSupabaseAdmin: () => db } };
const register = require("../src/app/api/auth/register/route");
const payment = require("../src/app/api/user/payment-state/route");
const records = require("../src/app/api/account/records/[table]/route");
const session = require("../src/app/api/session/route");
process.env.REPORT_SESSION_SECRET = "test-only-customer-session";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-server-key";
const origin = "https://astrorekha.com";
const owner = "ar_main_checkout_owner=" + createCheckoutSession("buyer") + "; ar_main_checkout_order=" + createCheckoutSession("order:order");
const signed = "ar_report_session=" + createReportSession("buyer");
function request(url, { cookie = "", method = "GET", body } = {}) {
  return new NextRequest(origin + url, {
    method,
    headers: { origin, cookie, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("payment details are scoped to the browser's verified owner", async () => {
  db = memoryDb();
  db.tables.users = [{ id: "buyer", email: "buyer@example.invalid", payment_status: "paid" }];
  db.tables.payments = [{ id: "order", user_id: "buyer", type: "bundle", bundle_id: "palm-reading",
    payment_status: "paid", fulfilled_at: "2027-01-02T00:00Z", account_reset_at: null }];
  assert.equal((await payment.GET(request("/api/user/payment-state?email=buyer@example.invalid"))).status, 401);
  const result = await payment.GET(request("/api/user/payment-state?email=buyer@example.invalid", { cookie: owner }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).hasPaidBundlePayment, true);
  assert.equal((await payment.GET(request("/api/user/payment-state?email=other@example.invalid", { cookie: owner }))).status, 401);
});

test("password setup requires payment ownership and is closed to users who already set a password", async () => {
  db = memoryDb();
  db.tables.users = [{ id: "buyer", email: "buyer@example.invalid", password_hash: null }];
  db.tables.payments = [{ id: "order", user_id: "buyer", customer_email: "buyer@example.invalid",
    payment_status: "paid", fulfilled_at: "2027-01-02T00:00Z", account_reset_at: null }];
  const body = { anonId: "buyer", email: "buyer@example.invalid", password: "FixturePassword123!" };
  const setup = cookie => register.POST(request("/api/auth/register", { method: "POST", cookie, body }));
  assert.equal((await setup("")).status, 403);
  assert.equal((await setup("ar_access=1")).status, 403);
  assert.equal((await setup("ar_main_checkout_owner=" + createCheckoutSession("buyer"))).status, 403);
  assert.equal((await setup(owner.replace(createCheckoutSession("order:order"), createCheckoutSession("order:different")))).status, 403);
  const response = await setup(owner);
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.ok(response.cookies.get("ar_report_session"));
  assert.equal((await setup(owner)).status, 409);
  assert.equal(session.POST(request("/api/session", { method: "POST" })).status, 401);
});

test("account records match signed owner and expose only screened fields", async t => {
  const context = table => ({ params: Promise.resolve({ table }) });
  let reads = 0;
  t.mock.method(global, "fetch", async (url, options) => {
    reads++;
    assert.equal(url.pathname, "/rest/v1/users");
    assert.equal(url.searchParams.get("id"), "eq.buyer");
    assert.ok(!url.searchParams.get("select").includes("password_hash"));
    assert.equal(options.cache, "no-store");
    return Response.json([{ id: "buyer", name: "Buyer" }]);
  });
  assert.equal((await records.GET(request("/api/account/records/users?select=*", { cookie: owner }), context("users"))).status, 401);
  assert.equal((await records.GET(request("/api/account/records/users?id=eq.other", { cookie: signed }), context("users"))).status, 403);
  assert.equal((await records.GET(request("/api/account/records/users?select=password_hash", { cookie: signed }), context("users"))).status, 400);
  assert.equal((await records.PATCH(request("/api/account/records/users?id=eq.buyer", {
    method: "PATCH", cookie: signed, body: { coins: 100 },
  }), context("users"))).status, 400);
  const response = await records.GET(request("/api/account/records/users?select=*&id=eq.buyer", { cookie: signed }), context("users"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ id: "buyer", name: "Buyer" }]);
  assert.equal(reads, 1);
});

test("migrations deny browser privileges and consume email challenges once", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role;
      create table public.users(id text primary key, coins int, password_hash text, updated_at timestamptz);
      create table public.palm_readings(id text primary key);`);
    const lockdown = fs.readFileSync(path.join(base, "supabase/migrations/20270102101000_restrict_customer_tables.sql"), "utf8");
    for (const table of [...lockdown.matchAll(/public\.([a-z_]+)/g)].map(m => m[1])) {
      await pg.exec(`create table if not exists public.${table}(id text primary key); grant all on public.${table} to anon, authenticated, service_role;`);
    }
    for (const file of ["20270102100000_customer_email_challenges.sql", "20270102100500_customer_account_operations.sql"]) {
      await pg.exec(fs.readFileSync(path.join(base, "supabase/migrations", file), "utf8"));
    }
    await pg.exec(lockdown);
    const scalar = async (sql, args = []) => Object.values((await pg.query(sql, args)).rows[0])[0];
    assert.equal(await scalar("select has_any_column_privilege('anon','public.users','SELECT')"), false);
    assert.equal(await scalar("select has_table_privilege('authenticated','public.payments','UPDATE')"), false);
    assert.equal(await scalar("select has_table_privilege('service_role','public.users','SELECT')"), true);
    assert.equal(await scalar("select has_function_privilege('anon','public.consume_customer_email_challenge(text,text,text)','EXECUTE')"), false);
    await pg.exec(`insert into public.customer_email_challenges values ('fixture@example.invalid','signin','digest',now()+interval '5 min',0);`);
    const verify = digest => scalar("select public.consume_customer_email_challenge('fixture@example.invalid','signin',$1)", [digest]);
    assert.equal(await verify("digest"), true);
    assert.equal(await verify("digest"), false);
    await pg.exec(`insert into public.customer_email_challenges values ('fixture@example.invalid','signin','digest',now()+interval '5 min',0);`);
    for (let attempt = 0; attempt < 5; attempt++) assert.equal(await verify("incorrect"), false);
    assert.equal(await verify("digest"), false);
    const limit = () => scalar("select public.take_customer_auth_attempt('test','fixture',2,900)");
    assert.equal(await limit(), true);
    assert.equal(await limit(), true);
    assert.equal(await limit(), false);
  } finally { await pg.close(); }
});
