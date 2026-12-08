import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "./supabase-admin";
import { sendGa4Purchase } from "./ga4-purchase";
import { superProfileGa4Time } from "./superprofile-tracking";
import { ReportInputRequired, runSuperProfileReport } from "./superprofile-report-jobs";
/** Receipt emails use AstroRekha's existing combined purchase-access ledger exclusively. */
export async function runSuperProfileOutbox(lane:"commerce"|"reports",limit=4){
  if(process.env.SUPERPROFILE_FULFILLMENT_ENABLED!=="true")return {skipped:true};
  const db=getSupabaseAdmin({fresh:true});let completed=0,deferred=0;
  const deadline=Date.now()+(lane==="reports"?240000:45000);
  for(let i=0;i<limit&&Date.now()<deadline;i++){
    const owner=randomUUID(),claim=await db.rpc("claim_superprofile_lane_job",{p_owner:owner,p_lane:lane});
    if(claim.error)throw new Error("Follow-up queue unavailable");const job=claim.data?.[0];if(!job)break;
    let state="done",error:string|null=null;
    try{
      const found=await db.from("payments").select("*").eq("id",job.order_id).eq("gateway","superprofile").eq("app_id","astrorekha").eq("funnel_id","main").single();
      const order=found.data;
      const grant=await db.from("superprofile_grants").select("creator_id,provider_order_id").eq("order_id",job.order_id).single();
      if(found.error||grant.error||!order||order.payment_status!=="paid"||!order.fulfilled_at||order.payment_mode!=="live"
        ||order.gateway_merchant_id!==process.env.SUPERPROFILE_ACCOUNT_ID||grant.data?.creator_id!==process.env.SUPERPROFILE_CREATOR_ID||grant.data?.provider_order_id!==order.gateway_transaction_id)throw new Error("Unverified follow-up");
      if(job.kind.startsWith("report:")){
        const feature=job.kind.slice(7);if(!order.fulfillment_features?.includes(feature))throw new Error("Unpurchased report");
        const lock=await db.rpc("claim_superprofile_report",{p_user:order.user_id,p_feature:feature,p_owner:owner});
        if(lock.error||!lock.data)throw new Error("Report already generating");
        try{await runSuperProfileReport(order,feature);}finally{await db.from("superprofile_report_locks").delete().eq("user_id",order.user_id).eq("feature",feature).eq("owner",owner);}
      }else if(job.kind==="meta"){
        state="held";error="Provider owns native Meta Purchase; app sender suppressed";
      }else if(job.kind==="ga4"){
        if(process.env.SUPERPROFILE_GA4_ENABLED!=="true"||order.is_internal_order||order.is_test||order.consent_snapshot?.analytics!==true||!order.ga_client_id||superProfileGa4Time(order)===null){state="held";error="GA4 awaits configuration, consent or recent verification evidence";}
        else{await sendGa4Purchase(order,order.product_name);const stamp=await db.from("payments").select("ga_purchase_sent_at").eq("id",order.id).single();if(stamp.error||!stamp.data?.ga_purchase_sent_at)throw new Error("GA4 not acknowledged");}
      }else throw new Error("Unknown follow-up");
    }catch(e){state=e instanceof ReportInputRequired?"waiting_input":"pending";error=e instanceof ReportInputRequired?e.message:"Follow-up failed; retry retained";}
    const saved=await db.from("superprofile_outbox").update({state,last_error:error,lease_owner:null,lease_until:null,completed_at:state==="done"?new Date().toISOString():null,
      available_at:new Date(Date.now()+(state==="waiting_input"||state==="held"?3600000:Math.min(3600000,30000*2**Math.min(job.attempts,7)))).toISOString()}).eq("id",job.id).eq("lease_owner",owner).select("id").maybeSingle();
    if(saved.error||!saved.data)throw new Error("Follow-up lease will expire; result not persisted");
    if(state==="done")completed++;else deferred++;
  }
  return {completed,deferred};
}
