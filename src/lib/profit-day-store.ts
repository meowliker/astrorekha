import type { SupabaseClient } from '@supabase/supabase-js';
import { shiftReportDate } from './profit-completion';

// Service-only table. These keys are distinct from leased, expiring range responses.
const table = 'admin_profit_report_cache';
const prefix = (scope:string) => 'profit-day:v1:'+scope+':';
export function reportDates(start:string,end:string) {
  const dates:string[]=[];
  for(let d=start;d<=end;d=shiftReportDate(d,1)) dates.push(d);
  return dates;
}
export async function readProfitDays<T>(db:SupabaseClient,scope:string,start:string,end:string) {
  const key = prefix(scope);
  const {data,error}=await db.from(table).select('cache_key,payload').gte('cache_key',key+start).lte('cache_key',key+end).order('cache_key');
  if(error) throw new Error('Unable to read daily Profit Sheet history.');
  const result=new Map<string,T>();
  for(const row of data || []) if(row.cache_key.startsWith(key) && row.payload) result.set(row.cache_key.slice(key.length),row.payload as T);
  return result;
}
export async function saveProfitDays<T>(db:SupabaseClient,scope:string,days:Map<string,T>,insertOnly=false) {
  if(!days.size) return;
  const fetched_at=new Date().toISOString();
  const rows=Array.from(days,([date,payload])=>({cache_key:prefix(scope)+date,payload,fetched_at}));
  const {error}=await db.from(table).upsert(rows,{onConflict:'cache_key',ignoreDuplicates:insertOnly});
  if(error) throw new Error('Unable to save daily Profit Sheet history.');
}
