const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  Module = require("node:module");
require("ts-node").register({
  transpileOnly: true,
  compilerOptions: { module: "CommonJS", moduleResolution: "node" },
});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  return resolve.call(
    this,
    name.startsWith("@/")
      ? path.join(__dirname, "../src", name.slice(2))
      : name,
    parent,
    ...rest,
  );
};
const { policy, profile } = require("../src/lib/team-analytics/policy");
const {
  parse,
  aggregate,
  dimensions,
} = require("../src/lib/team-analytics/report");
const {
  joinCampaigns,
  report,
} = require("../src/lib/team-analytics/performance");
const { generate, digest } = require("../src/lib/team-analytics/auth");
const { rest, mcp } = require("../src/lib/team-analytics/http");
const grant = policy({ role: "administrator", protocols: ["rest", "mcp"] });
const day = { start: "2026-12-17", end: "2026-12-17", funnel: "astrorekha" };
const narrow = policy({
  role: "developer",
  funnels: ["astrorekha"],
  channels: ["meta"],
  protocols: ["rest"],
});
const fb = {
  utm_source: "fb",
  utm_medium: "paid",
  meta_campaign_id: "12345678",
  meta_ad_id: "456789",
  email: "private@example.invalid",
  utm_term: "private@example.invalid",
};
test("all role boundaries, strict inputs, empty permissions and dates", async () => {
  assert.equal(grant.funnels.length, 5);
  assert.throws(() => policy({ ...narrow, role: "toString" }));
  assert.throws(() => profile({ ...narrow, name: "abc", email: "invalid" }));
  assert.throws(() => policy({ ...narrow, channels: [] }));
  for (const fields of [
    { source: "google" },
    { report: "profit" },
    { report: "campaigns", source: "meta" },
    { group: "product" },
    { funnel: "us-main" },
    { offset: 1.2 },
    { end: "2026-12-32" },
    { end: "2027-01-17" },
    { select: "*" },
    { source: "other" },
  ])
    assert.throws(() => parse({ ...day, ...fields }, narrow));
  await assert.rejects(
    report(
      {},
      { ...narrow, role: "analyst" },
      { ...day, report: "profit", source: "meta" },
    ),
    (e) => e.status === 403,
  );
  assert.deepEqual(
    parse({ ...day, report: "profit", source: "meta" }, grant).allowed,
    ["meta", "other"],
  );
  assert.throws(() =>
    parse({ ...day, report: "profit" }, { ...narrow, role: "media_buyer" }),
  );
});
test("developer responses cannot expose money, other sources or personal fields", () => {
  const q = parse({ ...day, group: "utm" }, narrow),
    a = aggregate(q);
  a.add(fb, q.from, "visits", "1");
  a.add({ ...fb, utm_source: "google" }, q.from, "visits", "2");
  const result = a.result();
  assert.equal(result.totals.visits, 1);
  assert.doesNotMatch(
    JSON.stringify(result),
    /private|email|received|orders|refund|Minor|session/i,
  );
});
test("stage and financial identities are independent, groups reconcile across five funnels", () => {
  for (const funnel of grant.funnels)
    for (const group of [
      "summary",
      "day",
      "product",
      "hour",
      "campaign",
      "adset",
      "ad",
      "utm",
    ]) {
      const q = parse({ ...day, funnel, group }, grant),
        a = aggregate(q);
      for (let i = 0; i < 2; i++) {
        for (const stage of ["visits", "started", "checkout"])
          a.add(fb, q.from, stage, "session");
        a.add(fb, q.from, "sale", "T1", 118);
        a.add(fb, q.from, "refund", "R1", 18);
      }
      a.add({ ...fb, utm_source: "google" }, q.from, "sale", "T2", 200);
      a.add(fb, q.until, "sale", "outside", 999);
      a.add(
        { ...fb, is_internal_order: true },
        q.from,
        "sale",
        "internal",
        900,
      );
      const r = a.result();
      assert.equal(r.totals.netMinor, 300);
      assert.equal(r.totals.orders, 2);
      if (group !== "product") assert.equal(r.totals.visits, 1);
      for (const field of ["orders", "netMinor", "refundsMinor"])
        assert.equal(
          r.rows.reduce((t, x) => t + x[field], 0),
          r.totals[field],
        );
    }
});
test("one touch, one channel and exact identifiers only", () => {
  const d = dimensions(
    {
      ...fb,
      last_touch: {
        url: "https://astrorekha.com/discover?utm_source=google&utm_medium=cpc&gad_campaignid=1234567&adgroupid=7654321&creative=998877",
      },
    },
    false,
  );
  assert.deepEqual(
    [d.source, d.campaignId, d.adsetId, d.adId],
    ["google", "1234567", "7654321", "998877"],
  );
  const ad = {
    campaignId: "1234567",
    spendInr: 10,
    impressions: 100,
    clicks: 10,
  };
  const stats = [
    { campaignId: "1234567", orders: 2, netMinor: 2500 },
    { campaignId: null, orders: 1, netMinor: 100 },
  ];
  assert.throws(() => joinCampaigns([ad, ad], stats));
  const r = joinCampaigns([ad], stats);
  assert.equal(r.rows[0].roas, 2.5);
  assert.equal(r.rows[1].spendMinor, null);
});
test("invalid auth and cross-origin requests rejected before DB access", async () => {
  assert.equal(
    (await rest(new Request("https://test/api?token=" + generate()))).status,
    401,
  );
  assert.equal(
    (
      await mcp(
        new Request("https://test/api", {
          method: "POST",
          headers: { origin: "https://other" },
        }),
      )
    ).status,
    403,
  );
});
test("actual migration, no user table grants, hash only, protocol, throttle, rotate, revoke", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role bypassrls",
    );
    await db.exec(
      fs.readFileSync(
        "supabase/migrations/20261218183000_team_analytics.sql",
        "utf8",
      ),
    );
    const token = generate(),
      hash = digest(token),
      next = digest(generate());
    await db.query(
      "insert into team_analytics_access(name,email,role,funnels,channels,protocols,updated_by,token_hash) values ('QA','q@x.test','developer','{astrorekha}','{meta}','{rest}','qa',$1)",
      [hash],
    );
    const use = async (h, p = "rest") =>
      (await db.query("select team_analytics_use($1,$2) as result", [h, p]))
        .rows[0].result;
    for (const role of ["anon", "authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(db.query("select * from team_analytics_access"));
      await assert.rejects(use(hash));
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    assert.equal(await use(token), null);
    assert.equal(await use(hash, "mcp"), null);
    for (let i = 0; i < 60; i++)
      assert.equal((await use(hash)).role, "developer");
    assert.equal((await use(hash)).limited, true);
    await db.query(
      "update team_analytics_access set token_hash=$1,revision=revision+1,minute_at=null",
      [next],
    );
    assert.equal(await use(hash), null);
    assert.equal((await use(next)).revision, 2);
    await db.exec(
      "update team_analytics_access set revoked_at=now(),token_hash=null",
    );
    assert.equal(await use(next), null);
  } finally {
    await db.close();
  }
});
test("admin-only management, key returned once, rotations and stale updates", async () => {
  const { NextRequest } = require("next/server");
  const { GET, POST } = require("../src/app/api/admin/access/analytics/route");
  const old = global.fetch;
  const original = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:9991";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "mock";
  let isAdministrator = false,
    saved;
  const uuid = "11111111-1111-4111-8111-111111111111";
  global.fetch = async (input, opts) => {
    const u = new URL(input instanceof Request ? input.url : input);
    assert.equal(u.host, "localhost:9991");
    const result = (v) => Response.json(v);
    if (u.pathname.endsWith("/admin_sessions"))
      return result([{ admin_id: "someone", expires_at: "2099-01-01" }]);
    if (u.pathname.endsWith("/admin_workspace_members"))
      return result([
        {
          admin_id: "someone",
          active: true,
          is_administrator: isAdministrator,
          workspaces: [],
        },
      ]);
    assert.ok(u.pathname.endsWith("/team_analytics_access"));
    assert.ok(!u.searchParams.get("select").includes("token_hash"));
    if (
      opts.method === "PATCH" &&
      (u.searchParams.get("revision") !== "eq." + saved.revision ||
        saved.revoked_at)
    )
      return result(null);
    if (opts.method !== "GET")
      saved = { id: uuid, revision: 1, ...saved, ...JSON.parse(opts.body) };
    const record = Object.fromEntries(
      Object.entries(saved).filter(([k]) => k !== "token_hash"),
    );
    return result(opts.method === "GET" ? [record] : record);
  };
  try {
    const request = (payload, origin = "https://test") =>
      new NextRequest("https://test/api/admin/access/analytics", {
        method: payload ? "POST" : "GET",
        headers: {
          origin,
          cookie: "ar_admin_session=" + "a".repeat(64),
          "content-type": "application/json",
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
    const input = {
      ...narrow,
      name: "Demo",
      email: "team@example.invalid",
      action: "create",
    };
    assert.equal((await POST(request(input))).status, 403);
    isAdministrator = true;
    assert.equal((await POST(request(input, "https://other"))).status, 403);
    const res = await POST(request(input));
    assert.equal(res.status, 200);
    const { member, secret } = await res.json();
    assert.equal(saved.token_hash, digest(secret));
    assert.ok(!(await (await GET(request())).text()).includes(secret));
    const update = async (action, revision) =>
      POST(request({ ...member, action, revision }));
    assert.equal((await update("edit", 1)).status, 200);
    assert.equal((await update("edit", 1)).status, 409);
    const second = await (await update("rotate", 2)).json();
    assert.notEqual(second.secret, secret);
    assert.equal(digest(second.secret), saved.token_hash);
    assert.equal((await update("revoke", 3)).status, 200);
    assert.equal(saved.token_hash, null);
    assert.equal((await update("rotate", 4)).status, 409);
  } finally {
    global.fetch = old;
    for (const [name, value] of [
      ["NEXT_PUBLIC_SUPABASE_URL", original.url],
      ["SUPABASE_SERVICE_ROLE_KEY", original.key],
    ])
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});
