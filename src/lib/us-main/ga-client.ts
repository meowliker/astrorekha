"use client";
import { readFunnelGaIdentity } from "@/lib/ga-browser-identity";

export function readUsMainGaIdentity(timeoutMs = 1000) {
  return readFunnelGaIdentity(process.env.NEXT_PUBLIC_US_MAIN_GA_ID, "us_main", timeoutMs);
}
