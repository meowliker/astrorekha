// Explicit destinations: Astro Map never falls back to another funnel's Meta pixel.
export const astroMapPixelId = () => process.env.NEXT_PUBLIC_ASTRO_MAP_META_PIXEL_ID || "3057696694605958";
export const astroMapGaId = () => process.env.NEXT_PUBLIC_US_MAIN_GA_ID || "";
export const ASTRO_MAP_GA_COOKIE_PREFIX = "astro_map";
export function trackingProduction(host: string) {
  return process.env.NODE_ENV === "production" && ["astrorekha.com", "www.astrorekha.com"].includes(host);
}
