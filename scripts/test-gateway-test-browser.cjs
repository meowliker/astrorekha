// Isolated production build only. Do not allow any remote APIs or payments.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict');
const base = process.env.QA_BASE_URL;
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base));
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await b.newPage({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let status = 'paused',
      version = 1,
      group = 'B',
      placed,
      admin = true,
      assignments = 0,
      exposures = 0;
    await page.addInitScript(() => {
      localStorage.setItem('admin_session_token', 'a'.repeat(64));
      localStorage.setItem('admin_session_expiry', new Date(Date.now() + 3600000).toISOString());
      localStorage.setItem('astrorekha_email', 'fixture@example.invalid');
      localStorage.setItem('astrorekha_whatsapp_number', '9999999999');
      localStorage.setItem('astrorekha_user_id', 'fixture-user');
    });
    const id = '550fdbc8-b11e-424d-ab01-4d7bfd4cc8bd';
    await page.route('**/*', async (route) => {
      const r = route.request(),
        u = new URL(r.url());
      if (u.origin !== base) return route.abort();
      if (!u.pathname.startsWith('/api/')) return r.method() === 'GET' ? route.continue() : route.abort();
      let json = { success: true };
      if (u.pathname === '/api/admin/session')
        json = { id: 'qa', name: 'QA', isAdministrator: admin, workspaces: ['astrorekha'] };
      if (u.pathname === '/api/admin/gateway-test' || u.pathname === '/api/admin/bundle-price-test') {
        if (r.method() === 'POST') {
          const body = r.postDataJSON();
          assert.equal(body.bPercent, 30);
          assert.equal(body.version, version++);
          status = body.status;
        }
        const variants = ['A', 'B'].map((variant) => ({
          variant,
          assigned: variant === 'A' ? 70 : 30,
          exposures: 20,
          checkout_visitors: 10,
          checkout_attempts: 13,
          buyers: variant === 'A' ? 4 : 5,
          paid_orders: 5,
          revenue_minor: 329810,
          failed: 2,
          pending: 6,
          fulfilling: 0,
          unconfirmed: 0,
          excluded: 0,
          gateway_visitors: 10,
        }));
        json = {
          config: {
            status,
            updated_at: version,
            b_percent: 30,
            started_at: version > 1 ? '2026-12-19' : null,
          },
          canManage: admin,
          currentPrices: {},
          newPrices: {},
          stats: { variants, bundles: [], daily: [], attribution: [] },
        };
      }
      if (u.pathname === '/api/gateway-test') {
        const body = r.postDataJSON();
        if (body.action === 'assign') {
          assignments++;
          json = { assignment: group ? { id, variant: group } : null };
        } else {
          assert.equal(body.assignmentId, id);
          exposures++;
          json = { recorded: true };
        }
      }
      if (u.pathname === '/api/payments/initiate') {
        placed = r.postDataJSON();
        return route.fulfill({ status: 503, json: { error: 'Fixture stop' } });
      }
      return route.fulfill({ json });
    });
    const click = (name) => page.getByRole('button', { name, exact: true }).click();
    await page.goto(base + '/admin/ab-tests');
    await click('Open Gateway test · Fastrr vs Pine Labs');
    await page.getByText('Checkout completion rate', { exact: true }).first().waitFor();
    const text = await page.locator('body').innerText();
    for (const key of [
      '70%',
      '30%',
      '40.00%',
      '50.00%',
      'Side-by-Side Comparison',
      'Funnel Decision Summary',
      'Bundles purchased',
    ])
      assert.ok(text.includes(key), key);
    await click('Start test');
    await click('Pause');
    await page.getByRole('button', { name: 'Resume' }).waitFor();
    assert.equal(version, 3);
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await click('Back to A/B tests');
    await click('Open Bundle price test');
    await page.getByText('Bundle Prices', { exact: true }).waitFor();
    console.log('PASS separate reports, start/pause, 70:30, unique completion rates, mobile');
    for (group of ['A', 'B', null]) {
      placed = null;
      await page.goto(base + '/onboarding/bundle-pricing');
      const cta = page.getByRole('button', { name: /Get My Reading/ }).last();
      await cta.waitFor();
      if (group) {
        const seen = page.waitForResponse(
          (r) => r.url().endsWith('/api/gateway-test') && r.request().postDataJSON().action === 'exposure',
        );
        await page.getByText('₹559', { exact: true }).first().scrollIntoViewIfNeeded();
        await seen;
      }
      const started = page.waitForResponse((r) => r.url().endsWith('/api/payments/initiate'));
      await cta.click();
      await started;
      assert.equal(placed.gatewayAssignmentId, group ? id : undefined);
      assert.equal(placed.gateway, undefined);
    }
    assert.equal(exposures, 2);
    const previous = assignments;
    await page.goto(base + '/discover/onboarding/bundle-pricing');
    await page
      .getByText(/559|659\.62/)
      .first()
      .waitFor();
    assert.equal(assignments, previous);
    assert.deepEqual(errors, []);
    console.log('PASS paywall exposure, signed assignment reference only, paused, Google excluded');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
