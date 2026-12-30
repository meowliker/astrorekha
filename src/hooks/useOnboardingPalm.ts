"use client";

import { useEffect, useState } from "react";
import { readSessionHint } from "@/lib/session-storage";

export const PALM_PHOTO_KEY = "astrorekha_palm_image";

// A missing photo alone doesn't mean the visitor tapped Skip. Keep that
// decision in this tab only and reset it on each new visit to the scanner.
const SKIPPED = "astrorekha_palm_skipped";
let skippedInMemory = false;
export function setPalmSkipped(skipped: boolean) {
  skippedInMemory = skipped;
  try {
    if (skipped) sessionStorage.setItem(SKIPPED, "1");
    else sessionStorage.removeItem(SKIPPED);
  } catch { /* Use the in-memory choice if storage is blocked. */ }
}

export function wasPalmSkipped() {
  try { return sessionStorage.getItem(SKIPPED) === "1"; }
  catch { return skippedInMemory; }
}

export function useOnboardingPalm() {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { setPhoto(readSessionHint(PALM_PHOTO_KEY)); }, []);
  return photo;
}
