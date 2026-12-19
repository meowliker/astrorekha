import { NextRequest, NextResponse } from 'next/server';
import { readAdminAccess, withAdminAccess } from '@/lib/admin-access';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { GATEWAY_TEST_ID } from '@/lib/gateway-test';
import { paymentProvider } from '@/lib/payments/providers';
import { pineLabsAccessToken, pineLabsCallbackOrigin } from '@/lib/pinelabs-api';
import { localPaymentGateway } from '@/lib/local-payment-gateway';

export const dynamic = 'force-dynamic';
const error = (message: string, status = 503) => NextResponse.json({ error: message }, { status });
async function readiness() {
  const db = getSupabaseAdmin({ fresh: true });
  const [gateway, pricing] = await Promise.all([
    db.from('settings').select('value').eq('key', 'payment_gateway').single(),
    db.from('bundle_price_test_config').select('status').single(),
  ]);
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production')
    return 'Use the production dashboard to start this test.';
  if (localPaymentGateway() || gateway.error || gateway.data.value?.active !== 'shiprocket')
    return 'Fastrr must be the active gateway.';
  if (pricing.error || pricing.data.status !== 'completed') return 'Finish the price test first.';
  try {
    await Promise.all(['shiprocket', 'pinelabs'].map((g) => paymentProvider(g).assertReady(db, true)));
    if (!['https://astrorekha.com', 'https://www.astrorekha.com'].includes(pineLabsCallbackOrigin()))
      return 'Check the Pine Labs return URL.';
  } catch {
    return 'Check live Fastrr and Pine Labs settings in payment operations.';
  }
  return null;
}

export const GET = withAdminAccess(async (req: NextRequest) => {
  const start = req.nextUrl.searchParams.get('start'),
    end = req.nextUrl.searchParams.get('end');
  for (const value of [start, end]) {
    if (
      value &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      return error('Invalid date.', 400);
  }
  if (start && end && start > end) return error('Invalid date range.', 400);
  const midnight = (s: string) => Date.parse(s + 'T00:00:00+05:30');
  const db = getSupabaseAdmin({ fresh: true });
  const [config, stats, access, blocker] = await Promise.all([
    db.from('gateway_test_config').select('*').eq('id', GATEWAY_TEST_ID).single(),
    db.rpc('gateway_test_analytics', {
      ...(start ? { p_start: new Date(midnight(start)).toISOString() } : {}),
      ...(end ? { p_end: new Date(midnight(end) + 86400000).toISOString() } : {}),
    }),
    readAdminAccess(req),
    readiness(),
  ]);
  if (config.error || stats.error || !stats.data) return error('Gateway test data unavailable.');
  return NextResponse.json({
    config: config.data,
    stats: stats.data,
    canManage: access?.isAdministrator,
    blocker,
  });
}, 'astrorekha');

export const POST = withAdminAccess(async (req: NextRequest) => {
  const body = await req.json();
  if (
    !['paused', 'active', 'completed'].includes(body.status) ||
    !Number.isInteger(body.bPercent) ||
    body.bPercent < 1 ||
    body.bPercent > 99 ||
    (body.status === 'completed' && !['A', 'B', null].includes(body.winner))
  )
    return error('Invalid experiment settings.', 400);
  const db = getSupabaseAdmin({ fresh: true });
  const current = await db.from('gateway_test_config').select('*').eq('id', GATEWAY_TEST_ID).single();
  if (current.error) return error('Unable to read experiment.');
  const config = current.data;
  if (config.status === 'completed' || body.version !== config.updated_at)
    return error('Test settings changed. Refresh to continue.', 409);
  if (body.status === 'completed' && (!config.started_at || config.status !== 'paused'))
    return error('Pause the running test before completing it.', 409);
  if (body.status === 'active') {
    const issue = await readiness();
    if (issue) return error(issue, 409);
    // Authentication only. No checkout or financial transaction.
    try {
      await pineLabsAccessToken();
    } catch {
      return error('Pine Labs authentication failed. Check the merchant account before starting.', 409);
    }
  }
  const now = new Date().toISOString();
  const saved = await db
    .from('gateway_test_config')
    .update({
      status: body.status,
      b_percent: body.bPercent,
      updated_at: now,
      ...(body.status === 'active' && !config.started_at ? { started_at: now } : {}),
      ...(body.status === 'completed' ? { winner: body.winner } : {}),
    })
    .eq('id', GATEWAY_TEST_ID)
    .eq('updated_at', config.updated_at)
    .select('id')
    .maybeSingle();
  if (saved.error) return error('Unable to save the gateway test.');
  if (!saved.data) return error('Test settings changed. Refresh to continue.', 409);
  return NextResponse.json({ success: true });
}, 'administrator');
