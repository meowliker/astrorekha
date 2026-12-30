# AstroRekha Cosmofeed / SuperProfile integration

Status: disabled integration deployed on 9 December 2026; Astro's separate Zapier notification relay is published. All 79 fixed-price pages exist. Native tracking configuration is being completed; see the latest checkpoint below. Existing active gateway remains Shiprocket/Fastrr. No real payment or activation has occurred.

## Source and differences from VedicRekha

Reviewed VedicRekha canonical commit `a6cbd614ad894d3f50bc9bc530c4dd62be52c0bd` and consulted its existing implementation chat. The same fixed-page checkout, opaque order reference, independent read-only sales verification, atomic fulfillment and notification recovery are adapted to AstroRekha. This is normal India/main, INR only. Other funnels continue using their existing providers. Unsupported carts and coupons select the saved previous gateway before creating an order; there is no switch after a possibly paid attempt.

Astro identifiers are `ARSP<32 lowercase hex>` and `arsp_<43 base64url>`. Signing and token encryption use separate Astro namespaces. Do not copy Vedic tokens, credentials, creator IDs, page IDs, pixels, prices or internal test offers.

Astro retains its own combined purchase receipt ledger and current invoice template. A bundle and its linked onboarding add-ons share the existing grouping policy, one email/PDF and first-purchase code rules. Individual reports and coins keep their existing invoice-only policy. No separate SuperProfile email worker exists. Internal test orders are excluded. Receipt completion before email delivery and late add-ons follow the current Astro policy.

## Checkout and payment authority

`superprofile-initiate.ts` saves a server-priced immutable order, current GST breakdown, original campaign attribution, report inputs and stable checkout attempt. Email or body user IDs cannot authenticate an existing paid account. A checkout-only signed HttpOnly cookie is distinct from account/report access. Reload/retry reuses the saved order.

`/payment/superprofile` loads the owned order and opens its fixed provider page in a new tab. The provider UTM content is an opaque reference; original advertising attribution remains on the Astro payment. Optional analytics consent is finalized once before opening checkout, unchecked by default. The browser return and the notification status alone never grant access.

Zapier New Purchase -> `scripts/superprofile-zapier-relay.cjs` -> authenticated POST `/api/superprofile/notifications`. The relay strips buyer contact details and preserves canonical evidence. Its bearer secret authenticates the relay, not the provider payment. Duplicate payment IDs deduplicate; altered evidence conflicts; temporary errors remain retryable.

The app separately checks the creator, bound page, selected item titles, exact gross INR amount, sale/order identity, creation date, complete zero-refund evidence, and automatic reference through the official read-only MCP API. The SQL fulfillment function locks the saved payment and customer, grants saved reports/coins once, and queues follow-ups in the same transaction. It must never be followed by a second generic fulfillment call.

The five-minute recovery cron searches pending owned orders for an exact bound reference when notifications are missing. No match by email or amount. Queue leases, bounded retries and separate report/commerce lanes keep provider outages recoverable. Report jobs use Astro's existing authenticated generators and paid input recovery; missing quizzes stay waiting for input.

## Tracking, times, fees and refunds

- GA4 is app-owned, uses the original client/session and saved gross amount, requires analytics consent and recent verified evidence, and shares the existing conditional send claim and transaction ID. Native provider GA4 must be empty.
- App Meta browser/CAPI Purchase is suppressed for this gateway. Native SuperProfile Meta owns its Purchase pair. Individual-order browser/server deduplication still needs an Astro live acceptance check. A deferral flag is not proof of verification.
- Provider order creation is not the payment-success timestamp. `paid_at` stays null; verification, fulfillment and invoice issue times have their own fields. The PDF explicitly labels unavailable provider payment time. Normal profit reporting uses the first verified-payment observation, explicitly labelled as such, only for live fulfilled orders with a matching unique grant. It never invents a provider payment timestamp.
- No verified SuperProfile platform-fee rate or fee ingestion contract is configured. Do not reuse Fastrr, Airpay or Paytm rates, or mistake net creator earnings for gross receipts.
- Post-payment refund inspection is read-only. The current provider contract exposes cumulative refunds, not authoritative individual refund IDs/times. No automated refund initiation, negative ledger entry, entitlement revocation or conversion reversal is implemented.

