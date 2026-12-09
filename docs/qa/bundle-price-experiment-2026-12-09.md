# Release Verdict

GO WITH RISKS for the normal India bundle price experiment. New visitors receive current prices 70% / new prices 30%; assignment and price snapshots persist in a signed browser cookie and private database row. The URL remains unchanged. This report covers isolated checkout/analytics tests and browser UI checks, not a new real-money purchase.

# Blocking Issues

None found in the changed paths. Database migration is additive, seeded paused, and applied before the application release. Existing payments and pricing settings are not rewritten. Production activation is a separate config change after deployment verification.

# Flow A Results

Control prices confirmed against production settings: ₹559 / ₹839 / ₹1,599 before GST; totals ₹659.62 / ₹990.02 / ₹1,886.82. Local built browser UI showed those values on the existing paywall. Server route tests preserve original amounts when no assignment is supplied. Existing onboarding routes are unchanged. Current production code forces the existing layout; the historical skill's alternate layout experiment is not reactivated.

# Flow B Results

Treatment prices ₹729 / ₹999 / ₹1,769; GST totals ₹860.22 / ₹1,178.82 / ₹2,087.42. Verified normal and Google discover paywalls, mobile selection, reload and admin display. Exact 70/30 weighting boundaries, concurrent enrollment, assignment reuse, signed-cookie tamper rejection, pause behavior, exposure deduplication, and checkout amount validation passed. Random assignment can deviate from 70/30 in a finite sample; no cross-device identity guarantee is implied.

# Reports & Unlock Results

Tests confirm features, coins and add-on catalog remain unchanged for the same bundle. Existing saved-order fulfillment, report generation, invoices and receipt delivery are reused; no new fulfillment path was introduced. No live report generation, customer email, charge or refund was triggered for this test. SuperProfile fixed-price pages remain unchanged; experiment orders use the existing compatible gateway/fallback before creating an order. Airpay/Fastrr remains active.

# API/Console Errors

48 focused automated tests passed, including actual SQL migration/cohort aggregation, actual initiation route with isolated external dependencies, GA4 concurrent purchase claim, Meta deduplication, attribution, Shiprocket reconciliation and SuperProfile regressions. TypeScript passed. Repository lint: zero errors; 156 existing warnings. Production build passed with non-production build-only public placeholders. An initial local disk-space issue was resolved by removing this checkout's generated build cache. No console errors observed during isolated paywall checks.

GA4 event-scoped custom dimensions `experiment_id` and `experiment_variant` were created and visibly verified in AstroRekha property 524526329. Existing purchase event identity and gross paid value are preserved; no extra Purchase event is introduced. Native platform processing and actual incoming customer events cannot be proven by mocked tests. Custom report dimensions need provider processing time.

# Fix Recommendations

Use `/admin/ab-tests` → Bundle price test for the split, pause control, cohort dates, verified revenue and saved campaign/ad-set/ad breakdown. Pausing stops new enrollment; already assigned visitors retain their price. Do not judge a winner from an empty or small sample. Revenue is explicitly gross bundle receipts including GST before refunds/fees; add-ons and coupon checkout paths are excluded. Missing campaign details remain unattributed instead of being guessed. No synthetic production visitor or purchase was created for verification.
