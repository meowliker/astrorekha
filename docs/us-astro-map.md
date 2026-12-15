# US Astro Map

Customer entry: `/us/astro-map`. Price: **$27 USD total, one-time**, displayed against $52 with promo code **ASTRO48** (48% rounded discount; $25 savings). The report is an automatically generated PDF delivered by email within 24 hours. There is no subscription, trial, tax add-on, or paid upsell.

## Customer flow and reference

The implementation follows the Hint Astro Map funnel inspected in Chrome: globe landing, planetary introduction, preference questions and agreement scales, conditional insights, birth details, progress/reflection screens, email gate, planetary offer cards, inline card checkout, FAQ, and payment receipt.

Visual thesis: the main app’s near-black surfaces, white typography, crimson actions, gold branding and purple accents carry the journey. The globe and its geographic lines rotate on a tilted axis while the four category labels remain fixed. Content proceeds from the globe promise to questions, individual planetary insights, and the report offer. Motion is limited to the globe, question entrances, and action feedback, with reduced-motion support.

Branding, legal links, support contact, offer, and delivery promises belong to AstroRekha. The quiz collects birth date and place; it no longer asks for name or birth time. Western zodiac previews use month/day. After birthplace, the planetary introduction leads to the three-stage preparation flow, email gate, ASTRO48 promo, and offer. The offer countdown lasts ten minutes and stops at 00:00. Planet cards advance every nine seconds; the benefit carousel advances one card at a time. Unknown birth time is handled explicitly inside the generated report.

Globe reference assets captured from the inspected page:

- `public/astro-map/globe.webp`: https://hint.app/_next/static/media/globe-poster-420.9a4c201d.webp
- `public/astro-map/earth.webp`: https://hint.app/_next/static/media/earth_real_2k.b60571c2.webp

The offer globe and blurred email preview are presentation assets. Downloaded zodiac and planet assets live under `public/astro-map/zodiac` and `public/astro-map/planets`. Paid report calculation remains separate.

## Payment configuration

Reuse existing production configuration:

- `US_SOULMATE_STRIPE_SECRET_KEY`
- `NEXT_PUBLIC_US_SOULMATE_STRIPE_PUBLISHABLE_KEY`
- `US_SOULMATE_STRIPE_WEBHOOK_SECRET`
- `US_SOULMATE_RECEIPT_SECRET` (different HMAC domain and cookies)
- Existing Supabase admin configuration
- `BREVO_API_KEY`, optional `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME`
- `CRON_SECRET`
- `ASTRO_ENGINE_URL`, `ASTROLOGY_API` (existing birth/map calculation services)

**No new Stripe webhook URL or secret is needed.** Keep the existing endpoint:

`https://astrorekha.com/api/us/soulmate/payment/webhook`

The existing signature check runs before dispatch. Checkout metadata `funnel=us_astro_map` routes to the new handler; `us_soulmate_standalone` retains its existing handler. The endpoint already subscribes to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`.

Astro Map’s customer return URL is set per Checkout Session:

`https://astrorekha.com/us/astro-map/payment?order=us_am_<id>`

It does not need separate dashboard registration. Payment confirmation re-fetches Stripe data and verifies the order, amount, currency, live mode, metadata, successful intent, and captured charge. Checkout creation is idempotent, and the server owns the price. Local and preview sessions cannot create live orders or charges. Stripe owns card inputs; card numbers never enter application storage.

Price is centralized in `src/lib/astro-map/catalog.ts` and protected by the database order constraint. A later price change requires a migration and matching offer/email/receipt copy; existing order snapshots remain immutable.

## Admin workspace

`US Astro Map` adds four cards to existing and saved dashboard layouts:

- Orders: `/admin/us-astro-map/orders`
- Revenue: `/admin/us-astro-map/profit`
- Tracking: `/admin/us-astro-map/tracking`
- Analytics: `/admin/us-astro-map/analytics`

The administrator has access. Delegated staff need the separate `us-astro-map` permission through Workspace access; existing staff scopes do not silently gain access.

