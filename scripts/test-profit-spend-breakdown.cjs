// Run with: node --test scripts/test-profit-spend-breakdown.cjs
// Executes the actual route and time-window helpers with isolated DB/Meta fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

function loadTS(file, requireModule, globals = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8').replace('await handleCachedGET(request)', globals.cached ? 'await handleCachedGET(request)' : 'await handleGET(request)'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, require: requireModule, console, URL, Date, Intl, Map, Error,
    process: { env: {} }, AbortSignal, ...globals }, { filename: file });
  return exports;
}

const helpers = loadTS('src/lib/meta-ad-accounts.ts', require);
const financeEvents = loadTS('src/lib/finance-events.ts', require);
const profitGst = loadTS('src/lib/profit-sheet-gst.ts', require);
const purchaseMetadata = loadTS('src/lib/payu-purchase-metadata.ts', require);
const soulmateOrders = loadTS('src/lib/soulmate-orders.ts', require);
const defaultAccounts = [
  { accountId: 'usd', label: 'USD account', accessToken: 'secret-usd', startDate: '2026-09-07', startTime: '13:00', active: true },
  { accountId: 'inr', label: 'INR account', accessToken: 'secret-inr', startDate: '2026-09-01', startTime: '11:30', active: true },
  { accountId: 'future', label: 'Future account', accessToken: 'secret-future', startDate: '2026-09-08', startTime: '11:30', active: true },
];

