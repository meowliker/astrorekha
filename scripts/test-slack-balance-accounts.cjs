// No real accounts, API calls, cron invocations or Slack messages.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Module = require('node:module');
const path = require('node:path');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...rest);
};
const { NextRequest } = require('next/server');
const { createClient } = require('@supabase/supabase-js');
const balances = require('../src/lib/monitoring-ad-balances');
const { listSlackAccounts } = require('../src/lib/slack-balance-accounts');
const stub = (file, exports) => {
  const id = require.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

test('admin-only Slack accounts verify Meta access and stay isolated from regular monitoring', async t => {
  const linked = [
    { accountId: '123456', accessToken: 'first' }, { accountId: '234567', accessToken: 'second' },
    { accountId: '345678', accessToken: 'retired', active: false },
  ];
  const extra = '1707004627798874';
  let admin = false, pauseAll = false, spent = 1234, denied = false;
  const rows = new Map(), slots = new Set(), sent = [], reads = [];
  const json = data => Response.json(data);
  const db = createClient('https://example.invalid', 'test-only', {
    auth: { persistSession: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), table = u.pathname.split('/').pop(), key = u.searchParams.get('key')?.slice(3);
      const body = init.body && JSON.parse(init.body);
      if (table === 'admin_sessions') return json([{ admin_id: 'qa', expires_at: '2099-01-01' }]);
      if (table === 'admin_workspace_members') return json([{ admin_id: 'qa', active: true, is_administrator: admin, workspaces: ['operations'] }]);
      if (table.endsWith('_admin_settings')) return json([{ accounts: [] }]);
      if (table === 'monitoring_balance_digests') {
        if (init.method === 'POST') {
          const slot = body.date + body.delivery_slot;
          if (slots.has(slot)) return Response.json({code:'23505'}, { status:409 });
          slots.add(slot);
        }
        return json([]);
      }
      assert.equal(table, 'settings');
      if (key === 'meta_ad_accounts') return json([{value:{accounts:linked}}]);
      if (key === 'monitoring_alert_delivery') return json([{value:{paused:pauseAll}}]);
      if (init.method === 'POST') { rows.set(body.key, body); return json([]); }
      if (init.method === 'PATCH') { rows.set(key, { key, ...body }); return json({key}); }
      if (init.method === 'DELETE') { rows.delete(key); return json([]); }
      assert.equal(u.searchParams.get('key'), 'like.slack-balance:%');
      return json([...rows.values()]);
    } },
  });
  stub('../src/lib/supabase-admin', { getSupabaseAdmin: () => db });
  stub('../src/lib/system-monitoring', { deliverMonitoringMessage: async (_db, run, events, message, envOnly, channel) => {
    assert.equal(channel, pauseAll ? 'additional-balance-summary' : 'slack'); assert.equal(events[0].event, 'summary');
    sent.push(message.slackText); return 1;
  }});
  const { runDailyBalanceDigest } = require('../src/lib/monitoring-balance-digest');
  const route = require('../src/app/api/admin/account-balances/slack/route');
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  global.fetch = async (url, init) => {
    const id = new URL(url).pathname.split('act_')[1];
    reads.push(id);
    if (id === extra && (denied || init.headers.Authorization !== 'Bearer second')) return json({error:{message:'private provider error'}});
    return json({id:'act_'+id,name:'Example <!here> @channel',currency:'INR',spend_cap:id==='456789'?'0':'100000',amount_spent:String(spent),balance:'99999999'});
  };
  const request = (method, accountId, enabled) => route[method](new NextRequest('https://example.invalid/api/admin/account-balances/slack',{
    method, headers:{'x-admin-session':'a'.repeat(64)}, body: method==='GET'?undefined:JSON.stringify({accountId,enabled}),
  }));
  for (const method of ['GET','POST','PATCH','DELETE']) assert.equal((await request(method,extra,true)).status,403);
  admin=true;
  assert.equal((await request('POST','12345?token=x')).status,400);
  for (const id of ['123456','345678','2022187855078303']) assert.equal((await request('POST',id)).status,409);
  assert.equal(reads.length,0);
  assert.equal((await request('POST','456789')).status,422);
  denied=true; assert.equal((await request('POST',extra)).status,422); denied=false;
  assert.equal(rows.size,0);
  assert.equal((await request('POST',' act_'+extra+' ')).status,201);
  assert.equal((await request('POST',extra)).status,409);
  const view=await (await request('GET')).json();
  assert.equal(view.accounts[0].remaining,987.66);
  assert.doesNotMatch(JSON.stringify([view,[...rows.values()]]),/first|second|accessToken|private provider error/);
  assert.equal(sent.length,0);
  assert.equal((await request('PATCH',extra,false)).status,200);
  reads.length=0;
  const paused=await balances.collectAdBalanceChecks(db,Date.now(),await listSlackAccounts(db));
  assert(!reads.includes(extra));assert(!paused.some(c=>c.adBalance.group==='External'));
  const evening=new Date('2026-12-23T12:30:00Z'), midnight=new Date('2026-12-23T18:30:00Z');
  pauseAll=true;
  assert.equal((await runDailyBalanceDigest(db,evening)).skipped,true);
  assert.equal(sent.length,0);assert.equal(slots.size,0);
  assert.equal((await request('PATCH',extra,true)).status,200);
  reads.length=0;
  await Promise.all([runDailyBalanceDigest(db,evening),runDailyBalanceDigest(db,evening)]);
  assert.deepEqual(new Set(reads),new Set([extra]));
  assert.doesNotMatch(sent[0],/\(123456\)|\(234567\)/);
  pauseAll=false;
  spent=90000;await runDailyBalanceDigest(db,midnight);
  assert.equal(sent.length,2);assert.match(sent[0],/₹987.66/);assert.match(sent[1],/₹100.00/);
  assert.match(sent[1],/\(123456\)/);
  for(const message of sent) {assert.equal(message.split(extra).length,2);assert.doesNotMatch(message.split('Additional Meta accounts')[1],/<!here>|@channel|first|second|Low balance/);}
  denied=true;const extras=await listSlackAccounts(db);
  const check=await balances.collectAdBalanceChecks(db,Date.now(),extras);
  assert.match(balances.buildDailyBalanceAlert(check,midnight).slackText,/Additional Meta accounts[\s\S]+Unavailable/);
  denied=false;reads.length=0;
  await balances.collectAdBalanceChecks(db); assert(!reads.includes(extra));
  linked.push({accountId:extra,accessToken:'second'});
  const shared=await balances.collectAdBalanceChecks(db,Date.now(),extras);
  assert.equal(shared.filter(c=>c.adBalance.accountId===extra).length,1);
  assert.equal((await request('DELETE',extra)).status,200);assert.equal(rows.size,0);
});
