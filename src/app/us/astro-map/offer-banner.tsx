"use client";

import { useEffect, useState } from "react";
import { ASTRO_MAP_DISCOUNT_PERCENT } from "@/lib/astro-map/catalog";
import {
  OFFER_COUNTDOWN_SECONDS,
  OFFER_COUNTDOWN_STORAGE,
  formatOfferCountdown,
  offerDeadline,
  offerSecondsRemaining,
} from "@/lib/astro-map/offer-countdown";
import styles from "./offer-banner.module.css";

const messages = [
  { name: "James", action: "found", goal: "his true love" },
  { name: "Sarah", action: "discovered", goal: "her next great adventure" },
  { name: "Michael", action: "discovered places to", goal: "grow his career" },
  { name: "Emily", action: "found", goal: "her inner peace" },
];

export function OfferMessages() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % messages.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);
  const message = messages[index];
  return (
    <div className={styles.messages} aria-label="Journey inspiration">
      <p key={index} className={styles.message}>
        <strong>{message.name}</strong> {message.action}{" "}
        <span>{message.goal}</span>
      </p>
    </div>
  );
}

export function OfferCountdown() {
  const [seconds, setSeconds] = useState(OFFER_COUNTDOWN_SECONDS);
  useEffect(() => {
    const now = Date.now();
    let saved: string | null = null;
    try { saved = sessionStorage.getItem(OFFER_COUNTDOWN_STORAGE); } catch {}
    const deadline = offerDeadline(saved, now);
    try { sessionStorage.setItem(OFFER_COUNTDOWN_STORAGE, String(deadline)); } catch {}
    let timer: number | undefined;
    const tick = () => {
      const remaining = offerSecondsRemaining(deadline, Date.now());
      setSeconds(remaining);
      if (remaining === 0 && timer !== undefined) window.clearInterval(timer);
    };
    tick();
    if (deadline > now) timer = window.setInterval(tick, 1000);
    // The countdown is display-only: zero never navigates or changes the offer.
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className={styles.countdown}>
      <span>Your {ASTRO_MAP_DISCOUNT_PERCENT}% discount</span>
      <span className={styles.badge} role="timer" aria-label="Offer countdown" aria-live="off">
        {formatOfferCountdown(seconds)}
      </span>
    </div>
  );
}