function fixture(options = {}) {
  const requests = [], writes = [], payuReads = [];
  const storedRows = options.savedRows ? [...options.savedRows] : [];
  const now = new Date(options.now || '2026-09-07T10:00:00Z').getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const db = {
    from(table) {
      const filters = {}; let bounds = [0, 999];
      const query = {
        select() { return query; }, eq(key, value) { filters[key] = value; return query; }, in(key, value) { filters[key] = value; return query; },
        gte() { return query; }, lte() { return query; }, lt() { return query; }, order() { return query; },
        range(start, end) { bounds = [start, end]; return query; },
        upsert(rows) {
          writes.push(...rows.map(row=>row.date));
          assert.notEqual(table,"payments","Profit refresh must not write payments");
          if (table === 'profit_sheet_calendar' || table === 'profit_sheet') for(const row of rows){const at=storedRows.findIndex(x=>x.date===row.date);if(at<0)storedRows.push(row);else storedRows[at]=row;}
          return { error: null };
        },
        then(resolve) { resolve({ data: table === 'payments' ? Array.isArray(filters.gateway)
          ? [...(options.paytmRows || []).map(row => ({...row,gateway:'paytm'})), ...(options.pineRows || []).map(row => ({...row,gateway:'pinelabs'}))].filter(row => row.payment_mode === 'live' && ['paid', 'refunded'].includes(row.payment_status)).slice(bounds[0], bounds[1] + 1)
          : [] : storedRows, error: table === 'payments' && Array.isArray(filters.gateway) && options.failPaytm ? { message: 'DB unavailable' } : null }); },
        async single() { assert.equal(table, 'admin_sessions'); return { data: { expires_at: options.expired ? '2020-01-01' : '2099-01-01' } }; },
        async maybeSingle() {
          if (table === 'settings') return { data: { value: { accounts: options.accounts || defaultAccounts } } };
          assert.equal(table, options.dayMode === 'calendar_ist' ? 'profit_sheet_calendar' : 'profit_sheet');
          return { data: { exchange_rate: 100 } };
        },
      };
      return query;
    },
  };
  const fetch = async (input) => {
    const url = new URL(input);
    requests.push(url);
    const id = url.pathname.split('/')[2].replace('act_', '');
    assert.notEqual(id, 'future');
    if (options.fail && id === 'inr') return { ok: false, json: async () => ({ error: { message: 'Token failed' } }) };
    if (options.permissionDenied && id === 'inr') return { ok: false, json: async () => ({ error: { code: 200, message: 'Ad account owner has NOT grant ads_read permission' } }) };
    if (!url.pathname.endsWith('/insights')) return { ok: true, json: async () => ({ name: id, currency: id === 'inr' ? 'INR' : 'USD', timezone_offset_hours_utc: id === 'inr' ? 5.5 : -6 }) };
    assert.deepEqual(JSON.parse(url.searchParams.get('filtering')), [{field:'campaign.id',operator:'IN',value:['111111']}]);
    const hourly = url.searchParams.has('breakdowns');
    const rows = options.zero ? [] : hourly
      ? (options.hourlyByAccount?.[id] || (id === 'inr' ? [[11, 200], [12, 300]] : [[0, 5], [1, 10], [2, 20]])).map(([hour, spend]) => ({
        date_start: '2026-09-07', spend: String(spend), hourly_stats_aggregated_by_advertiser_time_zone: `${String(hour).padStart(2, '0')}:00:00 - ${String(hour).padStart(2, '0')}:59:59`,
      }))
      : [{ date_start: '2026-09-07', spend: String(options.dailyByAccount?.[id] ?? (id === 'inr' ? 500 : 35)) }];
    return { ok: true, json: async () => ({ data: rows, ...(options.paginated && hourly ? { paging: { next: 'more' } } : {}) }) };
  };
  const route = loadTS('src/lib/normal-profit-report.ts', (name) => {
    // Fee response decorators have separate arithmetic tests; this harness exercises the underlying ledger.
    if (name === '@/lib/platform-fee-response') return {withPlatformFees: async (_request, response) => response};
    if (name === './profit-topup-response') return {withTopUpCharges: async (_request, response) => response};
    if (name === './superprofile-finance') return {readSuperProfileFinance: async () => [], SUPERPROFILE_REPORTING_NOTE: 'Cosmofeed verification time'};
    // Workspace authorization is exercised separately by test-admin-access-gate.cjs.
    if (name === '@/lib/normal-meta-campaigns') return { scopeNormalMetaCredentials: async (_db, accounts) => { if(options.campaignFailure) throw Error('Taskmaster IND (1162666038376290): Meta denied ads_read permission.'); return accounts.map(a => ({...a,campaignIds:['111111']})); }, normalCampaignFilter: () => JSON.stringify([{field:'campaign.id',operator:'IN',value:['111111']}]) };
    if (name === './profit-completion') return loadTS('src/lib/profit-completion.ts', require, {Date:FixedDate});
    if (name === '@/lib/google-profit-sheet') return {};
    if (name === '@/lib/profit-report-cache') return {cachedProfitReport: async (_db, _key, load) => load(), profitReportCacheKey: () => 'fixture', invalidateProfitReports: async () => {}};
    if (name === '@/lib/admin-access') return { withAdminAccess: handler => handler };
    if (name === '@/lib/admin-acquisition') return { parseAdSource: params => params.get('adSource') || 'all' };
    if (name === '@/lib/admin-source-finance') return { readAdSourceFinance: async () => { if (!options.finance) throw new Error('Unexpected source-finance call'); return options.finance; } };
    if (name === '@/lib/profit-financial-bounds') return loadTS('src/lib/profit-financial-bounds.ts', () => profitGst);
    if (name === '@/lib/google-ads-reporting') return { googleSpendBoundsForDay: () => options.googleBounds || null, readGoogleSpend: async () => ({complete:!options.googleError,accounts:[],warnings:options.googleError?['Google unavailable']:[]}), googleSpendForDay: () => options.googleError ? null : ({total:options.googleCost||0,indian:0}) };
    if (name === '@supabase/supabase-js') return { createClient: () => db };
    if (name === '@/lib/meta-ad-accounts') return helpers;
    if (name === '@/lib/finance-events') return financeEvents;
    if (name === '@/lib/soulmate-orders') return soulmateOrders;
    if (name === '@/lib/profit-sheet-gst') return profitGst;
    if (name === '@/lib/payu-purchase-metadata') return purchaseMetadata;
    if (name === '@/lib/payu-api') return { getPayUTransactions: async (...range) => {payuReads.push(range);return options.payuTransactions || [];} };
    return require(name);
  }, { cached: options.cached, Date: FixedDate, fetch, console: { ...console, error() {} } });
  return { requests, writes, payuReads, storedRows, get: async (query = 'token=test&breakdownDate=2026-09-07') => {
    const response = await route.GET({ url: `http://localhost/api/admin/profit-sheet?${query}`, headers: new Headers() });
    return { status: response.status, body: await response.json() };
  } };
}

test('requires admin auth and rejects invalid dates before calling Meta', async () => {
  for (const [options, query, status] of [
    [{}, 'breakdownDate=2026-09-07', 401],
    [{ expired: true }, 'token=test&breakdownDate=2026-09-07', 401],
    [{}, 'token=test&breakdownDate=2026-02-31', 400],
    [{}, 'token=test&breakdownDate=2099-01-01', 400],
  ]) {
    const f = fixture(options); assert.equal((await f.get(query)).status, status); assert.equal(f.requests.length, 0);
  }
});

