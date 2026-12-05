import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from './supabase-admin';
import { loadSoulmateProfitSettings as loadMain } from './us-main-profit-settings';
import { loadSoulmateProfitSettings as loadSoulmate } from './us-soulmate-profit-settings';
import { refreshUsAdCatalog } from './us-ad-catalog';
import { selectedIn, type UsAd, type UsFunnel } from './us-ad-destinations';

export function usAdCatalogHandler(funnel: UsFunnel) {
  return async (request: NextRequest) => {
    try {
      const body = await request.json();
      const accountId = String(body.accountId || '').trim().replace(/^act_/i, '');
      if (!/^\d{3,30}$/.test(accountId)) return NextResponse.json({ error: 'Enter a valid ad account ID.' }, { status: 400 });
      const db = getSupabaseAdmin({ fresh: true });
      const [main, soulmate] = await Promise.all([loadMain(db), loadSoulmate(db)]);
      const current = funnel === 'us_main' ? main : soulmate;
      const other = funnel === 'us_main' ? soulmate : main;
      const account = current.accounts.find(a => a.accountId === accountId);
      const token = String(body.accessToken || '').trim() || account?.accessToken;
      let ads: UsAd[] = [];
      let checkedAt: string | null = null;
      for (let offset = 0; offset < 10000; offset += 1000) {
        const saved = await db.from('us_meta_ad_catalog').select('data,scanned_at').eq('account_id', accountId).order('ad_id').range(offset, offset + 999);
        if (saved.error) throw new Error('Unable to read the ad inventory.');
        ads.push(...saved.data.map(row => row.data as UsAd));
        checkedAt = saved.data[0]?.scanned_at || checkedAt;
        if (saved.data.length < 1000) break;
        if (offset === 9000) throw new Error('Ad inventory is too large to display safely.');
      }
      if (body.refresh === true || !ads.length) {
        if (!token) throw new Error('Enter an access token to load ads.');
        ads = await refreshUsAdCatalog(db, accountId, token);
        checkedAt = new Date().toISOString();
      }
      return NextResponse.json({ checkedAt, ads: ads.map(ad => ({ ...ad,
        assignedToOther: other.accounts.some(a => selectedIn(a, ad)),
      })) });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to load ads.' }, { status: 400 });
    }
  };
}
