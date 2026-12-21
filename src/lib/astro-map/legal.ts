/** Funnel-owned legal destinations; never reuse another product's policies. */
export const ASTRO_MAP_LEGAL_VERSION = "2026-12-16";
export const ASTRO_MAP_SUPPORT_EMAIL = "team.astrorekha@gmail.com";
export const astroMapPolicies = [
  { slug: "terms", path: "/us/astro-map/terms-of-service", title: "Terms & Conditions", short: "Terms" },
  { slug: "privacy", path: "/us/astro-map/privacy-policy", title: "Privacy Policy", short: "Privacy" },
  { slug: "billing", path: "/us/astro-map/billing-terms", title: "Billing & Payments", short: "Billing" },
  { slug: "refunds", path: "/us/astro-map/money-back-policy", title: "Refund Policy", short: "Refunds" },
  { slug: "delivery", path: "/us/astro-map/delivery-policy", title: "Delivery & Your Reports", short: "Delivery" },
  { slug: "cookies", path: "/us/astro-map/cookie-policy", title: "Cookies & Tracking", short: "Cookies" },
  { slug: "contact", path: "/us/astro-map/contact-us", title: "Contact & Business Information", short: "Contact" },
] as const;
export type AstroMapPolicy = typeof astroMapPolicies[number]["slug"];
export const astroMapLegalUrl = (policy: AstroMapPolicy) => astroMapPolicies.find(item => item.slug === policy)!.path;
export const isAstroMapLegalPath = (path: string) => path.startsWith("/us/astro-map/legal/") || astroMapPolicies.some(item => item.path === path.replace(/\/+$/, ""));