test('splits mixed currency accounts at business/start boundaries and remains read-only even with sync parameter', async () => {
  const f = fixture();
  const { status, body } = await f.get('token=test&breakdownDate=2026-09-07&sync=range');
  assert.equal(status, 200);
  assert.equal(body.accounts.length, 2);
  assert.equal(body.accounts[0].spend, 25); // 50% of $10 + $20 after 1 PM IST
  assert.equal(body.accounts[1].spend, 400); // 50% of ₹200 + ₹300 after 11:30 IST
  assert.equal(body.totalINR, 2900);
  assert.equal(body.totalUSD, 29);
  assert.equal(body.exchangeRate, 100);
  assert.equal(body.accounts.reduce((sum, account) => sum + account.inr, 0), body.totalINR);
  assert.equal(JSON.stringify(body).includes('secret-'), false);
});

test('calendar sheet clips account start times and splits Costa Rica hours at midnight IST', async () => {
  const f = fixture({
    dayMode: 'calendar_ist',
    now: '2026-09-08T09:00:00Z',
    accounts: [
      { accountId: 'usd', label: 'Costa Rica account', accessToken: 'secret-usd', startDate: '2026-09-07', startTime: '00:00', active: true },
      { accountId: 'inr', label: 'IST account', accessToken: 'secret-inr', startDate: '2026-09-07', startTime: '13:30', active: true },
    ],
    hourlyByAccount: {
      usd: [[11, 10], [12, 20], [13, 30]],
      inr: [[13, 10], [14, 20]],
    },
    dailyByAccount: { usd: 60, inr: 30 },
  });
  const { status, body } = await f.get('token=test&breakdownDate=2026-09-07&dayMode=calendar_ist');
  assert.equal(status, 200);
  assert.equal(body.dayMode, 'calendar_ist');
  assert.equal(body.accounts.length, 2);
  assert.equal(body.accounts.find((account) => account.accountId === 'usd').spend, 20); // 22:30 hour + half of 23:30 hour
  assert.equal(body.accounts.find((account) => account.accountId === 'inr').spend, 25); // half of 13:00 hour + 14:00 hour
  assert.equal(body.totalINR, 2025);
  assert.equal(body.totalUSD, 20.25);
});

test('calendar sheet uses aligned IST daily totals once for a full day', async () => {
  const f = fixture({
    dayMode: 'calendar_ist',
    now: '2026-09-08T09:00:00Z',
    accounts: [{ accountId: 'inr', label: 'IST account', accessToken: 'secret-inr', startDate: '2026-09-07', startTime: '00:00', active: true }],
  });
  const { status, body } = await f.get('token=test&breakdownDate=2026-09-07&dayMode=calendar_ist');
  assert.equal(status, 200);
  assert.equal(body.accounts.length, 1);
  assert.equal(body.accounts[0].inr, 500);
  assert.equal(body.totalINR, 500);
});

test('calendar sync stores midnight-window PayU revenue in its own ledger', async () => {
  const f = fixture({
    dayMode: 'calendar_ist',
    now: '2026-09-08T09:00:00Z',
    accounts: [],
    payuTransactions: [
      { txnid: 'morning', status: 'success', amount: '100', addedon: '2026-09-07 10:00:00', udf2: 'bundle' },
      { txnid: 'afternoon', status: 'success', amount: '200', addedon: '2026-09-07 12:00:00', udf2: 'bundle' },
      { txnid: 'next-midnight', status: 'success', amount: '300', addedon: '2026-09-08 00:10:00', udf2: 'bundle' },
    ],
  });
  const { status, body } = await f.get('token=test&startDate=2026-09-07&endDate=2026-09-07&dayMode=calendar_ist&sync=range&exchangeRate=100');
  assert.equal(status, 200);
  assert.equal(body.dayMode, 'calendar_ist');
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].revenue, 300);
  assert.equal(body.rows[0].transactionCount, 2);
  assert.equal(body.rows[0].bundleRevenue, 300);
  assert.equal(f.storedRows.length, 1);
  assert.equal(f.storedRows[0].date, '2026-09-07');
  assert.equal(f.storedRows[0].revenue, 300);
});

test('calendar keeps saved days and includes receipts with unknown spend for missing days', async () => {
  const f = fixture({
    dayMode: 'calendar_ist',
    finance: [{date:'2026-09-06',received:50000,refund:0,bundleReceived:50000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}],
    savedRows: [
      { date: '2026-09-05', day: 'Sat', revenue: 100 },
      { date: '2026-09-07', day: 'Mon', revenue: 200 },
    ],
  });
  const { status, body } = await f.get('token=test&startDate=2026-09-05&endDate=2026-09-07&dayMode=calendar_ist&exchangeRate=100');
  assert.equal(status, 200);
  assert.equal(body.rows.length, 3);
  assert.equal(body.rows[1].revenue, 500);
  assert.equal(body.rows[1].adsCostINR, null);
  assert.equal(body.rows[1].netRevenue, null);
  assert.equal(body.totals.revenue, 800);
  assert.equal(body.totals.adsCostINR, null);
  assert.equal(f.storedRows.length, 2);
  assert.equal(body.missingRanges.length, 1);
  assert.equal(body.missingRanges[0].startDate, '2026-09-06');
  assert.equal(body.missingRanges[0].endDate, '2026-09-06');
  assert.equal(body.missingRanges[0].days, 1);
  assert.equal(f.requests.length, 0);
});