## Astro account setup still required

Updated 8 December 2026: AstroRekha payments Active; 79 published pages, zero unpublished/drafts, 79 unique titles and page links, all Enabled, zero sales/revenue. See `artifacts/superprofile/payment-pages-2026-12-08.json` and `.csv` plus the saved public pricing snapshot. The initial inventory required authenticated provider item validation. See the latest setup checkpoint below for the completed mapping and remaining release gates.

Created 3 bundles (₹659.62/₹990.02/₹1,886.82), 8 standalone reports (₹582), 6 single add-ons (₹499), 4 question packs (₹199/₹509/₹839/₹1,199), the ₹349 Elysia pass, and all 57 two-to-six add-on combinations. Every item was made compulsory, fixed-price, unlimited stock; provider-added GST, discounts and native tracking were left off. Existing Astro refund policy, digital disclaimer and return-to-original-tab instructions were added. No social sharing or ads were launched. Provider Export unexpectedly sends its CSV to the registered account email; the application has not sent customer email.

Public checkout verification, 8 December recheck: 65/79 pages have passed exact displayed total, compulsory-item count and digital-disclaimer checks (34 previously, 31 additional). Rapid sequential checks then triggered provider HTTP 429 responses. Chrome Network showed OPTIONS `https://prod.api.cosmofeed.com/api/muneem/paymentPreview` returning 429, and console showed missing CORS headers on that response. Other provider product/creator/geo requests were also throttled. This is provider-hosted checkout behavior, not an Astro redirect or amount calculation. Pause rather than hammer retries; complete the remaining 14 public checks at a slower pace after throttling clears. No payment was attempted.

A separate local production startup issue was fixed: SuperProfile provider -> readiness -> full provider registry formed a circular initialization dependency. Readiness now checks a separate existing-provider registry, preserving all existing provider implementations and rejecting SuperProfile as its own fallback. The complete production build now succeeds. Three isolated-process import-order regression tests cover the startup problem.

1. KYC is complete and payment status Active. Independently bind the correct Astro creator through the read-only API connection.
2. The 79 fixed INR pages are created using Astro’s current catalog, with paused standalone products excluded. Verify provider item IDs and full specs, finish the public total checks noted above, and build the final immutable offer mapping. Recheck prices if the app catalog changes.
3. Provision an independent read-only OAuth connection. Official metadata was read from `https://mcp.superprofile.bio/.well-known/oauth-authorization-server`: issuer `/`, authorization `/authorize`, registration `/register`, token `/token`, public clients, S256 PKCE. Requested scopes: `products:read product_analytics:read`; resource `https://mcp.superprofile.bio/mcp`.
4. `scripts/connect-superprofile.cjs` prepares the initial connection using state + PKCE and a loopback callback. Operator sets an independent `SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY`, an absolute private `SUPERPROFILE_CONNECTION_OUTPUT`, and preferably the expected `SUPERPROFILE_CREATOR_ID`. Run with the owner present; review the consent in Astro's own account. It writes a NEW 0600 encrypted credential row, never plaintext tokens, and does not write the database. The first authorization attempt expired during provider throttling. A later owner-approved authorization completed on 8 December with exactly `products:read product_analytics:read`; the connected creator was independently checked against Astro’s account and a private 0600 encrypted credential row was saved outside the repository. The mandatory support email `team.astrorekha@gmail.com` was verified successfully. No other permissions were selected. This prepared connection is not yet installed in the production database. After applying migrations, install that encrypted row into service-only `superprofile_api_credentials` through an authorized deployment procedure. Never commit the file or keys. Do not share rotating refresh tokens across apps.
5. Configure the New Purchase notification relay and confirm its ongoing plan/delivery availability, exact account/mode/page allowlist and separate bearer secret. The app can independently recover missing notifications, but that does not establish the external relay is working.
6. Configure native provider Meta with Astro's intended pixel; verify purchase ownership/dedup. Keep native provider GA4 blank. Confirm the Astro GA4 credentials and consented client/session roundtrip.
7. Apply the seven additive `20261208100*` migrations in order and deploy while checkout remains disabled. They do not select a gateway or rewrite historical payments. The last migration extends the existing receipt enqueue function.
8. Run a separately authorized live acceptance purchase before setting verification/readiness flags or selecting the gateway. Verify notification, independent sales evidence, one grant, reload/status recovery, reports, actual receipt/PDF/code policy, GA4 and native Meta. Also verify unknown fees/refunds/timestamps remain unknown. No live acceptance payment was made here.

