import { NextRequest, NextResponse } from 'next/server';
import { readOrderAttribution } from '@/lib/order-attribution';
import {
  boundVisitor,
  eligiblePaywall,
  GATEWAY_COOKIE,
  gatewayToken,
  isVisitor,
  visit,
} from '@/lib/gateway-test-server';
import { sanitizePaymentAttribution } from '@/lib/attribution';

export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== req.nextUrl.origin) return json({ error: 'Invalid origin' }, 403);
  try {
    const body = await req.json();
    const { campaignTouch, lastTouch } = await readOrderAttribution();
    if (
      !eligiblePaywall(
        req,
        body.route,
        campaignTouch,
        lastTouch,
        sanitizePaymentAttribution(body.attribution),
      )
    )
      return json({ assignment: null });
    if (body.action === 'exposure') {
      if (!boundVisitor(req, body.assignmentId)) return json({ recorded: false }, 403);
      return json({ recorded: !!(await visit('exposure', body.assignmentId))?.recorded });
    }
    if (body.action !== 'assign' || !isVisitor(body.visitorId))
      return json({ error: 'Invalid visitor' }, 400);
    const a = await visit('assign', body.visitorId);
    if (!a) return json({ assignment: null });
    const response = json({ assignment: { id: a.id, variant: a.variant } });
    response.cookies.set(GATEWAY_COOKIE, gatewayToken(a.id), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 90 * 86400,
    });
    return response;
  } catch {
    return json({ error: 'Gateway experiment unavailable' }, 503);
  }
}
