import { randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { acquisitionTags, landingRouteChannel } from './admin-acquisition';
import { getSupabaseAdmin } from './supabase-admin';
import { localPaymentGateway } from './local-payment-gateway';
import { paymentProvider } from './payments/providers';
import { GATEWAY_PAYWALL, type GatewayAssignment } from './gateway-test';

export const GATEWAY_COOKIE = 'ar_bundle_gateway_v1';
export const isVisitor = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

export function gatewayToken(id: string) {
  const key = process.env.REPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Missing signing key');
  return createHmac('sha256', key)
    .update('astrorekha:gateway-test:v1:' + id)
    .digest('base64url');
}
export function boundVisitor(req: NextRequest, id: unknown): id is string {
  if (!isVisitor(id)) return false;
  const mac = Buffer.from(req.cookies.get(GATEWAY_COOKIE)?.value || '');
  const expected = Buffer.from(gatewayToken(id));
  return mac.length === expected.length && timingSafeEqual(mac, expected);
}
export function eligiblePaywall(req: NextRequest, route: unknown, ...touches: unknown[]) {
  if (
    route !== GATEWAY_PAYWALL ||
    localPaymentGateway() ||
    (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production')
  )
    return false;
  const ref = req.headers.get('referer');
  if (ref) {
    try {
      const url = new URL(ref);
      if (url.origin !== req.nextUrl.origin || !['/', GATEWAY_PAYWALL].includes(url.pathname)) return false;
      touches.push({ landing_url: ref });
    } catch {
      return false;
    }
  }
  return !touches.some((raw) => {
    if (!raw || typeof raw !== 'object') return false;
    const t = acquisitionTags(raw as Record<string, unknown>);
    return !!(
      t.gclid ||
      t.gbraid ||
      t.wbraid ||
      t.google_campaign_id ||
      /^google(?:[ ._-]?ads?)?(?:\.com)?$/i.test(String(t.utm_source || '').trim()) ||
      landingRouteChannel(t) === 'google'
    );
  });
}
export async function visit(action: 'assign' | 'checkout' | 'exposure', id: string) {
  const { data, error } = await getSupabaseAdmin({ fresh: true }).rpc('gateway_test_visit', {
    p_action: action,
    p_id: id,
    p_bucket: action === 'assign' ? randomInt(10000) : null,
  });
  if (error) throw new Error('Gateway experiment unavailable');
  if (
    !data ||
    !isVisitor(data.id) ||
    !['A', 'B'].includes(data.variant) ||
    (action !== 'assign' && id !== data.id)
  )
    return null;
  return data as GatewayAssignment & { recorded: boolean };
}
export async function checkoutAssignment(
  req: NextRequest,
  body: {
    type?: string;
    bundleId?: string;
    gatewayAssignmentId?: unknown;
    gatewayPaywall?: unknown;
    couponCode?: unknown;
    coupon?: unknown;
  },
  ...touches: unknown[]
) {
  if (
    body.type !== 'bundle' ||
    !['palm-reading', 'palm-birth', 'palm-birth-sketch'].includes(body.bundleId || '') ||
    body.couponCode ||
    body.coupon ||
    !eligiblePaywall(req, body.gatewayPaywall, ...touches) ||
    !boundVisitor(req, body.gatewayAssignmentId)
  )
    return null;
  // No order exists yet. An unavailable experiment must not take down normal checkout.
  const assignment = await visit('checkout', body.gatewayAssignmentId).catch(() => null);
  if (!assignment) return null;
  const gateway = assignment.variant === 'A' ? 'shiprocket' : 'pinelabs';
  try {
    await paymentProvider(gateway).assertReady(getSupabaseAdmin(), true);
  } catch {
    console.warn('[gateway test] routing suspended before order creation');
    return null;
  }
  return { gateway, assignment } as const;
}
