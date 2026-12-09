# AstroRekha Cosmofeed verification — 9 December 2026

## Release Verdict

**NO-GO for customer activation.** The owner-authorized ₹659.62 Palm Reading purchase succeeded and its payment, fulfillment, report, sign-in, invoice and email were verified. GA4 reporting ingestion and native Meta per-order deduplication remain unverified. Shiprocket/Fastrr remains the active gateway; production rollout flags were not enabled.

Email fixes are on main at `7931e596625e7cb048b75ea6f46a319dc1d43f85`, production deployment `dpl_CYjsyxURrGzf8sRrSnUj6LLQvbiC` READY on astrorekha.com. The natural Vercel email cron returned HTTP 200 at 17:37 IST; unauthenticated calls return 401. No manual production-worker invocation or duplicate test email was used.

## Blocking Issues

- GA4 purchase submission was acknowledged once at 11:44:26 UTC. An attempted resend made zero Google requests. The exact transaction remained absent from the GA4 reporting query during verification. This proves application send deduplication, not analytics ingestion. Independent stream inspection was blocked because the Analytics Admin API is disabled in the credentials project.
- Native Meta per-order delivery and browser/server deduplication are not proven. App browser/CAPI purchase sending is suppressed for this provider. All 79 hosted pages have the intended native pixel and no native Google tracking IDs; page configuration alone is not delivery evidence.
- Automatic email integration now passes seven isolated end-to-end cases using the real queue migrations, worker, invoice builder/PDF and code policy, with only provider delivery intercepted. This covers production-origin eligibility, first bundle, add-on grouping/holds, report and coin invoice-only receipts, abandoned-browser fallback, disabled-provider isolation and ambiguous retries. The earlier paid test proves real transport delivery. No second real Cosmofeed email was sent; its local-origin exclusion remains intact.
- No verified Cosmofeed fee evidence/rate is configured. Unknown fees remain unknown. Provider successful-payment timestamps and individual refund IDs/times are unavailable in the current API; reporting uses explicitly labelled verification observation time and refund accounting requires independent evidence.

## Flow A Results

Owner manually paid exactly ₹659.62 for Palm Reading (₹559 + ₹100.62 GST). App order `ARSPcced9187dccd58f6f5b7783baa302ae8`, provider order `order_3pyqq9og815k`. The real Zap notification arrived before reconciliation. Independent provider verification matched creator, hosted page, opaque reference, sale identity, amount, INR currency and refund evidence before fulfillment.

The test used an isolated developer checkout and scoped runtime verification while customer selection stayed Shiprocket/Fastrr. The paid return succeeded; optional add-ons were skipped. No additional purchase or refund was made.

## Flow B Results

No second paid variant or add-on purchase was authorized or run. Existing variant and pricing code were unchanged; earlier regression checks passed. Do not describe the single-bundle test as live verification of every combination.

## Reports & Unlock Results

- Exactly one grant; Palm Reading unlocked and 15 coins granted. Reconciliation replay did not grant again.
- Real uploaded palm input generated a completed usable report. Production authenticated report retrieval returned 200; unauthenticated retrieval returned 403.
- Emailed first-purchase code successfully signed in once; replay returned 401. Password setup was skipped through the supported flow; no password was set. The original test code is therefore consumed.
- Exactly one email ledger entry and one delivered message to the authorized test alias. Brevo confirmed delivery at 17:15:33 IST. The attached 6,516-byte PDF shows Palm Reading ₹559, indented GST ₹100.62 and total ₹659.62. Invoice `AR-INV-20261209-302ae8` was rendered and visually inspected. Missing provider payment time is labelled accurately.
- Exact order appears once for ₹659.62 in both midnight IST and 11:30 AM IST finance windows. No GST formula changes.

## API/Console Errors

- Email-fix checks: 139 regression tests passed, including seven automatic receipt pipeline cases. Type checking passed; lint had zero errors and 156 existing warnings. Preview and production builds passed on Vercel. Local builds encountered disk exhaustion; only this checkout’s generated cache was removed.
- Fixed disabled-provider claim attempts/group freezing, and made receipt PDF retry metadata deterministic. Migration adds only a service-only claim function, with no payment or receipt-row rewrites.
- Proper real-notification replay returned HTTP 202 with `duplicate: true`. One grant, one email and paid/fulfilled state remained unchanged afterward. The response also reported awaiting verification/mismatch because production fulfillment remains disabled and its match path handles pending orders; that response is not a reversal of the persisted paid result. Posting the stored internal canonical shape instead of the external relay schema correctly returned 400.
- Report and GA4 jobs are done. App Meta job is held because native provider tracking owns Purchase.
- Astro Zap 389006395 is separate from Vedic. No Vedic settings, connections, customer payments or orders were modified by this test.
- See `artifacts/superprofile/paid-acceptance-2026-12-09.json`, `paid-dedup-2026-12-09.json` and `paid-final-check-2026-12-09.json`. PDF: `output/pdf/cosmofeed-test-invoice.pdf`.

## Fix Recommendations

Keep Cosmofeed disabled. Confirm the actual GA4 transaction in the intended property and obtain order-level native Meta delivery/deduplication evidence before marking tracking verified. The automatic email checks pass without relaxing local/test exclusions. The new claim RPC skips disabled-provider receipts before leasing; prepared invoice attachments now have stable metadata for retries. Keep unknown provider timestamps/refunds/fees explicit. The owner has deferred the Zapier trial/plan decision.

Automatic email evidence: `artifacts/superprofile/automatic-email-verification-2026-12-09.json`. All tests use isolated fixture records and intercepted outbound mail; actual delivery was separately proven by the owner-authorized paid test. These are complementary checks, not a claim that a second live Cosmofeed purchase was made.
