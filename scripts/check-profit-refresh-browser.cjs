// Local-only UI test. Stub all API calls and block external traffic.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = "http://127.0.0.1:3114";
const scenarios = [
  "/admin/revenue", "/admin/google/astrorekha/revenue", "/admin/consolidated-profit",
  "/admin/google/soulmate/profit", "/admin/google/us-main/revenue", "/admin/google/us-soulmate/profit",
  "/admin/soulmate/profit", "/admin/us-main/revenue", "/admin/us-soulmate/profit",
];
async function check(browser, path) {
  const context = await browser.newContext({viewport:{width:path.includes("google")?390:1440,height:900}});
  const page = await context.newPage();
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
    const fetchedAt=new Date(Date.now()-(changed?0:120000)).toISOString();
    const date=p.get("startDate")||p.get("start");
    const revenue=changed?321.45:123.45;
    const row={date,day:"Wed",revenue,grossRevenue:revenue,refundAmount:0,gst:0,adsCostUSD:0,adsCostINR:0,netRevenue:revenue,profitPercent:100,roas:0,bundleRevenue:revenue,transactionCount:1,bundlePurchases:1,salesCount:1,refundCount:0};
    const panelRow={date,orders:1,bundles:1,received:revenue*100,refund:0,revenue:revenue*100,profit:revenue*100,salesGst:0,adGst:0,adsUsd:0,adsInr:0,accounts:[],balance:null,roas:null};
    const values={received:revenue,refund:0,revenue,adsUsd:0,adsInr:0,gst:0,profit:revenue,margin:100,roas:null,orders:1,bundles:1,topUpCharge:0,platformFee:0};
    const combined={date,values,contributions:[{key:"astrorekha:meta",label:"Meta",values}],balances:[]};
    return route.fulfill({json:{rows:[normal?row:consolidated?combined:panelRow],country:"india",currency:"INR",total:combined,unassignedOrders:0,exchangeRate:92,revision:1,accountCount:1,missing:[],fetchedAt,updatedAt:fetchedAt}});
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
    if(google||consolidated)assert.equal(manual.filter(c=>c.force).length,1);
    else assert.ok(manual.some(c=>c.sync));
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
