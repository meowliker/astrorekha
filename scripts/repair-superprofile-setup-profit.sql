-- Reporting-cache repair only. Run after deploying the matching reporting
-- exclusion. Does not update payments, grants, invoices, fees or ad spend.
BEGIN;
DO $$
DECLARE
  report_table text;
  unrepaired boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.payments
    WHERE id = 'ARSPcced9187dccd58f6f5b7783baa302ae8'
      AND gateway = 'superprofile' AND app_id = 'astrorekha'
      AND funnel_id = 'main' AND payment_mode = 'live'
      AND payment_status = 'paid' AND currency = 'INR' AND amount = 65962
      AND payment_verified_at = '2026-12-09T11:42:18.826552Z'
  ) THEN RAISE EXCEPTION 'Setup payment evidence changed; review before repair'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE gateway = 'superprofile' AND payment_status = 'paid'
      AND id <> 'ARSPcced9187dccd58f6f5b7783baa302ae8'
      AND payment_verified_at < '2026-12-10T06:00:00Z'
      AND is_internal_order = false AND is_test = false
  ) THEN RAISE EXCEPTION 'Other Cosmofeed sales exist; rebuild snapshots instead'; END IF;

  FOREACH report_table IN ARRAY ARRAY['profit_sheet_calendar','profit_sheet'] LOOP
    -- The old source marker is replaced atomically. Re-running this repair or
    -- refreshing with the corrected reader cannot subtract the test twice.
    EXECUTE format($sql$
      WITH old AS MATERIALIZED (
        SELECT * FROM public.%I
        WHERE date = '2026-12-09'
          AND source = 'payu_live_and_verified_backups_superprofile_observed'
          AND synced_at >= '2026-12-09T11:42:18.826552Z'
          AND gross_revenue >= 659.62 AND bundle_revenue >= 659.62
          AND sales_count >= 1 AND bundle_purchases >= 1
        FOR UPDATE
      ), amounts AS (
        SELECT *, round((revenue - 659.62)::numeric, 2) AS corrected_revenue,
          round((revenue - 659.62)::numeric * 0.18, 2)
            - round(indian_ad_spend_inr::numeric * 0.18, 2) AS corrected_gst
        FROM old WHERE indian_ad_spend_inr IS NOT NULL
      )
      UPDATE public.%I p SET
        revenue = a.corrected_revenue,
        gross_revenue = round((a.gross_revenue - 659.62)::numeric, 2),
        bundle_revenue = round((a.bundle_revenue - 659.62)::numeric, 2),
        gst = a.corrected_gst,
        net_revenue = a.corrected_revenue - a.corrected_gst - a.ads_cost_inr,
        profit_percent = CASE WHEN a.corrected_revenue > 0
          THEN (a.corrected_revenue - a.corrected_gst - a.ads_cost_inr) / a.corrected_revenue * 100 ELSE 0 END,
        roas = CASE WHEN a.ads_cost_inr > 0 THEN (a.bundle_revenue - 659.62) / a.ads_cost_inr ELSE 0 END,
        transaction_count = a.transaction_count - 1,
        sales_count = a.sales_count - 1,
        bundle_purchases = a.bundle_purchases - 1,
        source = 'payu_live_and_verified_backups', updated_at = now()
      FROM amounts a WHERE p.date = a.date
    $sql$, report_table, report_table);

    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE date = ''2026-12-09'' AND source = ''payu_live_and_verified_backups_superprofile_observed'')', report_table) INTO unrepaired;
    IF unrepaired THEN RAISE EXCEPTION 'Snapshot cannot be safely repaired: %', report_table; END IF;

    -- The old sync labelled every day in its requested range with the notice.
    EXECUTE format($sql$
      UPDATE public.%I SET source = 'payu_live_and_verified_backups'
      WHERE date < '2026-12-09'
        AND source = 'payu_live_and_verified_backups_superprofile_observed'
    $sql$, report_table);
  END LOOP;
END $$;
COMMIT;