test('aligned full-day daily totals are not counted twice with hourly data', async () => {
  const f = fixture({ accounts: [{ ...defaultAccounts[0], startTime: '11:30' }] });
  const { body } = await f.get(); assert.equal(body.totalUSD, 35); assert.equal(body.accounts[0].usd, 35);
});

test('current partial hour does not leak spend before configured start', async () => {
  const f = fixture({ accounts: [defaultAccounts[0]], now: '2026-09-07T07:15:00Z' }); // 12:45 IST
  const { body } = await f.get(); assert.equal(body.totalUSD, 0);
});

test('zero spend is returned as zero for configured accounts', async () => {
  const { status, body } = await fixture({ zero: true }).get();
  assert.equal(status, 200); assert.equal(body.totalINR, 0); assert.equal(body.accounts.length, 2);
});

test('missing access, failed requests and pagination cannot masquerade as a complete total', async () => {
  for (const options of [{ fail: true }, { paginated: true }, { accounts: [{ ...defaultAccounts[0], accessToken: '' }] }]) {
    const { status, body } = await fixture(options).get();
    assert.equal(status, 500); assert.ok(body.error); assert.equal(body.accounts, undefined);
  }
});

test('Meta read permission failure identifies the blocked account', async () => {
  const { status, body } = await fixture({ permissionDenied: true }).get();
  assert.equal(status, 500);
  assert.match(body.error, /Meta denied ads_read access to INR account/);
});

test('standalone soulmate sales and refunds never enter either Profit Sheet ledger', async () => {
  for (const dayMode of ['calendar_ist', 'business_1130_ist']) {
    const f = fixture({ dayMode, now: '2026-09-08T09:00:00Z', accounts: [], payuTransactions: [
      { txnid: 'pay_existing', status: 'success', amount: '100', addedon: '2026-09-07 13:00:00', udf2: 'bundle' },
      { txnid: 'sm_sale', status: 'success', amount: '1180', addedon: '2026-09-07 14:00:00', udf2: 'soulmate_standalone' },
      { txnid: 'sm_sale', status: 'refund_success', amount: '1180', addedon: '2026-09-07 15:00:00', udf2: 'soulmate_standalone' },
      { txnid: 'sm_lost_udf', status: 'success', amount: '1768.82', addedon: '2026-09-07 16:00:00' },
    ] });
    const { status, body } = await f.get(`token=test&startDate=2026-09-07&endDate=2026-09-07&dayMode=${dayMode}&sync=range&exchangeRate=100`);
    assert.equal(status, 200);
    assert.equal(body.rows[0].revenue, 100);
    assert.equal(body.rows[0].transactionCount, 1);
    assert.equal(body.rows[0].refundAmount, 0);
    assert.equal(f.storedRows[0].revenue, 100);
  }
});


test('gateway breakdown matches received/refunds/net in the synced sheet, with the same business boundary', async () => {
  const options = { now: '2026-10-28T15:00:00Z', accounts: [], payuTransactions: [
    { txnid: 'pay_a', status: 'success', amount: '100.25', addedon: '2026-10-28 11:30:00' },
    { txnid: 'pay_refund', status: 'refunded', amount: '10.05', addedon: '2026-10-28 13:00:00' },
    { txnid: 'pay_earlier', status: 'success', amount: '500', addedon: '2026-10-28 11:29:59' },
    { txnid: 'sm_separate', status: 'success', amount: '999', addedon: '2026-10-28 14:00:00' },
    { txnid: 'pay_failed', status: 'failed', amount: '1000', addedon: '2026-10-28 15:00:00' },
  ], paytmRows: [
    { id: 'ptma', amount: 65962, type: 'bundle', paid_at: '2026-10-28T06:00:00Z', created_at: '2026-10-28T05:59:00Z', payment_status: 'paid', payment_mode: 'live' },
    { id: 'pay_refund_ptm_a', amount: -5962, type: 'bundle', paid_at: '2026-10-28T06:01:00Z', payment_status: 'refunded', payment_mode: 'live' },
    { id: 'ptmb', amount: 10000, type: 'bundle', paid_at: '2026-10-28T05:59:59Z', payment_status: 'paid', payment_mode: 'live' },
    { id: 'ptmtest', amount: 100000, type: 'bundle', paid_at: '2026-10-28T06:00:00Z', payment_status: 'paid', payment_mode: 'test' },
    { id: 'ptmpending', amount: 100000, type: 'bundle', paid_at: null, payment_status: 'pending', payment_mode: 'live' },
  ] };
  const f = fixture(options);
  const result = await f.get('token=test&revenueBreakdownDate=2026-10-28&sync=range');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.gateways.map(g => [g.gateway, g.received, g.refunds, g.revenue, g.salesCount]),
    [['airpay', 0, 0, 0, 0], ['payu', 100.25, 10.05, 90.2, 1], ['paytm', 659.62, 59.62, 600, 1], ['pinelabs', 0, 0, 0, 0]]);
  assert.equal(result.body.revenue, 690.2); assert.equal(f.storedRows.length, 0); assert.equal(f.requests.length, 0);
  const synced = await f.get('token=test&startDate=2026-10-28&endDate=2026-10-28&sync=range&exchangeRate=85');
  assert.equal(synced.status, 200);
  assert.equal(Math.round(synced.body.rows[0].revenue * 100), Math.round(result.body.revenue * 100));
  assert.equal(Math.round(synced.body.rows[0].grossRevenue * 100), Math.round(result.body.received * 100));
  const calendar = await fixture({...options, dayMode:'calendar_ist'}).get('token=test&dayMode=calendar_ist&revenueBreakdownDate=2026-10-28');
  assert.equal(calendar.body.received, 1359.87);
});

