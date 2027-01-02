import { setMainCheckoutOrder } from "./main-checkout-owner";
import { createHmac } from "node:crypto";
import { verifyCheckoutSession } from "./checkout-session";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabase-admin";
import { superProfileCustomer, superProfileOwnerResponse } from "./superprofile-customer";
import { receiptConfig, ReceiptError } from "./superprofile-receipts";
import { createSuperProfileOrderId, selectSuperProfileOffer } from "./superprofile-checkout";
import { superProfileProvider } from "./payments/providers/superprofile";
import { quotePaymentOrder } from "./payment-quote";
import { checkoutUsesRekha } from "./advisor-account";
import { orderProductDisplayName, REKHA_CHAT_PASS_NAME } from "./chat-unlimited-pass";
import { normalizePricing, type PricingConfig } from "./pricing";
import { normalizeBirthDetailsSnapshot } from "./birth-details";
import { validCheckoutPalm } from "./report-input-snapshot";
import { saveCheckoutReportInputs } from "./checkout-report-inputs";
import { withCheckoutAttribution } from "./checkout-attribution";
import type { PaymentAttributionPayload } from "./attribution";

type Input = {hostedContact?:boolean;whatsappInvoiceConsent?:boolean;type?:string;bundleId?:string;packageId?:string;email?:string;firstName?:string;receiptParentOrderId?:string;palmImage?:string;birthDetails?:unknown;checkoutPreferences?:{analytics?:boolean;whatsapp?:boolean}};
export async function initiateSuperProfile(request:NextRequest, body:Input, pricing:PricingConfig, tracking: {
  attribution:PaymentAttributionPayload;firstTouch:unknown;lastTouch:unknown;gaClientId?:string|null;gaSessionId?:string|null;
}) {
  try {
    const hosted = body.hostedContact === true && body.type === "bundle";
    const preferences = body.checkoutPreferences;
    const finalizeConsent = hosted;
    const email=hosted ? null : body.email?.trim().toLowerCase() || "";
    if(email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ReceiptError("A valid email is required",400);
    const attempt=request.headers.get("x-checkout-attempt") || "";
    if(!/^[a-f0-9-]{36}$/i.test(attempt))throw new ReceiptError("Reload checkout before continuing",400);
    const db=getSupabaseAdmin({fresh:true});
    const currentPricing=await db.from("settings").select("value").eq("key","pricing").maybeSingle();
    if(currentPricing.error || !currentPricing.data?.value)throw new ReceiptError("Current prices are temporarily unavailable",503);
    pricing=normalizePricing(currentPricing.data.value);
    const quote=quotePaymentOrder(pricing,{type:body.type||"",bundleId:body.bundleId,packageId:body.packageId});
    selectSuperProfileOffer(quote,null);
    if(body.palmImage!=null && !validCheckoutPalm(body.palmImage))throw new ReceiptError("Please upload your palm photo again",400);
    const config=receiptConfig();
    let user: string;
    if (email === null) {
      const guest = verifyCheckoutSession(request.cookies.get("ar_sp_guest")?.value);
      if (!guest?.startsWith("guest_")) return NextResponse.json({contactRequired:true},{status:409});
      // One anonymous owner per attempt. Never use a browser-provided user ID.
      user = "anon_sp_" + createHmac("sha256", guest).update(attempt).digest("hex").slice(0,32);
      const saved = await db.from("users").upsert({id:user,payment_status:"pending",coins:0,unlocked_features:{}},
        {onConflict:"id",ignoreDuplicates:true});
      if (saved.error) throw new ReceiptError("Unable to prepare checkout",503);
    } else user=await superProfileCustomer(request,email);
    let parent:string|null=null;
    if(body.receiptParentOrderId){
      if(quote.type!=="upsell")throw new ReceiptError("Invalid receipt group",400);
      const r=await db.from("payments").select("id,user_id,customer_email,type,payment_status,fulfilled_at").eq("id",body.receiptParentOrderId).maybeSingle();
      if(r.error||!r.data||r.data.user_id!==user||r.data.customer_email?.toLowerCase()!==email||r.data.type!=="bundle"||r.data.payment_status!=="paid"||!r.data.fulfilled_at)throw new ReceiptError("Unable to verify the bundle for these add-ons",409);
      parent=r.data.id;
    }
    const lookup=()=>db.from("payments").select("*").eq("gateway","superprofile").eq("app_id","astrorekha").eq("user_id",user).eq("payment_mode","live").eq("checkout_attempt_id",attempt).maybeSingle();
    let found=await lookup(); if(found.error)throw new ReceiptError("Unable to recover checkout",503);
    const a=tracking.attribution;
    if(!found.data){
      const id=createSuperProfileOrderId();
      const rekhaPass=quote.type==="chat_pass" && await checkoutUsesRekha(request,user);
      const order={id,user_id:user,gateway:"superprofile",app_id:"astrorekha",funnel_id:"main",payment_mode:"live",gateway_merchant_id:config.accountId,
        checkout_attempt_id:attempt,payment_status:"pending",currency:"INR",amount:quote.amount,total_amount:quote.amount,base_amount:quote.baseAmount,gst_amount:quote.gstAmount,gst_rate:quote.taxMode==="exclusive_gst"?18:null,tax_mode:quote.taxMode,
        type:quote.type,bundle_id:quote.productIds.join(","),feature:quote.features.join(","),coins:quote.coins,product_name:quote.productName,fulfillment_features:quote.features,fulfillment_coins:quote.coins,
        customer_email:email,customer_name:body.firstName||"Customer",is_test:false,is_internal_order:false,coupon_code:null,
        receipt_parent_order_id:parent,receipt_items:rekhaPass?[{name:REKHA_CHAT_PASS_NAME,amount_minor:quote.amount}]:quote.type==="upsell"?quote.productIds.map(id=>{const p=pricing.upsells.find(p=>p.id===id)!;return {name:p.name,amount_minor:Math.round(p.price*100)}}):null,
        birth_details_snapshot:normalizeBirthDetailsSnapshot(body.birthDetails as Parameters<typeof normalizeBirthDetailsSnapshot>[0],"superprofile_checkout"),report_inputs:{palmImage:body.palmImage||null},
        consent_snapshot:{
          analytics:finalizeConsent && preferences?.analytics === true,
          marketing:false,
          ...(hosted ? { hostedContact: true, whatsappInvoice: body.whatsappInvoiceConsent === true } : {}),
          ...(finalizeConsent ? {whatsapp:preferences?.whatsapp === true} : {}),
        },
        superprofile_consent_finalized:finalizeConsent,
        utm_source:a.utm_source||null,utm_medium:a.utm_medium||null,utm_campaign:a.utm_campaign||null,utm_term:a.utm_term||null,utm_content:a.utm_content||null,utm_id:a.utm_id||null,
        click_id:a.click_id||null,fbclid:a.fbclid||null,fbc:a.fbc||null,fbp:a.fbp||null,meta_campaign_id:a.meta_campaign_id||null,meta_adset_id:a.meta_adset_id||null,meta_ad_id:a.meta_ad_id||null,
        fb_campaign_id:a.meta_campaign_id||null,fb_adset_id:a.meta_adset_id||null,fb_ad_id:a.meta_ad_id||null,landing_path:a.landing_path||null,landing_url:a.landing_url||null,
        first_touch:tracking.firstTouch,last_touch:tracking.lastTouch,ga_client_id:tracking.gaClientId||null,ga_session_id:tracking.gaSessionId||null};
      const saved=await db.from("payments").insert(order);if(saved.error&&saved.error.code!=="23505")throw new ReceiptError("Unable to save checkout",503);
      found=await lookup();if(found.error||!found.data)throw new ReceiptError("Unable to recover checkout",503);
    }
    const order=found.data;
    if(order.amount!==quote.amount||order.type!==quote.type||order.bundle_id!==quote.productIds.join(",")||(hosted ? !order.consent_snapshot?.hostedContact : order.customer_email!==email)||(order.receipt_parent_order_id||null)!==parent)throw new ReceiptError("Checkout selection changed. Start a new checkout",409);
    const checkPaymentStatus = !!order.fulfilled_at || order.payment_status !== "pending";
    let action = `/payment/superprofile?txnid=${order.id}`;
    let pending = false;
    if (!checkPaymentStatus) {
      await saveCheckoutReportInputs("IN", order.id, body.palmImage);
      try {
        const checkout = await superProfileProvider.createCheckout({kind:"reports",order});
        if (hosted && order.superprofile_consent_finalized === true && checkout.action) action = checkout.action;
      } catch {
        pending = true;
      }
    }
    const response = superProfileOwnerResponse(withCheckoutAttribution(NextResponse.json({
      gateway:"superprofile", txnId:order.id, action, pending, checkPaymentStatus,
      ...(hosted ? {taboolaCheckout:true} : {}),
      amount:(order.amount/100).toFixed(2), productInfo:orderProductDisplayName(order),
    }),order.id),user);
    return quote.type === "bundle" ? setMainCheckoutOrder(response, order.id) : response;
  }catch(e){return NextResponse.json({error:e instanceof ReceiptError?e.message:"Checkout is temporarily unavailable"},{status:e instanceof ReceiptError?e.status:503,headers:{"Cache-Control":"private, no-store"}});}
}