## Server-only configuration

Start flags false. Keys belong in secure environment configuration, never client bundles or chat.

- `SUPERPROFILE_ENABLED`, `SUPERPROFILE_CUSTOMER_ROLLOUT_READY`
- `SUPERPROFILE_RECEIPT_CAPTURE_ENABLED`, `SUPERPROFILE_RELAY_SECRET`, `SUPERPROFILE_ACCOUNT_ID`, `SUPERPROFILE_PAGE_IDS`, `SUPERPROFILE_RECEIPT_MODE=live`
- `SUPERPROFILE_CREATOR_ID`, `SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY`, `SUPERPROFILE_CHECKOUT_SIGNING_KEY` (independent 32-byte hex keys)
- `SUPERPROFILE_OFFERS_JSON` (Astro's exact current catalog/page/item mapping)
- `SUPERPROFILE_AUTOMATIC_REFERENCE_ENABLED`, `SUPERPROFILE_AUTOMATIC_REFERENCE_VERIFIED`
- `SUPERPROFILE_FULFILLMENT_ENABLED`, `SUPERPROFILE_TRANSACTIONAL_EMAIL_ENABLED`, `SUPERPROFILE_GA4_ENABLED`
- `SUPERPROFILE_NATIVE_META_VERIFIED`; optional explicit `SUPERPROFILE_NATIVE_META_VERIFICATION_DEFERRED` keeps a visible warning and never claims verification
- `SUPERPROFILE_EXTENDED_CATALOG_ENABLED`, `SUPERPROFILE_COMBINED_ADDONS_ENABLED`
- Existing `CRON_SECRET`, report/session signing, Supabase, GA4 and mail configuration

The admin gateway readiness screen lists missing prerequisites. Changing the active gateway preserves the previous provider as fallback for unsupported NEW purchases. Switching away does not reinterpret existing SuperProfile orders. A provider price/catalog mismatch fails closed.

## Validation

Offline command:

```sh
node --test scripts/test-superprofile-*.cjs scripts/test-payment-attempt-browser.cjs scripts/test-payment-gateway.cjs scripts/test-combined-receipts.cjs scripts/test-purchase-access.cjs scripts/test-meta-purchase-server.cjs scripts/test-checkout-attribution.cjs scripts/test-shiprocket-reconciliation.cjs
```

Latest recheck: 155 backend, React checkout interaction and regression tests passed across the SuperProfile suite and existing payment-attempt, gateway, combined-receipt, purchase-access, checkout-attribution, Fastrr reconciliation/navigation and Meta deduplication suites. This includes real SQL in PGlite and the three new import-order regressions. Full TypeScript and lint passed (0 lint errors; 156 existing warnings), and the repaired production build completed successfully. Targeted lint of the fix also passed. The browser E2E gateway selector script was not run successfully because its optional Playwright dependency is unavailable in this worktree; do not count it as passed.

Full live onboarding Flow A/B, provider acceptance, real report generation/unlock, combined invoice/code, GA4 and native Meta checks remain pending. No production deployment, migration, gateway activation, purchase, refund or customer notification was performed during this recheck. Offline tests and public totals do not establish live payment acceptance.

Local production-server smoke check (unreachable fixture database, no live credentials): payment initiation GET returned 405, invalid SuperProfile checkout returned 400, unauthenticated admin gateway read returned 401, and disabled notification capture returned 503. No startup ReferenceError and no payment/provider requests occurred.

Follow-up recheck: browser checkout requests now stop waiting after 30 seconds, show an actionable retry/status message, and preserve the existing order. Consent timeout closes the blank popup without opening a payable page. Two new stalled-request interaction tests passed; the complete production build and all 155 regression tests passed again. This does not change or bypass the provider-hosted API limit.

Final public-page recheck on 8 December: after leaving the provider idle, the limit cleared. All remaining 14 pages passed sequential checks spaced 10 seconds apart. All 79/79 public pages now have verified displayed totals, expected compulsory-item counts and the digital-product disclaimer. No payment button was submitted. OAuth, authenticated item/spec verification, notifications and live acceptance remain separate release gates.

## Latest setup checkpoint — 8 December 2026

The support email `team.astrorekha@gmail.com` is verified. Owner-approved read-only OAuth succeeded with only `products:read product_analytics:read`; connected creator `69ccf9edc1507900136d5ab8` matched Astro’s expected account. The encrypted credential row and independent encryption key remain private, outside git; nothing has been installed in production.

Authenticated `get_product` reads completed for all 79 pages, spaced 2.5 seconds apart without a rate-limit error. Every page passed the actual app `validateSuperProfilePage` validator, exact mandatory item IDs/titles/prices, published/selling status, INR, no added provider GST/discount/bump/add-on pricing, and automatic-reference-compatible fields. All 79 offers matched a fresh public Astro `/api/pricing` catalog quotation. Mapping: `artifacts/superprofile/offers-2026-12-08.json`; audit evidence: `authenticated-page-audit-2026-12-08.json`. This is catalog configuration proof only, not payment acceptance.

Native Google tracking is off on all 79 pages, as required for app-owned GA4. Native Meta is also off on all 79 pages and still needs configuration and live verification before activation. A read-only sales lookup succeeded and returned no purchases for the Palm page; no sale was generated.

The Astro notification setup link reached Zapier’s sign-in page in the Anay profile. No Astro Zapier workflow or provider notification grant exists yet; the operator must sign in to the intended Zapier account before that setup can continue. Do not publish a workflow or set verification flags based on mock/sample records. Remaining gates are notification delivery/plan, native Meta, production schema and disabled deployment, and separately authorized real-payment end-to-end acceptance. The current gateway remains unchanged.

## Zapier connection checkpoint — 9 December 2026

The owner signed into Zapier in Preety Paws and explicitly approved a separate Astro SuperProfile connection after confirming that Vedic must remain connected. The Zapier workspace is `team.astrorekha@gmail.com`; its existing Vedic provider connection is `67517113`. A new independent Astro provider connection `67754005` is Connected and identifies Astro's registered provider email `anuragpatailabusiness@gmail.com`. Both connections remained Connected, each attached to one Zap. Vedic Zap `387884637` remained On with its previous modified date; it was not edited, reconnected, or republished.

Browser profile correction: the Chrome extension browser labelled `3` is the Anay profile, not Preety Paws. Native Chrome profile controls verified Preety Paws had Vedic's provider session and Anay had Astro's 79-page provider session. Cross-profile OAuth failed without creating a usable Zapier connection. Routine Google sign-in to the same existing Zapier workspace in Anay allowed the owner-approved Astro authorization to complete in one profile. No Vedic session was logged out or provider connection revoked.

Created draft `389006395`, **AstroRekha — SuperProfile purchase verification** (`https://zapier.com/editor/389006395`). It has Astro's New Purchase trigger and Code by Zapier normalizer from `scripts/superprofile-zapier-relay.cjs`, with `notification` mapped to the full Step Output. Saved code was inspected in the test-input preview. The provider's test result is only its canned `Zap webhook test page` / `Payment Status` / amount 99 sample, not a real Astro purchase. The normalizer correctly rejected it with `Unsupported notification`; no downstream POST, fulfillment, email or conversion was performed.

The Zap is OFF/unpublished. The authenticated webhook action, deployment secret/endpoint, real purchase evidence and end-to-end notification delivery still need completion; do not mark notifications verified based on this connection or sample. The owner asked to defer the one-day trial issue; no subscription or billing changes were made. Production migrations, deployment, native Meta and actual paid acceptance gates above remain outstanding, and the current payment gateway is unchanged.

## Backend and webhook preparation — 9 December 2026

- Astro Zap 389006395 now has a Custom Request POST to the canonical www Astro notification endpoint, raw step-2 payload_json mapping, Content-Type application/json, a new Astro-only bearer relay secret, no pass-through and no unflatten. Still unpublished pending endpoint checks.
- Code-only fixture `order_ASTRO_SCHEMA_FIXTURE_NOT_A_PAYMENT` passed normalization to expose the output schema; it was NOT posted to the endpoint. Step-2 input was restored to the dynamic full step-1 notification. This is not evidence of a real provider purchase.
- Supabase project cgethiatijkzedegfnjo and Vercel project prj_mffzDJxHXUMJEhuwzA8zqsHerP4z were explicitly verified. Current gateway remains shiprocket.
- Migration check mistake: concatenated scripts 100400/100500 contained their own BEGIN/COMMIT, so the intended rollback installed the first six additive migrations. The seventh remained absent. The subsequent full apply failed on the existing outbox and rolled back; the missing seventh was then applied alone in a bounded transaction. All four schema version RPCs now return 1. No SuperProfile orders or receipts existed; no payment/entitlement mutation was run.
- All six SuperProfile tables have RLS enabled and no anon/authenticated read grants. The existing receipt enqueue function differs only by allowing non-test SuperProfile receipts; all existing-provider conditions are unchanged.
- Installed the independent encrypted Astro read-only credential row, verified creator 69ccf9edc1507900136d5ab8 via the runtime API, and revalidated all 79 hosted pages. Audit: artifacts/superprofile/authenticated-page-audit-2026-12-09.json. Never reinstall the old local connection row: runtime refresh rotates its credentials in the database.
- Installed Astro-only production configuration with checkout/customer rollout/fulfillment/email/GA4/native-Meta-verification disabled. Receipt capture is enabled for webhook verification. Existing gateway configuration was not modified.
- The full catalog env value exceeded Vercel's 64KB total limit (65.88KB). No full JSON env was installed. Runtime now supports explicitly pinned SUPERPROFILE_OFFERS_CATALOG_VERSION=2026-12-08 using the committed server catalog; direct JSON remains supported for testing. Unknown/missing versions fail closed, invalid JSON does not fall back, and returned objects cannot mutate the bundled mapping.
- Fresh suite: 144 passed; type-check passed; lint 0 errors/156 pre-existing warnings; build passed with existing app env. The initial env-less build failed for missing supabaseUrl and was rerun with the correct environment.
- Provider UI inspection found a Pixel ID field and purchase checkbox but no CAPI credential field. Draft inspection changes were discarded and Tracking remained off. Native Meta per-order verification remains outstanding.
- No real purchase, webhook fixture POST, customer message, report generation, conversion, refund or gateway switch performed. Live acceptance remains required before activation.

## Disabled production deployment and live relay — 9 December 2026

Commit a3d9f031850524b3bc1f348ea554fd0bd5f0a75e was pushed to main. Production deployment dpl_HwzuPC8hPXYjYbqN76WU3DAxyhmB reached READY and was aliased to astrorekha.com and www.astrorekha.com. Existing gateway remains shiprocket; customer rollout, SuperProfile checkout, fulfillment, transactional email and GA4 flags remain disabled. Automatic-reference and native-Meta verification flags remain false. This is deployment of the disabled integration, not payment acceptance or activation approval.

Live webhook destination is **https://astrorekha.com/api/superprofile/notifications**. The www hostname returns a 307 to the apex; Zapier was corrected to use the direct apex endpoint, avoiding cross-host credential forwarding. Both staged and live endpoint checks returned 401 for no authorization, 400 for authenticated empty JSON, 415 for wrong content type and 413 for oversized data. No valid fake receipt was posted. Existing public pricing returned 200. Initial customer entry rendered without browser console errors; full paid Flow A/B, report unlock and invoice acceptance remain untested. The production database check still found zero SuperProfile orders, receipts, grants and queued jobs.

Astro Zap **389006395**, version **v1**, was published and visibly On. Trigger account is the separate Astro connection **67754005**, anuragpatailabusiness@gmail.com. Step 2 reads the dynamic Step 1 Raw Output; Step 3 posts the dynamic normalized payload_json with the dedicated Astro bearer secret. The cached fixture is only an editor schema sample: the action test was explicitly skipped, no test run/replay was sent. A published connection is not evidence of successful purchase-notification delivery. Zapier displays a paid-feature trial ending December 10; owner explicitly deferred plan handling and no billing change was made.

After publication, both provider connections remained Connected and each had one Zap. Vedic connection **67517113** and Zap **387884637** remained unchanged, On, with the previous November 26 modified date. No Vedic editor, token, account or provider settings were changed.

Native Meta tracking is configured and independently API-verified on **17/79** Astro pages: Pixel 1449110936756497, pageViews and paymentComplete, no Google tracking IDs. Exact mandatory products/prices still pass the production page validator. Evidence: artifacts/superprofile/native-meta-partial-audit-2026-12-09.json. Google/OpenAI tracking sections may have isEnabled=true after the master switch, but their items arrays are empty; no destination ID is configured. Remaining 62 pages were not changed. The provider editor and Payment Pages dashboard return a blank loading state with a provider-side TypeError: Failed to fetch from cdn.cosmofeed.com. Reload and another known page both failed; no blank form was published. This run did not establish an HTTP 429 status, so do not label the current failure a confirmed rate limit. Authenticated read-only MCP API continued to work.

Activation verdict remains **NO-GO** until remaining tracking settings can be completed and a separately authorized real purchase proves reference roundtrip, notification delivery, independent amount/sale verification, exactly-once grants, recovery, report access, the combined receipt/OTP policy, app GA4 and native Meta delivery/deduplication. No provider payment, refund, customer email, conversion or gateway switch was performed during setup. Never set VERIFIED flags based only on the offline tests, page configuration or published Zap.


## Reporting release checkpoint — 9 December 2026

Normal India profit and source-specific Google/Meta finance readers now include Cosmofeed only after independent verification and a matching grant. They deduplicate canonical order IDs, exclude internal/test/unfulfilled/foreign-merchant records, and use payment_verified_at for both midnight and 11:30 AM windows with an explicit reporting note. Existing gateways, GST formulas and payments are unchanged. Missing provider fees remain unknown, not assumed zero. Admin invoices identify Cosmofeed and leave its unknown payment time unfilled.

Validation: 245 regression tests passed, plus the additional Cosmofeed admin-invoice case (the invoice suite is 3/3). Type check passed; lint has zero errors and the same 156 existing warnings; production build passed. Read-only production queries successfully resolved the new grant relation and returned zero Cosmofeed sales. The older profit-breakdown harness was updated for existing fee decorators and the new empty-Cosmofeed fixture; its 34 tests pass. No payment writes were performed.

Native tracking has been saved on 49/79 pages; the independently verified count is recorded in the audit artifact and advances only after API validation. Remaining settings and real acceptance are still activation blockers. Checkout/fulfillment/email/GA4/verified flags remain disabled and the saved active gateway remains Shiprocket.


## Final verification checkpoint — 9 December 2026

Reporting commit 55f5d2da874a9c2b4b7462fdbd3c43ab351ce454 is READY in production (dpl_GGYhmneVTVeBi9p3a5ZuwwdSoUJB), aliased to astrorekha.com. Deployment smoke checks passed for notification authentication/body/type/size validation, cron authentication and public pricing. The authenticated reconciliation endpoint explicitly returned “SuperProfile fulfillment disabled.” Active gateway remains shiprocket and the production database still has zero SuperProfile orders, receipts, grants and queued jobs.

A fresh full read-only catalog audit passed all 79 pages. Native Meta settings are independently verified on 77/79 pages after the editor intermittently recovered. Remaining pages: Palm + Birth Chart and Palm + Birth + Soulmate Sketch + Future Partner. Chrome Network confirmed HTTP 429 on prod.api.cosmofeed.com account/page requests with missing CORS headers; no Retry-After header was present. The prior uncertain save (Birth Chart Report) was confirmed by the read-only API, so it was not repeated. No blank editor form was published.

Live read-only comparison against the previous source-finance implementation preserved Dec 8 totals exactly in both modes: calendar IST 39 orders / INR 63,322.30; business 11:30 IST 43 orders / INR 69,050.96. The comparison did not write payments or reporting snapshots. Evidence is retained in artifacts/superprofile/finance-regression-live-2026-12-09.json and the production smoke/disabled-worker/catalog/native-Meta audit files. Activation remains NO-GO pending the last provider settings, controlled real-payment acceptance and native Meta per-order delivery/deduplication proof.


## Provider configuration complete — 9 December 2026, 16:41 IST

All 79 Astro payment pages now have exactly one intended native Meta Pixel (1449110936756497) with paymentComplete enabled, and no Google tracking IDs. The last two bundle pages saved after the provider cooldown cleared. Every saved configuration was independently read through the official API and passed the exact mandatory-product/title/price validator. The final audit count is 79/79. The earlier full-catalog audit’s tracking count was a point-in-time observation before the last batches; the native-Meta audit is the final tracking evidence.

Astro’s separate published Zap remains the live notification receiver. Vedic’s connection and Zap were not altered. Existing payments and selected Shiprocket/Fastrr gateway remain unchanged. No real purchase, grant, receipt, report generation, customer email, refund or conversion has been performed by this setup. The owner has been asked to approve a controlled INR 659.62 Palm Reading acceptance purchase with a fresh owner-email alias. No test payment or new order will be created until that approval. Native Meta per-order verification and real notification/receipt/report/GA4 acceptance remain outstanding; all VERIFIED/rollout flags remain false. See docs/superprofile-release-verification-2026-12-09.md for the release gate.

## India recovery and reporting update, 30 December 2026

This section describes the local changes. It supersedes earlier checkout and fee instructions when deployed. It does not select a gateway.

### Release and rollback

1. Apply `supabase/migrations/20261230130000_superprofile_payment_id_recovery.sql` to AstroRekha before releasing the server. It retains the existing fulfillment RPC and adds a guarded recovery path, a service-only version check and a default-false return flag on checkout bindings. It does not grant historical purchases. The admin readiness check blocks activation without this version.
2. Release the tested code from main only. Leave the current active gateway in place. Existing signed receipts and prior bindings retain their normal verification and separate payment tab. An application rollback can leave the additive schema in place.
3. Use AstroRekha's existing Zap for main purchases, separate from Instagram. Its destination is `https://astrorekha.com/api/superprofile/notifications`. The receiver accepts the older unlinked referrer and the sanitized format in `scripts/superprofile-zapier-relay.cjs`. Do not create a second Zap. Verify the actual payload in a private test before publishing a relay change. Never log the relay secret, full query string, purchaser contact fields or raw order reference.
4. On a new binding, the provider lookup validates the hosted offer and checks the AstroRekha Meta configuration. Only the exact success URL `https://astrorekha.com/payment/processing?gateway=superprofile` enables the same-tab handoff after the analytics choice. Otherwise leave the payment tab separate and monitor the order in the original tab. Avoid putting contact details in the cart URL. The return page never treats a redirect as proof of payment.
5. Before routing customer traffic, confirm hosted return settings, native notifications, the Zap's test delivery, and exactly one provider sale, grant, report job per purchased feature, and applicable receipt. Check the saved browser attribution and consent, GA4 transaction ID, native Meta browser/server event IDs and Taboola order ID on a separately approved payment. A successful local test cannot confirm a third-party conversion.

### Missing order references

The checkout URL carries the opaque AstroRekha reference in both `utm_content` and `ar_checkout`. For tagged receipts the independent sale must include the same UTM. A lost UTM may leave a separate hashed hint. Recovery requires the checkout owner, the saved binding, a native completed receipt and the independently verified provider sale. A manual payment ID without a signed hint is limited to bundles and add-ons. Reports, coins and chat passes require the additional signed hint. Ambiguous, refunded or conflicting purchases stay pending for review. A short-lived email code restores checkout ownership only. Do not issue a second payment to recover access.

The existing monitor checks the last seven days for completed receipts without a grant after two minutes. It checks paid orders awaiting access after five minutes and pending or running jobs older than fifteen minutes. Unpaid checkouts, consent holds, provider-owned Meta jobs and missing report inputs are excluded. These checks follow the fulfillment flag and existing monitoring schedule.

### Reporting

Use the first verified observation for day boundaries, leaving provider paid time unknown. Tracking, source finance and the normal profit rebuild require a matching grant, provider order and merchant binding. The setup purchase and internal or test payments are excluded. Live Sales follows the selected reporting window unless separately overridden.

A Cosmofeed gateway fee is estimated per captured order as 5% of gross plus 18% GST on the fee, rounding each stage in paise. The estimate is labelled. A reviewed fee including GST replaces the estimate once. The server ledger in `src/lib/superprofile-settled-fees.ts` starts empty. To add a verified settlement, reconcile the sale ID, AstroRekha order ID, provider order and transaction IDs, gross amount and payout first. Use the hash key defined there, a non-personal statement reference and the inclusive fee in paise. No settlement data from another merchant belongs in this ledger. Never add fee GST a second time. The reporting estimate does not alter the customer's price or invoice.