test('revenue breakdown validates authentication/date and never converts source failures into zero', async () => {
  for (const [options, query, status] of [
    [{}, 'revenueBreakdownDate=2026-09-07', 401],
    [{expired:true}, 'token=test&revenueBreakdownDate=2026-09-07', 401],
    [{}, 'token=test&revenueBreakdownDate=2026-02-31', 400],
    [{}, 'token=test&revenueBreakdownDate=2099-01-01', 400],
    [{failPaytm:true}, 'token=test&revenueBreakdownDate=2026-09-07', 500],
  ]) { assert.equal((await fixture(options).get(query)).status, status); }
});

test('revenue breakdown reads all pages of Paytm payments', async () => {
  const paytmRows = Array.from({length:1001}, (_, i) => ({id:'ptm'+i, amount:100, type:'bundle', paid_at:'2026-09-07T06:30:00Z', payment_status:'paid', payment_mode:'live'}));
  const result = await fixture({paytmRows}).get('token=test&revenueBreakdownDate=2026-09-07');
  assert.equal(result.status,200); assert.equal(result.body.gateways.find(g=>g.gateway==='paytm').received,1001); assert.equal(result.body.gateways.find(g=>g.gateway==='paytm').salesCount,1001);
});

test('Pine Labs verified revenue and refunds use the same day boundaries and sheet totals', async () => {
  const f = fixture({now:'2026-10-28T15:00:00Z',accounts:[],pineRows:[
    {id:'pnl1',amount:65962,type:'bundle',paid_at:'2026-10-28T06:00:00Z',payment_status:'paid',payment_mode:'live'},
    {id:'refund1',amount:-5962,type:'bundle',paid_at:'2026-10-28T07:00:00Z',payment_status:'refunded',payment_mode:'live'},
    {id:'pnlprevious',amount:10000,type:'bundle',paid_at:'2026-10-28T05:59:59Z',payment_status:'paid',payment_mode:'live'},
    {id:'pnltest',amount:50000,type:'bundle',paid_at:'2026-10-28T06:00:00Z',payment_status:'paid',payment_mode:'test'},
    {id:'pnlfailed',amount:50000,type:'bundle',paid_at:'2026-10-28T06:00:00Z',payment_status:'failed',payment_mode:'live'},
  ]});
  const {body,status}=await f.get('token=test&revenueBreakdownDate=2026-10-28');assert.equal(status,200);
  assert.equal(body.gateways.find(g=>g.gateway==='pinelabs').gateway,'pinelabs');assert.equal(body.gateways.find(g=>g.gateway==='pinelabs').received,659.62);assert.equal(body.gateways.find(g=>g.gateway==='pinelabs').refunds,59.62);assert.equal(body.revenue,600);
  const synced=await f.get('token=test&startDate=2026-10-28&endDate=2026-10-28&sync=range&exchangeRate=85');assert.equal(synced.body.rows[0].revenue,600);
});

