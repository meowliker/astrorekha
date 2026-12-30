import { after, NextRequest, NextResponse } from "next/server";
import { sendEmail } from "@/lib/brevo";
import { normalizeIndianWhatsappNumber } from "@/lib/whatsapp";
import { isSuperProfileOrderId } from "@/lib/superprofile-return";
import { isCustomerAccessRevoked } from "@/lib/customer-access-revocation";
import { canReadSuperProfileOrder, superProfileOwnerResponse } from "@/lib/superprofile-customer";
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
    const contactOrder = typeof body.contactOrder === "string" ? body.contactOrder : "";
    const phone = normalizeIndianWhatsappNumber(body.phone);
    if (contactOrder) {
      if (!isSuperProfileOrderId(contactOrder)) return reply({error:"Invalid checkout."},400);
      const db=getSupabaseAdmin({fresh:true});
      const order=await db.from("payments").select("user_id").eq("id",contactOrder)
        .eq("gateway","superprofile").eq("payment_status","pending").maybeSingle();
      if (!order.data || !canReadSuperProfileOrder(request,order.data)) return reply({error:"Open your original checkout."},403);
      const held=await db.from("superprofile_contacts").select("email,verified_at")
        .eq("order_id",contactOrder).not("verified_at","is",null).maybeSingle();
      if (!held.data || (held.data.email ? held.data.email!==email :
        Date.now()-Date.parse(held.data.verified_at)<30000 || !/^\+91[6-9]\d{9}$/.test(phone)))
        return reply({error:"Check your checkout details and try again."},400);
      const signedIn = reportSessionUser(request);
      if (signedIn) {
        const account = await db.from("users").select("id").eq("id",signedIn).eq("email",email).maybeSingle();
        if (!account.data) return reply({error:"Sign out of the other account before linking this order."},409);
      }
      if (await isCustomerAccessRevoked(db,{email})) return reply({error:"Please contact support."},403);
    }
    const challengeTarget = contactOrder ? JSON.stringify([contactOrder,email,phone]) : email;
    if (body.action === "send") {
      await rateLimit(`${scope}:ip-send:${ip}`, 12, 900);
      await rateLimit(`${scope}:email-send:${email}`, 3, 900);
      const { code, challenge } = createRecoveryCode(challengeTarget);
      // Keep the public response the same whether or not the email has an order.
      after(async () => {
        try {
          if (!contactOrder && !await findSuperProfileRecovery(getSupabaseAdmin({ fresh: true }), email)) return;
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
    const nonce = verifyRecoveryCode(request.cookies.get(RECOVERY_COOKIE)?.value || "", challengeTarget, code);
    if (!nonce) return invalid();
    if (contactOrder) {
      await rateLimit(scope+":used:"+nonce,1,RECOVERY_SECONDS);
      const db = getSupabaseAdmin({fresh:true});
      const saved = await db.rpc("confirm_superprofile_contact",{p_order:contactOrder,p_email:email,p_phone:phone||null});
      if (saved.error || !saved.data) return reply({error:"Check your payment status again. Do not pay again."},409);
    }
    const recovery = await findSuperProfileRecovery(getSupabaseAdmin({ fresh: true }), email);
    if (!recovery) return invalid();
    // The existing atomic rate-limit RPC also claims this challenge exactly once.
    if (!contactOrder) await rateLimit(scope+":used:"+nonce, 1, RECOVERY_SECONDS);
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
