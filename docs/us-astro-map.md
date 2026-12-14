# US Astro Map

Customer entry: `/us/astro-map`. Price: **$37 USD total, one-time**. The report is an automatically generated PDF delivered by email within 24 hours. There is no subscription, trial, tax add-on, or paid upsell.

## Customer flow and reference

The implementation follows the Hint Astro Map funnel inspected in Chrome: globe landing, planetary introduction, preference questions and agreement scales, conditional insights, birth details, progress/reflection screens, email gate, planetary offer cards, inline card checkout, FAQ, and payment receipt.

Visual thesis: the main app’s near-black surfaces, white typography, crimson actions, gold branding and purple accents carry the journey. The globe spins anticlockwise on a tilted axis; animated geographic lines and city labels share that transform and disappear behind the Earth. Content proceeds from the globe promise to questions, individual planetary insights, and the report offer. Motion is limited to the globe, question entrances, and action feedback, with reduced-motion support.

Branding, legal links, support contact, offer, and delivery promises belong to AstroRekha. Hint’s subscription terms, countdown, discount, press logos, and customer testimonials are not reused. Name and optional exact birth time are collected for report preparation. Unknown birth time is supported with explicit limitations. The progress screen organizes preferences; it does not claim to have calculated a finished map before payment.

Globe reference assets captured from the inspected page:

- `public/astro-map/globe.webp`: https://hint.app/_next/static/media/globe-poster-420.9a4c201d.webp
- `public/astro-map/earth.webp`: https://hint.app/_next/static/media/earth_real_2k.b60571c2.webp

The globe is an illustration, not the buyer’s computed map. Planet graphics and avatars are implemented locally.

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

Open a paid order to inspect its immutable customer/quiz snapshot, payment receipt, report and email status. Payment automatically creates a job in `us_astro_map_report_jobs`. The minute generation worker resolves the birthplace and historical local timezone through `ASTRO_ENGINE_URL`, calls the existing `ASTROLOGY_API` astrocartography service, and checkpoints the resulting 40 planetary/angle lines. A branded PDF includes the calculated map, preference-specific priorities, city distances to line segments, all ten planetary guides, and a practical exploration plan. No LLM, image-generation credential, manual upload or manual approval is required.

Unknown birth time uses a clearly labeled illustrative noon chart, repeats that limitation on every page, and omits city rankings. Failed calculations retry with bounded backoff (four attempts); admin shows stage/error and offers retry from saved progress. A six-minute lease and atomic finish RPC prevent stale workers or refunded orders from releasing a report. The renderer checks required lines, page count and PDF size, then verifies the private stored file by SHA-256. Successful finalization approves the generated artifact and immediately queues its existing email delivery job. Manual recovery tools remain optional and collapsed.

Approved PDFs cannot be replaced. Files live in the private `us-astro-map-reports-private` bucket; previews expire after five minutes. Email attachments are checksum-verified. Invoice snapshots and numbers are immutable.

The minute delivery worker sends confirmations with payment receipts and approved reports. It records provider acceptance separately from delivery. Interrupted or ambiguous sends become `needs_review`; they are not automatically sent again. Use “Check email status” first. An operator can retry a failed/unknown job only after explicitly confirming in Brevo that it was not sent. Refunds stop queued sends.

Payment reconciliation runs every five minutes to recover missed webhooks and collect actual Stripe fees/refunds. Configure all three schedules from `vercel.json` when deploying the code.

## Isolation and reporting

Nine `us_astro_map_*` tables contain sessions, events, orders, assets, invoices, deliveries, costs, report generation jobs, and audit entries. No records are inserted into main, US main, India soulmate, or US soulmate tables. The existing consolidated profit report intentionally does not include Astro Map.

The funnel has separate session and attribution cookies, browser draft keys, order prefixes, receipt cookies, storage, API routes, permissions, and invoice sequence. Site-wide GA, Meta, GTM, Clarity, Vercel analytics and speed insights do not mount on these customer routes; it records its own first-party events. There is no reuse of another funnel’s advertising pixel or conversion destination.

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
