const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
require("ts-node").register({
  transpileOnly: true,
  compilerOptions: {
    module: "CommonJS",
    moduleResolution: "node",
    jsx: "react-jsx",
  },
});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...args) {
  return resolve.call(
    this,
    name.startsWith("@/")
      ? path.join(__dirname, "../src", name.slice(2))
      : name,
    parent,
    ...args,
  );
};
const catalog = require("../src/lib/astro-map/catalog");
function fullAnswers() {
  return Object.fromEntries(
    catalog.quizSteps
      .filter((s) => s.kind !== "info")
      .map((s) => [
        s.id,
        s.kind === "multi"
          ? [s.options[0]]
          : s.options
            ? s.options[0]
            : {
                birthDate: "1990-06-15",
                birthTime: "10:30",
                birthPlace: "New York, NY, United States",
                name: "Taylor",
              }[s.id],
      ]),
  );
}
test("complete quiz validates real adult dates, all options, time and multi-select limits", () => {
  const a = fullAnswers();
  assert.equal(catalog.completeAnswers(catalog.sanitizeAnswers(a)), true);
  for (const change of [
    { birthDate: "2026-02-31" },
    { birthDate: "2020-01-01" },
    { birthTime: "25:00" },
    { goals: [] },
    { goals: ["Career advancement", "Career advancement"] },
    { gender: "invalid" },
  ])
    assert.equal(
      catalog.completeAnswers(catalog.sanitizeAnswers({ ...a, ...change })),
      false,
      JSON.stringify(change),
    );
  assert.equal(
    catalog.completeAnswers(
      catalog.sanitizeAnswers({ ...a, birthTime: "unknown" }),
    ),
    true,
  );
  assert.equal(catalog.ASTRO_MAP_PRICE, 3700);
  assert.equal(
    catalog.sanitizeAnswers({ ...a, attacker: "bad" }).attacker,
    undefined,
  );
});
test("workspace routing and dashboard cards are isolated from all existing staff scopes", () => {
  const {
    workspaceForPath,
    canAccess,
  } = require("../src/lib/admin-workspaces");
  const { DASHBOARD_GROUPS } = require("../src/lib/admin-dashboard-layout");
  const scope = {
    id: "Staff",
    name: "Staff",
    isAdministrator: false,
    workspaces: ["us-soulmate", "us-main", "astrorekha", "soulmate"],
  };
  for (const url of [
    "/admin/us-astro-map/orders",
    "/api/admin/us-astro-map",
    "/admin/us-astro-map/profit",
  ]) {
    assert.equal(workspaceForPath(url), "us-astro-map");
    assert.equal(canAccess(scope, workspaceForPath(url)), false);
  }
  const group = DASHBOARD_GROUPS.find((g) => g.id === "us-astro-map");
  assert.equal(group.cards.length, 4);
  assert.ok(
    group.cards.every(
      (c) =>
        c.scope === "us-astro-map" && c.href.startsWith("/admin/us-astro-map/"),
    ),
  );
});
test("signed payment verifies the exact Astro Map order, amount, currency and captured charge", () => {
  const {
    verifiedPayment,
    validReceipt,
    receiptCookie,
  } = require("../src/lib/astro-map/payments");
  process.env.US_SOULMATE_RECEIPT_SECRET = "x".repeat(40);
  const order = {
    id: "us_am_" + "a".repeat(20),
    stripe_session_id: "cs_map",
    amount_cents: 3700,
    payment_mode: "live",
  };
  const good = {
    id: "cs_map",
    ui_mode: "elements",
    mode: "payment",
    status: "complete",
    client_reference_id: order.id,
    metadata: { funnel: "us_astro_map", order_id: order.id },
    currency: "usd",
    amount_total: 3700,
    livemode: true,
    payment_status: "paid",
    payment_intent: {
      id: "pi_map",
      status: "succeeded",
      currency: "usd",
      amount_received: 3700,
      livemode: true,
      metadata: { funnel: "us_astro_map", order_id: order.id },
      latest_charge: {
        id: "ch_map",
        paid: true,
        captured: true,
        currency: "usd",
        amount: 3700,
        created: Math.floor(Date.now() / 1000) - 10,
      },
    },
  };
  assert.equal(verifiedPayment(order, good).payment_status, "paid");
  for (const change of [
    { amount_total: 1 },
    { currency: "inr" },
    { livemode: false },
    { id: "cs_other" },
    { metadata: { funnel: "us_soulmate_standalone", order_id: order.id } },
    { payment_intent: { ...good.payment_intent, amount_received: 1 } },
    {
      payment_intent: {
        ...good.payment_intent,
        latest_charge: {
          ...good.payment_intent.latest_charge,
          captured: false,
        },
      },
    },
  ])
    assert.throws(() => verifiedPayment(order, { ...good, ...change }));
  assert.equal(
    verifiedPayment(order, {
      ...good,
      payment_status: "unpaid",
      status: "expired",
    }).payment_status,
    "failed",
  );
  const cookie = receiptCookie(order.id);
  assert.equal(validReceipt(order.id, cookie.value), true);
  assert.equal(validReceipt("us_am_" + "b".repeat(20), cookie.value), false);
  assert.equal(validReceipt("us_sm_" + "a".repeat(20), cookie.value), false);
  assert.equal(cookie.httpOnly, true);
});
test("main attribution middleware never writes main or soulmate cookies for Astro Map", async () => {
  const { NextRequest } = require("next/server"),
    { middleware } = require("../src/middleware");
  const result = await middleware(
    new NextRequest(
      "https://astrorekha.com/us/astro-map?utm_source=facebook&utm_campaign=Map",
    ),
  );
  const cookies = result.cookies.getAll();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((c) => c.name.startsWith("ar_us_astro_map_utm_")));
});
test("database: isolation, snapshot immutability, approval, delivery leases, invoices, reporting and permissions", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table admins(id text primary key,password_hash text);create table admin_workspace_members(admin_id text primary key,is_administrator boolean default false,active boolean default true,workspaces text[] not null default '{}',updated_at timestamptz default now(),constraint admin_workspace_members_workspaces_check check(workspaces <@ array['astrorekha','us-main','soulmate','us-soulmate','operations']::text[]));create table admin_access_audit(actor_id text,target_id text,before_state jsonb,after_state jsonb);insert into admins values('Anay','fixture'),('Staff','fixture');insert into admin_workspace_members(admin_id,is_administrator,workspaces)values('Anay',true,'{}'),('Staff',false,array['us-soulmate']);create table payments(id text);create table us_soulmate_orders(id text);create table us_main_orders(id text);insert into payments values('existing');insert into us_soulmate_orders values('existing');insert into us_main_orders values('existing');`,
    );
    await db.exec(
      fs.readFileSync(
        path.join(
          __dirname,
          "../supabase/migrations/20261214120000_us_astro_map.sql",
        ),
        "utf8",
      ),
    );
    await db.exec(
      fs.readFileSync(
        path.join(
          __dirname,
          "../supabase/migrations/20261214153000_us_astro_map_automation.sql",
        ),
        "utf8",
      ),
    );
    const q = async (sql, values = []) => (await db.query(sql, values)).rows;
    const sid = "11111111-1111-4111-8111-111111111111",
      id = "us_am_" + "a".repeat(20),
      other = "us_am_" + "b".repeat(20);
    await q(
      "insert into us_astro_map_sessions(id,token_hash,environment,created_at,attribution)values($1,$2,'production','2026-12-14T02:00:00Z',$3)",
      [
        sid,
        "a".repeat(64),
        JSON.stringify({
          lastTouch: { utm_source: "facebook", utm_campaign: "Map" },
        }),
      ],
    );
    await q(
      "insert into us_astro_map_events(session_id,event)values($1,'landing'),($1,'quiz_started')",
      [sid],
    );
    const insert = async (order, key, env = "production") =>
      q(
        "insert into us_astro_map_orders(id,session_id,checkout_key,checkout_fingerprint,customer_name,customer_email,answers,amount_cents,payment_mode,environment,created_at)values($1,$2,$3,'fingerprint','Taylor','test@example.invalid',$4,3700,'live',$5,'2026-12-14T02:00:00Z')",
        [order, sid, key, JSON.stringify(fullAnswers()), env],
      );
    await insert(id, "22222222-2222-4222-8222-222222222222");
    await assert.rejects(
      q("select approve_us_astro_map_order($1,'Anay','')", [id]),
    );
    await assert.rejects(
      q("update us_astro_map_orders set amount_cents=1 where id=$1", [id]),
    );
    await assert.rejects(
      q(
        "update us_astro_map_orders set customer_email='other@example.invalid' where id=$1",
        [id],
      ),
    );
    await q(
      "update us_astro_map_orders set stripe_session_id='cs_a',stripe_payment_id='pi_a',stripe_charge_id='ch_a',payment_status='paid',paid_at='2026-12-14T03:00:00Z',delivery_due_at='2026-12-15T03:00:00Z' where id=$1",
      [id],
    );
    await q(
      "update us_astro_map_orders set payment_status='paid' where id=$1",
      [id],
    );
    assert.equal(
      (await q("select count(*)::int n from us_astro_map_invoices"))[0].n,
      1,
    );
    assert.equal(
      (await q("select count(*)::int n from us_astro_map_deliveries"))[0].n,
      2,
    );
    await assert.rejects(
      q("update us_astro_map_orders set payment_status='failed' where id=$1", [
        id,
      ]),
    );
    await assert.rejects(
      q("delete from us_astro_map_invoices where order_id=$1", [id]),
    );
    await assert.rejects(
      q("select approve_us_astro_map_order($1,'Anay','')", [id]),
    );
    await q("select register_us_astro_map_asset($1,$2,$3,100,'Anay')", [
      id,
      id + "/report.pdf",
      "b".repeat(64),
    ]);
    await q("select approve_us_astro_map_order($1,'Anay','Reviewed')", [id]);
    await assert.rejects(
      q("select register_us_astro_map_asset($1,$2,$3,100,'Anay')", [
        id,
        id + "/replacement.pdf",
        "c".repeat(64),
      ]),
    );
    await q(
      "update us_astro_map_deliveries set scheduled_at=now()-interval '1 minute' where order_id=$1",
      [id],
    );
    const first = await q("select * from claim_us_astro_map_delivery()"),
      second = await q("select * from claim_us_astro_map_delivery()");
    assert.equal(first.length, 1);
    assert.equal(second.length, 1);
    assert.notEqual(first[0].id, second[0].id);
    assert.equal(
      (await q("select * from claim_us_astro_map_delivery()")).length,
      0,
    );
    await q(
      "update us_astro_map_deliveries set lease_until=now()-interval '1 minute' where id=$1",
      [first[0].id],
    );
    await q("select * from claim_us_astro_map_delivery()");
    assert.equal(
      (
        await q("select status from us_astro_map_deliveries where id=$1", [
          first[0].id,
        ])
      )[0].status,
      "needs_review",
    );
    await insert(other, "33333333-3333-4333-8333-333333333333", "preview");
    await q(
      "update us_astro_map_orders set stripe_session_id='cs_b',stripe_payment_id='pi_b',stripe_charge_id='ch_b',payment_status='paid',paid_at='2026-12-14T03:00:00Z',delivery_due_at='2026-12-15T03:00:00Z' where id=$1",
      [other],
    );
    let report = (
      await q(
        "select us_astro_map_dashboard('2026-12-14','2026-12-14') as value",
      )
    )[0].value;
    assert.equal(report.gross, 3700);
    assert.equal(report.paidOrders, 1);
    assert.equal(report.visits, 1);
    assert.equal(report.daily[0].profit, null);
    assert.equal(report.stages.quiz_started, 1);
    await q(
      "update us_astro_map_orders set stripe_fee_cents=137,refunded_cents=500 where id=$1",
      [id],
    );
    await q(
      "insert into us_astro_map_costs(day,ad_spend_cents,fulfillment_cents,updated_by)values('2026-12-14',500,100,'Anay')",
    );
    report = (
      await q(
        "select us_astro_map_dashboard('2026-12-14','2026-12-14') as value",
      )
    )[0].value;
    assert.equal(report.daily[0].profit, 2463);
    assert.equal(report.refunds, 500);
    await q(
      "select set_admin_workspace_access('Anay','Staff',true,array['us-astro-map'])",
    );
    assert.deepEqual(
      (
        await q(
          "select workspaces from admin_workspace_members where admin_id='Staff'",
        )
      )[0].workspaces,
      ["us-astro-map"],
    );
    for (const table of ["payments", "us_soulmate_orders", "us_main_orders"])
      assert.equal((await q(`select count(*)::int n from ${table}`))[0].n, 1);
    // Automatic generation is paid/live-only and finalization atomically queues exactly one report.
    assert.equal(
      (
        await q(
          "select count(*)::int n from us_astro_map_report_jobs where order_id=$1",
          [other],
        )
      )[0].n,
      0,
    );
    const automatic = "us_am_" + "c".repeat(20);
    await insert(automatic, "44444444-4444-4444-8444-444444444444");
    await q(
      "update us_astro_map_orders set stripe_session_id='cs_auto',stripe_payment_id='pi_auto',stripe_charge_id='ch_auto',payment_status='paid',paid_at=now(),delivery_due_at=now()+interval '24 hours' where id=$1",
      [automatic],
    );
    let job = (await q("select * from claim_us_astro_map_report()"))[0];
    assert.equal(job.order_id, automatic);
    assert.equal(
      (await q("select * from claim_us_astro_map_report()")).length,
      0,
    );
    await assert.rejects(
      q("select finish_us_astro_map_report($1,$2,$3,$4,12000)", [
        automatic,
        job.lease_id,
        automatic + "/generated-" + "a".repeat(64) + ".pdf",
        "a".repeat(64),
      ]),
    );
    await q(
      "update us_astro_map_report_jobs set lease_until=now()-interval '1 second' where order_id=$1",
      [automatic],
    );
    const resumed = (await q("select * from claim_us_astro_map_report()"))[0];
    assert.notEqual(resumed.lease_id, job.lease_id);
    await q(
      "update us_astro_map_report_jobs set stage='pdf',checkpoint=$2 where order_id=$1",
      [automatic, JSON.stringify({ report: { version: 1 } })],
    );
    const finish = (lease) =>
      q("select finish_us_astro_map_report($1,$2,$3,$4,12000)", [
        automatic,
        lease,
        automatic + "/generated-" + "a".repeat(64) + ".pdf",
        "a".repeat(64),
      ]);
    await assert.rejects(finish(job.lease_id));
    await q("update us_astro_map_orders set refunded_cents=1 where id=$1", [
      automatic,
    ]);
    await assert.rejects(finish(resumed.lease_id));
    await q("update us_astro_map_orders set refunded_cents=0 where id=$1", [
      automatic,
    ]);
    await finish(resumed.lease_id);
    await assert.rejects(finish(resumed.lease_id));
    assert.equal(
      (
        await q(
          "select status from us_astro_map_report_jobs where order_id=$1",
          [automatic],
        )
      )[0].status,
      "ready",
    );
    assert.equal(
      (
        await q("select reviewed_by from us_astro_map_orders where id=$1", [
          automatic,
        ])
      )[0].reviewed_by,
      "astro-map-automation",
    );
    assert.equal(
      (
        await q(
          "select count(*)::int n from us_astro_map_deliveries where order_id=$1 and kind='report' and scheduled_at<=now()",
          [automatic],
        )
      )[0].n,
      1,
    );
    await db.exec("set role anon");
    await assert.rejects(q("select * from us_astro_map_orders"));
    await assert.rejects(
      q("select us_astro_map_dashboard('2026-12-14','2026-12-14')"),
    );
    await assert.rejects(q("select * from claim_us_astro_map_delivery()"));
    await assert.rejects(q("select * from us_astro_map_report_jobs"));
    await assert.rejects(q("select * from claim_us_astro_map_report()"));
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("checkout rejects preview and cross-origin requests; server owns price and duplicate order identity", async (t) => {
  const { NextRequest } = require("next/server");
  const server = require("../src/lib/astro-map/server");
  const payments = require("../src/lib/astro-map/payments");
  const { POST } = require("../src/app/api/us/astro-map/checkout/route");
  let session = {
    id: "11111111-1111-4111-8111-111111111111",
    answers: fullAnswers(),
    customer_email: "qa@example.invalid",
    environment: "preview",
    attribution: {},
  };
  let stored,
    checkoutCalls = 0,
    duplicate = false,
    fingerprintChanged = false;
  t.mock.method(server, "readSession", async () => session);
  t.mock.method(
    require("../src/lib/us-soulmate-stripe"),
    "stripeCheckoutConfig",
    () => ({ mode: "live" }),
  );
  t.mock.method(payments, "createCheckout", async (order) => {
    checkoutCalls++;
    assert.equal(order.amount_cents, 3700);
    return { receiptUrl: payments.receiptPath(order.id), amount: 3700 };
  });
  t.mock.method(server, "database", () => ({
    from(table) {
      assert.ok(["us_astro_map_orders", "us_astro_map_events"].includes(table));
      let insert = false;
      return {
        insert(value) {
          insert = true;
          if (!duplicate) stored = value;
          return this;
        },
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async single() {
          return insert && duplicate
            ? { error: { code: "23505" } }
            : {
                data: fingerprintChanged
                  ? { ...stored, checkout_fingerprint: "changed" }
                  : stored,
              };
        },
        async upsert() {
          return { error: null };
        },
      };
    },
  }));
  const req = (origin = "https://astrorekha.com") =>
    new NextRequest("https://astrorekha.com/api/us/astro-map/checkout", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        checkoutKey: "22222222-2222-4222-8222-222222222222",
        amount: 1,
        email: "attacker@example.invalid",
      }),
    });
  assert.equal((await POST(req("https://evil.example"))).status, 403);
  assert.equal((await POST(req())).status, 409);
  assert.equal(checkoutCalls, 0);
  session.environment = "production";
  let response = await POST(req());
  assert.equal(response.status, 200);
  assert.equal(stored.customer_email, session.customer_email);
  assert.equal(stored.amount_cents, 3700);
  assert.ok(
    response.cookies.getAll().every((c) => c.name.startsWith("ar_am_receipt_")),
  );
  const firstId = stored.id;
  duplicate = true;
  response = await POST(req());
  assert.equal(response.status, 200);
  assert.equal(stored.id, firstId);
  fingerprintChanged = true;
  assert.equal((await POST(req())).status, 409);
  assert.equal(checkoutCalls, 2);
  session = null;
  assert.equal((await POST(req())).status, 400);
});

test("shared webhook verifies signatures before routing Astro Map and preserves soulmate routing", async (t) => {
  const { NextRequest } = require("next/server");
  const stripe = require("../src/lib/us-soulmate-stripe");
  const map = require("../src/lib/astro-map/payments");
  const { POST } = require("../src/app/api/us/soulmate/payment/webhook/route");
  let valid = false,
    mapCalls = 0,
    soulmateCalls = 0;
  t.mock.method(stripe, "verifyStripeSignature", () => valid);
  t.mock.method(map, "handleAstroMapWebhook", async (session) => {
    mapCalls++;
    return session.metadata.funnel === "us_astro_map";
  });
  t.mock.method(stripe, "getSoulmateOrder", async () => ({
    stripe_session_id: "cs_fixture",
  }));
  t.mock.method(stripe, "reconcileSoulmateOrder", async () => {
    soulmateCalls++;
  });
  const req = (funnel) =>
    new NextRequest("https://astrorekha.com/api/us/soulmate/payment/webhook", {
      method: "POST",
      body: JSON.stringify({
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_fixture",
            metadata: { funnel, order_id: "fixture" },
          },
        },
      }),
    });
  assert.equal((await POST(req("us_astro_map"))).status, 400);
  assert.equal(mapCalls, 0);
  valid = true;
  assert.equal((await POST(req("us_astro_map"))).status, 200);
  assert.equal(soulmateCalls, 0);
  assert.equal((await POST(req("us_soulmate_standalone"))).status, 200);
  assert.equal(soulmateCalls, 1);
});

test("email worker checkpoints ambiguous sends and never retries them blindly", async (t) => {
  const server = require("../src/lib/astro-map/server");
  const payments = require("../src/lib/astro-map/payments");
  const { runDeliveries } = require("../src/lib/astro-map/delivery");
  const previous = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
  };
  process.env.VERCEL_ENV = "production";
  process.env.BREVO_API_KEY = "fixture";
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const job = {
    id: "11111111-1111-4111-8111-111111111111",
    order_id: "us_am_" + "c".repeat(20),
    kind: "confirmation",
    lease_id: "lease",
  };
  let claimed = false,
    requests = 0;
  const patches = [];
  t.mock.method(payments, "getOrder", async () => ({
    id: job.order_id,
    payment_status: "paid",
    environment: "production",
    payment_mode: "live",
    refunded_cents: 0,
    customer_name: "QA",
    customer_email: "qa@example.invalid",
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name) {
      assert.equal(name, "claim_us_astro_map_delivery");
      if (claimed) return { data: [] };
      claimed = true;
      return { data: [job] };
    },
    from(table) {
      return {
        select() {
          return this;
        },
        in() {
          return this;
        },
        order() {
          return this;
        },
        async limit() {
          return { data: [] };
        },
        eq() {
          return this;
        },
        update(patch) {
          patches.push(patch);
          return this;
        },
        then(resolve) {
          resolve({ error: null });
        },
        async single() {
          assert.equal(table, "us_astro_map_invoices");
          return {
            data: {
              number: "ARAM-FIXTURE",
              issued_at: new Date().toISOString(),
              snapshot: {
                name: "QA",
                email: "qa@example.invalid",
                amount_cents: 3700,
              },
            },
          };
        },
      };
    },
  }));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(JSON.parse(options.body).to[0].email, "qa@example.invalid");
    requests++;
    throw new Error("timeout after submission");
  });
  const first = await runDeliveries();
  assert.equal(first.failures, 1);
  assert.equal(patches.at(-1).status, "needs_review");
  await runDeliveries();
  assert.equal(requests, 1);
});

test("calculated report includes all planetary angles, accurate segment distances and explicit unknown-time limits", async () => {
  const {
    buildMapReport,
    lineDistance,
  } = require("../src/lib/astro-map/report");
  const { renderMapReport } = require("../src/lib/astro-map/report-pdf");
  const raw = require("./fixtures/astro-map-provider.json");
  const birth = {
    year: 1990,
    month: 6,
    day: 15,
    hour: 10,
    minute: 30,
    place: "New York, USA",
    latitude: 40.7128,
    longitude: -74.006,
    timezone: -4,
  };
  const report = buildMapReport(raw, birth, fullAnswers());
  assert.equal(report.lines.length, 40);
  assert.ok(report.cityHighlights.length > 0);
  assert.ok(report.cityHighlights.every((c) => c.distanceKm <= 700));
  assert.equal(
    lineDistance(12, 0, {
      points: [
        { lat: 0, lng: 0 },
        { lat: 30, lng: 0 },
      ],
    }),
    0,
  );
  assert.equal(
    lineDistance(0, 180, {
      points: [
        { lat: 0, lng: 170 },
        { lat: 0, lng: -170 },
      ],
    }),
    0,
  );
  const unknown = buildMapReport(raw, birth, {
    ...fullAnswers(),
    birthTime: "unknown",
  });
  assert.equal(unknown.approximate, true);
  assert.deepEqual(unknown.cityHighlights, []);
  assert.throws(
    () =>
      buildMapReport({ lines: raw.lines.slice(0, 1) }, birth, fullAnswers()),
    /Incomplete/,
  );
  for (const r of [report, unknown]) {
    const pdf = await renderMapReport(r, "us_am_" + "d".repeat(20));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdf.length > 5000 && pdf.length < 3145728);
  }
});

test("automatic worker resumes saved calculations after storage failure, validates private bytes, and never emails from preview", async (t) => {
  const server = require("../src/lib/astro-map/server"),
    payments = require("../src/lib/astro-map/payments");
  const { runReportGeneration } = require("../src/lib/astro-map/report-worker");
  const previous = {};
  for (const [k, v] of Object.entries({
    VERCEL_ENV: "production",
    ASTRO_ENGINE_URL: "https://engine.example.invalid",
    ASTROLOGY_API: "fixture",
  })) {
    previous[k] = process.env[k];
    process.env[k] = v;
  }
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  let job = {
      order_id: "us_am_" + "e".repeat(20),
      lease_id: "lease1",
      stage: "birth",
      checkpoint: {},
      attempts: 1,
      status: "queued",
    },
    finished = false,
    failUpload = true,
    calls = 0;
  const files = new Map();
  t.mock.method(payments, "getOrder", async () => ({
    id: job.order_id,
    environment: "production",
    payment_mode: "live",
    payment_status: "paid",
    refunded_cents: 0,
    review_status: "pending",
    answers: fullAnswers(),
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name, args) {
      if (name === "claim_us_astro_map_report") {
        if (finished) return { data: [] };
        job.status = "running";
        return { data: [JSON.parse(JSON.stringify(job))] };
      }
      assert.equal(name, "finish_us_astro_map_report");
      assert.ok(files.has(args.p_path));
      assert.equal(args.p_size, files.get(args.p_path).length);
      finished = true;
      return { error: null };
    },
    from(table) {
      assert.equal(table, "us_astro_map_report_jobs");
      return {
        update(value) {
          Object.assign(job, value);
          return this;
        },
        eq() {
          return this;
        },
        gt() {
          return this;
        },
        select() {
          return this;
        },
        async single() {
          return { data: { order_id: job.order_id } };
        },
        then(resolve) {
          resolve({ error: null });
        },
      };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, "us-astro-map-reports-private");
        return {
          async download(key) {
            return files.has(key)
              ? { data: new Blob([files.get(key)]) }
              : { error: "not found" };
          },
          async upload(key, bytes) {
            if (failUpload) {
              failUpload = false;
              return { error: "temporary" };
            }
            files.set(key, bytes);
            return { error: null };
          },
        };
      },
    },
  }));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    const b = JSON.parse(options.body);
    if (url.endsWith("/calculate")) {
      assert.equal(b.hour, 10);
      return Response.json({
        success: true,
        chart: {
          birth_data: {
            latitude: 40.7128,
            longitude: -74.006,
            julian_day: 2448058.104167,
          },
        },
      });
    }
    assert.equal(url, "https://json.astrologyapi.com/v1/acg/travel");
    assert.equal(b.tzone, -4);
    assert.equal(b.min, 30);
    return Response.json(require("./fixtures/astro-map-provider.json"));
  });
  assert.equal((await runReportGeneration()).failures, 1);
  assert.equal(job.stage, "pdf");
  assert.ok(job.checkpoint.report);
  assert.equal(calls, 2);
  job.lease_id = "lease2";
  job.attempts++;
  assert.equal((await runReportGeneration()).generated, 1);
  assert.equal(calls, 2);
  assert.equal(files.size, 1);
  assert.equal((await runReportGeneration()).generated, 0);
  process.env.VERCEL_ENV = "preview";
  assert.equal(
    (await runReportGeneration()).skipped,
    "Preview generation disabled",
  );
  assert.equal(calls, 2);
});

test("automatically approved reports attach the verified private PDF and record provider acceptance", async (t) => {
  const crypto = require("node:crypto"),
    server = require("../src/lib/astro-map/server"),
    payments = require("../src/lib/astro-map/payments");
  const { runDeliveries } = require("../src/lib/astro-map/delivery");
  const oldEnv = process.env.VERCEL_ENV,
    oldKey = process.env.BREVO_API_KEY;
  process.env.VERCEL_ENV = "production";
  process.env.BREVO_API_KEY = "fixture";
  t.after(() => {
    if (oldEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = oldEnv;
    if (oldKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = oldKey;
  });
  const id = "us_am_" + "f".repeat(20),
    bytes = Buffer.from("%PDF-fixture-generated-report"),
    patches = [];
  let claimed = false,
    sends = 0;
  t.mock.method(payments, "getOrder", async () => ({
    id,
    payment_status: "paid",
    environment: "production",
    payment_mode: "live",
    refunded_cents: 0,
    review_status: "approved",
    reviewed_by: "astro-map-automation",
    customer_name: "Taylor",
    customer_email: "qa@example.invalid",
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name) {
      assert.equal(name, "claim_us_astro_map_delivery");
      if (claimed) return { data: [] };
      claimed = true;
      return {
        data: [
          {
            id: "fixture-job",
            order_id: id,
            kind: "report",
            lease_id: "lease",
          },
        ],
      };
    },
    from(table) {
      assert.ok(
        ["us_astro_map_deliveries", "us_astro_map_assets"].includes(table),
      );
      return {
        select() {
          return this;
        },
        in() {
          return this;
        },
        order() {
          return this;
        },
        async limit() {
          return { data: [] };
        },
        eq() {
          return this;
        },
        update(v) {
          patches.push(v);
          return this;
        },
        then(resolve) {
          resolve({ error: null });
        },
        async single() {
          return {
            data: {
              storage_path: id + "/generated-fixture.pdf",
              size_bytes: bytes.length,
              sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
            },
          };
        },
      };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, "us-astro-map-reports-private");
        return {
          async download(file) {
            assert.ok(file.startsWith(id + "/"));
            return { data: new Blob([bytes]) };
          },
        };
      },
    },
  }));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    const body = JSON.parse(options.body);
    assert.equal(body.to[0].email, "qa@example.invalid");
    assert.equal(body.attachment[0].content, bytes.toString("base64"));
    assert.ok(body.tags.includes("us_astro_map"));
    sends++;
    return Response.json({ messageId: "fixture-provider-id" });
  });
  assert.equal((await runDeliveries()).sent, 1);
  assert.equal(sends, 1);
  assert.equal(patches.at(-1).status, "accepted");
  assert.equal(patches.at(-1).provider_message_id, "fixture-provider-id");
  await runDeliveries();
  assert.equal(sends, 1);
});
