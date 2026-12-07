/** Financial freshness is independent of page refreshes and balance captures. */
export type ProfitTiming = 'calendar_ist' | 'business_1130_ist';
export type ProfitSnapshot = {date:string;synced_at?:string|null;source?:string|null;invalid?:boolean};
const DAY=86400000;
export const shiftReportDate=(date:string,n:number)=>new Date(Date.parse(date+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
export function profitWindowEnd(date:string,mode:ProfitTiming) {
  return Date.parse(date+'T00:00:00Z')+DAY+(mode==='calendar_ist'?-5.5:6)*3600000;
}
export function reportingToday(mode:ProfitTiming,now=Date.now()) {
  return new Date(now+(mode==='calendar_ist'?5.5:-6)*3600000).toISOString().slice(0,10);
}
export function incompleteProfitSnapshot(row:ProfitSnapshot,mode:ProfitTiming,now=Date.now()) {
  const synced=Date.parse(row.synced_at||'');
  return row.invalid===true || row.source==='meta_balance_snapshot' || !Number.isFinite(synced) ||
    (profitWindowEnd(row.date,mode)<=now && synced<profitWindowEnd(row.date,mode));
}
export function dueProfitDates(rows:ProfitSnapshot[],start:string,end:string,mode:ProfitTiming,now=Date.now()) {
  const saved=new Map(rows.map(row=>[row.date,row])),today=reportingToday(mode,now),due:string[]=[];
  for(let date=start;date<=end&&date<=today;date=shiftReportDate(date,1)){
    const row=saved.get(date);
    if(!row || incompleteProfitSnapshot(row,mode,now) ||
      (date>=shiftReportDate(today,-1)&&now-Date.parse(row.synced_at||'')>=300000))due.push(date);
  }
  return due;
}
/** At most seven consecutive dates, with each date included exactly once. */
export function profitRefreshBatches(dates:string[]) {
  const batches:{start:string;end:string}[]=[];
  for(const date of [...new Set(dates)].sort()){
    const last=batches.at(-1);
    if(last&&date===shiftReportDate(last.end,1)&&date<=shiftReportDate(last.start,6))last.end=date;
    else batches.push({start:date,end:date});
  }
  return batches;
}
