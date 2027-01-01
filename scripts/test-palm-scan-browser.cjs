// Isolated mobile smoke. Only app documents and static assets may reach the network.
// Supply a non-customer hand photo, e.g. a single hand from MediaPipe's right_hands.jpg.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3329';
const hand = process.env.QA_HAND_FIXTURE;
const browserName = process.env.QA_BROWSER || 'chromium';
const us = require('../src/lib/us-main/inr-catalog-snapshot.json');
for (const plan of us.bundles) plan.price = plan.displayPrice = Math.round(plan.price*118/93.75)/100;
const photo = 'data:image/jpeg;base64,' + fs.readFileSync(hand).toString('base64');
async function run(browser, prefix, mode) {
  const normalIndia = prefix === '/onboarding';
  const googleIndia = prefix === '/discover/onboarding';
  const canSkip = normalIndia || googleIndia;
  const skip = ['skip','skip-pending','skip-error','skip-saved'].includes(mode);
  const hosted = process.env.QA_COSMOFEED === '1' && prefix === '/onboarding';
  const market = prefix.startsWith('/us/') ? 'US' : 'IN';
  const key = market === 'US' ? 'astrorekha_us_main_palm_image' : 'astrorekha_palm_image';
  const context = await browser.newContext({ viewport: {width:375,height:skip || mode==='quota' ? 630 : 812}, serviceWorkers:'block',isMobile:true });
  const errors = [], checkouts = [];
  let detectorCalls = 0;
  await context.route('**/*', async route => {
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    if (url.origin !== base) return route.abort();
    if (path.startsWith('/api/')) {
      if(path==='/api/superprofile/onboarding')return route.fulfill({json:{hosted}});
      const payload = req.postData() || '';
      if (['/api/us/main/checkout','/api/payments/initiate'].includes(path)) {
        checkouts.push(req.postDataJSON());
        return route.fulfill({status:400,json:{error:'QA stopped before gateway'}});
      }
      if(payload.includes('data:image/')) errors.push('image sent to '+path);
      return route.fulfill({json: path==='/api/us/main/pricing' ? {success:true,pricing:us,enabled:true} :
        {success:true,assignment:null,hasPaidBundlePayment:false,hasRegisteredAccount:false}});
    }
    if (path === '/palm-v1/check.js') {
      detectorCalls++;
      if (mode === 'worker' || mode === 'skip-error') return route.abort();
      if (detectorCalls === 1 && ['slow','skip-pending','timeout'].includes(mode))
        await new Promise(r=>setTimeout(r, mode === 'timeout' ? 16700 : 6800));
    }
    if (mode === 'skip-error' && path.startsWith('/palm-v1/')) return route.abort();
    if (!['GET','HEAD'].includes(req.method())) return route.abort();
    return route.continue();
  });
  await context.addInitScript(({photo,mode})=>{
    if (mode==='quota') {
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v) {
        if(k.endsWith('_palm_image') && !window.allowSave) throw new DOMException('full','QuotaExceededError');
        write.call(this,k,v);
      };
    }
    if(mode==='camera') {
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
        const img=new Image();img.src=photo;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
        const draw=()=>canvas.getContext('2d').drawImage(img,0,0);
        draw();const stream=canvas.captureStream(15);window.cameraStream=stream;
        const id=setInterval(()=>stream.active?draw():clearInterval(id),80);
        return stream;
      }});
    }
  },{photo,mode});
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', e=>errors.push(e.message));
  try {
    if (hosted && mode==='skip') {
      await page.goto(base+prefix+'/step-15');
      await page.locator('button:enabled').filter({hasText:'Continue'}).waitFor();
      assert.equal(await page.getByText('Inside your report').count(),0);
    }
    const campaign = normalIndia ? '?utm_source=facebook&utm_medium=paid_social' : '';
    await page.goto(base+prefix+'/step-13'+campaign,{waitUntil:'domcontentloaded'});
    const button=name=>page.getByRole('button',{name,exact:true});
    const upload=()=>page.locator('input[type=file]').setInputFiles(hand);
    await button('Upload palm photo').waitFor();
    // Wait for client hydration before sending the file input change.
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('h1')).opacity) > 0.95);
    const checkBundleCheckout = async saved => {
      await page.locator('a[href$="/step-15"]').first().click();
      const showPreview = hosted && skip;
      if(hosted){
        await button(showPreview ? 'Get My Report' : 'Continue').waitFor();
        if(showPreview){
          await page.getByRole('heading',{name:'Inside your report'}).waitFor();
          await page.reload();
          await button('Get My Report').waitFor();
        }else{
          await page.getByText('Your palm reading report is ready').waitFor();
        }
        assert.equal(await page.locator('input[type=email], input[type=tel]').count(),0);
        assert.equal(await page.getByText('Inside your report').count(), Number(showPreview));
        await button(showPreview ? 'Get My Report' : 'Continue').click();
      } else {
        await page.locator('input[type=email]').waitFor();
        if (skip) {
          assert.equal(await page.getByText(/Your palm reading report is ready|You can add your left palm photo|^Overview$/i).count(), 0);
        } else if (prefix === '/onboarding') {
          await page.getByText('Your palm reading report is ready').waitFor();
        }
        await page.locator('input[type=email]').fill('palm-qa@example.invalid');
        if(market==='IN')await page.getByPlaceholder('Enter WhatsApp number').fill('9999999999');
        assert.equal(await page.getByText('Inside your report').count(),0);
        await button('Continue').click();
      }
      await page.waitForURL(base+prefix+'/bundle-pricing');
      const report = page.getByRole('img',{name:'Example Palm Reading report with blurred details'});
      if (skip && canSkip) {
        await report.first().waitFor();
        assert.equal(await report.count(), googleIndia ? 2 : 1);
        assert.equal(await page.locator('img[src="/palm.png"]').count(), 0);
        for (const image of await report.all()) {
          assert.ok(await image.evaluate(async element => {
            await element.decode();
            const style = getComputedStyle(element);
            return element.naturalWidth === 624 && style.borderTopWidth === '1px' && style.transform !== 'none';
          }), 'the bordered and tilted report image did not render');
        }
      } else {
        if (canSkip) await page.locator('img[alt="Your palm"][src^="data:image/"]').first().waitFor();
        assert.equal(await report.count(), 0);
      }
      await page.getByRole('button',{name:/Get My Reading/}).first().click();
      await page.getByText('QA stopped before gateway',{exact:false}).first().waitFor();
      assert.equal(checkouts.length,1);
      assert.ok(checkouts[0].palmImage===saved,'checkout image mismatch');
      assert.ok(!JSON.stringify(checkouts[0].attribution).includes('data:image'));
    };
    if (canSkip) await button('Skip').waitFor();
    assert.equal(await button('Skip').count(), Number(canSkip));
    const visible = async el => {
      await el.waitFor();
      assert.ok(await el.evaluate(node=>{
        const r=node.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight && node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }), 'control or status obscured');
    };
    if (skip) {
      if (!canSkip) return;
      const geometry = el => ({top:el.offsetTop,bottom:el.offsetTop + el.offsetHeight,color:getComputedStyle(el).color});
      const uploadStyle = await button('Upload palm photo').evaluate(geometry);
      const skipStyle = await button('Skip').evaluate(geometry);
      assert.ok(skipStyle.top >= uploadStyle.bottom);
      assert.equal(skipStyle.color, uploadStyle.color);
      await page.evaluate(([key, photo]) => localStorage.setItem(key, photo), [key, photo]);
      if(mode !== 'skip'){
        await upload();
        if(mode === 'skip-pending') await visible(page.getByText(/Still checking/));
        if(mode === 'skip-error'){
          await visible(page.locator('.onboarding-cta [role=alert]'));
          await visible(button('Retry check'));
        }
        if(mode === 'skip-saved') await page.locator('button:enabled').filter({hasText:/^Proceed$/}).waitFor();
        await visible(button('Skip'));
      }
      await button('Skip').click();
      await page.waitForURL(base+prefix+'/step-14');
      if(mode==='skip-pending') await page.waitForTimeout(4000); // let delayed worker resolve
      assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
      await page.getByText(/After purchase, open Reports/).waitFor();
      await checkBundleCheckout(undefined);
      assert.deepEqual(errors, []);
      console.log('PASS', browserName, prefix, mode, 'to checkout without photo');
      return;
    }
    if(mode==='invalid') {
      await page.locator('input[type=file]').setInputFiles({name:'blank.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]),'base64')});
      await page.getByText(/No palm detected/).waitFor();
      assert.ok(await button('Proceed').isDisabled());
      assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    }
    const start=Date.now();
    if(mode==='camera'){
      await button('Take a photo').click();
      await page.waitForFunction(()=>document.querySelector('video')?.videoWidth>0);
      await button('Capture palm photo').click();
    } else await upload();
    if(mode==='slow' && normalIndia) await visible(page.getByText(/Still checking/));
    if(mode==='quota' || (mode==='slow' && !normalIndia) || mode==='timeout'){
      await button('Retry check').waitFor({timeout:mode==='timeout'?16500:7000});
      if(normalIndia) {
        await visible(page.locator('.onboarding-cta [role=alert]'));
        await visible(button('Retry check'));
        await visible(button('Skip'));
      }
      assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
      if(mode==='quota') await page.evaluate(()=>window.allowSave=true);
      await button('Retry check').click();
    }
    await page.locator('button:enabled').filter({hasText:/^Proceed$/}).waitFor();
    assert.equal(await button('Skip').count(), Number(canSkip));
    if(mode==='slow' && normalIndia) assert.equal(detectorCalls,1);
    const took=Date.now()-start;
    const saved=await page.evaluate(k=>localStorage.getItem(k),key);
    assert.ok(saved?.startsWith('data:image/jpeg;base64,') && saved.length>1000 && saved.length<=1500000);
    if(mode==='camera')assert.ok(await page.evaluate(()=>!window.cameraStream.active));
    if(mode==='upload' && process.env.QA_SAVED_DIR)fs.writeFileSync(process.env.QA_SAVED_DIR+'/'+market+'.photo',saved);
    await button('Proceed').click();
    const clicked=Date.now();
    const line=page.locator('.animate-scan-line');
    const dots=page.locator('svg[viewBox="0 0 100 133"] circle');
    await line.waitFor({state:'visible',timeout:2000});
    assert.equal(await dots.count(),0);
    const firstY=await line.evaluate(el=>el.offsetTop);
    await page.waitForFunction(y=>document.querySelector('.animate-scan-line')?.offsetTop > y+25, firstY, {timeout:2500});
    await dots.first().waitFor({state:'visible',timeout:4200});
    const revealed=Date.now()-clicked;
    assert.ok(revealed>=3200 && revealed<5000,'Fingertip timing: '+revealed);
    assert.equal(await dots.count(),5);
    assert.ok(await line.isVisible());
    await line.waitFor({state:'detached',timeout:6000});
    const scanned=Date.now()-clicked;
    assert.ok(scanned>=7700 && scanned<9200,'Scan duration: '+scanned);
    assert.ok(await page.getByText('100%',{exact:true}).isVisible());
    assert.equal(await dots.count(),5);
    await page.waitForURL(base+prefix+'/step-14',{timeout:5000});
    const elapsed=Date.now()-clicked;
    assert.ok(elapsed>=9200 && elapsed<13000,'Transition timing: '+elapsed);
    console.log('Animation',prefix,'markers',revealed,'scan',scanned,'next',elapsed);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key)===saved,true);
    if(mode==='upload'||mode==='camera'){
      await checkBundleCheckout(saved);
      assert.equal(detectorCalls,1);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',browserName,prefix,mode,'check',took,'ms, next',elapsed,'ms, saved',saved.length,'checkout',checkouts.length);
  } catch(e) {
    console.error(prefix,mode,page.url(),errors,(await page.locator('body').innerText()).slice(0,360),checkouts.length);
    throw e;
  } finally {await context.close();}
}
(async()=>{
 const browser=await pw[browserName].launch(process.env.QA_EXECUTABLE ? {executablePath:process.env.QA_EXECUTABLE}:{});
 try {
   for (const mode of (process.env.QA_MODES||'skip,upload,camera,invalid,slow,quota').split(',')){
     const paths=['skip-pending','skip-error','skip-saved','worker','timeout'].includes(mode)?['/onboarding']:['skip','upload'].includes(mode)?['/onboarding','/us/onboarding','/discover/onboarding','/us/discover/onboarding']:['/onboarding','/us/onboarding'];
     const results=await Promise.allSettled((process.env.QA_COSMOFEED==='1'?['/onboarding']:paths).map(p=>run(browser,p,mode)));
     for(const item of results) if(item.status==='rejected')throw item.reason;
   }
 } finally {await browser.close();}
})();
