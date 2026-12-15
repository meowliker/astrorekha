"use client";

import { useId, type RefObject } from "react";
import { ASTRO_MAP_DISCOUNT_PERCENT, ASTRO_MAP_PROMO_CODE } from "@/lib/astro-map/catalog";
import common from "./astro-map.module.css";
import styles from "./promo-page.module.css";

export function PromoPage({ headingRef, onContinue }: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  onContinue: () => void;
}) {
  const shadow = useId();
  return (
    <main className={`${styles.page} ${common.enter}`}>
      <div className={styles.art} aria-hidden="true">
        <svg viewBox="0 0 420 224" focusable="false">
          <defs>
            <radialGradient id={shadow}><stop stopColor="#07060a" stopOpacity="0.45" /><stop offset="1" stopColor="#07060a" stopOpacity="0" /></radialGradient>
          </defs>
          <ellipse className={styles.shadow} cx="210" cy="178" rx="65" ry="14" fill={`url(#${shadow})`} />
          <g className={styles.gift}>
            <path d="M167 112 209 90 251 112 209 135Z" fill="#35284d" />
            <path d="M167 112 209 133 209 180 167 159Z" fill="#a58bd8" />
            <path d="M209 133 251 112 251 159 209 180Z" fill="#7155b0" />
            <path d="M184 120 193 125 193 172 184 168Z" fill="#edc96c" />
            <path d="M226 125 235 120 235 168 226 172Z" fill="#dfb950" />
            <g className={styles.lid}>
              <path d="M164 101 209 78 254 101 209 124Z" fill="#d2bbf5" />
              <path d="M164 101 209 124 209 132 164 109Z" fill="#a38ad6" />
              <path d="M209 124 254 101 254 109 209 132Z" fill="#8165bc" />
              <path d="M188 89 197 85 239 107 230 112Z" fill="#f2d583" />
              <path d="M181 110 190 115 231 94 222 89Z" fill="#f6d988" />
              <path d="M208 99C174 107 169 76 188 81 200 84 209 95 210 99Z" fill="#f7d988" />
              <path d="M211 99C245 107 250 76 231 81 219 84 210 95 209 99Z" fill="#f3cf74" />
              <path d="M202 99 184 116 190 102M215 99 232 116 228 101" fill="#f7d988" />
              <ellipse cx="210" cy="99" rx="7" ry="6" fill="#d4a748" />
            </g>
          </g>
          <g fill="#f4d875">
            <path className={styles.star} d="m153 72 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
            <path className={styles.starLate} d="m266 62 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" />
            <circle className={styles.starLate} cx="260" cy="133" r="4" />
          </g>
        </svg>
      </div>
      <h1 ref={headingRef} tabIndex={-1}>
        You get an exclusive<br />one-time promo code
        <span>for a {ASTRO_MAP_DISCOUNT_PERCENT}% discount</span>
      </h1>
      <div className={styles.code} aria-label={`Promo code ${ASTRO_MAP_PROMO_CODE}`}>{ASTRO_MAP_PROMO_CODE}</div>
      <button className={common.primary} onClick={onContinue}>Continue</button>
    </main>
  );
}
