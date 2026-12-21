const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
require("ts-node").register({
  transpileOnly: true,
  compilerOptions: { module: "CommonJS", moduleResolution: "node", jsx: "react-jsx" },
});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...rest) {
  return resolve.call(
    this,
    name.startsWith("@/") ? path.resolve(__dirname, "../src", name.slice(2)) : name,
    ...rest,
  );
};
const { indiaProfitDay, indiaProfitTotal, matchesIndiaRoas } = require("../src/lib/india-normal-profit");
const { reconstructAgencyTopUp } = require("../src/lib/profit-fees");
const acquisition = require("../src/components/admin/AcquisitionView");
const Tab = require("../src/components/admin/revenue/ProfitSheetTab").default;
Module._resolveFilename = resolve;

const topUp = Object.freeze({
  id: "first",
  accountName: "Test account",
  occurredAt: "2026-12-14T09:00:00Z",
  currency: "INR",
  ...reconstructAgencyTopUp(10000),
});
const row = Object.freeze({
  date: "2026-12-14",
  day: "Mon",
  grossRevenue: 1298,
  refundAmount: 118,
  revenue: 1180,
  platformFee: 23.6,
  topUpCharge: 3.5,
  topUpGstCredit: 18.63,
  topUps: [topUp],
  gstBreakdown: { adGstCredit: 9, topUpGstCredit: 18.63, indianAdSpendInr: 150, indianAdAccounts: [] },
  adsCostINR: 150,
  adsCostUSD: 2,
  bundlePurchases: 52,
  transactionCount: 54,
  // Derived values saved under the previous formula must never drive this table.
  netRevenue: -1000,
  roas: 0.5,
  profitPercent: -60,
  gst: 500,
});
const simple = {
  ...row,
  date: "2026-12-15",
  day: "Tue",
  grossRevenue: 118,
  refundAmount: 0,
  revenue: 118,
  topUps: [],
  topUpCharge: 0,
  topUpGstCredit: 0,
  gstBreakdown: { adGstCredit: 0, indianAdAccounts: [], indianAdSpendInr: 0 },
  adsCostINR: 200,
  platformFee: 0,
  roas: 5,
};
test("GST comes out of the post-refund amount, commission includes tax, and ITC counts it once", () => {
  assert.deepEqual(indiaProfitDay(row), {
    bundles: 52,
    orders: 54,
    revenue: 129800,
    refund: 11800,
    afterRefund: 118000,
    gst: 18000,
    netRevenue: 100000,
    platformFee: 2360,
    agencyFee: 350,
    commissionGst: 63,
    commission: 413,
    adCost: 15000,
    profit: 82227,
    rechargeGst: 1800,
    directAdGst: 900,
    inputCredit: 2763,
    actualProfit: 84990,
    profitPercent: 84.99,
    roas: 1000 / 150,
  });
  assert.deepEqual(indiaProfitDay({ ...row, refundAmount: undefined }), indiaProfitDay(row));
  assert.deepEqual(indiaProfitDay({ ...row, grossRevenue: undefined }), indiaProfitDay(row));
});
test("multiple recharges use saved conversion, ignore repeats and reject inconsistent fees", () => {
  const usd = { ...topUp, id: "second", currency: "USD", exchangeRate: 92.5 };
  const mixed = { ...row, topUps: [topUp, topUp, usd], topUpCharge: 327.25, topUpGstCredit: 1741.91 };
  const result = indiaProfitDay(mixed);
  assert.equal(result.commissionGst, 63 + 5828);
  assert.equal(result.commission, 32725 + 5891);
  assert.equal(result.inputCredit, 174191 + 900);
  assert.equal(indiaProfitDay({ ...mixed, topUpCharge: 5 }).commission, null);
  assert.equal(
    indiaProfitDay({ ...mixed, topUps: [topUp, { ...usd, exchangeRate: undefined }] }).profit,
    null,
  );
});
test("absent credits or fees stay unknown and visible zero values remain zero", () => {
  const missing = indiaProfitDay({ ...row, topUpGstCredit: null });
  assert.equal(missing.profit, 82227);
  assert.equal(missing.actualProfit, null);
  assert.equal(missing.profitPercent, null);
  assert.equal(indiaProfitDay({ ...row, topUpCharge: null }).profit, null);
  assert.equal(indiaProfitDay({ ...row, platformFee: null }).actualProfit, null);
  assert.equal(indiaProfitDay({ ...row, gstBreakdown: undefined }).inputCredit, null);
  assert.equal(indiaProfitDay({ ...simple, date: "2026-09-30", gstBreakdown: undefined }).inputCredit, 0);
  const unknown = indiaProfitDay({ ...simple, spendUnavailable: true });
  assert.equal(unknown.adCost, null);
  assert.equal(unknown.roas, null);
  assert.equal(matchesIndiaRoas(unknown, "noads"), false);
  const noAds = indiaProfitDay({ ...simple, adsCostINR: 0 });
  assert.equal(noAds.roas, null);
  assert.equal(matchesIndiaRoas(noAds, "noads"), true);
  const fullRefund = indiaProfitDay({ ...simple, refundAmount: 118, revenue: 0 });
  assert.equal(fullRefund.gst, 0);
  assert.equal(fullRefund.profitPercent, null);
  assert.equal(fullRefund.roas, 0);
  assert.equal(matchesIndiaRoas(fullRefund, "negative"), true);
  assert.equal(
    indiaProfitDay({ ...simple, grossRevenue: 0, refundAmount: 659.62, revenue: -659.62 }).gst,
    -10062,
  );
});
test("totals sum daily paise and recalculate both ratios, including loss days", () => {
  const days = [row, simple].map(indiaProfitDay);
  const total = indiaProfitTotal(days);
  assert.equal(total.actualProfit, 74990);
  assert.equal(total.netRevenue, 110000);
  assert.equal(total.profitPercent, (74990 * 100) / 110000);
  assert.equal(total.roas, 1100 / 350);
  assert.equal(total.bundles, 104);
  assert.equal(total.orders, 108);
  assert.equal(indiaProfitTotal([...days, indiaProfitDay({ ...row, platformFee: null })]).profit, null);
});
const props = {
  dayMode: "calendar_ist",
  hideControls: true,
  loading: false,
  refreshing: false,
  selectedDates: [],
  startDate: row.date,
  endDate: simple.date,
  periodFilter: "custom",
  roasFilter: "all",
  exchangeRate: "92.5",
  data: [row, simple],
};
function render(changes = {}, source = "meta") {
  const useSource = acquisition.useAdSource;
  const fetch = global.fetch;
  acquisition.useAdSource = () => source;
  global.fetch = () => {
    throw Error("Unexpected data request");
  };
  try {
    return renderToStaticMarkup(React.createElement(Tab, { ...props, ...changes }));
  } finally {
    acquisition.useAdSource = useSource;
    global.fetch = fetch;
  }
}
const keys =
  "date orders revenue refund afterRefund gst netRevenue platformFee commission adCost profit inputCredit actualProfit profitPercent roas balance".split(
    " ",
  );
