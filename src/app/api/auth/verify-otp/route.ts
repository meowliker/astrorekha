import { allowEmailAuthAttempt, consumeEmailChallenge, normalizedCustomerEmail, privateCustomerHeaders } from "@/lib/customer-email-auth";
import { freshGrant, hashSecret, setPasswordGrant } from "@/lib/purchase-access/security";

import { getErrorMessage } from "@/lib/error-message";
import { setReportSession } from "@/lib/report-session";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: NextRequest) {
  try {
    const { email, otp } = await request.json();

    const normalizedEmail = normalizedCustomerEmail(email);
    const normalizedOtp = typeof otp === "string" ? otp.trim() : String(otp ?? "").trim();

    if (!normalizedEmail || !/^\d{6}$/.test(normalizedOtp)) {
      return NextResponse.json(
        { success: false, error: "Email and OTP are required" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    if (!await allowEmailAuthAttempt(request, normalizedEmail, "verify")) {
      return NextResponse.json({ error: "Too many attempts. Please wait 15 minutes." }, { status: 429, headers: privateCustomerHeaders });
    }
    if (!await consumeEmailChallenge(normalizedEmail, "signin", normalizedOtp)) {
      return NextResponse.json({ error: "Invalid or expired code. Request a new code if needed." }, { status: 400, headers: privateCustomerHeaders });
    }

    // OTP is valid - get user data
    const { data: userData, error: userError } = await supabase
      .from("users")
      .select("*")
      .eq("email", normalizedEmail)
      .limit(1)
      .maybeSingle();

    if (userError) return NextResponse.json({ error: "Sign-in is temporarily unavailable. Please retry." }, { status: 503 });

    if (!userData) {
      return NextResponse.json(
        { success: false, error: "User not found" },
        { status: 404 }
      );
    }

    // Update last login timestamp
    await supabase
      .from("users")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", userData.id);

    const response = setReportSession(NextResponse.json({
      requiresPasswordSetup: !userData.password_hash,
      success: true,
      message: "OTP verified successfully",
      user: {
        id: userData.id,
        email: normalizedEmail,
        name: userData.name,
        coins: userData.coins,
        onboardingFlow: userData.onboarding_flow,
        purchaseType: userData.purchase_type,
        bundlePurchased: userData.bundle_purchased,
        unlockedFeatures: userData.unlocked_features,
      },
    }, { headers: privateCustomerHeaders }), userData.id);
    if (userData.password_hash) return response;
    const grant = freshGrant();
    const result = await supabase.from("purchase_password_grants").insert({ token_hash: hashSecret(grant), user_id: userData.id });
    if (result.error) throw result.error;
    return setPasswordGrant(response, grant);
  } catch (error) {
    console.error("Verify OTP error:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error) || "Failed to verify OTP" },
      { status: 500 }
    );
  }
}
