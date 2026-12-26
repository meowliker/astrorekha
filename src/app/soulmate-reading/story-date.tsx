"use client";

import { useSyncExternalStore } from "react";

const dateFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });

function getLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function subscribeToPageShows(onPageShow: () => void) {
  window.addEventListener("pageshow", onPageShow);
  return () => window.removeEventListener("pageshow", onPageShow);
}

export function StoryDate() {
  const date = useSyncExternalStore(subscribeToPageShows, getLocalDate, () => null);

  if (!date) return null;

  return (
    <span>
      <time dateTime={date}>{dateFormatter.format(new Date(`${date}T00:00:00`))}</time>
    </span>
  );
}
