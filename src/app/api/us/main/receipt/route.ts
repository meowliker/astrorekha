import { NextRequest, NextResponse } from 'next/server';
import { ownedOrder, sameOrigin } from '@/lib/us-main/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

// Called after add-ons are bought or skipped, before account registration.
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({error:'Invalid origin'},{status:403});
  try {
    const body = await req.json();
    const order = await ownedOrder(req, String(body.orderId || ''));
    if (!order || order.type !== 'bundle' || order.payment_status !== 'paid' || !order.fulfilled_at || !order.user_id) {
      return NextResponse.json({error:'Verified bundle required'},{status:403});
    }
    const result = await getSupabaseAdmin().rpc('complete_purchase_receipt', {
      p_source:'US',p_order_id:order.id,p_user_id:order.user_id,p_email:order.customer_email,
    });
    if (result.error || !result.data) throw new Error('Receipt unavailable');
    return NextResponse.json({success:true});
  } catch { return NextResponse.json({error:'Unable to queue receipt'},{status:503}); }
}
