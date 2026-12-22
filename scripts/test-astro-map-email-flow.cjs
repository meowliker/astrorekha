// Entirely local: in-memory Postgres, fake private storage, and an intercepted email provider.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node', jsx: 'react-jsx' } });
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function(name, parent, ...args) {
  return originalResolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...args);
};
const { PGlite } = require('@electric-sql/pglite');
const server = require('../src/lib/astro-map/server');
const { runDeliveries } = require('../src/lib/astro-map/delivery');
const kinds = ['astrocartography', 'natal', 'love', 'numerology'];

test('paid order → one invoice email → complete approved collection → one report email, with failure recovery', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table admins(id text primary key,password_hash text);
    create table admin_workspace_members(admin_id text primary key,is_administrator boolean default false,active boolean default true,workspaces text[] not null default '{}',updated_at timestamptz default now(),constraint admin_workspace_members_workspaces_check check(workspaces <@ array['astrorekha','us-main','soulmate','us-soulmate','operations']::text[]));
    create table admin_access_audit(actor_id text,target_id text,before_state jsonb,after_state jsonb);
    create table us_main_admin_settings(id boolean primary key,accounts jsonb default '[]');insert into us_main_admin_settings(id) values(true);
    create table us_soulmate_admin_settings(id boolean primary key,accounts jsonb default '[]');insert into us_soulmate_admin_settings(id) values(true);
    create table payments(id text); create table us_soulmate_orders(id text); create table us_main_orders(id text);`);
  for (const file of ['20261214120000_us_astro_map.sql', '20261214153000_us_astro_map_automation.sql', '20261215180000_astro_map_tracking.sql', '20261215190000_astro_map_birth_confirmation.sql', '20261215200000_astro_map_confirmed_full_name.sql', '20261215210000_astro_map_unknown_time_default.sql', '20261216010000_astro_map_email_bundle.sql','20261216030000_astro_map_delivery_schedule.sql','20261216040000_astro_map_admin_reporting.sql']) {
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations', file), 'utf8'));
  }
  const q = async (sql, values = []) => JSON.parse(JSON.stringify((await db.query(sql, values)).rows));
  const files = new Map(), posts = [], events = [];
  let sendMode = 'ok', barrierMode = 'ok', schemaVersion = 2, failKind=null;
  // Minimal Supabase adapter: execute the actual migration functions and guards for every worker call.
  const adapter = {
    async rpc(name, params = {}) {
      if (name === 'us_astro_map_email_pipeline_version') return { data: schemaVersion === 2 ? (await q('select us_astro_map_email_pipeline_version() v'))[0].v : schemaVersion };
      assert.match(name, /^(?:(claim|begin)_us_astro_map_delivery|claim_us_astro_map_report|finish_us_astro_map_report_bundle|us_astro_map_generation_version)$/);
      if (name === 'begin_us_astro_map_delivery' && barrierMode === 'lost-response') {
        await q('select begin_us_astro_map_delivery($1,$2)', [params.p_id, params.p_lease]);
        return { error: { message: 'connection lost after commit' } };
      }
      try {
        const args = Object.entries(params).map(([key], n) => `${key}=>$${n + 1}`).join(',');
        const rows = await q(`select * from ${name}(${args})`, Object.values(params));
        return { data: name.startsWith('begin')||name==='us_astro_map_generation_version' ? rows[0][name] : rows, error: null };
      } catch (error) { return { error }; }
    },
    from(table) {
      assert.match(table, /^us_astro_map_(orders|invoices|deliveries|report_files|report_jobs)$/);
      const filters = [], values = []; let update, order, limit, single = false;
      const builder = {
        select() { return this; },
        update(value) { update = value; return this; },
        eq(key, value) { values.push(value); filters.push(`${key}=$${values.length}`); return this; },
        gt(key,value) { values.push(value);filters.push(`${key}>$${values.length}`);return this; },
        in(key, value) { values.push(value); filters.push(`${key}=any($${values.length})`); return this; },
        order(key) { order = key; return this; },
        limit(n) { limit = n; return this; },
        single() { single = true; return this; },
        maybeSingle() { single = true; return this; },
        async then(resolve, reject) {
          try {
            let sql = `select * from ${table}`;
            if (update) {
              const set = Object.entries(update).map(([key, value]) => { values.push(value); return `${key}=$${values.length}`; }).join(',');
              sql = `update ${table} set ${set}`;
            }
            if (filters.length) sql += ` where ${filters.join(' and ')}`;
            if (update) sql += ' returning *';
            else { if (order) sql += ` order by ${order}`; if (limit) sql += ` limit ${limit}`; }
            const rows = await q(sql, values);
            resolve({ data: single ? rows[0] || null : rows, error: null });
          } catch (error) { resolve({ data: null, error }); }
        },
      };
      return builder;
    },
    storage: { from() { return { async download(key) {
      const file = files.get(key);
      return file ? { data: new Blob([file]), error: null } : { error: 'missing file' };
    }, async upload(key,bytes){ if(failKind&&key.includes(`/${failKind}-`)){failKind=null;return {error:"storage interruption"};}files.set(key,bytes);return {error:null};} }; } },
  };
  t.mock.method(server, 'database', () => adapter);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const u = new URL(url);
    assert.equal(u.origin, 'https://api.brevo.com');
    if (options.method === 'POST') {
      const body = JSON.parse(options.body); posts.push(body);
      if (sendMode === 'http-500') return new Response('{}', { status: 500 });
      const messageId = `message-${posts.length}`;
      events.push({ tag: body.tags[1], event: 'delivered', messageId, date: new Date().toISOString() });
      if (sendMode === 'timeout') throw new Error('timeout after provider acceptance');
      return Response.json({ messageId });
    }
    assert.equal(u.pathname, '/v3/smtp/statistics/events');
    const tags = [u.searchParams.get('tags')];
    return Response.json({ events: events.filter(e => tags.includes(e.tag)) });
  });
  const previous = Object.fromEntries(['VERCEL_ENV','BREVO_API_KEY','US_SOULMATE_RECEIPT_SECRET'].map(k => [k, process.env[k]]));
  t.after(() => { for (const [k,v] of Object.entries(previous)) v === undefined ? delete process.env[k] : process.env[k] = v; });
  process.env.BREVO_API_KEY = 'local-test-only'; process.env.US_SOULMATE_RECEIPT_SECRET = 'local-test-only-'.repeat(4);
  process.env.VERCEL_ENV = 'preview';
  assert.equal((await runDeliveries()).skipped, 'Preview delivery disabled');
  assert.equal(posts.length, 0);
  process.env.VERCEL_ENV = 'production'; // Still fully intercepted; no external writes are possible.
  schemaVersion = 1;
  await assert.rejects(runDeliveries(), /migration is required/);
  assert.equal(posts.length, 0);
  schemaVersion = 2;
  const create = async (amount = 2700, environment = 'production', orderAnswers={}) => {
    const id = `us_am_${crypto.randomBytes(10).toString('hex')}`, session = crypto.randomUUID();
    await q("insert into us_astro_map_sessions(id,token_hash,environment) values($1,$2,$3)", [session, 'a'.repeat(64), environment]);
    await q("insert into us_astro_map_orders(id,session_id,checkout_key,checkout_fingerprint,customer_name,customer_email,answers,amount_cents,payment_mode,environment,birth_details_required) values($1,$2,$3,'test','Anay Tripathy','anay@example.invalid',$6,$4,'live',$5,true)", [id, session, crypto.randomUUID(), amount, environment, orderAnswers]);
    return id;
  };
  const pay = id => q("update us_astro_map_orders set payment_status='paid',paid_at=now()-interval '13 hours',delivery_due_at=now()+interval '11 hours',stripe_payment_id=$2 where id=$1", [id, `pi_${id}`]);
  const confirm = id => q('select confirm_us_astro_map_birth_details($1,$2)', [id, { fullName: 'Anay Tripathy', birthPlace: 'Raipur, Chhattisgarh, India', birthDate: '2003-06-28', birthTime: '12:30', unknownTime: false }]);
  const addFile = async (id, kind) => {
    const buffer = Buffer.from(`%PDF-1.4\n${id}/${kind}\n${'x'.repeat(5100)}\n%%EOF`), sha = crypto.createHash('sha256').update(buffer).digest('hex'), key = `${id}/${kind}-${sha}.pdf`;
    files.set(key, buffer);
    await q('select register_us_astro_map_report_file($1,$2,$3,$4,$5,$6)', [id, kind, key, sha, buffer.length, 'test-admin']);
    return key;
  };
  const approve = id => q("select approve_us_astro_map_order($1,'test-admin','Verified all four reports')", [id]);
  const ledger = async (id, kind = 'confirmation') => (await q('select * from us_astro_map_deliveries where order_id=$1 and kind=$2', [id, kind]))[0];

  const id = await create();
  await runDeliveries(); assert.equal(posts.length, 0, 'Unpaid order sends nothing');
  await pay(id);
  for (let n=0;n<3;n++) await q("update us_astro_map_orders set payment_status='paid' where id=$1", [id]);
  assert.equal((await q('select * from us_astro_map_invoices where order_id=$1', [id])).length, 1);
  assert.equal((await q('select * from us_astro_map_deliveries where order_id=$1', [id])).length, 2);
  await Promise.all([runDeliveries(), runDeliveries()]);
  assert.equal(posts.length, 1, 'Overlapping workers send one confirmation');
  assert.equal(posts[0].subject, 'Your Astro-map order is confirmed');
  assert.match(posts[0].textContent, /Discount \(ASTRO48\): -\$25.00/);
  assert.match(posts[0].htmlContent, /Confirm your details/);
  assert.equal(posts[0].attachment.length, 1);
  assert.match(posts[0].attachment[0].name, /^ARM-INV-\d{5,}\.pdf$/);
  assert.equal(Buffer.from(posts[0].attachment[0].content, 'base64').subarray(0,5).toString(), '%PDF-');
  await assert.rejects(addFile(id, 'natal'), /not editable/);
  await confirm(id); await confirm(id); // Retried form submissions do not requeue confirmation.
  await runDeliveries(); assert.equal(posts.length, 1);
  for (const kind of kinds.slice(0,3)) await addFile(id, kind);
  await assert.rejects(approve(id), /all four/);
  await runDeliveries(); assert.equal(posts.length, 1);
  const fourth = await addFile(id, 'numerology');
  await runDeliveries(); assert.equal(posts.length, 1, 'Unreviewed collection is not ready');
  await approve(id); await approve(id);
  await assert.rejects(addFile(id, 'love'), /not editable/);
  const saved = files.get(fourth); files.set(fourth, Buffer.from('damaged'));
  await runDeliveries(); assert.equal(posts.length, 1, 'Checksum mismatch blocks provider POST');
  assert.equal((await ledger(id, 'report')).status, 'failed');
  assert.equal((await ledger(id, 'report')).submitted_at, null);
  files.set(fourth, saved);
  await q("update us_astro_map_deliveries set status='queued',lease_id=null,lease_until=null where order_id=$1 and kind='report'", [id]);
  await Promise.all([runDeliveries(), runDeliveries()]);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].subject, 'Your Astro-map reports are ready');
  assert.deepEqual(posts[1].attachment.map(a => a.name), ['Astrocartography-Report.pdf','Natal-Chart-Report.pdf','Love-Report.pdf','Numerology-Report.pdf']);
  assert.match(posts[1].textContent, /Anay Tripathy/);
  await runDeliveries(); await runDeliveries(); assert.equal(posts.length, 2, 'Repeated polls do not resend');
  for (const kind of ['confirmation','report']) {
    assert.equal((await ledger(id,kind)).status, 'delivered');
    await assert.rejects(q("update us_astro_map_deliveries set status='queued',submitted_at=null where order_id=$1 and kind=$2", [id,kind]), /cannot be requeued/);
  }
  await assert.rejects(q('delete from us_astro_map_deliveries where order_id=$1', [id]), /cannot be deleted/);

  // Crash after provider accepts: reconcile with the original tag, never repeat the POST.
  const timeout = await create(); await pay(timeout); sendMode = 'timeout';
  await runDeliveries(); assert.equal(posts.length, 3);
  assert.equal((await ledger(timeout)).status, 'needs_review');
  sendMode = 'ok'; await runDeliveries();
  assert.equal((await ledger(timeout)).status, 'delivered'); assert.equal(posts.length, 3);
  const error = await create(); await pay(error); sendMode = 'http-500';
  await runDeliveries(); await runDeliveries();
  assert.equal((await ledger(error)).status, 'needs_review'); assert.equal(posts.length, 4);
  sendMode = 'ok';

  // A lost DB response at the pre-send barrier is also ambiguous, even before the POST.
  const lost = await create(); await pay(lost); barrierMode = 'lost-response';
  await runDeliveries(); assert.equal(posts.length, 4);
  await q("update us_astro_map_deliveries set status='needs_review' where order_id=$1 and kind='confirmation'", [lost]);
  barrierMode = 'ok'; await runDeliveries(); assert.equal(posts.length, 4);

  // An expired preparation lease can be reclaimed, but the old worker cannot cross the barrier.
  const stale = await create(); await pay(stale);
  const old = (await q('select * from claim_us_astro_map_delivery()'))[0];
  await q("update us_astro_map_deliveries set lease_until=now()-interval '1 second' where id=$1", [old.id]);
  const next = (await q('select * from claim_us_astro_map_delivery()'))[0];
  assert.notEqual(next.lease_id, old.lease_id);
  assert.equal((await q('select begin_us_astro_map_delivery($1,$2) ok', [old.id,old.lease_id]))[0].ok, false);
  assert.equal((await q('select begin_us_astro_map_delivery($1,$2) ok', [next.id,next.lease_id]))[0].ok, true);
  assert.equal((await q('select begin_us_astro_map_delivery($1,$2) ok', [next.id,next.lease_id]))[0].ok, false);
  await q("update us_astro_map_deliveries set status='needs_review' where id=$1", [next.id]);

  const refunded = await create(); await pay(refunded);
  await q('update us_astro_map_orders set refunded_cents=2700 where id=$1', [refunded]);
  const preview = await create(2700,'preview'); await pay(preview);
  await runDeliveries(); assert.equal(posts.length, 4, 'Refunds and preview orders never send');
  assert.equal((await ledger(refunded)).status, 'cancelled');

  const legacy = await create(3700); await pay(legacy); await runDeliveries();
  assert.match(posts[4].textContent, /Total paid: \$37.00/);
  assert.doesNotMatch(posts[4].textContent, /ASTRO48|\$52.00/);
  // The existing automatic generator must no longer approve a one-PDF order.
  const auto = await create(); await pay(auto); await confirm(auto);
  const lease = crypto.randomUUID(), pdf = Buffer.from('%PDF-1.4\n' + 'map'.repeat(2000) + '\n%%EOF');
  const sha = crypto.createHash('sha256').update(pdf).digest('hex');
  await q("update us_astro_map_report_jobs set status='running',stage='pdf',lease_id=$2,lease_until=now()+interval '5 minutes',checkpoint='{\"report\":{}}' where order_id=$1", [auto,lease]);
  await q('select finish_us_astro_map_report($1,$2,$3,$4,$5)', [auto,lease,`${auto}/generated-${sha}.pdf`,sha,pdf.length]);
  assert.equal((await q('select count(*)::int n from us_astro_map_report_files where order_id=$1',[auto]))[0].n,1);
  assert.equal((await q('select report_bundle_approved_at from us_astro_map_orders where id=$1',[auto]))[0].report_bundle_approved_at,null);
  assert.equal((await q('select status from us_astro_map_report_jobs where order_id=$1',[auto]))[0].status,'ready');
  await assert.rejects(approve(auto), /all four/);
  // A PDF copied from another order or generated before input confirmation cannot be registered.
  await assert.rejects(q('select register_us_astro_map_report_file($1,$2,$3,$4,$5,$6)', [auto,'natal',`${id}/wrong.pdf`,'b'.repeat(64),1000,'test-admin']), /belong to this order/);
  await assert.rejects(q("update us_astro_map_report_files set input_confirmed_at=now()-interval '1 day' where order_id=$1", [auto]), /confirmed inputs/);
  await assert.rejects(q("insert into us_astro_map_report_files(order_id,kind,storage_path,sha256,size_bytes,input_confirmed_at) select order_id,'natal',order_id||'/duplicate.pdf',sha256,size_bytes,input_confirmed_at from us_astro_map_report_files where order_id=$1",[auto]), /unique/);
  // Exceeding the combined attachment budget cannot approve even four otherwise valid registrations.
  for (const [n,kind] of kinds.slice(1).entries()) await q('select register_us_astro_map_report_file($1,$2,$3,$4,$5,$6)',[auto,kind,`${auto}/${kind}.pdf`,String(n+1).repeat(64),3145728,'test-admin']);
  await assert.rejects(approve(auto), /all four/);
  // Sequence width must grow; lpad must never truncate invoice numbers.
  await q("select setval('\"astro-map\".us_astro_map_invoice_seq',99999)");
  const rollover = await create(); await pay(rollover);
  assert.equal((await q('select number from us_astro_map_invoices where order_id=$1',[rollover]))[0].number, 'ARM-INV-100000');
  assert.equal((await q("select has_function_privilege('anon','public.begin_us_astro_map_delivery(uuid,uuid)','execute') ok"))[0].ok,false);
  assert.equal((await q("select has_table_privilege('anon','\"astro-map\".us_astro_map_report_files','select') ok"))[0].ok,false);
  // New generation cutover is local to this in-memory database.
  await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261216020000_astro_map_report_bundle_generation.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261222010000_astro_map_packages.sql'),'utf8'));
  await assert.rejects(q('select finish_us_astro_map_report($1,$2,$3,$4,$5)',[auto,lease,`${auto}/generated-${sha}.pdf`,sha,pdf.length]),/bundle worker required/);
  await q("update us_astro_map_report_jobs set status='cancelled',lease_id=null,lease_until=null");
  const catalog=require('../src/lib/astro-map/catalog');
  const answers=Object.fromEntries(catalog.quizSteps.filter(s=>s.kind!=='info').map(s=>[s.id,s.kind==='multi'?[s.options[0]]:s.options?s.options[0]:{birthDate:'1990-06-15',birthPlace:'New York, NY, United States'}[s.id]]));
  const generation=require('../src/lib/astro-map/report-worker');
  const render=require('../src/lib/astro-map/report-bundle');
  const context=require('../src/lib/astro-map/report-personalization');
  const originalFetch=globalThis.fetch;
  let calculationCalls=0,rendered=[],finishResponseLost=false;
  const originalRpc=adapter.rpc.bind(adapter);
  adapter.rpc=async(name,args)=>{const result=await originalRpc(name,args);if(name==='finish_us_astro_map_report_bundle'&&finishResponseLost&&!result.error){finishResponseLost=false;return {error:'lost finalization response after commit'};}return result;};
  t.mock.method(context,'validateChartContext',r=>r.personalization);
  t.mock.method(render,'renderBundleFile',async(kind,r)=>{
    assert.equal(r.name,'Anay Tripathy'); assert.equal(r.birthData.year,2003);assert.equal(r.birthData.hour,12);assert.equal(r.birthData.minute,30);
    assert.equal(r.birthData.place,'Raipur, Chhattisgarh, India');assert.equal(r.personalization.version,'mock-context');
    rendered.push(kind);return Buffer.from('%PDF-1.4\n'+kind+'x'.repeat(5200)+'\n%%EOF');
  });
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(String(url).startsWith('https://api.brevo.com'))return originalFetch(url,options);
    calculationCalls++; const body=JSON.parse(options.body);
    if(String(url).endsWith('/astro-map/birth')){assert.equal(body.year,2003);assert.equal(body.hour,12);assert.equal(body.minute,30);return Response.json({success:true,chart:{birth_data:{latitude:21.238091,longitude:81.633699,julian_day:2452818.7916666665}}});}
    if(String(url).endsWith('/astro-map/context')){assert.equal(body.birth.timezone,5.5);assert.equal(Object.keys(body.mc).length,10);return Response.json({version:'mock-context'});}
    assert.equal(url,'https://json.astrologyapi.com/v1/acg/travel');return Response.json(require('./fixtures/astro-map-provider.json'));
  });
  const previousEngine=process.env.ASTRO_ENGINE_URL,previousApi=process.env.ASTROLOGY_API;
  process.env.ASTRO_ENGINE_URL='https://engine.example.invalid';process.env.ASTROLOGY_API='local-fixture';
  t.after(()=>{previousEngine===undefined?delete process.env.ASTRO_ENGINE_URL:process.env.ASTRO_ENGINE_URL=previousEngine;previousApi===undefined?delete process.env.ASTROLOGY_API:process.env.ASTROLOGY_API=previousApi;});
  const makeAuto=async()=>{const n=await create(2700,'production',answers);await pay(n);return n;};
  const generated=await makeAuto();
  assert.equal((await generation.runReportGeneration()).generated,0,'No generation before confirmation');
  await confirm(generated);failKind='love';
  assert.equal((await generation.runReportGeneration()).failures,1);
  let savedJob=(await q('select * from us_astro_map_report_jobs where order_id=$1',[generated]))[0];
  assert.deepEqual(Object.keys(savedJob.checkpoint.files),['natal','astrocartography'],'Two verified files survive a later storage failure');
  assert.equal((await q('select count(*)::int n from us_astro_map_report_files where order_id=$1',[generated]))[0].n,0,'No partial registry or approval is committed');
  assert.equal((await q('select report_bundle_approved_at from us_astro_map_orders where id=$1',[generated]))[0].report_bundle_approved_at,null);
  await q('update us_astro_map_report_jobs set next_attempt_at=now() where order_id=$1',[generated]);
  finishResponseLost=true;
  assert.equal((await generation.runReportGeneration()).failures,1,'Lost RPC response is safe after atomic commit');
  assert.equal(calculationCalls,3,'Resume reuses birthplace, map and context');
  assert.deepEqual(rendered,['astrocartography','natal','love','love','numerology']);
  savedJob=(await q('select * from us_astro_map_report_jobs where order_id=$1',[generated]))[0];
  assert.equal(savedJob.status,'ready');
  assert.equal((await q('select count(*)::int n from us_astro_map_report_files where order_id=$1',[generated]))[0].n,4);
  await q('select finish_us_astro_map_report_bundle($1,$2,$3,$4)',[generated,crypto.randomUUID(),savedJob.checkpoint.input,savedJob.checkpoint.completedFiles]);
  assert.equal((await generation.runReportGeneration()).generated,0);
  const before=posts.length;
  for(let n=0;n<4;n++)await runDeliveries(); // May also release the earlier rollover order's confirmation.
  const bundlePosts=posts.slice(before).filter(p=>p.htmlContent.includes(generated));
  assert.equal(bundlePosts.filter(p=>p.attachment.length===4).length,1);
  assert.equal((await q("select count(*)::int n from us_astro_map_deliveries where order_id=$1 and kind='report'",[generated]))[0].n,1);
  assert.equal((await ledger(generated,'report')).status,'accepted');
  // Reject a stale lease, mismatched source details, partial manifests and refunds at the final transaction.
  const blocked=await makeAuto();await confirm(blocked);
  const job=(await q('select * from claim_us_astro_map_report()'))[0];assert.equal(job.order_id,blocked);
  const input={...savedJob.checkpoint.input,confirmedAt:(await q('select birth_details_confirmed_at from us_astro_map_orders where id=$1',[blocked]))[0].birth_details_confirmed_at};
  const manifest=savedJob.checkpoint.completedFiles.map(f=>({...f,path:f.path.replace(generated,blocked)}));
  const cp={...savedJob.checkpoint,input,files:Object.fromEntries(manifest.map(f=>[f.kind,f]))};
  await q("update us_astro_map_report_jobs set stage='pdf',checkpoint=$2 where order_id=$1",[blocked,cp]);
  const finish=(leaseId=job.lease_id,source=input,list=manifest)=>q('select finish_us_astro_map_report_bundle($1,$2,$3,$4)',[blocked,leaseId,source,list]);
  await assert.rejects(finish(crypto.randomUUID()),/lease or input/);
  await assert.rejects(finish(job.lease_id,{...input,details:{...input.details,fullName:'Wrong Person'}}),/lease or input/);
  await assert.rejects(finish(job.lease_id,input,manifest.slice(0,3)),/Purchased PDFs/);
  await assert.rejects(finish(job.lease_id,input,[...manifest.slice(0,3),manifest[0]]),/Distinct report/);
  await q("update us_astro_map_report_jobs set lease_until=now()-interval '1 second' where order_id=$1",[blocked]);
  await assert.rejects(finish(),/lease or input/);
  await q('update us_astro_map_orders set refunded_cents=2700 where id=$1',[blocked]);
  await assert.rejects(finish(),/Eligible confirmed/);
  assert.equal((await q('select count(*)::int n from us_astro_map_report_files where order_id=$1',[blocked]))[0].n,0);
  assert.equal((await q("select has_function_privilege('anon','public.finish_us_astro_map_report_bundle(text,uuid,jsonb,jsonb)','execute') ok"))[0].ok,false);

  // A newly paid, already generated bundle is held for 12 hours, even after retries/approval.
  const held=await create();
  await q("update us_astro_map_orders set payment_status='paid',paid_at=now(),delivery_due_at=now()+interval '24 hours',stripe_payment_id=$2 where id=$1",[held,`pi_${held}`]);
  await confirm(held);for(const kind of kinds)await addFile(held,kind);await approve(held);
  await runDeliveries();const beforeHeld=posts.length;
  const scheduled=await ledger(held,'report');
  assert.ok(Math.abs(Date.parse(scheduled.scheduled_at)-Date.now()-12*3600000)<5000);
  await approve(held);await runDeliveries();assert.equal(posts.length,beforeHeld,'Approval cannot release an early report');
  await q("update us_astro_map_deliveries set scheduled_at=now() where id=$1",[scheduled.id]);
  assert.equal((await ledger(held,'report')).scheduled_at,scheduled.scheduled_at,'Retries cannot bypass paid+12h');
  const earlyLease=crypto.randomUUID();
  await q("update us_astro_map_deliveries set status='sending',lease_id=$2,lease_until=now()+interval '1 minute' where id=$1",[scheduled.id,earlyLease]);
  assert.equal((await q('select begin_us_astro_map_delivery($1,$2) ok',[scheduled.id,earlyLease]))[0].ok,false,'Old workers cannot send before the hold expires');
  assert.equal((await ledger(held,'report')).submitted_at,null);
  const dashboard=(await q("select us_astro_map_admin_dashboard(current_date-2,current_date,true) report"))[0].report;
  assert.ok(dashboard.paidOrders>0);assert.ok(dashboard.generated>0);assert.ok(Array.isArray(dashboard.tracking));
  assert.equal((await q("select has_function_privilege('anon','public.us_astro_map_admin_dashboard(date,date,boolean)','execute') ok"))[0].ok,false);

  // Campaign ownership is enforced in both directions, not only in the UI.
  const campaign=[{accountId:'123456',campaignIds:['987654']}];
  await q('select save_us_astro_map_admin_settings(1,$1)',[campaign]);
  await assert.rejects(q('update us_main_admin_settings set accounts=$1',[campaign]),/already assigned/);
  await assert.rejects(q('select save_us_astro_map_admin_settings(1,$1)',[[]]),/Settings changed/);
  await q('select save_us_astro_map_admin_settings(2,$1)',[[]]);
  await q('update us_soulmate_admin_settings set accounts=$1',[campaign]);
  await assert.rejects(q('select save_us_astro_map_admin_settings(3,$1)',[campaign]),/already assigned/);
  await q("select set_us_astro_map_admin_cost('2026-12-16',0,200,'no ads','test-admin')");
  assert.equal((await q("select count(*)::int n from us_astro_map_audit where action='admin_costs'"))[0].n,1);
  assert.equal((await q("select has_table_privilege('anon','public.us_astro_map_admin_settings','select') ok"))[0].ok,false);
  // Reporting respects IST midnight and the profit sheet's 11:30 AM IST boundary.
  const edge=await create();
  await q("update us_astro_map_sessions set created_at='2026-12-14T18:30:00Z' where id=(select session_id from us_astro_map_orders where id=$1)",[edge]);
  await q("update us_astro_map_orders set payment_status='paid',paid_at='2026-12-15T05:59:59Z',delivery_due_at='2026-12-16T05:59:59Z',stripe_payment_id=$2 where id=$1",[edge,`pi_${edge}`]);
  const yesterday=(await q("select us_astro_map_admin_dashboard('2026-12-14','2026-12-14',true) v"))[0].v;
  assert.equal(yesterday.paidOrders,1);assert.equal(yesterday.gross,2700);
  const calendar=(await q("select us_astro_map_admin_dashboard('2026-12-15','2026-12-15',false) v"))[0].v;
  assert.ok(calendar.paidOrders>=1);assert.ok(calendar.visits>=1);

  // Exercise the package-aware order, invoice, generation, approval and send path.
  const purchase = async (plan, cents) => {
    const id = 'us_am_'+crypto.randomBytes(10).toString('hex');
    await q("insert into us_astro_map_orders(id,session_id,checkout_key,checkout_fingerprint,customer_name,customer_email,answers,amount_cents,payment_mode,environment,birth_details_required,plan_id) select $1,session_id,$2,'test','Anay Tripathy','anay@example.invalid',answers,$3,'live','production',true,$4 from us_astro_map_orders where id=$5",[id,crypto.randomUUID(),cents,plan,generated]);
    return id;
  };
  await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261222010100_astro_map_require_package.sql'),'utf8'));
  for (const file of ['20261216060000_astro_map_tracking_queue.sql','20261222020000_astro_map_plan_reporting.sql']) {
    await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations',file),'utf8'));
  }
  const purchases = new Map();
  await assert.rejects(purchase(null,2700), /package required/);
  assert.equal((await q("select us_astro_map_bundle_ready($1) ready",[generated]))[0].ready,true);
  await assert.rejects(purchase('complete',2700), /package_price/);
  await assert.rejects(purchase('bad',4700), /package_price/);
  for(const [plan,cents,expected] of [['map',2700,['astrocartography']],['love',3700,['astrocartography','love']],['complete',4700,kinds]]) {
    const id=await purchase(plan,cents);
    purchases.set(id,{plan,cents});
    await assert.rejects(q('update us_astro_map_orders set plan_id=null where id=$1',[id]),/immutable/);
    await pay(id);await confirm(id);
    if(plan!=='complete') await assert.rejects(addFile(id,'natal'),/not purchased/);
    const offset=rendered.length;
    assert.equal((await generation.runReportGeneration()).generated,1);
    assert.deepEqual(rendered.slice(offset),expected);
    for(let n=0;n<3;n++)await runDeliveries();
    const sent=posts.filter(p=>p.htmlContent.includes(id));
    assert.equal(sent.length,2);
    const invoice=sent.find(p=>p.subject.includes('confirmed'));
    const delivery=sent.find(p=>p!==invoice);
    assert.ok(invoice.textContent.includes('Total paid: $'+(cents/100).toFixed(2)));
    assert.doesNotMatch(invoice.textContent,/ASTRO48|\$52\.00/);
    assert.equal(delivery.attachment.length,expected.length);
    for (const kind of kinds) {
      const title={astrocartography:'Astrocartography',natal:'Natal Chart',love:'Love',numerology:'Numerology'}[kind]+' Report';
      assert.equal(invoice.textContent.includes(title+': $'),expected.includes(kind));
      assert.equal(delivery.attachment.some(f=>f.name===title.replaceAll(' ','-')+'.pdf'),expected.includes(kind));
    }
  }
  // Repeated paid notifications must leave a single conversion per provider.
  const { mapTrackingPayload } = require('../src/lib/astro-map/tracking-server');
  for(const id of purchases.keys()) await q("update us_astro_map_orders set payment_status='paid' where id=$1",[id]);
  for(const provider of ['ga','meta']) {
    const claim=()=>q("select claim_us_astro_map_tracking($1,20) job",[provider]);
    const jobs=[];
    for(let n=0;n<10;n++) {
      const rows=await claim();
      if(!rows.length)break;
      for(const {job} of rows){
        if(purchases.has(job.event_id)) jobs.push(job);
        await q("select finish_us_astro_map_tracking($1,$2,$3,'accepted',null)",[job.event_id,provider,job.lease_id]);
      }
    }
    assert.equal(jobs.length,3);
    assert.equal(new Set(jobs.map(j=>j.event_id)).size,3);
    for(const job of jobs){
      const {plan,cents}=purchases.get(job.event_id);
      assert.equal(job.plan_id,plan);
      assert.equal(job.order_amount_cents,cents);
      const payload=mapTrackingPayload(job);
      const ga=payload.ga.events[0].params;
      assert.equal(ga.transaction_id,job.event_id);
      assert.equal(payload.meta.event_id,job.event_id);
      assert.equal(ga.items[0].price,cents/100);
      assert.equal(ga.items[0].quantity,1);
      assert.equal(ga.items[0].item_variant,payload.meta.custom_data.content_name);
      for(const params of [ga,payload.meta.custom_data]){
        assert.equal(params.value,cents/100);
        assert.equal(params.currency,'USD');
        assert.equal(params.plan_id,plan);
      }
      for(const amount_cents of [null,0,cents+1000]) {
        assert.throws(()=>mapTrackingPayload({...job,event:{...job.event,amount_cents}}),/does not match/);
      }
      assert.throws(()=>mapTrackingPayload({...job,plan_id:'invalid'}),/does not match/);
    }
    assert.deepEqual(await claim(),[]);
  }
  for(const business of [true,false]){
    const {report}= (await q("select us_astro_map_admin_dashboard(current_date-2,current_date,$1) report",[business]))[0];
    assert.equal(report.plans.reduce((s,p)=>s+p.gross,0),report.gross);
    assert.equal(report.plans.reduce((s,p)=>s+p.orders,0),report.paidOrders);
    assert.equal(report.plans.reduce((s,p)=>s+p.refunds,0),report.refunds);
    assert.ok(report.plans.some(p=>p.plan_id===null && p.orders>0));
    for(const {plan,cents} of purchases.values()){
      assert.deepEqual(report.plans.find(p=>p.plan_id===plan),{plan_id:plan,orders:1,gross:cents,refunds:0});
    }
  }
  const products=(await q("select us_astro_map_admin_dashboard(current_date-2,current_date,true) report"))[0].report.products;
  const countFor=kind=>products.find(p=>p.kind===kind).purchased;
  assert.equal(countFor('astrocartography')-countFor('natal'),2);
  assert.equal(countFor('love')-countFor('numerology'),1);
});
