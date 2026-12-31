"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isAdvisorHost, isNormalIndiaAdvisorPath, usesRekhaForTouch } from "@/lib/advisor-brand";
import { isGoogleAdsFunnelPath } from "@/lib/google-ads-funnel";

export function useOnboardingAdvisor() {
  const pathname = usePathname();
  const [rekha, setRekha] = useState(false);
  useEffect(() => {
    const google = isGoogleAdsFunnelPath(pathname);
    if (!isAdvisorHost(window.location.hostname) || !isNormalIndiaAdvisorPath(pathname)) {
      setRekha(false);
      return;
    }
    const value = document.cookie.split("; ").find(entry => entry.startsWith("ar_utm_last="));
    try {
      const touch = value ? JSON.parse(decodeURIComponent(value.slice("ar_utm_last=".length))) : null;
      setRekha(usesRekhaForTouch(touch || { landing_url: window.location.href }, google));
    } catch {
      setRekha(usesRekhaForTouch({ landing_url: window.location.href }, google));
    }
  }, [pathname]);
  return rekha;
}
