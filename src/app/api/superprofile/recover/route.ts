import { after, NextRequest, NextResponse } from "next/server";
import { sendEmail } from "@/lib/brevo";
import { superProfileOwnerResponse } from "@/lib/superprofile-customer";
import { reportSessionUser } from "@/lib/report-session";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { rateLimit } from "@/lib/support/auth";
import { SupportError } from "@/lib/support/policy";
import { createRecoveryCode, findSuperProfileRecovery, recoveryEmail, RECOVERY_COOKIE, RECOVERY_SECONDS, verifyRecoveryCode } from "@/lib/superprofile-recovery";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const cookie = { httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production",
  path: "/api/superprofile/recover", maxAge: RECOVERY_SECONDS };

function reply(value: object, status = 200) {
  return NextResponse.json(value, { status, headers });
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin || !request.headers.get("content-type")?.startsWith("application/json")) {
      return reply({ error: "Open AstroRekha to continue." }, 403);
    }
    const body = await request.json().catch(() => null);
    const email = recoveryEmail(body?.email);
    if (!email || !["send", "verify"].includes(body?.action)) {
      return reply({ error: "Enter the email you used at checkout." }, 400);
    }
    const ip = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
      || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const scope = "superprofile-recovery";
    if (body.action === "send") {
      await rateLimit(`${scope}:ip-send:${ip}`, 12, 900);
      await rateLimit(`${scope}:email-send:${email}`, 3, 900);
      const { code, challenge } = createRecoveryCode(email);
      // Keep the public response the same whether or not the email has an order.
      after(async () => {
        try {
          if (!await findSuperProfileRecovery(getSupabaseAdmin({ fresh: true }), email)) return;
          await sendEmail({ email }, "Your AstroRekha purchase verification code",
            `<p>Enter <strong>${code}</strong> on AstroRekha to continue your purchase on this device.</p><p>This code expires in 10 minutes.</p>`);
        } catch {
          console.warn("[superprofile-recovery] Unable to send checkout code");
        }
      });
      const response = reply({ ok: true });
      response.cookies.set(RECOVERY_COOKIE, challenge, cookie);
      return response;
    }

    await rateLimit(`${scope}:ip-verify:${ip}`, 35, 900);
    await rateLimit(`${scope}:email-verify:${email}`, 10, 900);
    const invalid = () => reply({ error: "This code is invalid or expired. Try again or request a new code." }, 400);
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const nonce = verifyRecoveryCode(request.cookies.get(RECOVERY_COOKIE)?.value || "", email, code);
    if (!nonce) return invalid();
    const recovery = await findSuperProfileRecovery(getSupabaseAdmin({ fresh: true }), email);
    if (!recovery) return invalid();
    // The existing atomic rate-limit RPC also claims this challenge exactly once.
    await rateLimit(`${scope}:used:${nonce}`, 1, RECOVERY_SECONDS);
    const response = superProfileOwnerResponse(reply({ ok: true, orders: recovery.orders, hasPassword: recovery.hasPassword }), recovery.userId);
    response.cookies.set(RECOVERY_COOKIE, "", { ...cookie, maxAge: 0 });
    // This challenge restores checkout ownership only. Existing accounts
    // must still sign in normally to view their reports.
    const previousUser = reportSessionUser(request);
    if (previousUser && previousUser !== recovery.userId) return invalid();
    return response;
  } catch (error) {
    if (error instanceof SupportError && error.status === 429) return reply({ error: "Too many attempts. Try again in a few minutes." }, 429);
    return reply({ error: "We couldn’t check your purchase. Please try again." }, 503);
  }
}
