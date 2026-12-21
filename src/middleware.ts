import { isAstroMapLegalPath } from "@/lib/astro-map/legal";
import { attributionFromQuery, hasAttributionQuery } from "@/lib/attribution";
import { isNormalMetaCampaignTouch, retainNormalCampaignTouch } from "@/lib/normal-campaign-touch";
import { customerLoginPath } from "@/lib/customer-login-path";
import { type NextRequest, NextResponse } from "next/server";

const ATTRIBUTION_COOKIE_AGE = 30 * 24 * 60 * 60;

function withAttribution(request: NextRequest, response: NextResponse): NextResponse {
  const pathname = request.nextUrl.pathname;
  if (isAstroMapLegalPath(pathname)) return response;
  const prefix = /^\/us\/astro-map(?:\/|$)/.test(pathname) ? "ar_us_astro_map_utm" : /^\/us\/soulmate(?:\/|$)/.test(pathname) ? "ar_us_soulmate_utm" : /^\/soulmate(?:\/|$)/.test(pathname) ? "ar_soulmate_utm" : /^\/us(?:\/|$)/.test(pathname) ? "ar_us_main_utm" : "ar_utm";
  const params = request.nextUrl.searchParams;
  // A touch is a tagged landing, not every later navigation without campaign parameters.
  const tagged = hasAttributionQuery(params);
  const entry = ["/us/astro-map", "/us/astro-map/welcome", "/", "/discover", "/soulmate", "/soulmate/discover", "/us", "/us/discover", "/us/soulmate", "/us/soulmate/discover"].includes(pathname.replace(/\/+$/, "") || "/");
  if (!tagged) {
    if (!entry) return response;
    // Reloading the same landing preserves its tags. A different entry starts a new touch.
    try { if (JSON.parse(request.cookies.get(`${prefix}_last`)?.value || "null")?.landing_path === pathname) return response; } catch { /* Replace malformed cookies. */ }
  }

  const touch = {
    ...Object.fromEntries(Object.entries(attributionFromQuery(params)).map(([key, value]) => [key, value ?? null])),
    landing_path: request.nextUrl.pathname.slice(0, 512),
    captured_at: new Date().toISOString(),
    tagged_arrival: tagged,
  };
  const cookieOptions = {
    path: "/",
    maxAge: ATTRIBUTION_COOKIE_AGE,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
  // Keep campaign acquisition separately from the actual latest visit. This is
  // normal India only; other funnels and Google source ownership stay separate.
  if (prefix === "ar_utm") {
    const read = (kind: string) => {
      try { return JSON.parse(request.cookies.get(`${prefix}_${kind}`)?.value || "null"); } catch { return null; }
    };
    const previous = request.cookies.has(`${prefix}_campaign`) ? read("campaign") : read("last") || read("first");
    const retained = retainNormalCampaignTouch(previous, touch);
    if (isNormalMetaCampaignTouch(retained) || request.cookies.has(`${prefix}_campaign`) ||
        request.cookies.has(`${prefix}_first`) || request.cookies.has(`${prefix}_last`)) {
      // Non-Meta arrivals replace the campaign cookie too: an old Meta touch
      // must not revive after an intervening Google/other-source visit.
      response.cookies.set(`${prefix}_campaign`, JSON.stringify(retained), cookieOptions);
    }
  }
  const value = JSON.stringify(touch);
  if (!request.cookies.has(`${prefix}_first`)) {
    response.cookies.set(`${prefix}_first`, value, cookieOptions);
  }
  response.cookies.set(`${prefix}_last`, value, cookieOptions);
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.NODE_ENV === "production" && pathname.startsWith("/page-previews")) {
    return new NextResponse("Not found", { status: 404 });
  }
  
  // Protected routes that require onboarding completion
  const protectedRoutes = [
    "/dashboard",
    "/reports",
    "/chat",
    "/palm-reading",
    "/horoscope",
    "/birth-chart",
    "/compatibility",
    "/prediction-2026",
    "/past-life",
    "/numerology",
    "/spirit-animal",
    "/witch-archetype",
    "/soulmate-sketch",
    "/future-partner",
    "/profile",
    "/settings",
  ];
  
  // Routes that cancelled users can still access (to manage their subscription)
  const allowedForCancelledUsers = [
    "/manage-subscription",
    "/login",
    "/welcome",
  ];
  
  // Check if current path is protected
  const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route));
  const isAllowedForCancelled = allowedForCancelledUsers.some(route => pathname.startsWith(route));
  
  if (isProtectedRoute) {
    // Check for access cookie
    const hasAccess = request.cookies.get("ar_access") || request.cookies.get("ar_report_session");
    
    if (!hasAccess) {
      // Keep campaign parameters visible and available after redirecting to the landing page.
      const landingUrl = request.nextUrl.clone();
      const login = new URL(customerLoginPath(request.nextUrl.pathname + request.nextUrl.search), request.url);
      landingUrl.pathname = login.pathname;
      landingUrl.search = login.search;
      return withAttribution(request, NextResponse.redirect(landingUrl));
    }
  }
  
  return withAttribution(request, NextResponse.next());
}

export const config = {
  matcher: ["/((?!api(?:/|$)|_next(?:/|$)|.*\\.[^/]+$).*)"],
};
