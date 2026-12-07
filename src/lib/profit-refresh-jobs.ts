import type { SupabaseClient } from '@supabase/supabase-js';
import { dueProfitDates, profitRefreshBatches, reportingToday, type ProfitTiming } from './profit-completion';
export type RegionalProfit = 'soulmate'|'us-main'|'us-soulmate';
export async function refreshRegionalProfit(db:SupabaseClient,funnel:RegionalProfit,start?:string,end?:string,maxBatches=3) {
  const modules=funnel==='soulmate'?await import('./soulmate-profit-ledger'):funnel==='us-main'?await import('./us-main-profit-ledger'):await import('./us-soulmate-profit-ledger');
  const first=start||(funnel==='soulmate'?'2026-10-15':funnel==='us-main'?'2026-11-12':'2026-10-28');
  const last=end||reportingToday('business_1130_ist');
  const report=await modules.readSoulmateProfitLedger(db,first,last);
  const due=dueProfitDates(report.rows.map(row=>({date:row.date,synced_at:row.syncedAt,invalid:row.stale})),first,last,'business_1130_ist');
  const synced:{start:string;end:string}[]=[],failed:{start:string;end:string;error:string}[]=[];
  // Latest windows first; a denied historical account cannot starve current reporting.
  for(const batch of profitRefreshBatches(due).reverse().slice(0,maxBatches)){
    try{await modules.syncSoulmateProfitLedger(db,batch.start,batch.end);synced.push(batch);}
    catch(error){failed.push({...batch,error:error instanceof Error?error.message:'Reporting refresh failed'});}
  }
  return {synced,failed,pending:due.length};
}
export async function refreshNormalProfit(db:SupabaseClient,mode:ProfitTiming,maxDays=14) {
  const table=mode==='calendar_ist'?'profit_sheet_calendar':'profit_sheet',today=reportingToday(mode);
  const saved=await db.from(table).select('date,synced_at,source,exchange_rate').gte('date','2026-03-13').lte('date',today).order('date');
  if(saved.error)throw new Error('Unable to check reporting completion.');
  const due=dueProfitDates(saved.data||[],'2026-03-13',today,mode).reverse().slice(0,maxDays);
  const {syncProfitSheetRows}=await import('./normal-profit-report');
  const synced:string[]=[],failed:{date:string;error:string}[]=[];
  const deadline=Date.now()+220000;
  for(const date of due){
    if(Date.now()>deadline)break;
    const rate=Number(saved.data?.find(row=>row.date===date)?.exchange_rate||saved.data?.filter(row=>row.date<=date&&Number(row.exchange_rate)>0).at(-1)?.exchange_rate);
    try{if(!Number.isFinite(rate)||rate<=0)throw new Error('A saved reporting exchange rate is required.');await syncProfitSheetRows(db,date,date,rate,mode);synced.push(date);}
    catch(error){failed.push({date,error:error instanceof Error?error.message:'Reporting refresh failed'});}
  }
  return {synced,failed};
}
