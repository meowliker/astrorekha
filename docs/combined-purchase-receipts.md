# Combined onboarding purchase receipts

Initial normal-funnel bundles and explicitly linked onboarding add-ons share one email ledger row and one attached PDF. India and US use separate source keys. The email/PDF order is bundle base price, recorded bundle GST (India only), purchased add-ons, total captured. Add-on item prices are saved from the server catalogue at checkout; later price edits cannot change them. Individual reports, question/coin packs and chat passes remain separate invoice-only purchases.

## Delivery boundary

- India: the existing `/api/invoice/send` call on registration step 19 completes the bundle receipt after add-ons are purchased or skipped.
- US: step 19 calls `/api/us/main/receipt`, which validates the existing checkout owner cookie before completing the receipt.
- The background job waits 30 minutes after the last included payment if checkout is abandoned. Recent pending linked add-ons delay sending, up to 24 hours, to avoid omitting an in-progress payment. Once no payment is pending, explicit completion releases the receipt on the next email-worker run.
- Only verified paid and fulfilled payments enter the receipt. No grouping by email or time proximity: add-ons must name their bundle parent and match user, email, currency and source.
- Receipt creation and sender claims share a transaction advisory lock. Once claimed, membership, total, invoice snapshot and the prepared code decision are frozen for retry. Each underlying order is present in only one ledger row.
- An add-on paid after the original receipt was already prepared/sent gets a separate invoice-only receipt. An already issued invoice is never rewritten and the original bundle is never resent.
- Already issued receipts are preserved; this change does not resend or rewrite historical emails.

## Release order (not applied yet)

1. Apply `20261202170000_combined_purchase_receipts.sql`. Grouping defaults OFF so old deployed workers remain compatible during rollout.
2. Deploy and verify the application version containing these changes. The migration must precede code because checkout saves the two new receipt metadata columns.
3. Enable grouping for new checkouts only:

```sql
update public.purchase_access_config
set combined_receipts_enabled = true,
    combined_receipts_starts_at = now()
where id = true;
```

4. Verify one new bundle + add-on flow reaches one ledger row with both order IDs, total captured, and one provider message / attachment. Do not resend historical messages or run a live payment without the user's authorization.

Rollback: disable grouping for new checkouts without deleting existing ledger rows. Drain prepared grouped rows with this compatible worker; an older worker cannot read grouped amounts.

## Local validation

`NODE_PATH=/tmp/astro-receipts-test-deps/node_modules node --test scripts/test-combined-receipts.cjs scripts/test-purchase-receipts.cjs scripts/test-purchase-access.cjs scripts/test-gateway-purchase-emails.cjs scripts/test-admin-invoice-fast.cjs scripts/test-admin-invoice-client.cjs scripts/test-paid-report-access.cjs scripts/test-report-birth-date-and-sketch.cjs`

46 tests pass, including real PostgreSQL-compatible migration execution, grouping/reload/retry deduplication, pending/late/abandoned payments, source ownership, captured USD discounts, saved unequal add-on prices, GST rendering, code policy, report access, and rollout gating. TypeScript and production build pass. Targeted ESLint has no errors and one existing hook warning in the add-on page. No live payments, provider requests, emails, tracking events, migration or deployment were performed.
