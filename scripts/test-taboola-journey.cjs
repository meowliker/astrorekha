const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
require("ts-node").register({ transpileOnly: true, compilerOptions: { module: "CommonJS", moduleResolution: "node" } });

const { createTaboolaPageTracker, trackTaboolaClick } = require("../src/lib/taboola-browser");
const origin = "https://astrorekha.com";

beforeEach(() => {
  global.window = {
    location: new URL(origin),
    localStorage: { getItem: () => null },
    _tfa: [],
  };
  global.document = { querySelector: () => ({}) };
  global.Element = class {
    constructor({ label, purpose, disabled } = {}) {
      this.label = label;
      this.purpose = purpose;
      this.disabled = disabled;
    }
    closest(selector) { return selector.includes("aria-disabled") ? null : this; }
    matches() { return Boolean(this.disabled); }
    getAttribute(name) {
      if (name === "aria-label") return this.label;
      if (name === "data-taboola-control") return this.purpose;
      return null;
    }
  };
});

function pathViews() {
  return window._tfa.map(event => new URL(event["item-url"]).pathname);
}

test("GTM owns its startup page and in-app transitions are counted once, including Back", () => {
  const pages = createTaboolaPageTracker();
  pages.visit("/marriage-reading");
  pages.start("/marriage-reading");
  pages.visit("/onboarding");
  pages.visit("/onboarding/");
  pages.visit("/onboarding/birthday");
  pages.start("/onboarding/birthday");
  pages.visit("/onboarding");
  assert.deepEqual(pathViews(), ["/onboarding", "/onboarding/birthday", "/onboarding"]);
  assert.ok(window._tfa.every(event => event.name === "page_view" && event.id === 2162615));
});

test("slow GTM owns the page that was current when it finished loading", () => {
  const pages = createTaboolaPageTracker();
  pages.visit("/");
  pages.visit("/onboarding");
  pages.start("/onboarding/birthday");
  pages.visit("/onboarding/birthday");
  pages.visit("/onboarding/birth-time");
  assert.deepEqual(pathViews(), ["/", "/onboarding", "/onboarding/birth-time"]);
});

test("Discover, Studio, US, dashboard and other routes stay outside the new tracking", () => {
  const pages = createTaboolaPageTracker();
  pages.visit("/soulmate-reading");
  pages.start("/soulmate-reading");
  for (const path of ["/discover/onboarding", "/us/onboarding", "/soulmate", "/dashboard", "/marriage-reading-sample"]) {
    pages.visit(path);
  }
  assert.deepEqual(pathViews(), []);
  pages.visit("/career-reading");
  assert.deepEqual(pathViews(), ["/career-reading"]);
});

test("shared payment page views require a matching normal India checkout", () => {
  const pages = createTaboolaPageTracker();
  pages.start("/onboarding/bundle-pricing");
  window.location = new URL("/payment/processing?txnid=stub-002&email=someone@example.test", origin);
  window.localStorage.getItem = () => JSON.stringify({ txnid: "stub-001", checkoutPath: "/onboarding/bundle-pricing" });
  pages.visit("/payment/processing");
  assert.deepEqual(pathViews(), []);

  pages.visit("/onboarding/bundle-pricing");
  window.localStorage.getItem = () => JSON.stringify({ txnid: "stub-002", checkoutPath: "/onboarding/bundle-pricing" });
  pages.visit("/payment/processing");
  assert.equal(window._tfa.at(-1)["item-url"], origin + "/payment/processing");
});

test("CTA, Next and other controls queue one event per click without labels or query values", () => {
  window.location = new URL("/onboarding/birthplace?city=private", origin);
  function click(control, isTrusted = true) {
    trackTaboolaClick({ isTrusted, button: 0, target: new Element(control) });
  }
  click({ label: "Get My Reading - ₹559", purpose: "cta" });
  click({ label: "Continue" });
  click({ label: "A private birthplace" });
  click({ label: "Next", disabled: true });
  click({ label: "Next" }, false);
  assert.deepEqual(window._tfa.map(event => event.name), [
    "astrorekha_cta_click", "astrorekha_next_click", "astrorekha_button_click",
  ]);
  assert.ok(window._tfa.every(event => event["item-url"] === origin + "/onboarding/birthplace"));
  assert.doesNotMatch(JSON.stringify(window._tfa), /private|559|Continue/);
  window.location = new URL("/us/onboarding", origin);
  click({ label: "Next" });
  assert.equal(window._tfa.length, 3);
});
