import { shiftReportDate } from './profit-completion';

export function recentProfitWindow(start: string, end: string, today: string, picks?: readonly string[]) {
  const dates = [shiftReportDate(today,-1),today].filter(day =>
    start <= day && day <= end && (!picks || picks.includes(day)));
  return dates.length ? {start:dates[0],end:dates[dates.length-1]} : null;
}

/** Meta date filters use inclusive dates in the advertiser's timezone. */
export function advertiserDates(startMillis: number, endMillis: number, zone: string) {
  const format = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  return {since:format.format(startMillis),until:format.format(endMillis-1)};
}
