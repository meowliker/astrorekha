"use client";

import { useEffect, useState } from "react";
import { readSessionHint } from "@/lib/session-storage";

export const PALM_PHOTO_KEY = "astrorekha_palm_image";

// Read the same draft checkout uses. Returning to step 13 and adding a photo
// should immediately restore the regular flow without a separate skip flag.
export function useOnboardingPalm() {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { setPhoto(readSessionHint(PALM_PHOTO_KEY)); }, []);
  return photo;
}
