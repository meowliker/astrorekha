"use client";

import { useEffect, useRef } from "react";
import {
  canTrackTaboola,
  createTaboolaPageTracker,
  GTM_READY_EVENT,
  taboolaGtmPage,
  trackTaboolaClick,
} from "@/lib/taboola-browser";

export function TaboolaJourney({ pathname }: { pathname: string }) {
  const tracker = useRef<ReturnType<typeof createTaboolaPageTracker> | null>(null);

  useEffect(() => {
    if (!canTrackTaboola()) return;
    const pages = tracker.current ??= createTaboolaPageTracker();
    const initialUrl = performance.getEntriesByType("navigation")[0]?.name;
    pages.visit(initialUrl ? new URL(initialUrl).pathname : window.location.pathname);
    const start = () => {
      const page = taboolaGtmPage();
      if (page) pages.start(page);
    };
    start();
    window.addEventListener(GTM_READY_EVENT, start);
    document.addEventListener("click", trackTaboolaClick, true);
    return () => {
      window.removeEventListener(GTM_READY_EVENT, start);
      document.removeEventListener("click", trackTaboolaClick, true);
      tracker.current = null;
    };
  }, []);

  useEffect(() => {
    tracker.current?.visit(pathname);
  }, [pathname]);

  return null;
}
