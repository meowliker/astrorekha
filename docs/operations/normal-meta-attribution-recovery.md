# Normal India Meta attribution recovery

A paid Meta landing followed by an Instagram `social / link_in_bio` visit previously lost its campaign in the payment's effective attribution. The original campaign remained in `first_touch`.

The normal India funnel now keeps campaign acquisition separately in `ar_utm_campaign`. A campaign-less Instagram bio visit retains the preceding normal-funnel paid Meta campaign for up to 30 days. New campaigns, Google clicks, other sources and other funnels keep their own complete touch. Actual first/latest visits remain in their original cookies; when retention is used, payment `last_touch.observed_last_touch` records the bio visit. Existing browsers can use saved first-touch evidence until the separate campaign cookie is established. A subsequent Google/other-source touch establishes that cookie too, preventing revival of an older Meta campaign.

Unresolved raw, URL-encoded and previously stripped Meta placeholders are rejected at middleware, cookie parsing and payment sanitization boundaries. Missing campaign data stays unmatched; rejecting placeholders cannot reconstruct a real campaign from an incorrectly tagged ad URL.

## One-time 27 November 2026 repair

`scripts/repair-nov27-meta-attribution.cjs` defaults to a read-only plan. `--apply` repairs only its eight explicit order IDs after checking the saved campaign against the live Meta campaign name/account and the normal-funnel account assignments. It updates attribution on existing payments and their existing internal `purchase_success` events. It does not insert payments/events, change financial or fulfillment fields, or call conversion delivery, provider writes, refunds or email.

The script writes a private local backup before mutation and verifies unchanged payment fields and one existing purchase event per repaired order. Re-running it is idempotent. JSON serialization and timestamp equivalence are respected in verification.

Applied 3 December 2026: eight orders / INR 13,706.74. The original pre-repair backup was compared against all 59 payments: only the eight attribution patches changed. Total remains INR 100,549.52, with 59 unique gateway transaction IDs; fulfillment and GA4/Meta delivery markers were unchanged. A repeat application updated zero payments.

Expected dashboard result: 55/59 matched, four unmatched (INR 4,942.26). The remaining orders lack recoverable campaign evidence, including one unresolved-placeholder order. No attribution was invented for them.

## Validation

Offline regression coverage includes whole-touch selection, Google/source/funnel isolation, legacy-cookie migration, placeholder rejection, Meta event deduplication and paid amount checks, and Fastrr callback/polling reconciliation. These tests do not send real purchases or analytics events. Production HTTP checks can verify middleware cookies without executing browser analytics JavaScript or creating a checkout.

## Capture and matching hardening (3 December 2026)

Campaign-ID aliases (`campaign_id`, `campaignid`, `utm_campaign_id`, `cid`, `meta_campaign_id`) and ad/ad-set aliases now use the same parser in middleware, checkout capture and visit reporting. Browser capture recognizes alias-only arrivals as new touches and clears stale identifiers. Invalid macro values may not suppress a valid alternate ID, and explicit arrivals remain marked even when all tag values are invalid.

Normal India acquisition can retain the latest known Meta campaign across an untagged return as well as a campaign-less Instagram bio visit, for at most 30 days. The first touch remains separate. New paid visits, click-only visits, Google routes and other sources do not inherit the old campaign. Browser fallback follows the same retention rule; expired or undated storage is ignored. Server order fallback selects one complete browser/referrer touch instead of merging campaigns.

All four Tracking routes prefer exact IDs and exact campaign names. A URL-encoded name can match only one catalog campaign; duplicate or conflicting matches stay unmatched. Google auto-tagged campaign IDs are used by Tracking, including visit matching; explicit conflicting IDs do not fall back to a campaign name. Google profit-sheet name matching uses the same exact-first fallback. These are read-only joins: they do not create payment rows or send conversions.

Read-only audit: 170 active ads across current normal-India accounts 1824756195370935 and 1123080110423751 had campaign/ad-set/ad-ID macro templates configured. No ad settings were changed. Template presence does not prove an individual click expanded its macros; genuinely missing evidence remains unmatched.

Validation: 102 offline regressions covering capture, source separation, unique campaign matching, Meta deduplication/paid amounts, Fastrr verified fulfillment and dashboard isolation. Local production HTTP checks cover aliases, direct/bio returns, new-campaign replacement, invalid macros, Google and funnel cookie scope without creating payments or executing browser analytics.
