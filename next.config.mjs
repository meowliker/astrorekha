import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Serve matching MediaPipe JS and WASM from our locked package, even if the CDN is blocked.
function preparePalmRuntime() {
  const runtime = fileURLToPath(new URL("./public/palm-v1/runtime/", import.meta.url));
  const bundle = createRequire(import.meta.url).resolve("@mediapipe/tasks-vision");
  const wasm = join(dirname(bundle), "wasm");
  mkdirSync(runtime, { recursive: true });
  copyFileSync(bundle, join(runtime, "vision.js"));
  for (const name of readdirSync(wasm)) {
    if (/^vision_wasm.*\.(js|wasm)$/.test(name)) copyFileSync(join(wasm, name), join(runtime, name));
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingIncludes: {
    "/api/admin/invoice": ["./assets/invoice/astrorekha.png"],
    "/api/invoice/*": ["./assets/invoice/astrorekha.png"],
    "/api/cron/send-purchase-access-emails": ["./assets/invoice/astrorekha.png"],
    "/api/cron/fulfill-us-astro-map-orders": ["./assets/pdf-fonts/**/*"],
    "/api/cron/prepare-us-astro-map-reports": ["./assets/pdf-fonts/**/*"],
    "/api/admin/us-astro-map": ["./assets/pdf-fonts/**/*"],
  },
  async headers() {
    return [{ source: "/reset-password", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }, { source: "/palm-v1/:path*", headers: [{key: "Cache-Control", value: "public, max-age=86400"}] }, ...["/partner-analytics", "/admin/analytics-access"].map(source => ({
      source,
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }))];
  },
  async redirects() {
    return [
      { source: "/prediction-2026", destination: "/reports", permanent: true },
      { source: "/google-ads", destination: "/discover", permanent: true },
      { source: "/google-ads/onboarding/:path*", destination: "/discover/onboarding/:path*", permanent: true },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pub-4f25ef2777b741de8ca7d6f9d52414dc.r2.dev",
      },
      {
        protocol: "https",
        hostname: "assets.astrorekha.com",
      },
    ],
  },
};

export default function config(phase) {
  if (phase === "phase-production-build" || phase === "phase-development-server") preparePalmRuntime();
  return nextConfig;
}
