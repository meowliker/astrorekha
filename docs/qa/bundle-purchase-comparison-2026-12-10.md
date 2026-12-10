# Bundle purchase comparison

Adds one three-row table after the variant metric cards, before the general comparison. Each A/B cell shows unique bundle buyers, canonical paid orders and actual captured gross INR revenue (including GST, before refunds/fees). The existing date filter and Refresh update the entire result together. Missing breakdowns/cells are unavailable; real zero rows remain zero.

The analytics RPC shares its eligible orders and canonical capture flags between existing variant totals, attribution, daily buyers and bundle rows. Capture identity is scoped to gateway and merchant, using the saved gateway/PayU/Razorpay reference, with local order ID fallback. Capture ranking happens before cohort-date filtering. A repeated capture counts once; separate genuine captures by one buyer remain separate paid orders. Per-bundle buyers can repeat across different bundles.

Explicit exclusions cover test/internal/coupon orders, add-ons, other currencies/catalogs/apps/funnels and invalid experiment/variant bindings. Legacy null app/funnel values in Astro's normal India payments remain supported. Only verified successful/refunded states with fulfillment count as gross paid captures. No checkout/fulfillment/event/email path is changed.

Validation:
- 15 focused tests passed: actual SQL migrations, all six cells, zero rows, capture duplicates across variants/cohort dates, genuine repeat orders, captured amounts independent of current prices, exclusions, private RPC access, unchanged business rows, UI placement/alignment/unavailable values, date Apply/Refresh, and existing assignment/checkout/GA4/Meta checks.
- TypeScript and focused ESLint passed.
- Production build passed with non-production build placeholders. Disk caching was temporarily disabled locally after an ENOSPC cache failure; original build configuration was restored unchanged.
- Production-schema dry-run in a repeatable-read transaction passed and rolled back. Existing variants, attribution and daily values matched before/after for all-time and each IST date Dec 9–11. Bundle order/revenue sums matched every variant. Payment, assignment and config snapshots were unchanged.
- The migration updates only the analytics function and its existing grants. Release application repeats those guards and records its migration version; it does not update payment, assignment or config tables.

At the verification snapshot, A: 6 paid orders / ₹9,196.92 (Palm ₹659.62; Palm + Birth ₹990.02; highest tier ₹7,547.28). B: 1 paid order / ₹2,087.42 (highest tier only). Live counts may grow naturally. The experiment remains active at 70% A / 30% B. The separate local soulmate preview is excluded from this checkout/release.
