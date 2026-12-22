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
test("offer countdown lasts ten minutes, survives reloads, and stays at zero", () => {
  const { offerDeadline, offerSecondsRemaining, formatOfferCountdown } = require("../src/lib/astro-map/offer-countdown");
  const start = 1_800_000_000_000;
  const deadline = offerDeadline(null, start);
  assert.equal(formatOfferCountdown(offerSecondsRemaining(deadline, start)), "10:00");
  const reload = start + 124_000;
  assert.equal(offerDeadline(String(deadline), reload), deadline);
  assert.equal(formatOfferCountdown(offerSecondsRemaining(deadline, reload)), "07:56");
  assert.equal(formatOfferCountdown(offerSecondsRemaining(deadline, deadline - 1)), "00:01");
  for (const now of [deadline, deadline + 1, deadline + 86_400_000]) {
    assert.equal(offerDeadline(String(deadline), now), deadline);
    assert.equal(formatOfferCountdown(offerSecondsRemaining(deadline, now)), "00:00");
  }
  for (const invalid of ["bad", "NaN", "-100", "0", String(start + 999_000)]) {
    assert.equal(offerDeadline(invalid, start), deadline);
  }
});
test("birthplace defaults detect available cities and otherwise stay in the US", () => {
  const { suggestedBirthPlace, DEFAULT_US_PLACE } = require("../src/lib/astro-map/location-default");
  const { GET } = require("../src/app/api/us/astro-map/location/route");
  assert.deepEqual(suggestedBirthPlace(new Headers()), { place: DEFAULT_US_PLACE, source: "fallback" });
  const headers = new Headers({ "x-vercel-ip-city": "San%20Francisco", "x-vercel-ip-country": "US", "x-vercel-ip-country-region": "CA" });
  assert.deepEqual(suggestedBirthPlace(headers), { place: "San Francisco, CA, United States", source: "detected" });
  headers.set("x-vercel-ip-city", "Mumbai");
  headers.set("x-vercel-ip-country", "IN");
  headers.set("x-vercel-ip-country-region", "MH");
  assert.equal(suggestedBirthPlace(headers).place, "Mumbai, MH, India");
  for (const city of ["", "%E0%A4", "%00bad"]) {
    headers.set("x-vercel-ip-city", city);
    assert.equal(suggestedBirthPlace(headers).place, DEFAULT_US_PLACE);
  }
  headers.set("x-vercel-ip-city", "Paris");
  headers.delete("x-vercel-ip-country");
  assert.equal(suggestedBirthPlace(headers).source, "fallback");
  const response = GET({ headers });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("vercel-cdn-cache-control"), "no-store");
});
test("birth-date sections pad, advance, reject invalid values, and handle leap days", () => {
  const { editBirthDatePart: edit, birthDatePartsToIso: iso } = require("../src/lib/astro-map/birth-date-input");
  let result = edit(["", "", ""], 0, "6");
  assert.deepEqual(result, { parts: ["06", "", ""], focus: 1 });
  result = edit(result.parts, 1, "4");
  assert.deepEqual(result, { parts: ["06", "04", ""], focus: 2 });
  result = edit(result.parts, 2, "1990");
  assert.equal(iso(result.parts), "1990-06-04");
  assert.equal(edit(["", "", ""], 0, "1").focus, 0);
  assert.equal(edit(["1", "", ""], 0, "12").focus, 1);
  assert.equal(edit(["12", "", ""], 1, "3").focus, 1);
  assert.equal(edit(["12", "3", ""], 1, "31").focus, 2);
  for (const month of ["00", "13", "60"]) assert.equal(edit(["", "", ""], 0, month), null);
  for (const day of ["00", "32", "60"]) assert.equal(edit(["12", "", ""], 1, day), null);
  assert.equal(edit(["04", "", ""], 1, "31"), null);
  assert.equal(edit(["02", "", "1990"], 1, "29"), null);
  assert.equal(iso(["02", "29", "2000"]), "2000-02-29");
  assert.equal(iso(["02", "29", "1900"]), "");
  assert.deepEqual(edit(["02", "29", "2000"], 2, "2001"), { parts: ["02", "", "2001"], focus: 1 });
  assert.deepEqual(edit(["06", "04", "1990"], 1, ""), { parts: ["06", "", "1990"], focus: 1 });
  assert.equal(iso(["06", "04", "199"]), "");
});
test("birth-date zodiac preview uses Western boundaries, validates dates, and wraps neighbors", () => {
  const { birthDateZodiacPreview, previewSigns } = require("../src/lib/astro-map/zodiac-preview");
  const boundaries = [
    ["03-21", "Aries", "Pisces"], ["04-20", "Taurus", "Aries"],
    ["05-21", "Gemini", "Taurus"], ["06-21", "Cancer", "Gemini"],
    ["07-23", "Leo", "Cancer"], ["08-23", "Virgo", "Leo"],
    ["09-23", "Libra", "Virgo"], ["10-23", "Scorpio", "Libra"],
    ["11-22", "Sagittarius", "Scorpio"], ["12-22", "Capricorn", "Sagittarius"],
    ["01-20", "Aquarius", "Capricorn"], ["02-19", "Pisces", "Aquarius"],
  ];
  for (const year of [1900, 1990, 2000, 2026, 2100]) {
    for (const [monthDay, expected, previousDaySign] of boundaries) {
      const value = `${year}-${monthDay}`;
      const result = birthDateZodiacPreview(value);
      assert.equal(result.current.name, expected);
      const before = new Date(`${value}T12:00:00Z`);
      before.setUTCDate(before.getUTCDate() - 1);
      assert.equal(birthDateZodiacPreview(before.toISOString().slice(0, 10)).current.name, previousDaySign);
      const index = previewSigns.indexOf(result.current);
      assert.equal(result.previous, previewSigns[(index + 11) % 12]);
      assert.equal(result.next, previewSigns[(index + 1) % 12]);
      assert.ok(fs.existsSync(path.join(__dirname, "../public", result.current.image)));
    }
  }
  assert.equal(birthDateZodiacPreview("1990-06-15").current.name, "Gemini");
  assert.equal(birthDateZodiacPreview("1990-01-01").current.name, "Capricorn");
  assert.equal(birthDateZodiacPreview("1990-12-31").current.name, "Capricorn");
  for (const value of ["", "1990-06", "1990-02-30", "1900-02-29", "1990-13-01", "1990-00-15", "1990-06-00", "1899-06-15", "1990-6-15", "not-a-date"])
    assert.equal(birthDateZodiacPreview(value), null);
  assert.equal(birthDateZodiacPreview("2000-02-29").current.name, "Pisces");
});
test("insight pages personalize both copy fields from the relevant answer, independently of agreement", () => {
  const groups = [
    [
      "lifestyleInsight",
      "lifestyle",
      [
        [
          "Vibrant city energy",
          "Cities light you up!",
          "Mercury and Mars",
          "city",
        ],
        [
          "Peaceful coastal living",
          "The ocean calls to your soul",
          "Moon and Neptune",
          "wave",
        ],
        [
          "Mountain serenity",
          "You’re drawn to higher ground",
          "Saturn and Uranus",
          "landscape",
        ],
        [
          "Nature and countryside",
          "Nature is your sanctuary",
          "green spaces",
          "landscape",
        ],
        [
          "Nomadic and adventurous",
          "Your spirit is meant to roam",
          "exploring freely",
          "wave",
        ],
        [
          "Cosmopolitan and cultural",
          "Culture feeds your soul",
          "art, ideas",
          "city",
        ],
      ],
    ],
    [
      "homeInsight",
      "home",
      [
        [
          "Home is where I grew up",
          "Your roots run deep",
          "honoring where you came from",
          "home",
        ],
        [
          "Home is where my loved ones are",
          "Love is your anchor",
          "bonds deepen",
          "home",
        ],
        [
          "Home is wherever I feel at peace",
          "You carry peace within you",
          "how you already feel inside",
          "home",
        ],
        [
          "Home is something I’m still searching for",
          "Your search is about to end",
          "true sense of home",
          "home",
        ],
        [
          "Home is within me",
          "You’ve found the deepest truth",
          "home is a state of being",
          "home",
        ],
      ],
    ],
    [
      "placeInsight",
      "reason",
      [
        [
          "The natural beauty and scenery",
          "You’re drawn to sacred places",
          "landscapes feel deeply aligned",
        ],
        [
          "The energy and pace of the place",
          "You thrive on dynamic energy",
          "movement and momentum",
        ],
        [
          "The calmness and peace",
          "Your soul seeks sanctuary",
          "breathe deeply",
        ],
        [
          "The people and community",
          "Connection is your compass",
          "supportive communities",
        ],
        [
          "Something I can’t quite explain",
          "You’re sensing cosmic alignment",
          "unexplainable feeling",
        ],
        [
          "The opportunities and possibilities",
          "You sense where you can flourish",
          "your talents are valued",
        ],
      ],
    ],
    [
      "feelingInsight",
      "currentFeeling",
      [
        [
          "Happy and comfortable",
          "You’re in a good place!",
          "travel, future plans",
        ],
        [
          "Fine, but something’s missing",
          "You’re sensing something important",
          "intuition speaking",
        ],
        ["Stuck or uninspired", "Change is calling you", "inspiration sparks"],
        [
          "Like I don’t belong here at all",
          "Not everyone belongs where they’re born",
          "Belonging isn’t always given",
        ],
      ],
    ],
    [
      "goalInsight",
      "insight",
      [
        [
          "Where I can grow and feel truly fulfilled",
          "Grow into your fullest self",
          "growth feels natural",
        ],
        [
          "Where I’m most likely to find real love",
          "Let your love blossom in the right place",
          "connection flows",
        ],
        [
          "Where new career opportunities open up",
          "Where opportunities find you",
          "your skills are recognized",
        ],
        [
          "Places that feel right for me to explore",
          "Discover places that energize you",
          "destinations",
        ],
        [
          "Something else",
          "This journey is still for you",
          "all areas of life",
        ],
      ],
    ],
  ];
  for (const [stepId, source, cases] of groups) {
    const step = catalog.quizSteps.find((s) => s.id === stepId);
    const original = { ...step };
    const bodies = new Set();
    for (const [answer, title, phrase, illustration] of cases) {
      for (const wrongPlace of catalog.agreement) {
        const result = catalog.personalizedStep(step, {
          [source]: answer,
          wrongPlace,
        });
        assert.equal(result.title, title);
        assert.ok(result.subtitle.includes(phrase));
        assert.equal(result.id, step.id);
        assert.equal(result.kind, "info");
        assert.equal(
          result.art,
          step.art,
          "changing answers must not change the illustration",
        );
        assert.equal(result.illustration, illustration || step.illustration);
        bodies.add(result.subtitle);
      }
    }
    assert.equal(
      bodies.size,
      cases.length,
      "every answer needs its own description",
    );
    assert.deepEqual(
      step,
      original,
      "personalization must not mutate the shared catalog",
    );
    assert.deepEqual(catalog.personalizedStep(step, {}), original);
    assert.deepEqual(
      catalog.personalizedStep(step, { [source]: "invalid" }),
      original,
    );
    const firstAnswer = cases[0];
    assert.equal(
      catalog.personalizedStep(step, { [source]: firstAnswer[0] }).title,
      firstAnswer[1],
    );
  }
});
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
                birthPlace: "New York, NY, United States",
              }[s.id],
      ]),
  );
}
test("preparation stages pause at each reflection and fill sequentially", () => {
  const { preparationLimit, preparationPercent } = require("../src/lib/astro-map/preparation");
  let progress = 0;
  for (let tick = 0; tick < 400; tick++) progress = Math.min(preparationLimit(0), progress + 1);
  assert.deepEqual([0, 1, 2].map((stage) => preparationPercent(progress, stage)), [70, 0, 0]);
  for (let tick = 0; tick < 400; tick++) progress = Math.min(preparationLimit(1), progress + 1);
  assert.deepEqual([0, 1, 2].map((stage) => preparationPercent(progress, stage)), [100, 50, 0]);
  for (let tick = 0; tick < 400; tick++) progress = Math.min(preparationLimit(2), progress + 1);
  assert.deepEqual([0, 1, 2].map((stage) => preparationPercent(progress, stage)), [100, 100, 100]);
});
test("complete quiz validates adult dates and options without requiring birth time or name", () => {
  const a = fullAnswers();
  assert.equal(catalog.completeAnswers(catalog.sanitizeAnswers(a)), true);
  for (const change of [
    { birthDate: "2026-02-31" },
    { birthDate: "2020-01-01" },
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
  assert.equal(catalog.quizSteps.some((step) => step.id === "birthTime"), false);
  const birthplaceIndex = catalog.quizSteps.findIndex((step) => step.id === "birthPlace");
  assert.deepEqual(catalog.quizSteps.slice(birthplaceIndex).map((step) => step.id), ["birthPlace", "planetInsight"]);
  assert.equal(catalog.quizSteps.some((step) => step.id === "name"), false);
  assert.equal(catalog.sanitizeAnswers({ ...a, name: " Taylor " }).name, "Taylor");
  assert.equal(catalog.sanitizeAnswers({ ...a, birthTime: "25:00" }).birthTime, undefined);
  assert.equal(catalog.sanitizeAnswers({ ...a, birthTime: "10:30" }).birthTime, "10:30");
  assert.deepEqual(catalog.reportBirthTime(a), { hour: 12, minute: 0, approximate: true });
  assert.deepEqual(catalog.reportBirthTime({ ...a, birthTime: "10:30" }), { hour: 10, minute: 30, approximate: false });
  assert.equal(catalog.ASTRO_MAP_PRICE, 2700);
  assert.deepEqual(catalog.ASTRO_MAP_PLANS.map(p => p.price), [2700,3700,4700]);
  assert.deepEqual(catalog.reportsForPlan("map"), ["astrocartography"]);
  assert.deepEqual(catalog.reportsForPlan("love"), ["astrocartography","love"]);
  assert.deepEqual(catalog.reportsForPlan("complete"), catalog.reportsForPlan(null));
  assert.throws(() => catalog.reportsForPlan("unknown"));
  assert.equal(catalog.ASTRO_MAP_DISCOUNT_PERCENT, 48);
  for (const { price, originalPrice } of catalog.ASTRO_MAP_PLANS) {
    assert.equal(Math.round(100 * (1 - price / originalPrice)), catalog.ASTRO_MAP_DISCOUNT_PERCENT);
  }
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
    "/admin/us-astro-map/analytics",
    "/admin/us-astro-map/orders/us_am_01234567890123456789",
    "/api/admin/us-astro-map/tracking",
    "/api/admin/us-astro-map/tracking/budget",
    "/api/admin/us-astro-map/tracking/bid",
    "/api/admin/us-astro-map/tracking/views",
    "/api/admin/us-astro-map/tracking/details",
  ]) {
    assert.equal(workspaceForPath(url), "us-astro-map");
    assert.equal(canAccess(scope, workspaceForPath(url)), false);
  }
  const group = DASHBOARD_GROUPS.find((g) => g.id === "us-astro-map");
  assert.deepEqual(group.cards.map(card => card.href), [
    "/admin/us-astro-map/revenue",
    "/admin/us-astro-map/orders",
    "/admin/us-astro-map/tracking",
  ]);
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
  for (const {id,price} of catalog.ASTRO_MAP_PLANS) {
    const purchased = { ...order, plan_id: id, amount_cents: price };
    const stripe = structuredClone(good);
    stripe.metadata.plan_id = stripe.payment_intent.metadata.plan_id = id;
    stripe.amount_total = stripe.payment_intent.amount_received = stripe.payment_intent.latest_charge.amount = price;
    assert.equal(verifiedPayment(purchased, stripe).payment_status, "paid");
    assert.throws(() => verifiedPayment(purchased, { ...stripe, metadata: good.metadata }));
    stripe.payment_intent.metadata.plan_id = "wrong";
    assert.throws(() => verifiedPayment(purchased, stripe));
  }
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
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261215180000_astro_map_tracking.sql"), "utf8"));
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
    // Schema move preserves data, read paths and server-side functions.
    assert.equal((await q(`select count(*)::int n from "astro-map".us_astro_map_orders`))[0].n, (await q('select count(*)::int n from public.us_astro_map_orders'))[0].n);
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_events where order_id=$1 and event='purchase'`, [automatic]))[0].n, 1);
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_deliveries where event_id=$1`, [automatic]))[0].n, 2);
    // Stage insert is idempotent both before and after the coordinated final cutover.
    await q("select record_us_astro_map_stage($1,'landing','')", [sid]);
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/release/astro-map-schema-cutover.sql"), "utf8"));
    await q("select record_us_astro_map_stage($1,'landing','')", [sid]);
    assert.equal((await q("select count(*)::int n from us_astro_map_events where session_id=$1 and event='landing'", [sid]))[0].n, 1);
    await q("select set_us_astro_map_cost('2026-12-14',500,100,'fixture','Anay')");
    assert.equal((await q("select us_astro_map_dashboard('2026-12-14','2026-12-14') value"))[0].value.gross, 3700);
    const eventId = 'am_' + 'd'.repeat(64);
    await q("select record_us_astro_map_tracking($1,$2,'offer','','/us/astro-map/offer',2700)", [eventId,sid]);
    await q("select record_us_astro_map_tracking($1,$2,'offer','','/us/astro-map/offer',2700)", [eventId,sid]);
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_events where event_id=$1`,[eventId]))[0].n,1);
    // Reproduce a blocked backlog larger than the maximum worker batch before upgrading.
    await q(`select record_us_astro_map_tracking('am_'||repeat(md5(i::text),2),$1,'page_view','','/us/astro-map',null)
      from generate_series(1,30) i`, [sid]);
    await q(`update "astro-map".tracking_deliveries d set status='blocked',attempts=7,
      next_attempt_at=now()-interval '1 hour',last_error='Missing Meta matching identity'
      from "astro-map".tracking_events e where e.event_id=d.event_id and e.event='page_view' and d.provider='meta'`);
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261216060000_astro_map_tracking_queue.sql"), "utf8"));
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_deliveries
      where status='blocked' and provider='meta' and attempts=7 and not isfinite(next_attempt_at)`))[0].n,30);
    await assert.rejects(q("select claim_us_astro_map_tracking('other',1)"));
    const gaClaims = await q("select claim_us_astro_map_tracking('ga',20) job");
    assert.equal(gaClaims.filter(({job}) => job.event_id === automatic).length, 1);
    assert.ok(gaClaims.every(({job}) => job.event.event === "purchase" && job.event_id === job.event.order_id));
    assert.equal((await q("select claim_us_astro_map_tracking('ga',20) job")).length, 0);
    for (const {job} of gaClaims) {
      await q("select finish_us_astro_map_tracking($1,'ga',$2,'accepted',null)", [job.event_id, job.lease_id]);
    }
    assert.equal((await q("select claim_us_astro_map_tracking('ga',20) job")).length, 0);
    const claims = await q("select claim_us_astro_map_tracking('meta',1) job");
    assert.equal(claims[0].job.event.event, "purchase");
    const remaining = await q("select claim_us_astro_map_tracking('meta',20) job");
    assert.ok(remaining.some(({job}) => job.event_id === eventId));
    assert.ok(remaining.every(({job}) => job.event_id !== claims[0].job.event_id));
    assert.equal((await q("select claim_us_astro_map_tracking('meta',20) job")).length,0);
    const claimedEvent=claims[0].job;
    await q("select finish_us_astro_map_tracking($1,'meta',$2,'accepted',null)",[claimedEvent.event_id,'00000000-0000-4000-8000-000000000000']);
    assert.equal((await q(`select status from "astro-map".tracking_deliveries where event_id=$1 and provider='meta'`,[claimedEvent.event_id]))[0].status,'sending');
    await q("select finish_us_astro_map_tracking($1,'meta',$2,'accepted',null)",[claimedEvent.event_id,claimedEvent.lease_id]);
    assert.equal((await q(`select status from "astro-map".tracking_deliveries where event_id=$1 and provider='meta'`,[claimedEvent.event_id]))[0].status,'accepted');
    // A stale lease or repeated event write cannot reopen an accepted delivery.
    await db.exec("begin");
    await q("select finish_us_astro_map_tracking($1,'meta',$2,'retry',null)",[claimedEvent.event_id,claimedEvent.lease_id]);
    const enqueue = (id) => q("select record_us_astro_map_tracking($1,$2,'page_view','','/us/astro-map',null)", [id,sid]);
    const claimMeta = async () => (await q("select claim_us_astro_map_tracking('meta',1) job")).map(row=>row.job);
    const finishMeta = (job,status) => q("select finish_us_astro_map_tracking($1,'meta',$2,$3,null)",[job.event_id,job.lease_id,status]);
    const freshId = 'am_' + 'b'.repeat(64);
    const retryId = 'am_' + 'c'.repeat(64);
    await enqueue(retryId);
    const [firstAttempt] = await claimMeta();
    assert.equal(firstAttempt.event_id,retryId);
    await finishMeta(firstAttempt,'retry');
    assert.deepEqual(await claimMeta(),[]);
    // Even if a blocked row has an old, finite retry date, it cannot take a slot.
    await q(`update "astro-map".tracking_deliveries set next_attempt_at=now()-interval '1 hour'
      where provider='meta' and status in ('retry','blocked','accepted')`);
    await enqueue(freshId);
    const [fresh] = await claimMeta();
    assert.equal(fresh.event_id,freshId);
    await finishMeta(fresh,'accepted');
    await enqueue(freshId);
    const [retry] = await claimMeta();
    assert.equal(retry.event_id,retryId);
    assert.equal(retry.attempts,2);
    assert.deepEqual(await claimMeta(),[]);
    await q(`update "astro-map".tracking_deliveries set lease_until=now()-interval '1 second' where event_id=$1`,[retryId]);
    const [reclaimed] = await claimMeta();
    assert.equal(reclaimed.event_id,retryId);
    assert.notEqual(reclaimed.lease_id,retry.lease_id);
    await finishMeta(retry,'retry');
    await finishMeta(reclaimed,'accepted');
    const missingId = 'am_' + 'e'.repeat(64);
    await enqueue(missingId);
    await finishMeta((await claimMeta())[0],'blocked');
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_deliveries
      where event_id=$1 and status='blocked' and not isfinite(next_attempt_at)`,[missingId]))[0].n,1);
    assert.deepEqual(await claimMeta(),[]);
    assert.equal((await q(`select count(*)::int n from "astro-map".tracking_deliveries
      where provider='meta' and event_id in ($1,$2,$3) and status='accepted'`,[claimedEvent.event_id,freshId,retryId]))[0].n,3);
    await db.exec("rollback");
    // New checkout inputs are durable, payment-gated and atomically release exactly one report job.
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261215190000_astro_map_birth_confirmation.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261215200000_astro_map_confirmed_full_name.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261215210000_astro_map_unknown_time_default.sql"), "utf8"));
    const confirmedOrder = "us_am_" + "9".repeat(20);
    await q("insert into us_astro_map_orders(id,session_id,checkout_key,checkout_fingerprint,customer_name,customer_email,answers,amount_cents,payment_mode,environment,birth_details_required) values($1,$2,'99999999-9999-4999-8999-999999999999','fp','QA','qa@example.invalid',$3,2700,'live','production',true)", [confirmedOrder,sid,JSON.stringify(fullAnswers())]);
    const details = { fullName:"Taylor Morgan", birthPlace:"Chicago, Illinois, United States",birthDate:"1992-02-29",birthTime:"23:47",unknownTime:false };
    const confirmDetails = (value=details) => q("select confirm_us_astro_map_birth_details($1,$2) saved",[confirmedOrder,JSON.stringify(value)]);
    await assert.rejects(confirmDetails(), /Eligible paid order/);
    await q("update us_astro_map_orders set payment_status='paid',paid_at=now()-interval '1 minute',delivery_due_at=now()+interval '24 hours',stripe_payment_id='pi_confirm',stripe_charge_id='ch_confirm' where id=$1",[confirmedOrder]);
    assert.equal((await q("select count(*)::int n from us_astro_map_report_jobs where order_id=$1",[confirmedOrder]))[0].n,0);
    await assert.rejects(q("select register_us_astro_map_asset($1,$2,$3,12000,'QA')",[confirmedOrder,confirmedOrder+'/test.pdf','a'.repeat(64)]), /Birth details must be confirmed/);
    await q("insert into us_astro_map_report_jobs(order_id) values($1)",[confirmedOrder]);
    const waitingClaim = await q("select * from claim_us_astro_map_report()");
    assert.ok(waitingClaim.every(row=>row.order_id!==confirmedOrder));
    await q("delete from us_astro_map_report_jobs where order_id=$1",[confirmedOrder]);
    await assert.rejects(confirmDetails({...details,fullName:''}),/Invalid birth details/);
    await assert.rejects(confirmDetails({...details,birthDate:'1992-02-30'}),/Invalid birth details/);
    await assert.rejects(confirmDetails({...details,birthTime:'24:00'}),/Invalid birth details/);
    await assert.rejects(confirmDetails({...details,unknownTime:true}),/Invalid birth details/);
    await db.exec('begin');
    const defaultSaved=await confirmDetails({...details,unknownTime:true,birthTime:"00:30"});
    assert.equal(defaultSaved[0].saved.birthDetails.birthTime,"00:30");
    await db.exec('rollback');
    assert.equal((await q("select birth_details_confirmed_at from us_astro_map_orders where id=$1",[confirmedOrder]))[0].birth_details_confirmed_at,null);
    assert.equal((await q("select count(*)::int n from us_astro_map_report_jobs where order_id=$1",[confirmedOrder]))[0].n,0);
    const [saveOne,saveTwo] = await Promise.all([confirmDetails(),confirmDetails()]);
    assert.deepEqual(saveOne,saveTwo);
    assert.deepEqual(saveOne[0].saved.birthDetails,details);
    assert.equal((await q("select count(*)::int n from us_astro_map_report_jobs where order_id=$1",[confirmedOrder]))[0].n,1);
    assert.equal((await q("select count(*)::int n from us_astro_map_audit where order_id=$1 and action='confirm_birth_details'",[confirmedOrder]))[0].n,1);
    assert.equal((await q("select count(*)::int n from us_astro_map_invoices where order_id=$1",[confirmedOrder]))[0].n,1);
    assert.deepEqual((await q("select answers from us_astro_map_orders where id=$1",[confirmedOrder]))[0].answers,fullAnswers());
    await assert.rejects(confirmDetails({...details,birthTime:'11:00'}), /already confirmed/);
    await assert.rejects(q("update us_astro_map_orders set birth_details_confirmed_at=null,birth_details=null where id=$1",[confirmedOrder]),/immutable/);
    await assert.rejects(q("update us_astro_map_orders set birth_details_required=false where id=$1",[confirmedOrder]),/immutable/);
    const readyClaim = await q("select * from claim_us_astro_map_report()");
    assert.ok(readyClaim.some(row=>row.order_id===confirmedOrder));
    await q("update us_astro_map_orders set refunded_cents=1 where id=$1",[confirmedOrder]);
    await assert.rejects(confirmDetails(), /Eligible paid order/);
    await db.exec("set role anon");
    await assert.rejects(q("select * from us_astro_map_orders"));
    await assert.rejects(q("select confirm_us_astro_map_birth_details($1,$2)",[confirmedOrder,JSON.stringify(details)]));
    await assert.rejects(q(`select * from "astro-map".tracking_events`));
    await assert.rejects(q("select claim_us_astro_map_tracking('meta',1)"));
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
  const previousSecret = process.env.US_SOULMATE_RECEIPT_SECRET;
  process.env.US_SOULMATE_RECEIPT_SECRET = "checkout-test-fixture-".repeat(3);
  t.after(() => {
    if (previousSecret === undefined) delete process.env.US_SOULMATE_RECEIPT_SECRET;
    else process.env.US_SOULMATE_RECEIPT_SECRET = previousSecret;
  });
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
  t.mock.method(server, "startSession", async (request, context) => {
    const attribution = require("../src/lib/astro-map/attribution").readMapAttribution(request, context);
    return { session: session && { ...session, attribution }, cookie: null };
  });
  t.mock.method(
    require("../src/lib/us-soulmate-stripe"),
    "stripeCheckoutConfig",
    () => ({ mode: "live" }),
  );
  t.mock.method(payments, "createCheckout", async (order) => {
    checkoutCalls++;
    assert.equal(order.amount_cents, {map:2700, love:3700, complete:4700}[order.plan_id]);
    return { receiptUrl: payments.receiptPath(order.id), amount: order.amount_cents };
  });
  t.mock.method(server, "database", () => ({
    async rpc() { return { data: {} }; },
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
  const req = (origin = "https://astrorekha.com", plan = "map") =>
    new NextRequest("https://astrorekha.com/api/us/astro-map/checkout", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        plan,
        checkoutKey: "22222222-2222-4222-8222-222222222222",
        context: { gaClientId: "111.222", gaSessionId: "12345" },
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
  assert.equal(stored.attribution.gaClientId, "111.222");
  assert.equal(stored.attribution.gaSessionId, "12345");
  assert.equal(stored.customer_name, "Astro Map customer");
  assert.equal(stored.amount_cents, 2700);
  assert.ok(
    response.cookies.getAll().every((c) => c.name.startsWith("ar_am_receipt_")),
  );
  const firstId = stored.id;
  duplicate = true;
  response = await POST(req());
  assert.equal(response.status, 200);
  assert.equal(stored.id, firstId);
  assert.equal((await POST(req(undefined,"love"))).status, 409);
  assert.equal((await POST(req(undefined,"invalid"))).status, 400);
  assert.equal((await POST(req(undefined,null))).status, 400);
  fingerprintChanged = true;
  assert.equal((await POST(req())).status, 409);
  assert.equal(checkoutCalls, 2);
  fingerprintChanged = duplicate = false;
  for (const [plan, cents] of [["love",3700],["complete",4700]]) {
    const res = await POST(req(undefined, plan));
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.amount, cents);
    assert.equal(json.tracking.amountCents, cents);
    assert.equal(stored.plan_id, plan);
  }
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
    US_SOULMATE_RECEIPT_SECRET: process.env.US_SOULMATE_RECEIPT_SECRET,
  };
  process.env.VERCEL_ENV = "production";
  process.env.BREVO_API_KEY = "fixture";
  process.env.US_SOULMATE_RECEIPT_SECRET = "email-recovery-fixture-".repeat(3);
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
    status: "sending",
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
    amount_cents: 2700,
    currency: "USD",
    paid_at: "2026-12-15T12:00:00Z",
    birth_details_required: true,
    birth_details_confirmed_at: null,
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name) {
      if (name === "us_astro_map_email_pipeline_version") return { data: 2 };
      if (name === "begin_us_astro_map_delivery") return { data: true };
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
          resolve({ error: null, data: [{ id: job.id }] });
        },
        async single() {
          assert.equal(table, "us_astro_map_invoices");
          return {
            data: {
              number: "ARM-INV-00001",
              issued_at: new Date().toISOString(),
              snapshot: {
                name: "QA",
                email: "qa@example.invalid",
                amount_cents: 2700,
                currency: "USD",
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
    const html = JSON.parse(options.body).htmlContent;
    assert.match(html, /\$27\.00 payment/);
    assert.match(JSON.parse(options.body).textContent, /within 24 hours after you confirm/);
    const recovery = new URL(html.match(/href="(https:\/\/astrorekha.com[^"]+)"/)[1].replaceAll("&amp;", "&"));
    assert.equal(recovery.searchParams.get("order"), job.order_id);
    assert.equal(recovery.searchParams.has("access"), false);
    const token = new URLSearchParams(recovery.hash.slice(1)).get("access");
    assert.equal(require("../src/lib/astro-map/receipt-access").validReceiptAccess(job.order_id, token), true);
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
  const report = buildMapReport(raw, birth, { ...fullAnswers(), birthTime: "10:30" });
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
  const withoutTime = buildMapReport(raw, { ...birth, hour: 12, minute: 0 }, fullAnswers());
  assert.equal(withoutTime.approximate, true);
  assert.deepEqual(withoutTime.cityHighlights, []);
  assert.equal(unknown.approximate, true);
  assert.deepEqual(unknown.cityHighlights, []);
  assert.throws(
    () =>
      buildMapReport({ lines: raw.lines.slice(0, 1) }, birth, fullAnswers()),
    /Incomplete/,
  );
  for (const r of [report, unknown, withoutTime]) {
    const pdf = await renderMapReport(r, "us_am_" + "d".repeat(20));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdf.length > 5000 && pdf.length < 3145728);
  }
});

test("automatic worker resumes saved calculations after storage failure, validates private bytes, and never emails from preview", async (t) => {
  const server = require("../src/lib/astro-map/server"),
    payments = require("../src/lib/astro-map/payments");
  const bundle=require('../src/lib/astro-map/report-bundle'), personalization=require('../src/lib/astro-map/report-personalization');
  t.mock.method(personalization,'validateChartContext',report=>report.personalization);
  const rendered=[];
  t.mock.method(bundle,'renderBundleFile',async(kind,report)=>{rendered.push(kind);assert.equal(report.name,'Confirmed Customer');return Buffer.from('%PDF-1.4\n'+kind+'x'.repeat(5200)+'\n%%EOF');});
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
    answers: fullAnswers(), paid_at:'2026-12-15T00:00:00Z',birth_details_confirmed_at:'2026-12-15T00:01:00Z',birth_details:{fullName:'Confirmed Customer',birthPlace:'New York, NY, United States',birthDate:'1990-06-15',birthTime:'00:30',unknownTime:true},
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name, args) {
      if(name==="us_astro_map_generation_version")return {data:1};
      if (name === "claim_us_astro_map_report") {
        if (finished) return { data: [] };
        job.status = "running";
        return { data: [JSON.parse(JSON.stringify(job))] };
      }
      assert.equal(name, "finish_us_astro_map_report_bundle");
      assert.equal(args.p_files.length,4);for(const f of args.p_files){assert.ok(files.has(f.path));assert.equal(f.size,files.get(f.path).length);}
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
    if (url.endsWith("/astro-map/birth")) {
      assert.equal(b.hour, 0);
      assert.equal(b.minute, 30);
      return Response.json({
        success: true,
        chart: {
          birth_data: {
            latitude: 40.7128,
            longitude: -74.006,
            julian_day: 2448057.6875,
          },
        },
      });
    }
    if(url.endsWith("/astro-map/context")){assert.equal(b.birth.hour,0);assert.equal(b.birth.minute,30);return Response.json({version:"test-context"});}
    assert.equal(url, "https://json.astrologyapi.com/v1/acg/travel");
    assert.equal(b.tzone, -4);
    assert.equal(b.min, 30);
    return Response.json(require("./fixtures/astro-map-provider.json"));
  });
  assert.equal((await runReportGeneration()).failures, 1);
  assert.equal(job.stage, "pdf");
  assert.ok(job.checkpoint.report);
  assert.equal(job.checkpoint.report.approximate, true);
  assert.deepEqual(job.checkpoint.report.cityHighlights, []);
  assert.equal(calls, 3);
  job.lease_id = "lease2";
  job.attempts++;
  assert.equal((await runReportGeneration()).generated, 1);
  assert.equal(calls, 3);
  assert.equal(files.size, 4);assert.deepEqual(rendered,["astrocartography","astrocartography","natal","love","numerology"]);
  assert.equal((await runReportGeneration()).generated, 0);
  process.env.VERCEL_ENV = "preview";
  assert.equal(
    (await runReportGeneration()).skipped,
    "Preview generation disabled",
  );
  assert.equal(calls, 3);
});

test("approved report collections attach all four verified private PDFs and record provider acceptance", async (t) => {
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
    bytes = Buffer.from("%PDF-1.4\n" + "fixture".repeat(30) + "\n%%EOF"),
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
    report_bundle_approved_at: "2026-12-15T12:00:00Z",
    paid_at: "2026-12-15T12:00:00Z",
    reviewed_by: "astro-map-automation",
    customer_name: "Taylor",
    customer_email: "qa@example.invalid",
  }));
  t.mock.method(server, "database", () => ({
    async rpc(name) {
      if (name === "us_astro_map_email_pipeline_version") return { data: 2 };
      if (name === "begin_us_astro_map_delivery") return { data: true };
      assert.equal(name, "claim_us_astro_map_delivery");
      if (claimed) return { data: [] };
      claimed = true;
      return {
        data: [
          {
            id: "fixture-job",
            order_id: id,
            kind: "report",
            status: "sending",
            lease_id: "lease",
          },
        ],
      };
    },
    from(table) {
      assert.ok(
        ["us_astro_map_deliveries", "us_astro_map_report_files"].includes(table),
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
          resolve({ error: null, data: table === "us_astro_map_report_files"
            ? ["astrocartography", "natal", "love", "numerology"].map(kind => ({
                order_id: id, kind, storage_path: `${id}/${kind}.pdf`, size_bytes: bytes.length,
                input_confirmed_at: "2026-12-15T12:00:00Z",
                sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
              })) : [{ id: "fixture-job" }] });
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
    assert.equal(body.attachment.length, 4);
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

test("Astro Map attribution keeps only its own campaign and GA identities", () => {
  const { readMapAttribution } = require("../src/lib/astro-map/attribution");
  const original = process.env.NEXT_PUBLIC_US_MAIN_GA_ID;
  process.env.NEXT_PUBLIC_US_MAIN_GA_ID = "G-MAPTEST";
  try {
    const at = new Date().toISOString();
    const cookies = new Map(Object.entries({
      ar_us_astro_map_utm_first: JSON.stringify({ landing_path: "/us/astro-map", captured_at: at, utm_source: "facebook", utm_campaign: "map-first" }),
      ar_us_astro_map_utm_last: JSON.stringify({ landing_path: "/us/astro-map/quiz", captured_at: at, utm_source: "google", utm_campaign: "map-last", fbclid: "map-click", gclid: "map-google-click", campaign_id: "123", adset_id: "456", ad_id: "789" }),
      astro_map_ga: "GA1.1.123456.987654",
      astro_map_ga_MAPTEST: "GS2.1.s1797333600$o1$g1$t1797333601",
      _ga: "GA1.1.111.222", _fbc: "fb.1.123.other-funnel", _fbp: "fb.1.1797333600000.987654321",
    }));
    const request = { cookies: { get: k => cookies.has(k) ? { value: cookies.get(k) } : undefined }, headers: new Headers({ "user-agent": "test-browser" }), nextUrl: new URL("https://astrorekha.com/api/us/astro-map/session") };
    const a = readMapAttribution(request, { referrer: "https://example.com/private?email=hidden@example.com" });
    assert.equal(a.firstTouch.utm_campaign, "map-first");
    assert.equal(a.lastTouch.utm_campaign, "map-last");
    assert.equal(a.lastTouch.gclid, "map-google-click");
    assert.equal(a.lastTouch.ad_id, "789");
    assert.equal(a.gaClientId, "123456.987654");
    assert.equal(a.gaSessionId, "1797333600");
    assert.equal(a.fbc, `fb.1.${Date.parse(at)}.map-click`);
    assert.equal(a.landingReferrer, "https://example.com");
    cookies.delete("astro_map_ga");
    cookies.set("ar_us_astro_map_utm_last", JSON.stringify({ landing_path: "/us/soulmate", captured_at: at, fbclid: "wrong" }));
    const b = readMapAttribution(request);
    assert.equal(b.gaClientId, undefined);
    assert.equal(b.lastTouch, null);
    assert.equal(b.fbc, undefined);
    cookies.set("ar_us_astro_map_utm_last", JSON.stringify({ landing_path: "/us/astro-map", captured_at: "2020-01-01T00:00:00Z", fbclid: "expired" }));
    assert.equal(readMapAttribution(request).lastTouch, null);
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_US_MAIN_GA_ID; else process.env.NEXT_PUBLIC_US_MAIN_GA_ID = original;
  }
});

test("verified purchase payloads use exact captured USD amount, stable order IDs and no birth data", () => {
  const { mapTrackingPayload } = require("../src/lib/astro-map/tracking-server");
  const { eventMapping } = require("../src/lib/astro-map/tracking-events");
  const job = { plan_id: null, order_amount_cents: 2700, event_id: "us_am_test", email: " Test@Example.com ", event: {
    event_id: "us_am_test", event: "purchase", order_id: "us_am_test", step: "", page_path: "/us/astro-map/payment", created_at: "2026-12-15T10:00:00Z", environment: "production", amount_cents: 2700,
    attribution: { gaClientId: "123.456", gaSessionId: "1797328800", fbc: "fb.1.1797328800000.click", lastTouch: { utm_source: "facebook", utm_medium: "paid", utm_campaign: "map" } },
    answers: { birthDate: "1990-06-15", birthPlace: "Secret city" },
  } };
  const payload = mapTrackingPayload(job);
  assert.equal(payload.meta.event_id, job.event_id);
  assert.equal(payload.meta.custom_data.value, 27);
  assert.equal(payload.meta.custom_data.currency, "USD");
  assert.equal(payload.ga.events[0].params.transaction_id, job.event_id);
  assert.equal(payload.ga.events[0].params.funnel, "us_astro_map");
  assert.equal(payload.ga.events[0].params.items[0].item_id, "astro_map_report");
  assert.equal(payload.ga.events[0].params.value, 27);
  assert.equal(payload.ga.client_id, "123.456");
  assert.match(payload.meta.user_data.em[0], /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(payload), /Test@Example|1990-06-15|Secret city/);
  assert.equal(eventMapping.page_view.ga, "astro_map_page_view", "shared GA stream owns automatic standard page_view");
  assert.deepEqual(mapTrackingPayload(job), payload);
  const historical = mapTrackingPayload({ ...job, order_amount_cents: 3700, event: { ...job.event, amount_cents: 3700 } });
  assert.equal(historical.ga.events[0].params.value, 37);
  assert.equal(historical.ga.events[0].params.coupon, undefined);
});

test("tracking dispatcher excludes previews, waits for new Meta configuration and preserves retry event IDs", async () => {
  const server = require("../src/lib/astro-map/server");
  const { flushMapTracking } = require("../src/lib/astro-map/tracking-server");
  const originalDb = server.database, originalFetch = global.fetch;
  const keys = ["VERCEL_ENV", "NEXT_PUBLIC_ASTRO_MAP_META_PIXEL_ID", "ASTRO_MAP_META_CAPI_ACCESS_TOKEN", "NEXT_PUBLIC_US_MAIN_GA_ID", "US_MAIN_GA4_API_SECRET"];
  const originalEnv = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const calls = [], sent = [];
  const job = { plan_id: "map", order_amount_cents: 2700, event_id: "us_am_tracking_test", lease_id: "test-lease", provider: "meta", attempts: 1, email: "test@example.com", event: { event_id: "us_am_tracking_test", event: "purchase", order_id: "us_am_tracking_test", step: "", page_path: "/us/astro-map/payment", created_at: new Date().toISOString(), environment: "production", amount_cents: 2700, attribution: {} } };
  try {
    keys.forEach(k => delete process.env[k]);
    let queue = [job];
    server.database = () => ({ rpc: async (name, args) => { calls.push([name, args]); return { data: name === "claim_us_astro_map_tracking" ? queue : null }; } });
    global.fetch = async (url, options) => { sent.push([url, JSON.parse(options.body)]); return new Response(JSON.stringify({ events_received: 1 }), { status: 200 }); };
    process.env.VERCEL_ENV = "preview";
    assert.deepEqual(await flushMapTracking(), { accepted: 0, deferred: 0 });
    assert.equal(calls.length, 0);
    process.env.VERCEL_ENV = "production";
    await flushMapTracking();
    assert.equal(calls.length, 0, "no fallback to another funnel's pixel");
    process.env.NEXT_PUBLIC_ASTRO_MAP_META_PIXEL_ID = "123456789";
    process.env.ASTRO_MAP_META_CAPI_ACCESS_TOKEN = "fake-unit-test-token";
    await flushMapTracking();
    assert.equal(sent.length, 1);
    assert.equal(sent[0][1].data[0].event_id, job.event_id);
    assert.equal(calls.at(-1)[1].p_status, "accepted");
    // An identity failure is local. It should never reach Meta or become a transient retry.
    const missing = { ...job, event_id:"am_unmatched", email:null, lease_id:"unmatched-lease",
      event:{ ...job.event, event_id:"am_unmatched", event:"page_view", order_id:null } };
    queue = [missing];
    assert.deepEqual(await flushMapTracking(), {accepted:0,deferred:1});
    assert.equal(sent.length,1);
    assert.equal(calls.at(-1)[1].p_status,"blocked");
    assert.equal(calls.at(-1)[1].p_error,"Missing Meta matching identity");
    assert.equal(calls.at(-1)[1].p_lease,missing.lease_id);

    queue = [job];
    global.fetch = async () => new Response("unavailable", { status: 503 });
    await flushMapTracking();
    assert.equal(calls.at(-1)[1].p_status, "retry");
    assert.equal(calls.at(-1)[1].p_event, job.event_id);
    assert.equal(calls.at(-1)[1].p_lease, job.lease_id);
  } finally {
    server.database = originalDb; global.fetch = originalFetch;
    for (const k of keys) { if (originalEnv[k] === undefined) delete process.env[k]; else process.env[k] = originalEnv[k]; }
  }
});

test("confirmed birth inputs preserve the purchase snapshot and never infer a known birth time", () => {
  const {parseBirthDetails,confirmedReportAnswers,needsBirthDetails}=require('../src/lib/astro-map/birth-details');
  const values={fullName:"  Taylor Morgan  ",birthPlace:'  New York, NY, United States  ',birthDate:'1990-06-15',birthTime:'00:35',unknownTime:false};
  const valid=parseBirthDetails(values);
  assert.equal(valid.fullName,'Taylor Morgan');
  assert.equal(parseBirthDetails({...values,fullName:''}),null);
  assert.equal(parseBirthDetails({...values,fullName:'<script>'}),null);
  assert.equal(valid.birthTime,'00:35');
  assert.equal(valid.birthPlace,'New York, NY, United States');
  assert.equal(parseBirthDetails({...values,birthTime:'',unknownTime:false}),null);
  assert.equal(parseBirthDetails({...values,birthDate:'1990-02-30'}),null);
  assert.equal(parseBirthDetails({...values,birthDate:'2020-01-01'}),null);
  assert.equal(parseBirthDetails({...values,birthPlace:'<script>'}),null);
  const unknown=parseBirthDetails({...values,birthTime:'bad',unknownTime:true});
  assert.equal(unknown.birthTime,'00:30');
  const order={answers:fullAnswers(),birth_details_required:true,birth_details_confirmed_at:null};
  assert.equal(needsBirthDetails(order),true);
  assert.throws(()=>confirmedReportAnswers(order),/not been confirmed/);
  order.birth_details_confirmed_at=new Date().toISOString();order.birth_details=valid;
  const merged=confirmedReportAnswers(order);
  assert.equal(merged.name,'Taylor Morgan');
  assert.equal(merged.birthTime,'00:35');
  const legacy={...order,birth_details:{...valid}};delete legacy.birth_details.fullName;
  assert.equal(confirmedReportAnswers(legacy).birthTime,'00:35');
  assert.notEqual(order.answers.birthTime,'00:35');
  order.birth_details=unknown;
  assert.deepEqual(catalog.reportBirthTime(confirmedReportAnswers(order)),{hour:0,minute:30,approximate:true});
  order.birth_details={...unknown,birthTime:'12:00'};
  assert.deepEqual(catalog.reportBirthTime(confirmedReportAnswers(order)),{hour:12,minute:0,approximate:true});
});

test("birth-details API requires its order receipt, verified payment, and a committed save", async t => {
  const {NextRequest}=require('next/server');
  const server=require('../src/lib/astro-map/server'),payments=require('../src/lib/astro-map/payments');
  const {POST}=require('../src/app/api/us/astro-map/payment/birth-details/route');
  const id='us_am_'+'8'.repeat(20),other='us_am_'+'7'.repeat(20);
  const oldSecret=process.env.US_SOULMATE_RECEIPT_SECRET;process.env.US_SOULMATE_RECEIPT_SECRET='receipt-fixture-'.repeat(4);
  t.after(()=>{if(oldSecret===undefined)delete process.env.US_SOULMATE_RECEIPT_SECRET;else process.env.US_SOULMATE_RECEIPT_SECRET=oldSecret;});
  let status='paid',refunded=0,fail=false,committed=null,calls=0;
  t.mock.method(payments,'getOrder',async()=>({payment_status:status,refunded_cents:refunded}));
  t.mock.method(server,'database',()=>({async rpc(name,args){
    calls++;assert.equal(name,'confirm_us_astro_map_birth_details');assert.equal(args.p_order,id);
    assert.equal(args.p_details.customer_email,undefined);
    if(fail)return {error:{code:'XX000'}};
    committed||={confirmedAt:new Date().toISOString(),birthDetails:args.p_details};
    return {data:committed};
  }}));
  const details={fullName:'Taylor Morgan',birthPlace:'Chicago, Illinois, United States',birthDate:'1990-06-15',birthTime:'12:30',unknownTime:false};
  const request=(body,receiptId=id,origin='https://astrorekha.com')=>new NextRequest('https://astrorekha.com/api/us/astro-map/payment/birth-details',{method:'POST',headers:{origin,'content-type':'application/json',cookie:`ar_am_receipt_${id}=${payments.receiptCookie(receiptId).value}`},body:JSON.stringify(body)});
  assert.equal((await POST(request({order:id,details},id,'https://evil.example'))).status,403);
  assert.equal((await POST(request({order:id,details},other))).status,403);
  assert.equal(calls,0);
  assert.equal((await POST(request({order:id,details:{...details,birthTime:'60:60'}}))).status,400);
  status='pending';assert.equal((await POST(request({order:id,details}))).status,409);
  status='paid';refunded=1;assert.equal((await POST(request({order:id,details}))).status,409);refunded=0;
  fail=true;assert.equal((await POST(request({order:id,details}))).status,503);assert.equal(committed,null);
  fail=false;const first=await POST(request({order:id,details:{...details,customer_email:'attacker@example.invalid'}}));assert.equal(first.status,200);
  const second=await POST(request({order:id,details}));assert.deepEqual(await first.json(),await second.json());
});

test("secure email access is order-bound, expires, and exchanges into an HttpOnly receipt cookie", async t => {
  const {NextRequest}=require('next/server');
  const {createReceiptAccess,validReceiptAccess}=require('../src/lib/astro-map/receipt-access');
  const payments=require('../src/lib/astro-map/payments');
  const {POST}=require('../src/app/api/us/astro-map/payment/access/route');
  const old=process.env.US_SOULMATE_RECEIPT_SECRET;process.env.US_SOULMATE_RECEIPT_SECRET='receipt-access-fixture-'.repeat(3);
  t.after(()=>{if(old===undefined)delete process.env.US_SOULMATE_RECEIPT_SECRET;else process.env.US_SOULMATE_RECEIPT_SECRET=old;});
  const id='us_am_'+'6'.repeat(20),other='us_am_'+'5'.repeat(20),now=Date.now();
  const token=createReceiptAccess(id,now);
  assert.equal(validReceiptAccess(id,token,now),true);
  assert.equal(validReceiptAccess(other,token,now),false);
  assert.equal(validReceiptAccess(id,token,now+31*86400000),false);
  assert.equal(validReceiptAccess(id,token+'0',now),false);
  t.mock.method(payments,'getOrder',async()=>({payment_status:'paid'}));
  const req=(origin,tokenValue)=>new NextRequest('https://astrorekha.com/api/us/astro-map/payment/access',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({order:id,token:tokenValue})});
  assert.equal((await POST(req('https://evil.example',token))).status,403);
  assert.equal((await POST(req('https://astrorekha.com','bad'))).status,403);
  const response=await POST(req('https://astrorekha.com',token));assert.equal(response.status,200);
  const cookie=response.cookies.get(`ar_am_receipt_${id}`);assert.equal(cookie.httpOnly,true);
  assert.equal(payments.validReceipt(id,cookie.value),true);
});

test("typed birth time and Eastern delivery labels handle noon, midnight and daylight saving", () => {
  const {parseTypedBirthTime,deliveryTimeLabel,birthDetailsDraft}=require('../src/lib/astro-map/birth-details');
  assert.equal(parseTypedBirthTime('12:00 AM'),'00:00');
  assert.equal(parseTypedBirthTime('12:00 pm'),'12:00');
  assert.equal(parseTypedBirthTime('9:30 PM'),'21:30');
  assert.equal(parseTypedBirthTime('14:30'),'14:30');
  for(const invalid of ['24:00','9:99 AM','13:30 PM','bad']) assert.equal(parseTypedBirthTime(invalid),null);
  assert.match(deliveryTimeLabel('2026-12-16T18:00:00Z'),/1:00 PM EST/);
  assert.match(deliveryTimeLabel('2026-07-16T18:00:00Z'),/2:00 PM EDT/);
  const draft=birthDetailsDraft({answers:{birthDate:'1990-06-15',birthPlace:'Chicago, Illinois, United States'}});
  assert.equal(draft.birthDate,'1990-06-15');assert.equal(draft.birthPlace,'Chicago, Illinois, United States');assert.equal(draft.fullName,'');assert.equal(draft.unknownTime,true);assert.equal(draft.birthTime,'00:30');
});
