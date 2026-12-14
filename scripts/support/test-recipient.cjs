const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const original = Module._resolveFilename;
Module._resolveFilename = function (r, p, ...rest) {
  return original.call(
    this,
    r.startsWith("@/") ? path.join(process.cwd(), "src", r.slice(2)) : r,
    p,
    ...rest,
  );
};
require("ts-node").register({
  transpileOnly: true,
  compilerOptions: {
    module: "CommonJS",
    moduleResolution: "node",
    jsx: "react-jsx",
  },
});
process.env.ANTHROPIC_API_KEY = "fixture-only";
process.env.REPORT_SESSION_SECRET = "test-only-report-signature";
const uid = "support-recipient-fixture",
  paymentId = "payment-fixture",
  email = "sample@example.invalid";
const birth = {
  gender: "female",
  birthMonth: "August",
  birthDay: "5",
  birthYear: "2005",
  birthPlace: "Ahmedabad",
  birthHour: "1",
  birthMinute: "55",
  birthPeriod: "AM",
  knowsBirthTime: true,
};
let market = "IN",
  order,
  rpc;
const user = {
  id: uid,
  email,
  gender: "male",
  name: "Payer",
  unlocked_features: { birthChart: true },
  updated_at: "2026-12-12",
};
const fake = {
  from(table) {
    const rows = {
      customer_markets: { market, user_id: uid },
      users: user,
      user_profiles: null,
      [market === "US" ? "us_main_orders" : "payments"]: order,
    };
    assert.ok(Object.hasOwn(rows, table), table);
    let row = rows[table];
    return {
      select() {
        return this;
      },
      eq(k, v) {
        if (row?.[k] !== v) row = null;
        return this;
      },
      async single() {
        return { data: row };
      },
      async maybeSingle() {
        return { data: row };
      },
    };
  },
  async rpc(name, args) {
    assert.equal(name, "support_correct_recipient");
    rpc = args;
    return { data: { recipientUpdated: true } };
  },
};
require("../../src/lib/supabase-admin").getSupabaseAdmin = () => fake;
const reports = require("../../src/lib/support/reports");
reports.calculateBirth = async () => ({
  result: { chart: {}, dasha: {} },
  signs: { sun: "Vedic" },
});
require("../../src/lib/us-main/western-chart").calculateWesternChart =
  async () => ({ data: { sun_sign: "Western" } });
const {
  inspectRecipient,
  recipientInput,
  applyRecipient,
} = require("../../src/lib/support/recipient");
const { createAction } = require("../../src/lib/support/actions");
const { validateDraft, reportReady } = require("../../src/lib/support/policy");
const {
  DEFAULT_RULE_SETTINGS: s,
} = require("../../src/lib/support/rules-config");
const draft = (t) => validateDraft(t + "\n" + s.closing + "\n" + s.signature);
(async () => {
  for (const t of [
    "Please confirm your birth date.",
    "Can you share your D.O.B.?",
    "Kindly send your name and gender.",
    "Re-enter the time of birth.",
    "Please upload your palm photo.",
    "Please provide your place of birth in the app.",
  ])
    assert.throws(() => draft(t), /personal inputs/);
  draft(
    "Please confirm whether your Birth Chart opens. We updated the saved birth details.",
  );
  const action = {
    customerId: uid,
    kind: "correct_recipient",
    reason: "Recipient confirmed in thread",
  };
  await assert.rejects(
    createAction(
      { role: "owner", kind: "api", api_owner_access: false },
      action,
    ),
    /authorized owner/,
  );
  await assert.rejects(
    createAction(
      { role: "owner", kind: "api", api_owner_access: true },
      action,
    ),
    /linked support case/,
  );
  assert.equal(
    reportReady(
      "birthChart",
      {
        status: "complete",
        sections: { career: "Before I write this section" },
      },
      true,
    ),
    false,
  );
  for (const m of ["IN", "US"])
    for (const channel of ["direct", "google"]) {
      market = m;
      order = {
        id: paymentId,
        customer_email: email,
        user_id: uid,
        payment_mode: "live",
        payment_status: "paid",
        fulfilled_at: "2026-12-10",
        fulfillment_coins: 0,
        fulfillment_features: ["birthChart"],
        channel,
        ...(m === "US"
          ? { funnel: "us_main", birth_details: birth }
          : { birth_details_snapshot: birth }),
      };
      const x = await inspectRecipient(uid, paymentId);
      assert.equal(x.market, m);
      assert.equal(x.complete, true);
      assert.equal(x.checkout.gender, "female");
      const payload = {
        paymentId,
        verifiedRecipient: true,
        messageId: "a123456789bc",
        revision: x.revision,
        name: "Recipient",
      };
      assert.throws(
        () => recipientInput({ ...payload, birthDay: 10 }),
        /checkout-derived/,
      );
      assert.throws(
        () => recipientInput({ ...payload, verifiedRecipient: false }),
        /verify/,
      );
      await applyRecipient("action", uid, payload);
      assert.equal(rpc.p_signs.sun, m === "US" ? "Western" : "Vedic");
      assert.equal(rpc.p_order_birth, birth);
      user.updated_at += "1";
      await assert.rejects(
        applyRecipient("action", uid, payload),
        /Records changed/,
      );
      const saved = order;
      for (const changes of [
        { payment_mode: "test" },
        { customer_email: "other@example.invalid" },
        { user_id: "someone-else" },
        { payment_status: "failed" },
        { fulfilled_at: null },
        { fulfillment_features: ["soulmateSketch"] },
      ]) {
        order = { ...saved, ...changes };
        await assert.rejects(
          inspectRecipient(uid, paymentId),
          /purchase|purchased/,
        );
      }
    }
  console.log(
    "PASS recipient evidence, India/US, Google, stale and mismatched records, delegation, draft rules",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
