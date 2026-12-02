import { getSupabaseAdmin } from '@/lib/supabase-admin';
import type { AccessEmail } from './email';
import type { OrderInvoice } from '@/lib/order-invoice';

/** Only initial bundle/onboarding add-ons may issue account access credentials. */
export async function shouldIncludeAccessCode(row: AccessEmail, invoice: OrderInvoice): Promise<boolean> {
  const type = invoice.payment.type;
  if (!['bundle', 'bundle_payment', 'upsell'].includes(type)) return false;
  // Freeze the decision for retries of the same prepared message (provider idempotency).
  if (typeof row.include_access_code === 'boolean') return row.include_access_code;
  const db = getSupabaseAdmin();
  const user = await db.from('users').select('id,email,password_hash').eq('id', row.user_id).maybeSingle();
  if (user.error || !user.data || user.data.email?.trim().toLowerCase() !== row.email.trim().toLowerCase()) {
    throw new Error('Unable to verify registration state');
  }
  if (user.data.password_hash) return false;
  // A buyer who used their code and skipped password setup already has account access.
  const used = await db.from('purchase_access_emails').select('id').eq('user_id', row.user_id).not('used_at', 'is', null).limit(1);
  if (used.error) throw new Error('Unable to verify account access');
  if (used.data?.length) return false;
  if (type === 'upsell') {
    const bundle = await db.from(row.source === 'IN' ? 'payments' : 'us_main_orders')
      .select('id').eq('user_id', row.user_id).eq('payment_status', 'paid')
      .in('type', ['bundle', 'bundle_payment']).not('fulfilled_at', 'is', null)
      .lte('created_at', invoice.payment.paidAt).limit(1);
    if (bundle.error) throw new Error('Unable to verify onboarding purchase');
    return Boolean(bundle.data?.length);
  }
  return true;
}
