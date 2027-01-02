import {googleProfitRegion} from './google-profit-region';
import type { NextRequest } from 'next/server';
import { googleOrderAccount, savedGoogleCampaigns } from './google-ads-reporting';
import { getSupabaseAdmin } from './supabase-admin';
import { SUPERPROFILE_REPORTING_NOTE } from './superprofile-finance';
import { parseAdSource, type AcquisitionFunnel } from './admin-acquisition';
import { applyPlatformFeeDay, readPlatformFeeDays, unavailablePlatformFeeDays } from './platform-fee-report';

export async function withPlatformFees(request:NextRequest,response:Response,funnel:AcquisitionFunnel) {
 if(!response.ok || response.status===202 || funnel.startsWith("us-")) return response;
 const body=await response.clone().json();
 if(!Array.isArray(body.rows)) return response;
 const source=parseAdSource(request.nextUrl.searchParams);
 const requestedMode=request.nextUrl.searchParams.get('dayMode')==='calendar_ist'?'calendar_ist':'business_1130_ist';
 const process=async(report:typeof body)=>{
  // Regional Meta sheets use their fixed 11:30 window; Google is scoped below.
  const mode=report.dayMode==='calendar_ist'?'calendar_ist':report.dayMode==='business_1130_ist' || funnel==='soulmate'?'business_1130_ist':requestedMode;
  const dates = report.rows.map((r:{date:string})=>r.date) as string[];

  let days;
  try {
  const context=source==='google' && report.dayMode==='google_account' && dates.length
    ? await savedGoogleCampaigns(getSupabaseAdmin({fresh:true})) : null;
  const scope=context ? {timezone:report.account.timezone, include:(row:import('./admin-acquisition').Attribution)=>googleOrderAccount(row,context)===report.account.id,unknownRefundTime:()=>{}} : undefined;
  days=await readPlatformFeeDays(()=>getSupabaseAdmin({fresh:true}),dates,funnel,source,mode,scope);
  } catch { days=unavailablePlatformFeeDays(dates,'Platform fee attribution could not be verified.'); }
  const rows=report.rows.map((r:Parameters<typeof applyPlatformFeeDay>[0])=>applyPlatformFeeDay(r,days.get(r.date)!,funnel==='astrorekha'));
  const platformFee=rows.some((r:{platformFee:number|null})=>r.platformFee===null)?null:rows.reduce((n:number,r:{platformFee:number})=>n+r.platformFee,0);
  const platformFeeGst=rows.some((r:{platformFeeGst:number|null})=>r.platformFeeGst===null)?null:rows.reduce((n:number,r:{platformFeeGst:number})=>n+r.platformFeeGst,0);
  const totals=report.totals?{...report.totals,platformFee,platformFeeGst,netRevenue:platformFee===null||report.totals.netRevenue==null?null:report.totals.netRevenue-platformFee}:undefined;
  if(totals)totals.profitPercent=totals.netRevenue===null?null:totals.revenue?totals.netRevenue/totals.revenue*100:0;
  // Older snapshots may still have this informational sentence in their warnings.
  const syncWarning=funnel==='astrorekha' && typeof report.syncWarning==='string'
    ? report.syncWarning.replace(SUPERPROFILE_REPORTING_NOTE, '').trim() || null : report.syncWarning;
  return {...report,rows,syncWarning,...(totals?{totals}:{}),platformFeeStatus:platformFee===null?'incomplete':'calculated'};
 };
 const result=await process(body);
 if(Array.isArray(body.additionalReports))result.additionalReports=await Promise.all(body.additionalReports.map(process));
 return Response.json(result,{status:response.status,headers:response.headers});
}

export async function withConsolidatedPlatformFees(response:Response) {
 if(!response.ok || response.status===202)return response;
 const {combineRow,totalRows,financialValues}=await import('./consolidated-profit');
 const report=await response.clone().json() as import('./consolidated-profit').ConsolidatedReport;
 if(!Array.isArray(report.rows) || report.country!=="india")return response;
 const dates=report.rows.map(r=>r.date);
 const keys=[...new Set(report.rows.flatMap(r=>r.contributions.map(p=>p.key)))];

 const googleContext=dates.length && keys.some(key=>!key.endsWith(':meta'))
  ? await savedGoogleCampaigns(getSupabaseAdmin({fresh:true})).catch(()=>null) : null;
 const bySource=new Map(await Promise.all(keys.map(async key=>{
  const [funnel,kind]=key.split(':');
  const source=kind==='meta'?'meta':'google';
  if(source==='google' && !googleContext) return [key,unavailablePlatformFeeDays(dates,'Platform fee attribution could not be verified.')] as const;
  const account=kind==='google-unassigned'?null:googleProfitRegion("astrorekha").id;
  const scope=googleContext && source==='google'?{timezone:'Asia/Kolkata',include:(row:import('./admin-acquisition').Attribution)=>googleOrderAccount(row,googleContext)===account,unknownRefundTime:()=>{}}:undefined;
  return [key,await readPlatformFeeDays(()=>getSupabaseAdmin({fresh:true}),dates,funnel as AcquisitionFunnel,source,'calendar_ist',scope)] as const;
 })));
 const rows=report.rows.map(row=>{
  const contributions=row.contributions.map(part=>{
   const day=bySource.get(part.key)?.get(row.date);
   const covered=day && Math.round((part.values.received ?? -1)*100)===day.feeReceipts;
   return {...part,values:financialValues({...part.values,platformFee:covered && day.platformFee!==null?day.platformFee/100:null},report.currency),
     platformFeeGst:covered && day.platformFeeGst!=null?day.platformFeeGst/100:null,
     estimatedFeePayments:covered ? day.estimatedFeePayments : undefined,platformFeeNote:day?.platformFeeNote};
  });
  return {...row,...combineRow(row.date,contributions,row.balances,report.currency)};
 });
 return Response.json({...report,rows,total:{...report.total,...totalRows(rows,report.currency)},complete:rows.every(r=>r.values.profit!==null)}, {status:response.status,headers:response.headers});
}