Open a paid order to inspect its immutable customer/quiz snapshot, payment receipt, report and email status. For new orders, payment sends a receipt and prompts the customer to confirm birth details. Confirming those details atomically creates a job in `us_astro_map_report_jobs`. Existing orders retain their original behavior. The minute generation worker resolves the birthplace and historical local timezone through `ASTRO_ENGINE_URL`, calls the existing `ASTROLOGY_API` astrocartography service, and checkpoints the resulting 40 planetary/angle lines. A branded PDF includes the calculated map, preference-specific priorities, city distances to line segments, all ten planetary guides, and a practical exploration plan. No LLM, image-generation credential, manual upload or manual approval is required.

Unknown birth time uses a clearly labeled illustrative chart at the saved default time, repeats that limitation on every page, and omits city rankings. Failed calculations retry with bounded backoff (four attempts); admin shows stage/error and offers retry from saved progress. A six-minute lease and atomic finish RPC prevent stale workers or refunded orders from releasing a report. The renderer checks required lines, page count and PDF size, then verifies the private stored file by SHA-256. Successful finalization approves the generated artifact and immediately queues its existing email delivery job. Manual recovery tools remain optional and collapsed.

Approved PDFs cannot be replaced. Files live in the private `us-astro-map-reports-private` bucket; previews expire after five minutes. Email attachments are checksum-verified. Invoice snapshots and numbers are immutable.

The minute delivery worker sends confirmations with payment receipts and approved reports. It records provider acceptance separately from delivery. Interrupted or ambiguous sends become `needs_review`; they are not automatically sent again. Use “Check email status” first. An operator can retry a failed/unknown job only after explicitly confirming in Brevo that it was not sent. Refunds stop queued sends.

Payment reconciliation runs every five minutes to recover missed webhooks and collect actual Stripe fees/refunds. Configure all three schedules from `vercel.json` when deploying the code.

## Isolation and reporting

The private `"astro-map"` schema holds sessions, orders, assets, invoices, deliveries, report jobs, audit entries, and the tracking event/delivery outbox. The December 15 cutover also moved the legacy event and cost tables into this schema; public compatibility views remain service-only. No records are inserted into main, US main, India soulmate, or US soulmate tables. The existing consolidated profit report intentionally does not include Astro Map.

The funnel has separate session and attribution cookies, browser draft keys, order prefixes, receipt cookies, storage, API routes, permissions, and invoice sequence. Site-wide marketing components do not mount on these customer routes. Astro Map owns its GA4 and Meta loaders. GA4 uses the existing US main property with `funnel=us_astro_map`, separate `astro_map` GA cookies, and item ID `astro_map_report`. Meta uses only the new Astro Map pixel configuration; there is no fallback to another funnel’s pixel.

Tracking groups this funnel’s sessions and paid orders by its own UTM source/campaign. Analytics shows unique saved sessions, step completion, leads, checkout and paid conversion. The 30-day session cookie makes repeated visits within that session a single visitor. Funnel stages use the session creation cohort; sales use payment dates. All reporting date boundaries are UTC, as labeled in the UI.

Revenue uses captured USD sales less refunds and actual USD Stripe fees. Enter this funnel’s ad spend and fulfillment cost by day. Missing costs or fees remain unknown rather than being treated as zero profit. No shared advertising-account spend is imported into this workspace. Campaign budgets/bidding and provider-side ad automation are not part of these cards.

Local and preview data is excluded from production cards and delivery. The synthetic local QA session has no paid order or queued email.

## Migration and validation

Migrations: `20261214120000_us_astro_map.sql` and `20261214153000_us_astro_map_automation.sql`. Applied and recorded in the linked database on December 14, 2026. The migration adds only Astro Map objects and extends the existing workspace allowlist while preserving access semantics.

Automated verification:

```sh
node --test scripts/test-us-astro-map.cjs scripts/test-us-soulmate.cjs scripts/test-us-soulmate-inline.cjs scripts/test-admin-workspaces.cjs scripts/test-admin-dashboard-layout.cjs scripts/test-admin-dashboard-layout-api.cjs
npx tsc --noEmit
npm run build
```

The tests execute the real migration in PGlite and cover isolation, permissions, immutable orders/invoices, paid-only report approval, duplicate callbacks, delivery leases, uncertain send recovery, preview exclusion, fees/refunds/costs, server-owned checkout totals, idempotency, and shared-webhook routing. Browser QA covers every quiz step, refresh persistence, unknown birth time, email submission, desktop/mobile layout, Stripe field rendering, and disabled preview payment. No real charge or customer email is generated by these tests.

