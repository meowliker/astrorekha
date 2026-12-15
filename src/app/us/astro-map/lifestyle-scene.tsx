import { useId } from "react";
import styles from "./animated-insight.module.css";

/** Original vector scenes, with a brief entrance that settles like the reference. */
export function LifestyleScene({
  kind,
}: {
  kind: "wave" | "landscape" | "city" | "home";
}) {
  const waveClip = useId();
  const labels = {
    wave: "An ocean wave curling beneath golden stars",
    landscape: "Mountains, clouds, and a palm tree beneath golden stars",
    city: "A city skyline with glowing windows beneath a crescent moon",
    home: "A welcoming home with a floating heart and golden stars",
  };
  return (
    <svg
      className={styles.lifestyleScene}
      viewBox="0 0 410 218"
      role="img"
      aria-label={labels[kind]}
    >
      {kind === "landscape" && (
        <path
          className={styles.sceneSky}
          d="M68 218a137 160 0 0 1 274 0Z"
          fill="#3b2c57"
        />
      )}
      {kind === "wave" && (
        <g>
          <defs>
            <clipPath id={waveClip}>
              <path d="M68 218V185C68 110 129 58 205 58S342 110 342 185V218Z" />
            </clipPath>
          </defs>
          <g clipPath={`url(#${waveClip})`}>
            <path
              className={styles.sceneSky}
              d="M68 58H342V240H68Z"
              fill="#3b2c57"
            />
            <path
              className={styles.waveBack}
              fill="#796390"
              d="M58 185c35 30 70-29 104-18s57 39 87 22 67-48 103-17V240H58Z"
            />
            <g className={styles.waveCrest}>
              <path
                fill="#9479b5"
                d="M68 185c43-11 62-31 88-71 22-33 43-40 64-40 39 0 50 30 50 55-14-26-42-23-49-3-15 42 20 57 53 36 26-17 47-8 78 11V240H58V185Z"
              />
              <path
                fill="#302043"
                d="M220 74c29 0 50 22 50 55-13-24-39-24-48-7-10 19-5 39 12 45 13 5 31 2 45-8-20 20-37 28-57 22-25-7-28-35-20-56 9-26 35-29 51-23-10-15-23-24-33-28Z"
              />
            </g>
          </g>
        </g>
      )}
      {kind === "landscape" && (
        <>
          <path
            className={styles.sceneRise}
            fill="#a48bb7"
            d="M75 218c14-43 29-94 54-93 30 0 34 52 61 50s38-45 61-29l64 72Z"
          />
          <path
            className={styles.sceneForeground}
            fill="#705487"
            d="M99 218c30-26 49-34 77-27s29 11 51-4 40-6 102 31Z"
          />
          <g className={styles.sceneClouds} fill="#e7dbef">
            <path d="M73 180q11-3 18-9t18-1q9-12 19-3t23 13Z" />
            <path d="M167 158q8-3 14-10t17-3l19 13Z" />
          </g>
          <g className={styles.palm} fill="#312044">
            <path d="M265 218q14-34 1-69l6-3q19 41 5 72Z" />
            <path d="M268 149q-25-11-38 8 6-31 31-20-7-25-24-14 18-25 32 8 5-35 25-28 12 3 15 15-26-13-32 16 26-18 35 19-25-17-39-7 16 5 10 24-4-14-15-21Z" />
          </g>
        </>
      )}
      {kind === "city" && (
        <>
          <g className={styles.sceneRise}>
            <rect
              x="172"
              y="76"
              width="71"
              height="142"
              rx="4"
              fill="#73588e"
            />
            <rect
              x="137"
              y="147"
              width="58"
              height="71"
              rx="4"
              fill="#614879"
            />
            <rect
              x="208"
              y="114"
              width="71"
              height="104"
              rx="4"
              fill="#ad91bf"
            />
            <g fill="#ddd0e7">
              <rect x="216" y="126" width="14" height="14" rx="4" />
              <rect x="236" y="126" width="14" height="14" rx="4" />
              <rect x="216" y="146" width="14" height="14" rx="4" />
              <rect x="236" y="166" width="14" height="14" rx="4" />
              <rect x="156" y="158" width="14" height="14" rx="4" />
              <rect x="177" y="178" width="14" height="14" rx="4" />
              <rect x="216" y="166" width="14" height="14" rx="4" />
              <rect x="216" y="90" width="14" height="14" rx="4" />
            </g>
            <g className={styles.windowLights} fill="#f1d16a">
              <rect x="196" y="90" width="14" height="14" rx="4" />
              <rect x="236" y="146" width="14" height="14" rx="4" />
              <rect x="156" y="178" width="14" height="14" rx="4" />
            </g>
          </g>
          <path
            className={styles.sceneForeground}
            fill="#887d66"
            d="M105 218c-20-24 3-37 16-24-1-24 28-21 26 1 22-15 30 7 18 23Zm174 0v-26c13-23 30-8 22 8 20-12 23 10 11 18Z"
          />
          <path
            className={styles.sceneSparkles}
            fill="#f1d16a"
            d="M279 57a17 17 0 1 1-18 27 16 16 0 0 0 18-27Z"
          />
        </>
      )}
      {kind === "home" && (
        <>
          <g className={styles.houseRise}>
            <path fill="#c3ab79" d="M140 159h107v59H140Z" />
            <path fill="#927956" d="M247 159h37v59h-37Z" />
            <path fill="#b39770" d="m247 159 18-33 19 33Z" />
            <path fill="#826396" d="m140 159 19-33h106l-18 33Z" />
            <g fill="#625574">
              <rect x="155" y="170" width="12" height="23" rx="3" />
              <rect x="170" y="170" width="12" height="23" rx="3" />
              <rect x="199" y="170" width="12" height="23" rx="3" />
              <rect x="214" y="170" width="12" height="23" rx="3" />
              <rect x="260" y="170" width="12" height="48" rx="3" />
            </g>
            <path
              fill="#887d66"
              d="M116 218c-14-20 6-26 17-17 17-23 28-14 24 8 23-16 29-4 33 9Z"
            />
            <path
              stroke="#62476f"
              strokeWidth="8"
              strokeLinecap="round"
              d="M261 190v28m9-28v28m9-28v28m9-28v28"
            />
          </g>
          <path
            className={styles.homeHeart}
            fill="#ed6388"
            d="M212 107c-45-24-28-61-10-46 5 3 8 7 10 10 15-29 51-1 10 31Z"
          />
        </>
      )}
      <g className={styles.sceneSparkles} fill="#f1d16a">
        <path
          d={
            kind === "home"
              ? "m143 88 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"
              : "m111 72 3 11 11 3-11 3-3 11-3-11-11-3 11-3Z"
          }
        />
        <circle
          cx={kind === "home" ? 289 : 305}
          cy={kind === "home" ? 103 : 128}
          r="5.5"
        />
      </g>
    </svg>
  );
}