// Google reporting overlays must never rewrite the saved Meta ledger or duplicate spend.
test('Google costs overlay combined profit exactly once, without writes', async () => {
 const saved={date:'2026-09-07',synced_at:'2026-09-07T09:00:00Z',revenue:1000,gross_revenue:1000,ads_cost_inr:100,ads_cost_usd:1,bundle_revenue:1000,transaction_count:1};
 const f=fixture({savedRows:[saved],googleCost:200});
 const query='token=test&startDate=2026-09-07&endDate=2026-09-07&exchangeRate=100';
 for(let i=0;i<2;i++){const {status,body}=await f.get(query);assert.equal(status,200);assert.equal(body.rows[0].adsCostINR,300);assert.equal(body.rows[0].adsCostUSD,3);assert.equal(body.rows[0].netRevenue,520);}
 assert.equal(f.storedRows.length,1);assert.equal(f.storedRows[0].ads_cost_inr,100);
});
test('missing Google costs preserve sales and withhold combined profit',async()=>{
 const f=fixture({savedRows:[{date:'2026-09-07',synced_at:'2026-09-07T09:00:00Z',revenue:1000,ads_cost_inr:100}],googleError:true});
 const {status,body}=await f.get('token=test&startDate=2026-09-07&endDate=2026-09-07&exchangeRate=100');
 assert.equal(status,200);assert.equal(body.rows[0].revenue,1000);assert.equal(body.rows[0].adsCostINR,null);assert.equal(body.rows[0].netRevenue,null);assert.equal(body.totals.roas,null);assert.equal(f.storedRows.length,1);
});
test('Google-only profit uses source sales and Google spend, excluding saved Meta spend',async()=>{
 const f=fixture({savedRows:[{date:'2026-09-07',synced_at:'2026-09-07T09:00:00Z',revenue:9000,ads_cost_inr:500}],googleCost:200,finance:[{date:'2026-09-07',received:100000,refund:0,bundleReceived:100000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}]});
 const {status,body}=await f.get('token=test&adSource=google&startDate=2026-09-07&endDate=2026-09-07&exchangeRate=100');
 assert.equal(status,200);assert.equal(body.rows[0].revenue,1000);assert.equal(body.rows[0].adsCostINR,200);assert.equal(body.rows[0].netRevenue,620);assert.equal(body.rows[0].roas,5);assert.equal(f.requests.length,0);assert.equal(f.storedRows.length,1);
});

test('Meta selected-range refresh updates the canonical ledger before projecting source sales',async()=>{
 const f=fixture({finance:[{date:'2026-09-07',received:100000,refund:0,bundleReceived:100000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}]});
 const {status,body}=await f.get('token=test&adSource=meta&startDate=2026-09-07&endDate=2026-09-07&sync=range&exchangeRate=100');
 assert.equal(status,200);assert.equal(f.storedRows.length,1);assert.equal(body.rows[0].revenue,1000);
 assert.equal(body.rows[0].adsCostINR,f.storedRows[0].ads_cost_inr);assert.ok(body.rows[0].adsCostINR>0);
 assert.equal(body.syncedRange.start,'2026-09-07');assert.equal(body.syncWarning,null);
});

test('split-hour Google ranges preserve exact sales and add Meta spend only once',async()=>{
 const saved={date:'2026-09-07',synced_at:'2026-09-07T09:00:00Z',revenue:1000,gross_revenue:1000,ads_cost_inr:100,ads_cost_usd:1};
 const googleBounds={total:{min:200,max:250},indian:{min:0,max:0}};
 const f=fixture({savedRows:[saved],googleError:true,googleBounds});
 const {status,body}=await f.get('token=test&startDate=2026-09-07&endDate=2026-09-07&exchangeRate=100');
 assert.equal(status,200);const r=body.rows[0];assert.equal(r.revenue,1000);assert.equal(r.adsCostINR,null);assert.equal(r.roas,null);
 assert.deepEqual(r.financialBounds.adsCostINR,{min:300,max:350});assert.deepEqual(r.financialBounds.netRevenue,{min:470,max:520});
 assert.equal(f.storedRows[0].ads_cost_inr,100);
});
test('Google-only ranges exclude Meta costs and retain source-specific sales',async()=>{
 const f=fixture({googleError:true,googleBounds:{total:{min:200,max:250},indian:{min:0,max:0}},finance:[{date:'2026-09-07',received:100000,refund:0,bundleReceived:100000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}]});
 const {status,body}=await f.get('token=test&adSource=google&startDate=2026-09-07&endDate=2026-09-07&exchangeRate=100');
 assert.equal(status,200);assert.deepEqual(body.rows[0].financialBounds.adsCostINR,{min:200,max:250});assert.deepEqual(body.rows[0].financialBounds.netRevenue,{min:570,max:620});assert.equal(f.storedRows.length,0);
});

