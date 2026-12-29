"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { MarketingBoundary } from "./MarketingBoundary";
import { TaboolaJourney } from "./TaboolaJourney";

function telemetryMode(path: string) {
  // Only the public Astro Map funnel loads its dedicated tags. Keep receipts,
  // birth details, legal pages and unknown subroutes free of all telemetry.
  if (/^\/us\/astro-map(?:\/|$)/.test(path)) {
    return /^\/us\/astro-map(?:\/(?:welcome|review|quiz|email|promo-code|offer|checkout))?\/?$/.test(path)
      ? "astro-map" : "private";
  }
  return /^\/(support(?:\/.*)?|partner-analytics|admin\/analytics-access|login)\/?$/.test(path)
    ? "private" : "shared";
}

export function AppTelemetry({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const mode = telemetryMode(pathname);
  const initialMode = useRef(mode).current;

  useEffect(() => {
    if (mode !== initialMode) window.location.replace(window.location.href);
  }, [mode, initialMode]);

  // Credential forms must mount in a fresh document without any previously loaded telemetry.
  if (mode !== initialMode) return null;
  if (mode === "private") return children;
  if (mode === "astro-map") return <><MarketingBoundary />{children}</>;
  return <><MarketingBoundary /><TaboolaJourney pathname={pathname} />{children}<Analytics /><SpeedInsights /></>;
}