Provider references: [Stripe fulfillment](https://docs.stripe.com/checkout/fulfillment), [Brevo transactional event lookup](https://sendinblue.readme.io/reference/getemaileventreport-1).


## Attribution and conversion delivery

Configuration:

- `NEXT_PUBLIC_US_MAIN_GA_ID` and `US_MAIN_GA4_API_SECRET`: existing GA4 destination.
- Astro Map's dedicated Meta pixel is `3057696694605958`, configured as the default in `tracking-config.ts`. `NEXT_PUBLIC_ASTRO_MAP_META_PIXEL_ID` can override it. On December 15, the owner confirmed saving `ASTRO_MAP_META_CAPI_ACCESS_TOKEN` as a Production secret in Vercel. Its value and live provider acceptance have not been independently verified. Never expose the CAPI token in client configuration. Both the pixel code and saved server secret require a new application deployment to become live.
- Production-only delivery: the actual `astrorekha.com` host for browser tags, and production sessions plus `VERCEL_ENV=production` for server events. Local/preview rows are never sent to advertising providers.

First/last campaign touch is captured under `ar_us_astro_map_utm_*`, including UTMs, campaign/ad set/ad IDs, fbclid, gclid, gbraid and wbraid. First touch is retained; last touch changes on a new campaign arrival. Order attribution is frozen at checkout. GA identities use only this funnel’s prefixed cookies; Meta click identity comes only from this funnel’s captured fbclid. Birth details, quiz responses and raw email never enter GA/Meta event parameters. Meta lead/purchase matching uses SHA-256 email.

| Milestone | GA4 | Meta |
| --- | --- | --- |
| Page/quiz screen | astro_map_page_view | PageView |
| Landing | view_item | ViewContent |
| Quiz start / step / completion | astro_map_quiz_start / astro_map_quiz_step / astro_map_quiz_complete | AstroMapQuizStart / AstroMapQuizStep / AstroMapQuizComplete |
| Saved email and terms | generate_lead | Lead |
| Promo / offer | view_promotion / astro_map_offer_view | AstroMapPromoView / AstroMapOfferView |
| Open card checkout | begin_checkout | InitiateCheckout |
| Validated payment method | add_payment_info | AddPaymentInfo |
| Created Stripe checkout / checkout error | astro_map_checkout_created / astro_map_checkout_error | AstroMapCheckoutCreated / AstroMapCheckoutError |
| Verified captured payment | purchase | Purchase |

GA's existing stream has Enhanced Measurement history tracking enabled (verified December 15, 2026). It owns standard `page_view`; the separate `astro_map_page_view` event records explicit funnel screens, so the app does not manually duplicate standard pageviews. The config sets `funnel=us_astro_map` on automatic events too. The shared property's **Funnel** event-scoped custom dimension was created and verified on December 15. Filter **Funnel exactly matches us_astro_map** (and item ID for product reports) for Astro Map reporting. Property-wide totals naturally include every funnel; existing saved reports and Google Ads imports are not silently rewritten. Dimension population depends on subsequent traffic and GA processing.

Non-purchase GA events are browser-owned. Purchase is server-only, after Stripe verification, using the stable order ID as `transaction_id`. Meta browser and server events share an event ID for deduplication. A database trigger atomically creates exactly one purchase event and provider delivery jobs on the first production/live paid transition. No Purchase fires from clicking Pay, opening the return URL, or a browser-provided success flag.

The durable outbox uses leased claims, bounded retry backoff, and conditional lease acknowledgements. The existing payment reconciliation cron also flushes deliveries. Missing Meta configuration leaves events pending, never reroutes them. Missing matching identities are blocked; events outside provider acceptance windows expire rather than being timestamped as new. Provider acceptance is recorded separately from report attribution: GA's HTTP acceptance does not guarantee inclusion in reports. Browser blocking/consent restrictions and provider attribution rules can cause differences from first-party totals.

## Database release sequence

`20261215180000_astro_map_tracking.sql` creates the private schema/outbox, migrates seven core tables, and keeps public service-only compatibility views for the deployed app. It accepts $27 new orders and preserves $37 historical order snapshots. It creates stable RPCs for legacy stage/cost upserts. Existing permissions and RLS remain service-only; the private schema is not exposed through PostgREST.

After the updated application is deployed, run `supabase/release/astro-map-schema-cutover.sql` to move the final legacy event/cost tables into the schema. **Do not run this cutover before deployment**: old code still uses PostgREST upserts, which cannot target compatibility views. The cutover is intentionally outside automatic migrations.

No live test payments, marketing conversions, report emails, or application deployment are part of local verification. The successful-payment page now includes the birth confirmation and receipt flow described below.

December 15 verification: the schema migration was applied and recorded in the linked Astro Rekha project; all six pre-existing sessions were preserved, with no orders present. New tables have RLS enabled and deny anon access, and public compatibility reads succeed. Local-only API smoke checks verified answer writes and stable IDs on event replay; those QA records have no provider delivery jobs. Stripe read-only inspection confirmed charges enabled and all four required live webhook event subscriptions. GA4 debug Measurement Protocol validation returned zero errors without collecting a conversion. The 84 automated checks, TypeScript, targeted ESLint and production build passed. The build used a temporary disabled webpack cache because the host disk was full; the configuration was restored. The earlier funnel release and final event/cost cutover subsequently completed; all 11 Astro Map tables are now in the private schema.


## Post-payment birth confirmation

New checkout orders set `birth_details_required=true`. The payment return page verifies Stripe payment before opening a focused dialog with the purchased birth date/place prefilled. Customers enter their full name for numerology and type a local birth time (12-hour AM/PM or 24-hour notation), or explicitly select the unknown-time option (12:30 AM, enabled initially when no birth time was supplied). Birth date and birthplace stay prefilled and editable, with city suggestions. Full name is saved in the confirmed report-input snapshot and mapped to the report answer `name`; the purchased billing identity stays unchanged. They can finish later using the secure link in their payment receipt email. Local drafts survive refresh in the same tab; the database remains authoritative.

`confirm_us_astro_map_birth_details` locks the paid, nonrefunded order and commits validated details, a confirmation timestamp, an audit entry, and the report job in one transaction. Identical retries return the original result; conflicting later edits are rejected. Purchased answers, attribution, prices, and payment snapshots remain unchanged. Report generation reads the confirmed details over the quiz answers. Every generation, approval, and delivery path requires confirmation for new orders, including stale jobs and manual admin tools.

Only a committed save displays the thank-you page, order ID, paid amount, delivery email, saved details, and the expected delivery time (24 hours after confirmation, displayed in America/New_York with EST/EDT). Failed requests retain entered values and expose retry. Admin displays paid orders awaiting details separately and shows the confirmed report inputs.

Recovery links are signed, order-bound, valid for 30 days, and passed in a URL fragment. The page removes the fragment and exchanges it for an HttpOnly order receipt cookie. Birth details and recovery links are excluded from Astro Map marketing tracking. The shared `US_SOULMATE_RECEIPT_SECRET` signs them with a separate Astro Map domain.

Release migration: `20261215190000_astro_map_birth_confirmation.sql`. Apply before the new app version. Its default-false flag preserves compatibility with the preceding checkout version and existing orders; only the new checkout opts orders into confirmation. Never roll the application back to a version that omits these fulfillment gates while new confirmed-details orders are outstanding.

Verification includes real PostgreSQL-compatible migration/permission/transaction tests, concurrent and interrupted save retries, immutable confirmed inputs, unpaid/refunded rejection, gated stale jobs, secure email recovery, and desktop/mobile browser checks. Tests use fixtures and do not charge cards, send customer emails, or emit production advertising conversions.

December 15 birth-confirmation release verification: migration `20261215190000` applied to the linked Astro Rekha database before deploying the application. Live read-only checks confirmed the new compatibility columns, report/worker/delivery gates, and service-only RPC access; the existing zero-order baseline was preserved. All 87 automated checks, targeted ESLint, TypeScript/build validation, and desktop/mobile interrupted-save checks passed. The local server was restarted on port 3018 after the build. Real payment/provider delivery remains an operational end-to-end check; no live purchase or customer email was generated during verification.

The follow-up migration `20261215200000_astro_map_confirmed_full_name.sql` requires a valid full name for new confirmations. Already-confirmed records remain readable for fulfillment without inventing a name.

The `20261215210000` migration allows 00:30 for new unknown-time confirmations while preserving historical noon records. The worker uses the saved time and keeps the unknown-time flag; the PDF labels the actual default used.