for (const dayMode of ['calendar_ist','business_1130_ist']) {
  for (const source of ['all','meta']) {
    for (const cached of [false,true]) {
      test(`Meta access failure preserves saved figures and missing-day revenue: ${dayMode}/${source}/${cached?'automatic':'manual'}`, async()=>{
        const saved={date:'2026-09-07',synced_at:'2026-09-07T09:00:00Z',day:'Mon',revenue:1000,gross_revenue:1000,ads_cost_inr:100,ads_cost_usd:1,bundle_revenue:1000,transaction_count:1};
        const finance=[{date:'2026-09-06',received:50000,refund:1000,bundleReceived:50000,bundleRefund:1000,orders:2,refunds:1,bundleOrders:2},
          {date:'2026-09-07',received:100000,refund:0,bundleReceived:100000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}];
        const f=fixture({savedRows:[saved],finance,campaignFailure:true,dayMode,cached});
        const query=`token=test&startDate=2026-09-06&endDate=2026-09-07&dayMode=${dayMode}&adSource=${source}&exchangeRate=100${cached?'':'&sync=range'}`;
        for(let i=0;i<2;i++){
          const {status,body}=await f.get(query);
          assert.equal(status,200,JSON.stringify(body));
          assert.equal(body.rows.length,2);
          assert.equal(body.rows[0].revenue,490);
          assert.equal(body.rows[0].adsCostINR,null);
          assert.equal(body.rows[0].netRevenue,null);
          assert.equal(body.rows[1].adsCostINR,100);
          assert.equal(body.rows[1].revenue,1000);
          assert.equal(body.rows.reduce((s,r)=>s+r.revenue,0),1490);
          assert.equal(new Set(body.rows.map(r=>r.date)).size,2);
          assert.match(body.syncWarning,/Taskmaster IND.*ads_read/);
          assert.equal(body.syncedRange,null);
        }
        assert.deepEqual(f.storedRows,[saved]);
        assert.equal(f.requests.length,0);
      });
    }
  }
}
for(const dayMode of ['business_1130_ist','calendar_ist'])test('closed partial '+dayMode+' snapshots never display zero as verified spend when recovery fails',async()=>{
 const saved={date:'2026-09-07',synced_at:'2026-09-07T06:00:34Z',source:'meta_balance_snapshot',day:'Mon',revenue:0,ads_cost_inr:0,ads_cost_usd:0};
 const f=fixture({savedRows:[saved],now:'2026-09-10T09:00Z',dayMode,cached:true,campaignFailure:true,finance:[{date:'2026-09-07',received:10000,refund:0,orders:1,refunds:0,bundleReceived:10000,bundleRefund:0,bundleOrders:1}]});
 const r=await f.get(`token=test&adSource=meta&startDate=2026-09-07&endDate=2026-09-07&dayMode=${dayMode}&exchangeRate=100`);
 assert.equal(r.status,200);assert.equal(r.body.rows[0].adsCostINR,null);assert.equal(r.body.rows[0].netRevenue,null);assert.equal(r.body.rows[0].revenue,100);assert.match(r.body.syncWarning,/sync|access|permission/i);assert.deepEqual(f.storedRows,[saved]);
});
for(const dayMode of ['business_1130_ist','calendar_ist'])test('automatic refresh repairs yesterday’s partial '+dayMode+' row once without duplicating it or writing payments',async()=>{
 const saved={date:'2026-09-07',synced_at:'2026-09-07T06:00:34Z',source:'meta_balance_snapshot',day:'Mon',revenue:0,ads_cost_inr:0,ads_cost_usd:0};
 const f=fixture({savedRows:[saved],now:'2026-09-08T09:00Z',dayMode,cached:true,accounts:defaultAccounts.slice(0,2),payuTransactions:[{txnid:'pay_verified',status:'success',amount:'100',addedon:'2026-09-07 15:00:00',udf2:'bundle'}]});
 const q=`token=test&startDate=2026-09-07&endDate=2026-09-07&dayMode=${dayMode}&exchangeRate=100`;
 const first=await f.get(q);assert.equal(first.status,200);assert.ok(first.body.rows[0].adsCostINR>0);assert.equal(first.body.rows[0].revenue,100);assert.equal(f.storedRows.length,1);
 const calls=f.requests.length;const second=await f.get(q);assert.equal(second.status,200);assert.equal(second.body.rows[0].adsCostINR,first.body.rows[0].adsCostINR);assert.equal(f.storedRows.length,1);assert.equal(f.requests.length,calls);
});

