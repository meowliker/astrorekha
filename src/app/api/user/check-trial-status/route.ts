import { reportSessionUser } from "@/lib/report-session";

import { getErrorMessage } from "@/lib/error-message";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const userId = reportSessionUser(request);
    if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    const { data: userData, error } = await getSupabaseAdmin().from("users")
      .select("trial_completed, trial_ended_at, subscription_plan, subscription_status, subscription_cancelled, payment_status")
      .eq("id", userId).maybeSingle();
    if (error) throw error;

    if (!userData) {
      return NextResponse.json({
        trialCompleted: false,
        hasSubscription: false,
        subscriptionStatus: null,
      });
    }

    return NextResponse.json({
      trialCompleted: userData.trial_completed || false,
      trialEndedAt: userData.trial_ended_at || null,
      hasSubscription: !!userData.subscription_plan,
      subscriptionStatus: userData.subscription_status || null,
      subscriptionCancelled: userData.subscription_cancelled || false,
      paymentStatus: userData.payment_status || null,
    });
  } catch (error) {
    console.error("Check trial status error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error) || "Failed to check trial status" },
      { status: 500 }
    );
  }
}
