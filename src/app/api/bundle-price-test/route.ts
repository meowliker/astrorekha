import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { normalizePricing } from '@/lib/pricing';
import { BUNDLE_PRICE_TEST_COOKIE, BUNDLE_PRICE_TEST_PRICES } from '@/lib/bundle-price-test';
import { choosePriceVariant, priceAssignmentToken, priceCookieOptions, readPriceAssignment } from '@/lib/bundle-price-test-server';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) return NextResponse.json({error:'Invalid origin'},{status:403});
  try {
    const body = await request.json();
    const db = getSupabaseAdmin();
    let assignment = await readPriceAssignment(request);
    if (body.action === 'exposure') {
      if (!assignment || body.assignmentId !== assignment.id) return NextResponse.json({error:'Assignment required'},{status:409});
      const update = await db.from('bundle_price_assignments').update({exposed_at:new Date().toISOString()}).eq('id',assignment.id).is('exposed_at',null).select('id');
      if (update.error) throw update.error;
      return NextResponse.json({recorded:!!update.data?.length},{headers:{'Cache-Control':'private, no-store'}});
    }
    if (body.action !== 'assign') return NextResponse.json({error:'Invalid action'},{status:400});
    if (!assignment) {
      const config = await db.from('bundle_price_test_config').select('status,b_percent').eq('id','bundle-prices-729-999-1769-v1').single();
      if (config.error) throw config.error;
      if (config.data.status !== 'active') return NextResponse.json({assignment:null},{headers:{'Cache-Control':'private, no-store'}});
      if (!/^[a-f0-9-]{36}$/.test(body.visitorId || '')) return NextResponse.json({error:'Visitor identity required'},{status:400});
      if (!['/onboarding/bundle-pricing','/discover/onboarding/bundle-pricing'].includes(body.route)) return NextResponse.json({error:'Unsupported paywall'},{status:400});
      const catalog = await db.from('settings').select('value').eq('key','pricing').single();
      if (catalog.error) throw catalog.error;
      const pricing = normalizePricing(catalog.data.value);
      const variant = choosePriceVariant(config.data.b_percent);
      const prices = Object.fromEntries(Object.keys(BUNDLE_PRICE_TEST_PRICES).map(id => {
        const plan = pricing.bundles.find(p=>p.id===id && p.active);
        if (!plan) throw new Error('Experiment bundle unavailable');
        return [id, variant === 'B' ? BUNDLE_PRICE_TEST_PRICES[id] : plan.displayPrice || plan.price];
      }));
      const inserted = await db.from('bundle_price_assignments').upsert({id:randomUUID(),visitor_id:body.visitorId,variant,prices,route:body.route},{onConflict:'visitor_id',ignoreDuplicates:true});
      if (inserted.error) throw inserted.error;
      const saved = await db.from('bundle_price_assignments').select('id,variant,prices,exposed_at').eq('visitor_id',body.visitorId).single();
      if (saved.error) throw saved.error;
      assignment = saved.data;
    }
    const response = NextResponse.json({assignment},{headers:{'Cache-Control':'private, no-store'}});
    if (assignment) response.cookies.set(BUNDLE_PRICE_TEST_COOKIE,priceAssignmentToken(assignment.id),priceCookieOptions);
    return response;
  } catch (error) {
    console.error('[bundle price test]',error instanceof Error?error.message:'Failed');
    return NextResponse.json({error:'Unable to load your prices. Please retry.'},{status:503});
  }
}
