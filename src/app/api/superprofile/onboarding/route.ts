import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readPriceAssignment } from "@/lib/bundle-price-test-server";
import { createCheckoutSession, verifyCheckoutSession } from "@/lib/checkout-session";
import { googleCheckout } from "@/lib/superprofile-scope";
import { localPaymentGateway } from "@/lib/local-payment-gateway";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  try {
    const db = getSupabaseAdmin({fresh:true});
    const setting = await db.from("settings").select("value").eq("key","payment_gateway").maybeSingle();
    if (setting.error) throw new Error();
    const selected = localPaymentGateway() || setting.data?.value?.active;
    const hosted = selected === "superprofile" && !googleCheckout(request) && !(await readPriceAssignment(request));
    const response = NextResponse.json({hosted}, {headers});
    if (hosted && !verifyCheckoutSession(request.cookies.get("ar_sp_guest")?.value)) {
      response.cookies.set("ar_sp_guest",createCheckoutSession("guest_"+randomUUID()),{
        httpOnly:true, sameSite:"lax", secure:process.env.NODE_ENV==="production", path:"/", maxAge:86400,
      });
    }
    return response;
  } catch {
    return NextResponse.json({hosted:false},{status:503,headers});
  }
}
