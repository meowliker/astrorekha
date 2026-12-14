// Local-only UI test. Stub all API calls and block external traffic.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = "http://127.0.0.1:3114";
const scenarios = [
  "/admin/revenue", "/admin/google/astrorekha/revenue", "/admin/consolidated-profit",
  "/admin/google/soulmate/profit", "/admin/google/us-main/revenue", "/admin/google/us-soulmate/profit",
  "/admin/soulmate/profit", "/admin/us-main/revenue", "/admin/us-soulmate/profit",
];
async function checkPinnedCells(page) {
  const table = page.locator('[data-draggable-profit-table]').first();
  await page.setViewportSize({width:page.viewportSize().width,height:430});
  await table.evaluate(t=>{
    window.scrollBy(0, t.getBoundingClientRect().top+145);
    t.parentElement.scrollLeft = 370;
  });
  await page.waitForFunction(()=>{
    const t=document.querySelector('[data-draggable-profit-table]');
    return t.getBoundingClientRect().top < -60 && Math.abs(t.tHead.getBoundingClientRect().top)<2;
  },null,{timeout:4000});
  const result=await table.evaluate(t=>{
    const left=t.parentElement.getBoundingClientRect().left;
    const dates=[...t.querySelectorAll('tr > [data-profit-column="date"]')];
    const corner=t.querySelector('th[data-profit-column="date"]');
    const visible=dates.find(c=>c.tagName==='TD' && c.getBoundingClientRect().top>90);
    const onTop=cell=>{
      const rect=cell.getBoundingClientRect();
      return cell.contains(document.elementFromPoint(rect.left+10,rect.top+10));
    };
    return {
      scrolled:t.parentElement.scrollLeft>0,
      datesPinned:dates.length>3 && dates.every(c=>Math.abs(c.getBoundingClientRect().left-left)<2),
      visible:onTop(corner) && onTop(visible),
      aligned:[...t.tHead.rows[0].cells].every((c,i)=>Math.abs(c.getBoundingClientRect().left-t.tBodies[0].rows[0].cells[i].getBoundingClientRect().left)<2)
    };
  });
  assert.deepEqual(result,{scrolled:true,datesPinned:true,visible:true,aligned:true});
  const sorter=table.locator('th[data-profit-column="date"] button:not([aria-label])');
  if (await sorter.count()) {
    const first=table.locator('tbody td[data-profit-column="date"]').first();
    const initial=await first.textContent();
    await sorter.click();
    if (await first.textContent()===initial) await sorter.click();
    assert.notEqual(await first.textContent(),initial);
  }
  await table.evaluate(t=>{t.parentElement.scrollLeft=0;window.scrollTo(0,0)});
  await page.waitForFunction(()=>!document.querySelector('[data-draggable-profit-table]').tHead.style.transform);
}

async function check(browser, path) {
  const context = await browser.newContext({viewport:{width:path.includes("google")?390:1440,height:900}});
  const page = await context.newPage();
  // A fixed mid-month date gives each current-month report enough rows to scroll.
  await page.clock.setFixedTime(new Date("2026-12-14T10:00:00Z"));
  const normal = path === "/admin/revenue" || path.includes("/astrorekha/");
  const consolidated = path.includes("consolidated");
  const google = path.includes("google");
  const errors = [], calls = [];
  let release;
  const gate = new Promise(resolve=>{release=resolve});
  let changed=false, armed=false;
  page.on("pageerror", e=>errors.push(e.message));
  await context.addInitScript(() => {
    localStorage.setItem("admin_session_token", "a".repeat(64));
    localStorage.setItem("admin_session_expiry", new Date(Date.now()+3600000).toISOString());
    localStorage.setItem("profit-sheet-day-mode","calendar_ist");
  });
  await context.route("**/*", async route=>{
    const req=route.request(), url=new URL(req.url()), p=url.searchParams;
    if(url.origin!==base) return route.abort();
    if(!url.pathname.startsWith("/api/")) return route.continue();
    if(url.pathname==="/api/admin/session") return route.fulfill({json:{id:"test",name:"Fixture",isAdministrator:true,workspaces:[]}});
    if(!url.pathname.includes("profit")) return route.fulfill({status:503,json:{error:"Excluded by test fixture"}});
    const sync = p.has("sync") || req.method()==="POST";
    const force = p.get("refresh")==="1";
    calls.push({sync,force,armed});
    if(armed && (sync||force)){
      await gate; changed=true;
      if(sync) return route.fulfill({json:{syncedRange:{start:"2026-12-01",end:"2026-12-02"}}});
    }
    const fetchedAt=new Date(Date.parse("2026-12-14T10:00:00Z")-(changed?0:120000)).toISOString();
    const date=p.get("startDate")||p.get("start");
    const revenue=changed?321.45:123.45;
    const row={date,day:"Wed",revenue,grossRevenue:revenue,refundAmount:0,gst:0,adsCostUSD:0,adsCostINR:0,netRevenue:revenue,profitPercent:100,roas:0,bundleRevenue:revenue,transactionCount:1,bundlePurchases:1,salesCount:1,refundCount:0};
    const panelRow={date,orders:1,bundles:1,received:revenue*100,refund:0,revenue:revenue*100,profit:revenue*100,salesGst:0,adGst:0,adsUsd:0,adsInr:0,accounts:[],balance:null,roas:null};
    const values={received:revenue,refund:0,revenue,adsUsd:0,adsInr:0,gst:0,balance:null,profit:revenue,margin:100,roas:null,orders:1,bundles:1,topUpCharge:0,platformFee:0};
    const combined={date,values,contributions:[{key:"astrorekha:meta",label:"Meta",values}],balances:[]};
    const rows=Array.from({length:14},(_,i)=>({...(normal?row:consolidated?combined:panelRow),
      date:new Date(Date.parse(date)+86400000*i).toISOString().slice(0,10)}));
    return route.fulfill({json:{rows,country:"india",currency:"INR",total:combined,unassignedOrders:0,exchangeRate:92,revision:1,accountCount:1,missing:[],fetchedAt,updatedAt:fetchedAt}});
  });
  try {
    await page.goto(base+path,{timeout:60000});
    if(path.endsWith("revenue")) await page.getByRole("button",{name:"Profit Sheet",exact:true}).click();
    const displayed = value => page.locator("tbody").getByText(new RegExp(value)).first();
    await displayed("123.45").waitFor({timeout:12000});
    const button = page.getByRole("button",{name:consolidated?"Refresh profit sheet":"Refresh",exact:true});
    await button.waitFor();
    armed=true;
    await button.click();
    await page.getByText(/Refreshing…/).first().waitFor({timeout:4000});
    assert.ok(await displayed("123.45").isVisible());
    if(normal) {
      assert.ok(await page.getByRole("button",{name:"Refresh profit sheet",exact:true}).isDisabled());
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    }
    release();
    await displayed("321.45").waitFor({timeout:6000});
    assert.equal(await button.isEnabled(),true);
    const manual = calls.filter(c=>c.armed);
    if(normal) {
      assert.equal(manual.length,1);
      assert.ok(manual[0].force && !manual[0].sync);
    } else if(google||consolidated)assert.equal(manual.filter(c=>c.force).length,1);
    else assert.ok(manual.some(c=>c.sync));
    await checkPinnedCells(page);
    assert.deepEqual(errors,[]);
    console.log("PASS",path,manual.length,"requests");
  } catch(e) {
    console.error(path,errors,calls,(await page.locator("body").innerText()).slice(0,480));
    throw e;
  } finally { release();await context.close(); }
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try {for(const path of scenarios) await check(browser,path);}
 finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
