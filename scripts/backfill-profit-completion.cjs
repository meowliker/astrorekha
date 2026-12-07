// Read-only unless --apply. Only reporting tables and their existing sync leases may be written.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto');
require('@next/env').loadEnvConfig(process.cwd());require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(process.cwd(),'src',id.slice(2)):id,...args)};
const apply=process.argv.includes('--apply'),out=process.env.PROFIT_AUDIT_FILE||'/tmp/astro-profit-completion-audit.json';
const writeTables=new Set(['profit_sheet','profit_sheet_calendar','soulmate_admin_settings','us_main_admin_settings','us_soulmate_admin_settings','admin_profit_report_cache']);
const writes={};const rawFetch=global.fetch;
const db=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false},global:{fetch:async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input.url||String(input)),method=init?.method||'GET';
 if(!['GET','HEAD'].includes(method)){
  const name=url.pathname.split('/').at(-1),rpc=url.pathname.includes('/rpc/');
  if(!apply||!(rpc?/^(claim|finish)_(soulmate|us_main|us_soulmate)_profit_sync$/.test(name):writeTables.has(name)))throw Error('Blocked non-reporting write: '+method+' '+name);
  writes[name]=(writes[name]||0)+1;
 }
 return rawFetch(input,init);
}}});
const {dueProfitDates,reportingToday,profitRefreshBatches}=require('../src/lib/profit-completion');
const {getMetaAccountCredentialsFromSettings,normalizeMetaAdAccountsSettings,getMetaAccountWindowForRequest}=require('../src/lib/meta-ad-accounts');
const {readSoulmateProfitLedger:readIndia,syncSoulmateProfitLedger:syncIndia}=require('../src/lib/soulmate-profit-ledger');
const {readSoulmateProfitLedger:readMain,syncSoulmateProfitLedger:syncMain}=require('../src/lib/us-main-profit-ledger');
const {readSoulmateProfitLedger:readSoul,syncSoulmateProfitLedger:syncSoul}=require('../src/lib/us-soulmate-profit-ledger');
const {syncProfitSheetRows}=require('../src/lib/normal-profit-report');
async function paymentFingerprint(cutoff){const result={};for(const [table,columns,amount] of [['payments','id,amount,currency,payment_status,paid_at,gateway,payment_mode,type','amount'],['soulmate_orders','id,amount,gst_amount,payment_status,paid_at,payment_mode','amount'],['us_main_orders','id,amount_cents,paid_amount_cents,payment_status,paid_at,payment_mode','amount_cents'],['us_soulmate_orders','id,amount,gst_amount,payment_status,paid_at,payment_mode','amount']]){let count=0,sum=0;const hash=crypto.createHash('sha256');for(let offset=0;;offset+=1000){const r=await db.from(table).select(columns).lt('created_at',cutoff).order('id').range(offset,offset+999);if(r.error)throw Error(table+': '+r.error.message);for(const row of r.data){count++;sum+=Number(row[amount]||0);hash.update(JSON.stringify(row));}if(r.data.length<1000)break;}result[table]={count,sum,sha256:hash.digest('hex')};}return result;}
(async()=>{
 const cutoff=new Date(Date.now()-2*86400000).toISOString();const report={apply,at:new Date().toISOString(),paymentCutoff:cutoff,before:await paymentFingerprint(cutoff),normal:[],regional:[],access:[],writes};
 const settings=await db.from('settings').select('value').eq('key','meta_ad_accounts').single();if(settings.error)throw Error(settings.error.message);
 const config=normalizeMetaAdAccountsSettings(settings.data.value),access=new Map();
 for(const account of config.accounts){try{const u=new URL('https://graph.facebook.com/v21.0/act_'+account.accountId+'/insights');u.search=new URLSearchParams({fields:'spend',time_range:JSON.stringify({since:account.startDate,until:account.startDate}),limit:'1'}).toString();const r=await fetch(u,{headers:{Authorization:'Bearer '+account.accessToken},signal:AbortSignal.timeout(20000)});const d=await r.json();const ok=r.ok&&!d.error;access.set(account.accountId,ok);report.access.push({account:account.label,id:account.accountId,ok,code:d.error?.code});}catch{access.set(account.accountId,false);report.access.push({account:account.label,id:account.accountId,ok:false});}}
 console.log('Historical account access',JSON.stringify(report.access));
 for(const [table,mode] of [['profit_sheet','business_1130_ist'],['profit_sheet_calendar','calendar_ist']]){
  const r=await db.from(table).select('*').order('date');if(r.error)throw Error(r.error.message);const today=reportingToday(mode),due=dueProfitDates(r.data,'2026-03-13',today,mode);const snapshot={table,mode,due,results:[]};report.normal.push(snapshot);
  for(const date of due){const blocked=config.accounts.filter(a=>getMetaAccountWindowForRequest(a,date,date,mode)&&!access.get(a.accountId)).map(a=>a.label||a.accountId);if(blocked.length){snapshot.results.push({date,status:'blocked',accounts:blocked});continue;}
   const rate=Number(r.data.find(row=>row.date===date)?.exchange_rate||r.data.filter(row=>row.date<=date&&Number(row.exchange_rate)>0).at(-1)?.exchange_rate);
   if(!apply){snapshot.results.push({date,status:'planned',rate});continue;}
   try{const result=await syncProfitSheetRows(db,date,date,rate,mode);snapshot.results.push({date,status:'synced',spend:result.rows[0].adsCostINR,orders:result.rows[0].transactionCount,revenue:result.rows[0].revenue});}catch(error){snapshot.results.push({date,status:'failed',error:error.message});}
   fs.writeFileSync(out,JSON.stringify(report,null,2),{mode:0o600});
  }console.log(table,JSON.stringify(snapshot.results));
 }
 for(const [funnel,start,read,sync] of [['soulmate','2026-10-15',readIndia,syncIndia],['us-main','2026-11-12',readMain,syncMain],['us-soulmate','2026-10-28',readSoul,syncSoul]]){
  const today=reportingToday('business_1130_ist'),r=await read(db,start,today),due=dueProfitDates(r.rows.map(row=>({date:row.date,synced_at:row.syncedAt,invalid:row.stale})),start,today,'business_1130_ist');const item={funnel,due,results:[]};report.regional.push(item);
  for(const batch of profitRefreshBatches(due)){try{if(apply)await sync(db,batch.start,batch.end);item.results.push({...batch,status:apply?'synced':'planned'});}catch(e){item.results.push({...batch,status:'failed',error:e.message});}fs.writeFileSync(out,JSON.stringify(report,null,2),{mode:0o600});}console.log(funnel,JSON.stringify(item.results));
 }
 if(apply){const invalid=await db.from('admin_profit_report_cache').delete().neq('cache_key','');if(invalid.error)throw Error('Unable to invalidate report cache');}
 report.after=await paymentFingerprint(cutoff);report.paymentsUnchanged=JSON.stringify(report.before)===JSON.stringify(report.after);fs.writeFileSync(out,JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({apply,paymentsUnchanged:report.paymentsUnchanged,writes,audit:out}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