for (const dayMode of ["calendar_ist", "business_1130_ist"]) {
  test(dayMode + " renders exactly 16 aligned columns, signed colors and both counts", () => {
    const html = render({ dayMode });
    const rows = html.match(/<tr\b.*?<\/tr>/gs);
    assert.equal(rows.length, 4);
    for (const tr of rows)
      assert.deepEqual(
        [...tr.matchAll(/data-profit-column="([^"]+)"/g)].map((m) => m[1]),
        keys,
      );
    const cells = [...rows[1].matchAll(/<td\b.*?<\/td>/gs)].map((m) => m[0]);
    assert.match(cells[0], /14 Dec 2026.*Mon/);
    assert.match(cells[1], /52 .*\/.* 54/);
    for (const i of [3, 5, 7, 8, 9]) assert.match(cells[i], /text-red-400/);
    for (const i of [2, 10, 11, 12, 13, 14]) assert.match(cells[i], /text-green-400/);
    for (const [i, amount] of [
      "₹1,298.00",
      "₹118.00",
      "₹1,180.00",
      "₹180.00",
      "₹1,000.00",
      "₹23.60",
      "₹4.13",
      "₹150.00",
      "₹822.27",
      "₹27.63",
      "₹849.90",
      "84.99%",
      "6.67×",
    ].entries())
      assert.ok(cells[i + 2].includes(amount), amount);
    assert.match(rows[2], /text-red-400[^>]*>.*-100.00%/);
    assert.match(rows[2], /text-amber-400[^>]*>0.50×/);
    assert.match(rows[3], /₹749.90.*68.17%.*3.14×/);
    assert.doesNotMatch(rows[0], /Ads \(USD\)|>Day<|Top-up charge/);
  });
}
test("date and ROAS filters use selected rows and new net revenue only", () => {
  const positive = render({ roasFilter: "positive" });
  assert.match(positive, /14 Dec 2026/);
  assert.doesNotMatch(positive, /15 Dec 2026/);
  assert.match(render({ selectedDates: [simple.date], roasFilter: "positive" }), /No data for the selected/);
  assert.doesNotMatch(render({ selectedDates: [simple.date] }), /14 Dec 2026/);
  assert.match(render({ roasFilter: "negative" }), /15 Dec 2026/);
});
test("other sources, USD, and Astro Map retain their own layout", () => {
  for (const html of [
    render({}, "google"),
    render({}, "all"),
    render({ currency: "USD" }),
    render({ scope: "astro-map", currency: "USD" }),
  ]) {
    assert.doesNotMatch(html, /india:meta:net-revenue-v1|Input Tax Credit/);
    assert.match(html, /data-profit-column="day"/);
  }
});
