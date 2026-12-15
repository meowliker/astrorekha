import styles from "./animated-insight.module.css";

export function MapCompass() {
  return (
    <svg
      className={styles.mapCompass}
      viewBox="0 0 420 320"
      role="img"
      aria-label="An unfolding travel map with a traced route and a compass needle finding its direction"
    >
      <defs>
        <mask id="insight-route-reveal">
          <path
            className={styles.routeReveal}
            d="M78 183 C51 104 132 80 148 168 S193 253 241 223 S282 150 272 93"
            pathLength="1"
            fill="none"
            stroke="white"
            strokeWidth="8"
          />
        </mask>
      </defs>
      <g className={styles.foldedMap}>
        <g transform="rotate(-8 175 160)">
          <path
            fill="#b5a3d5"
            d="M29 51 Q15 48 15 63 V270 Q15 284 28 286 L93 300 V65 Z"
          />
          <path fill="#80659f" d="M93 65 L168 42 V277 L93 300 Z" />
          <path fill="#c2afe2" d="M168 42 L244 60 V295 L168 277 Z" />
          <path
            fill="#9070b2"
            d="M244 60 L304 40 Q319 35 319 51 V265 Q319 275 307 278 L244 295 Z"
          />
          <path
            d="M78 183 C51 104 132 80 148 168 S193 253 241 223 S282 150 272 93"
            fill="none"
            stroke="#f5eedb"
            strokeWidth="2.5"
            strokeDasharray="10 10"
            strokeLinecap="round"
            mask="url(#insight-route-reveal)"
          />
          <g className={styles.mapPin}>
            <path
              fill="#4c305f"
              d="M78 165 C47 165 54 195 78 214 C102 195 109 165 78 165 Z"
            />
            <circle cx="78" cy="182" r="6" fill="#d8c9ed" />
          </g>
          <path
            className={styles.mapDestination}
            d="M262 83 L278 100 M278 83 L262 100"
            stroke="#e87b90"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      </g>
      <g className={styles.compass}>
        <g transform="rotate(18 306 215)">
          <circle
            cx="306"
            cy="104"
            r="19"
            fill="none"
            stroke="#8b5cf6"
            strokeWidth="8"
          />
          <circle cx="306" cy="215" r="88" fill="#8b5cf6" />
          <circle cx="306" cy="215" r="54" fill="#f5f0ff" />
          <path
            d="M306 142 V148 M379 215 H373 M306 288 V282 M233 215 H239"
            fill="none"
            stroke="#e9ddff"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <g className={styles.compassNeedle}>
            <path d="M306 172 L295 215 L306 258 L317 215 Z" fill="#d9cef5" />
            <path d="M306 172 L295 215 H317 Z" fill="#6842b5" />
            <path d="M263 215 L306 204 L349 215 L306 226 Z" fill="#b5a0dd" />
            <circle
              cx="306"
              cy="215"
              r="10"
              fill="#fff"
              stroke="#8b5cf6"
              strokeWidth="3"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}
