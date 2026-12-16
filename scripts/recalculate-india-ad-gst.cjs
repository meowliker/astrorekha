// Rebuild reporting fields only. Raw sales, spend, account evidence, refresh times
// and recharge events are immutable inputs. Top-ups and fees stay response-only.
const assert = require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
require('tsconfig-paths').register({baseUrl:process.cwd(),paths:{'@/*':['src/*']}});
const { getSupabaseAdmin } = require('../src/lib/supabase-admin');
const { directIndianSpend, calculateProfitSheetGst, INDIAN_AD_GST_START_DATE } = require('../src/lib/profit-sheet-gst');
const { applySoulmateAdCredit } = require('../src/lib/soulmate-profit-ledger');
const { incompleteProfitSnapshot, reportingToday } = require('../src/lib/profit-completion');

const tables = [
  ['profit_sheet_calendar','calendar_ist'],
  ['profit_sheet','business_1130_ist'],
  ['soulmate_profit_sheet','business_1130_ist'],
];
const cents = n => Math.round(n*100);
const same = (a,b) => a != null && b != null && cents(a) === cents(b);
function calculate(row, mode) {
  if (row.data) {
    const d = row.data;
    if (d.adScope !== 'selected_campaigns_v1' || d.adsInr == null || d.revenue == null ||
      incompleteProfitSnapshot({date:row.date,synced_at:d.observedAt || row.synced_at},mode)) return null;
    assert.equal(d.date,row.date);
    assert.ok(Number.isSafeInteger(d.salesGst) && Number.isSafeInteger(d.revenue));
    assert.ok(d.accounts.every(a=>a.accountId && ['INR','USD'].includes(a.currency) && Number.isSafeInteger(a.adsInr)));
    const {salesGst,adGst,profit} = applySoulmateAdCredit(d);
    assert.ok(Number.isSafeInteger(profit) && adGst <= 0, row.date);
    if (d.salesGst === salesGst && d.adGst === adGst && d.profit === profit) return {};
    return {data:{...d,salesGst,adGst,profit}};
  }
  const eligible = row.date >= INDIAN_AD_GST_START_DATE;
  // Old partial days can still have their derived figures recalculated. Never
  // promote them to complete snapshots or infer any missing ad spend.
  if (row.source === 'meta_balance_snapshot' || row.invalid ||
    (eligible && (incompleteProfitSnapshot(row,mode) || row.indian_ad_spend_inr == null || !Array.isArray(row.indian_ad_accounts)))) return null;
  const accounts = eligible ? row.indian_ad_accounts : [];
  assert.ok(accounts.every(a=>a.accountId && Number.isFinite(a.spendInr)));
  if (eligible) assert.ok(same(row.indian_ad_spend_inr,accounts.reduce((sum,a)=>sum+a.spendInr,0)),row.date);
  assert.ok(Number.isFinite(row.revenue) && Number.isFinite(row.ads_cost_inr));
  const {gst} = calculateProfitSheetGst(row.revenue,.18,directIndianSpend(accounts));
  const net = row.revenue-gst-row.ads_cost_inr;
  const percent = row.revenue>0 ? net/row.revenue*100 : 0;
  if (same(gst,row.gst) && same(net,row.net_revenue) && same(percent,row.profit_percent)) return {};
  return {gst,net_revenue:net,profit_percent:percent};
}

async function run(db, apply) {
  const plans = [];
  for (const [table,mode] of tables) {
    const end = reportingToday(mode);
    const {data,error} = await db.from(table).select('*')
      .lte('date',end).order('date');
    if (error || !data?.length || data.length>=1000) throw Error('Check coverage for '+table);
    const skipped = [];
    let changed = 0;
    for (const row of data) {
      const patch = calculate(row,mode);
      if (!patch) { skipped.push(row.date); continue; }
      if (!Object.keys(patch).length) continue;
      assert.deepEqual(calculate({...row,...patch},mode),{});
      plans.push({table,mode,row,patch});
      changed++;
    }
    console.log(table,{checked:data.length,changed,skipped});
  }
  if (!apply) return plans.length;
  async function update({table,mode,row,patch}) {
    let query = db.from(table).update(patch).eq('date',row.date).eq('synced_at',row.synced_at);
    if (row.data) query = query.eq('config_revision',row.config_revision);
    else query = query.eq('updated_at',row.updated_at);
    const {data,error} = await query.select('*').single();
    if (error || !data) throw Error('Update conflict or error for '+table+' '+row.date+'. Recheck before retrying.');
    const expected = {...row,...patch};
    // Some reporting tables timestamp any update.
    assert.deepEqual({...data,updated_at:row.updated_at},{...expected,updated_at:row.updated_at});
    assert.deepEqual(calculate(data,mode),{});
  }
  for (let i=0;i<plans.length;i+=6) await Promise.all(plans.slice(i,i+6).map(update));
  console.log('Verified writes',plans.length);
  return plans.length;
}
if (require.main === module) {
  const db=getSupabaseAdmin({fresh:true});
  run(db,process.argv.includes('--apply')).catch(e=>{console.error(e.message.slice(0,200));process.exitCode=1});
}
module.exports={calculate,run};
