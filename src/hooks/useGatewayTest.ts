'use client';
import { useEffect, useState } from 'react';
import { readStoredAttribution } from '@/lib/attribution-client';
import { GATEWAY_PAYWALL, gatewayTags, type GatewayAssignment } from '@/lib/gateway-test';
import { trackCustomEvent } from '@/lib/pixel-events';

async function post(body: Record<string, string>) {
  const params = new URLSearchParams(window.location.search);
  // A parallel experiment read must never refresh ad cookies or overwrite a touch.
  if (
    ['gclid', 'gbraid', 'wbraid', 'gad_campaignid', 'google_campaign_id'].some((k) => params.has(k)) ||
    /^google/i.test(params.get('utm_source') || '')
  )
    return null;
  const response = await fetch('/api/gateway-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, route: window.location.pathname, attribution: readStoredAttribution() }),
    signal: AbortSignal.timeout(5000),
    keepalive: body.action === 'exposure',
  });
  return response.ok ? response.json() : null;
}
export function useGatewayTest(eligible: boolean) {
  const [assignment, setAssignment] = useState<GatewayAssignment | null>(null);
  useEffect(() => {
    let active = true;
    if (!eligible || window.location.pathname !== GATEWAY_PAYWALL) {
      setAssignment(null);
      return;
    }
    try {
      const key = 'ar_gateway_visitor_v1';
      const visitorId = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, visitorId);
      void post({ action: 'assign', visitorId })
        .then((data) => {
          if (active) setAssignment(data?.assignment || null);
        })
        .catch(() => {});
    } catch {
      /* Restricted storage keeps normal checkout. */
    }
    return () => {
      active = false;
    };
  }, [eligible]);
  return eligible ? assignment : null;
}
export async function recordGatewayExposure(a: GatewayAssignment) {
  try {
    if (!(await post({ action: 'exposure', assignmentId: a.id }))?.recorded) return;
    const tags = gatewayTags(a);
    window.gtag?.('event', 'experiment_exposure', tags);
    trackCustomEvent('GatewayExperimentExposure', tags, { eventId: a.id + ':exposure' });
  } catch {
    /* Never block checkout for analytics. */
  }
}
