import { NextRequest, NextResponse } from 'next/server';
import { withAdminAccess } from '@/lib/admin-access';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { BUNDLE_PRICE_TEST_ID, BUNDLE_PRICE_TEST_PRICES } from '@/lib/bundle-price-test';
import { normalizePricing } from '@/lib/pricing';
import { activePaymentGateway } from '@/lib/payment-gateway';
export const dynamic='force-dynamic';
export const GET=withAdminAccess(async (req:NextRequest)=>{
 const db=getSupabaseAdmin();
 const start=req.nextUrl.searchParams.get('start'),end=req.nextUrl.searchParams.get('end');
 if ([start,end].some(v=>v&&!/^\d{4}-\d{2}-\d{2}$/.test(v))) return NextResponse.json({error:'Invalid date'},{status:400});
 const since=start?new Date(`${start}T00:00:00+05:30`):null;
 const until=end?new Date(new Date(`${end}T00:00:00+05:30`).getTime()+86400000):null;
 if((since&&!Number.isFinite(+since))||(until&&!Number.isFinite(+until))||(since&&until&&since>=until))return NextResponse.json({error:'Invalid date range'},{status:400});
 const [config,stats,pricing]=await Promise.all([
  db.from('bundle_price_test_config').select('*').eq('id',BUNDLE_PRICE_TEST_ID).single(),
  db.rpc('bundle_price_test_analytics',{...(since?{p_start:since.toISOString()}:{}),...(until?{p_end:until.toISOString()}: {})}),
  db.from('settings').select('value').eq('key','pricing').single(),
 ]);
 if(config.error||stats.error||pricing.error)return NextResponse.json({error:'Price experiment data unavailable; apply its migration first.'},{status:503});
 return NextResponse.json({config:config.data,stats:stats.data,currentPrices:config.data.original_prices || Object.fromEntries(normalizePricing(pricing.data.value).bundles.filter(p=>p.id in BUNDLE_PRICE_TEST_PRICES).map(p=>[p.id,p.displayPrice||p.price])),newPrices:BUNDLE_PRICE_TEST_PRICES});
},'astrorekha');
export const POST=withAdminAccess(async(req:NextRequest)=>{
 const body=await req.json();
 if(!['active','paused'].includes(body.status)||!Number.isInteger(body.bPercent)||body.bPercent<0||body.bPercent>100)return NextResponse.json({error:'Choose active/paused and a whole-number split from 0 to 100.'},{status:400});
 // Dynamic experiment prices cannot be sent to fixed-price Cosmofeed pages.
 if(body.status==='active')await activePaymentGateway({type:'bundle',productIds:['palm-reading'],priceExperiment:true});
 const existing=await getSupabaseAdmin().from('bundle_price_test_config').select('status').eq('id',BUNDLE_PRICE_TEST_ID).single();
 if(existing.error)return NextResponse.json({error:'Unable to read test status.'},{status:503});
 if(existing.data.status==='completed')return NextResponse.json({error:'This test is completed.'},{status:409});
 const {data:updated,error}=await getSupabaseAdmin().from('bundle_price_test_config').update({status:body.status,b_percent:body.bPercent,updated_at:new Date().toISOString()}).eq('id',BUNDLE_PRICE_TEST_ID).neq('status','completed').select('id').maybeSingle();
 if(error)return NextResponse.json({error:'Unable to save experiment.'},{status:503});
 if(!updated)return NextResponse.json({error:'This test is completed.'},{status:409});
 return NextResponse.json({success:true});
},'astrorekha');
