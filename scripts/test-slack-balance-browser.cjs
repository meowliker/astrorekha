// Local build only. No authenticated sessions, payments or external traffic.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.QA_BASE_URL;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const width of [1440, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 812 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      page.on('dialog', dialog => dialog.accept());
      await page.addInitScript(() => localStorage.setItem('admin_session_token', 'a'.repeat(64)));
      let accounts = [];
      await page.route('**/*', async route => {
        const req = route.request(), u = new URL(req.url());
        if (u.origin !== base) return route.abort();
        if (!u.pathname.startsWith('/api/')) return req.method() === 'GET' ? route.continue() : route.abort();
        if (u.pathname === '/api/admin/session') return route.fulfill({json:{isAdministrator:true,workspaces:[]}});
        if (u.pathname === '/api/admin/account-balances') return route.fulfill({json:{accounts:[],current:[],history:[],snapshots:[]}});
        if (u.pathname !== '/api/admin/account-balances/slack') return route.abort();
        if (req.method() === 'GET') return route.fulfill({json:{accounts, checkedAt: new Date().toISOString()}});
        const body = req.postDataJSON();
        if (req.method() === 'POST') {
          if (accounts.length) return route.fulfill({status:409,json:{error:'This account is already listed.'}});
          accounts.push({ accountId: body.accountId, accountName: 'Vedicrekha (cosmosoul) <> Shiprocket_BFRS', enabled:true, remaining:15000, currency:'INR' });
        }
        if (req.method() === 'PATCH') accounts[0].enabled = body.enabled;
        if (req.method() === 'DELETE') accounts = [];
        return route.fulfill({json:{success:true}});
      });
      await page.goto(base+'/admin/account-balances');
      const panel = page.getByRole('region',{name:'Slack balance alerts'});
      const input = panel.getByLabel('Meta ad account ID');
      const click = name => panel.getByRole('button',{name}).click();
      await input.fill('1707004627798874');
      await click('Add account');
      await panel.getByText('₹15,000.00').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.QA_SCREEN_DIR) await page.screenshot({path:process.env.QA_SCREEN_DIR+'/alerts-'+width+'.png'});
      await input.fill('1707004627798874'); await click('Add account');
      await panel.getByText(/already listed/).waitFor();
      await click('Pause'); await panel.getByText('Paused',{exact:true}).waitFor();
      await click('Resume'); await panel.getByText('₹15,000.00').waitFor();
      await click(/Remove Vedicrekha/); await panel.getByText('₹15,000.00').waitFor({state:'hidden'});
      assert.equal(accounts.length,0); assert.deepEqual(errors,[]);
      console.log('PASS',width,'add, duplicate, pause, resume, remove, no page errors');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
