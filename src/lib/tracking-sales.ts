import type { SupabaseClient } from "@supabase/supabase-js";
import { isStandaloneSoulmatePayment } from "./admin-order-funnel";
import { excludedIndiaOrder, recordSuperProfileCapture, SUPERPROFILE_LINK_FIELDS, superProfileFinanceTime } from "./superprofile-finance";
import type { TrackingPayment } from "./tracking-dashboard";

export const PAYMENT_FIELDS = "id,payu_txn_id,landing_url,landing_path,last_touch,customer_email,type,bundle_id,feature,coins,amount,payment_status,created_at,fulfilled_at,utm_source,utm_medium,utm_campaign,utm_term,utm_content,meta_campaign_id,fb_campaign_id,meta_adset_id,fb_adset_id,meta_ad_id,fb_ad_id,gateway,payment_mode,is_internal_order,is_test,app_id,funnel_id,currency";

export async function paidPayments(db: SupabaseClient, start: string, end: string): Promise<TrackingPayment[]> {
  const rows = new Map<string, TrackingPayment>();
  const captures = new Map<string,string>();
  for (const time of ["fulfilled_at","created_at","payment_verified_at"] as const) {
    const observed = time === "payment_verified_at";
    const fields = PAYMENT_FIELDS + (observed
      ? ",gateway_merchant_id,payment_verified_at," + SUPERPROFILE_LINK_FIELDS : "");
    for (let offset = 0; ; offset += 500) {
      let query = db.from("payments").select(fields).in("payment_status", ["paid","success","captured"])
        .gte(time, start).lt(time, end);
      if (observed) query = query.eq("gateway","superprofile").eq("app_id","astrorekha").eq("funnel_id","main");
      else query = query.or("gateway.is.null,gateway.neq.superprofile");
      if (time === "created_at") query = query.is("fulfilled_at",null);
      const {data,error} = await query.order(time).order("id").range(offset, offset+499);
      if (error || !data) throw new Error("Unable to read verified paid orders.");
      for (const row of data as unknown as (TrackingPayment & Record<string,unknown>)[]) {
        if (row.id.startsWith("pay_refund_") || isStandaloneSoulmatePayment(row)
          || excludedIndiaOrder(row)) continue;
        if (observed) {
          const at = superProfileFinanceTime(row);
          if (!at) continue;
          recordSuperProfileCapture(captures, row);
          rows.set(row.id, {...row, occurred_at: at});
        } else if (row.gateway !== "superprofile") rows.set(row.id,row);
      }
      if (data.length < 500) break;
      if (offset >= 19500) throw new Error("Too many orders for this range. Choose fewer days.");
    }
  }
  return [...rows.values()];
}
