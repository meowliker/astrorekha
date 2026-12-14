import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { countryDate } from '@/lib/consolidated-profit';
import { recoverCalendarMetaDays } from '@/lib/consolidated-profit-data';
import { recoverGoogleProfitDays } from '@/lib/google-ads-reporting';
import { googleProfitRegion } from '@/lib/google-profit-region';
import { shiftReportDate } from '@/lib/profit-completion';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Save yesterday even if no administrator visits the sheet. Each retry only
// fills missing entries. No date range or account is accepted from the caller.
export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({error: 'Unauthorized'}, {status: 401});
  }
  const db = getSupabaseAdmin({fresh:true});
  const now = new Date();
  const failed: string[] = [];
  for (const country of ['india','us'] as const) {
    const day = shiftReportDate(countryDate(now,country),-1);
    const {id} = googleProfitRegion(country === 'india' ? 'astrorekha' : 'us-main');
    for (const [source, recover] of [
      ['google', (limit:number) => recoverGoogleProfitDays(db,id,day,day,limit)],
      ['meta', (limit:number) => recoverCalendarMetaDays(db,country,day,day,limit)],
    ] as const) {
      try {
        if (await recover(1) && await recover(0)) failed.push(`${country}:${source}`);
      } catch {
        failed.push(`${country}:${source}`);
      }
    }
  }
  return NextResponse.json({failed},{status:failed.length ? 503 : 200});
}
