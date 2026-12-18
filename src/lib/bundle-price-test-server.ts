import { createHmac, timingSafeEqual, randomInt } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getSupabaseAdmin } from './supabase-admin';
import { BUNDLE_PRICE_TEST_COOKIE, type PriceAssignment } from './bundle-price-test';
const MAX_AGE = 90 * 86400;
export const priceCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: MAX_AGE };
function sign(value: string) {
  const secret = process.env.REPORT_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('Price assignment signing unavailable');
  return createHmac('sha256', secret).update(`astrorekha:bundle-price-test:v1:${value}`).digest('base64url');
}
export function priceAssignmentToken(id: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ id, exp: Math.floor(now / 1000) + MAX_AGE })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function verifyPriceAssignmentToken(token?: string, now = Date.now()): string | null {
  try {
    if (!token || token.length > 1024) return null;
    const [payload, mac, extra] = token.split('.');
    if (!payload || !mac || extra) return null;
    const a = Buffer.from(mac), b = Buffer.from(sign(payload));
    if (a.length !== b.length || !timingSafeEqual(a,b)) return null;
    const data = JSON.parse(Buffer.from(payload,'base64url').toString());
    return /^[a-f0-9-]{36}$/.test(data.id) && Number.isSafeInteger(data.exp) && data.exp > now / 1000 ? data.id : null;
  } catch { return null; }
}
export function choosePriceVariant(bPercent: number, bucket = randomInt(10000)): 'A' | 'B' {
  if (!Number.isInteger(bPercent) || bPercent < 0 || bPercent > 100) throw new Error('Invalid traffic split');
  return bucket < bPercent * 100 ? 'B' : 'A';
}
export async function readPriceAssignment(request: NextRequest): Promise<PriceAssignment | null> {
  const id = verifyPriceAssignmentToken(request.cookies.get(BUNDLE_PRICE_TEST_COOKIE)?.value);
  if (!id) return null;
  const config = await getSupabaseAdmin().from('bundle_price_test_config').select('status').eq('id','bundle-prices-729-999-1769-v1').single();
  if (config.error) throw new Error('Unable to verify your displayed price. Please reload.');
  if (config.data.status === 'completed') return null;
  const result = await getSupabaseAdmin().from('bundle_price_assignments').select('id,variant,prices,exposed_at').eq('id',id).maybeSingle();
  if (result.error) throw new Error('Unable to verify your displayed price. Please reload.');
  return result.data as PriceAssignment | null;
}
