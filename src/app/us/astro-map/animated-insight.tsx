import type { RefObject } from "react";
import type { InsightIllustration } from "@/lib/astro-map/catalog";
import { LifestyleScene } from "./lifestyle-scene";
import styles from "./animated-insight.module.css";
import common from "./astro-map.module.css";
import { MapCompass } from "./map-compass";
import { Meditation } from "./meditation";

export function AnimatedInsight({
  illustration,
  headingRef,
  title,
  subtitle,
  onContinue,
}: {
  illustration: InsightIllustration;
  headingRef: RefObject<HTMLHeadingElement | null>;
  title: string;
  subtitle?: string;
  onContinue: () => void;
}) {
  return (
    <div className={styles.content}>
      <div className={styles.artwork}>
        {illustration === "compass" ? (
          <MapCompass />
        ) : illustration === "meditation" ? (
          <Meditation />
        ) : illustration === "wave" ||
          illustration === "landscape" ||
          illustration === "city" ||
          illustration === "home" ? (
          <LifestyleScene kind={illustration} />
        ) : (
          <svg
            viewBox="0 0 320 320"
            role="img"
            aria-label="A winding path leading to a glowing doorway surrounded by clouds and golden stars"
          >
            <defs>
              <linearGradient id="insight-door" x1="0" y1="0" x2="1" y2="1">
                <stop stopColor="#b59bfa" />
                <stop offset="1" stopColor="#6e46b8" />
              </linearGradient>
            </defs>
            <path
              className={styles.path}
              fill="#695484"
              d="M122 161 L218 161 C257 171 295 189 296 205 C296 223 210 226 164 241 C127 255 151 265 207 277 C255 288 309 295 307 309 C303 324 244 320 211 318 C144 316 74 298 27 273 C-18 248 10 231 69 226 C119 222 212 215 214 199 C214 188 172 172 122 166 Z"
            />
            <g className={styles.door}>
              <path
                fill="#6942a1"
                d="M113 164 V84 A53 53 0 0 1 219 84 V164 Z"
              />
              <path
                fill="#8b5cf6"
                d="M119 164 V84 A50 50 0 0 1 219 84 V164 Z"
              />
              <path
                fill="url(#insight-door)"
                d="M132 164 V84 A37 37 0 0 1 206 84 V164 Z"
              />
            </g>
            <path
              className={`${styles.cloud} ${styles.cloudLeft}`}
              fill="#a58acb"
              d="M64 205 C42 205 39 177 52 169 C61 163 70 167 76 175 C73 151 106 146 106 170 C117 161 132 171 132 184 C133 203 118 206 64 205 Z"
            />
            <path
              className={`${styles.cloud} ${styles.cloudRight}`}
              fill="#a58acb"
              d="M213 278 C184 280 180 253 191 242 C201 231 214 237 218 244 C216 218 249 214 253 244 C264 231 283 237 286 253 C291 278 274 281 213 278 Z"
            />
            <g className={styles.stars} fill="#f1d16a">
              <path d="M64 73 Q67 84 75 87 Q67 91 64 100 Q61 91 53 87 Q61 84 64 73 Z" />
              <path d="M266 129 Q270 143 282 148 Q270 152 266 165 Q262 152 250 148 Q262 143 266 129 Z" />
              <path d="M179 65 Q181 74 186 77 Q181 79 179 88 Q177 79 172 77 Q177 74 179 65 Z" />
              <path d="M164 109 Q166 116 170 118 Q166 120 164 127 Q162 120 158 118 Q162 116 164 109 Z" />
              <circle cx="151" cy="98" r="2.5" />
              <circle cx="183" cy="108" r="1.8" />
              <circle cx="184" cy="142" r="1.8" />
              <circle cx="148" cy="154" r="1.8" />
            </g>
          </svg>
        )}
      </div>
      <h1
        className={`${styles.title} ${["meditation", "wave", "landscape", "city", "home"].includes(illustration) ? styles.meditationTitle : ""}`}
        ref={headingRef}
        tabIndex={-1}
      >
        {title}
      </h1>
      <p className={styles.description}>{subtitle}</p>
      <button className={common.primary} onClick={onContinue}>
        Continue
      </button>
    </div>
  );
}
