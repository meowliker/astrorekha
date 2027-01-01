"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { hasAttributionQuery } from "@/lib/attribution";
import { readSessionHint } from "@/lib/session-storage";

export const PALM_PHOTO_KEY = "astrorekha_palm_image";

// A missing photo alone doesn't mean the visitor tapped Skip. Keep that
// decision in this tab only and reset it on each new visit to the scanner.
const SKIPPED = "astrorekha_palm_skipped";
const PREVIEW_EXCLUDED = "astrorekha_palm_preview_excluded";
const TABOOLA_PRELANDERS = new Set(["/soulmate-reading", "/career-reading", "/marriage-reading"]);
let previewExcludedInMemory = false;
let skippedInMemory = false;
export function setPalmSkipped(skipped: boolean) {
  skippedInMemory = skipped;
  try {
    if (skipped) sessionStorage.setItem(SKIPPED, "1");
    else sessionStorage.removeItem(SKIPPED);
  } catch { /* Use the in-memory choice if storage is blocked. */ }
}

function wasPalmSkipped() {
  try { return sessionStorage.getItem(SKIPPED) === "1"; }
  catch { return skippedInMemory; }
}

export function useOnboardingPalm() {
  const [palm, setPalm] = useState<{ photo: string | null; skipped: boolean }>({
    photo: null,
    skipped: false,
  });
  useEffect(() => {
    const photo = readSessionHint(PALM_PHOTO_KEY);
    setPalm({ photo, skipped: !photo && wasPalmSkipped() });
  }, []);
  return palm;
}

function hasTaboolaClick(url: URL) {
  return url.searchParams.has("tblci") || url.searchParams.has("tbclid") ||
    /^taboola$/i.test(url.searchParams.get("utm_source") || "");
}

// This tab-local flag controls the sample illustration. Payment and ad attribution use their existing data.
export function rememberPalmPreviewEntry() {
  const url = new URL(window.location.href);
  const referrer = document.referrer ? new URL(document.referrer) : null;
  previewExcludedInMemory = hasTaboolaClick(url) ||
    (referrer?.origin === url.origin && TABOOLA_PRELANDERS.has(referrer.pathname));
  try {
    if (previewExcludedInMemory) sessionStorage.setItem(PREVIEW_EXCLUDED, "1");
    else sessionStorage.removeItem(PREVIEW_EXCLUDED);
  } catch { /* Keep the choice in memory for this document. */ }
}

export function usePalmPreviewAllowed() {
  const pathname = usePathname();
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (hasTaboolaClick(url) || hasAttributionQuery(url.searchParams)) rememberPalmPreviewEntry();
    try { setAllowed(sessionStorage.getItem(PREVIEW_EXCLUDED) !== "1"); }
    catch { setAllowed(!previewExcludedInMemory); }
  }, [pathname]);
  return allowed;
}
