import { allowEmailAuthAttempt, consumeEmailChallenge, normalizedCustomerEmail, privateCustomerHeaders } from "@/lib/customer-email-auth";

import { getErrorMessage } from "@/lib/error-message";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import bcrypt from "bcryptjs";

export async function POST(request: NextRequest) {
  try {
    const { email, token, newPassword } = await request.json();

    const normalizedEmail = normalizedCustomerEmail(email);

    if (!normalizedEmail || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || typeof newPassword !== "string") {
      return NextResponse.json(
        { success: false, error: "Email, token, and new password are required" },
        { status: 400 }
      );
    }

    if (newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72) {
      return NextResponse.json(
        { success: false, error: "Use at least 8 characters and no more than 72 bytes." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    if (!await allowEmailAuthAttempt(request, normalizedEmail, "verify")) {
      return NextResponse.json({ error: "Too many attempts. Please wait 15 minutes." }, { status: 429, headers: privateCustomerHeaders });
    }
    if (!await consumeEmailChallenge(normalizedEmail, "reset", token)) {
      return NextResponse.json({ success: false, error: "Invalid or expired reset link" }, { status: 400, headers: privateCustomerHeaders });
    }

    // Hash new password and update
    const passwordHash = await bcrypt.hash(newPassword, 12);

    const { error: updateError } = await supabase
      .from("users")
      .update({ password_hash: passwordHash, updated_at: new Date().toISOString() })
      .eq("email", normalizedEmail);

    if (updateError) {
      return NextResponse.json(
        { success: false, error: "Failed to update password" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error) || "Failed to reset password" },
      { status: 500 }
    );
  }
}
