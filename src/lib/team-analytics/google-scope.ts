import { GOOGLE_ADS_CUSTOMERS } from "@/lib/google-ads-reporting";
import type { Grant, Funnel } from "./policy";
// The US ads account also has historical root-domain campaigns.
export const scopes: Record<(typeof GOOGLE_ADS_CUSTOMERS)[number], Funnel[]> = {
  "6752275511": ["astrorekha", "soulmate"],
  "4870113996": ["us-main", "us-soulmate", "us-astro-map"],
};
export function permittedGoogleAccounts(g: Grant, funnel?: Funnel) {
  if (
    !g.channels.includes("google") ||
    !["administrator", "analyst"].includes(g.role)
  )
    return [];
  return GOOGLE_ADS_CUSTOMERS.filter(
    (id) =>
      (!funnel || scopes[id].includes(funnel)) &&
      (id !== "4870113996" || g.funnels.includes("astrorekha")) &&
      scopes[id].every((f) => g.funnels.includes(f)),
  );
}
