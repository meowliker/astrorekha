import styles from "./astro-map.module.css";

const markers = [
  { x: 178, y: 114, letter: "A", symbol: "☉", color: "gold" },
  { x: 272, y: 246, letter: "S", symbol: "☽", color: "gold" },
  { x: 404, y: 88, letter: "M", symbol: "♀", color: "rose" },
  { x: 664, y: 106, letter: "N", symbol: "♂", color: "purple" },
  { x: 692, y: 236, letter: "T", symbol: "♃", color: "purple" },
];

/** An illustrative map preview, not the customer's calculated birth map. */
export function IntroMap() {
  return (
    <svg
      className={styles.introMap}
      viewBox="0 0 800 360"
      role="img"
      aria-label="Illustrative dotted world map with planetary lines and a highlighted Cape Town Saturn line"
    >
      <defs>
        <radialGradient id="intro-map-gold" cx="30%" cy="25%" r="80%">
          <stop stopColor="#ffe8a3" />
          <stop offset="1" stopColor="#b78b16" />
        </radialGradient>
        <radialGradient id="intro-map-rose" cx="30%" cy="25%" r="80%">
          <stop stopColor="#fc92ae" />
          <stop offset="1" stopColor="#be123c" />
        </radialGradient>
        <radialGradient id="intro-map-purple" cx="30%" cy="25%" r="80%">
          <stop stopColor="#c4a5ff" />
          <stop offset="1" stopColor="#6d28d9" />
        </radialGradient>
      </defs>
      <image href="/astro-map/world-dots.svg" width="800" height="360" />
      <g fill="none" strokeLinecap="round" className={styles.introMapLines}>
        <path d="M204 8 C234 103 176 245 211 350" stroke="#d4af37" />
        <path d="M395 8 C438 110 393 244 442 350" stroke="#fb7185" />
        <path d="M675 8 C631 111 713 241 680 350" stroke="#a78bfa" />
      </g>
      {markers.map((marker) => (
        <g key={marker.letter} transform={`translate(${marker.x} ${marker.y})`}>
          <circle
            r="31"
            fill={`url(#intro-map-${marker.color})`}
            stroke="#f5f3ff"
            strokeWidth="3"
          />
          <text
            textAnchor="middle"
            y="10"
            fill="white"
            fontSize="28"
            fontWeight="700"
          >
            {marker.letter}
          </text>
          <circle
            cx="22"
            cy="23"
            r="14"
            fill="#f4cf55"
            stroke="#fff5cf"
            strokeWidth="2"
          />
          <text x="22" y="29" textAnchor="middle" fill="#241a05" fontSize="20">
            {marker.symbol}
          </text>
        </g>
      ))}
      <g transform="translate(442 294)">
        <circle
          className={styles.introMapPulse}
          r="53"
          fill="none"
          stroke="#a78bfa"
          strokeWidth="5"
        />
        <circle
          r="33"
          fill="url(#intro-map-purple)"
          stroke="#d4af37"
          strokeWidth="5"
        />
        <text
          textAnchor="middle"
          y="11"
          fill="white"
          fontSize="30"
          fontWeight="700"
        >
          L
        </text>
        <circle
          cx="22"
          cy="23"
          r="14"
          fill="#f4cf55"
          stroke="#fff5cf"
          strokeWidth="2"
        />
        <text x="22" y="29" textAnchor="middle" fill="#241a05" fontSize="20">
          ♄
        </text>
      </g>
      <g className={styles.introMapCallout}>
        <rect
          x="286"
          y="190"
          width="312"
          height="49"
          rx="24.5"
          fill="#d4af37"
        />
        <text
          x="442"
          y="222"
          textAnchor="middle"
          fill="#171109"
          fontSize="23"
          fontWeight="700"
        >
          Cape Town · Saturn line
        </text>
      </g>
    </svg>
  );
}