for (const dayMode of ['calendar_ist','business_1130_ist']) {
  const dates = Array.from({length:14},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'));
  const savedRows = dates.map(date=>({date,synced_at:'2026-12-14T08:59:59Z',ads_cost_inr:123,ads_cost_usd:1.23,revenue:500}));
  const finance = dates.map(date=>({date,received:50000,refund:0,bundleReceived:50000,bundleRefund:0,orders:1,refunds:0,bundleOrders:1}));
  const options = {cached:true,dayMode,now:'2026-12-14T09:00:00Z',accounts:[defaultAccounts[1]],savedRows,finance,zero:true};
  const query = 'token=test&adSource=meta&dayMode='+dayMode+'&exchangeRate=100&startDate=2026-12-01&endDate=';
  for (const flag of ['refresh=1','sync=range','sync=last2']) {
    test(dayMode+' '+flag+' displays 14 saved days but syncs only yesterday and today',async()=>{
      const f = fixture(options);
      const {status,body} = await f.get(query+dates[13]+'&'+flag);
      assert.equal(status,200,JSON.stringify(body));
      assert.deepEqual(f.writes,dates.slice(-2));
      assert.deepEqual(body.rows.map(row=>row.date),dates);
      assert.ok(body.rows.slice(0,12).every(row=>row.adsCostINR===123));
      assert.deepEqual(f.storedRows.slice(0,12),savedRows.slice(0,12));
      const insights = f.requests.filter(url=>url.pathname.endsWith('/insights'));
      assert.equal(insights.length,2);
      for (const url of insights) assert.deepEqual(JSON.parse(url.searchParams.get('time_range')),{since:dates[12],until:dates[13]});
      assert.equal(f.payuReads.length,1);
      assert.equal(f.payuReads[0][0],dates[12]);
    });
  }
  test(dayMode+' saved history, even with gaps, never triggers dashboard sync',async()=>{
    for (const flag of ['','&refresh=1','&sync=range','&sync=last2']) {
      const f=fixture({...options,savedRows:savedRows.slice(0,10),finance:finance.slice(0,12)});
      const {status,body}=await f.get(query+dates[11]+flag);
      assert.equal(status,200);
      assert.equal(body.rows[0].adsCostINR,123);
      assert.equal(body.rows[11].adsCostINR,null);
      assert.equal(body.syncedRange,null);
      assert.deepEqual([f.requests,f.writes,f.payuReads],[[],[],[]]);
    }
  });
  test(dayMode+' date picks, older clients and automatic refresh cannot expand the two-day window',async()=>{
    for (const [flag,expected] of [
      ['&refresh=1&refreshDates=2026-12-01,2026-12-14',[dates[13]]],
      ['&sync=range&syncStartDate=2026-12-01&syncEndDate=2026-12-07',[]],
      ['',dates.slice(-2)]
    ]) {
      const f=fixture({...options,savedRows:[]});
      const {status}=await f.get(query+dates[13]+flag);
      assert.equal(status,200);
      assert.deepEqual(f.writes,expected);
    }
  });
  test(dayMode+' refresh just before 11:30 IST uses the active reporting day',async()=>{
    const f=fixture({...options,now:'2026-12-14T05:59:59Z'});
    await f.get(query+dates[13]+'&refresh=1');
    assert.deepEqual(f.writes,dayMode==='calendar_ist'?dates.slice(-2):dates.slice(11,13));
  });
}

for(const dayMode of ['business_1130_ist','calendar_ist']){
 for(const [type,accounts,credit] of [
  ['agency only',[['1824756195370935',100],['1123080110423751',300]],0],
  ['direct only',[['12345',120],['67890',280]],72],
  ['mixed',[['act_1824756195370935',100],['12345',300]],54],
 ]){
  test(dayMode+' saved '+type+' GST excludes Shiprocket spend without losing actual spend',async()=>{
   const date='2026-12-06';
   const savedRows=[{date,revenue:1000,gst:108,ads_cost_inr:400,ads_cost_usd:4,indian_ad_spend_inr:400,
    indian_ad_accounts:accounts.map(([accountId,spendInr])=>({accountId,spendInr,accountName:'Renamed'})),synced_at:'2026-12-08T10:00:00Z'}];
   const f=fixture({dayMode,now:'2026-12-14T08:00:00Z',cached:true,savedRows,
    finance:[{date,received:100000,refund:0,bundleReceived:100000,orders:1,bundleOrders:1}]});
   const {body,status}=await f.get('token=test&adSource=meta&dayMode='+dayMode+'&exchangeRate=100&startDate='+date+'&endDate='+date);
   assert.equal(status,200);const row=body.rows[0];
   assert.equal(row.gstBreakdown.adGstCredit,credit);assert.equal(row.gst,180-credit);
   assert.equal(row.adsCostINR,400);assert.equal(row.gstBreakdown.indianAdSpendInr,400);
   assert.equal(row.netRevenue,420+credit);assert.equal(f.requests.length,0);assert.equal(f.writes.length,0);
  });
 }
}
