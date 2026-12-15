import styles from "./animated-insight.module.css";

export function Meditation() {
  return (
    <svg
      viewBox="0 0 320 320"
      role="img"
      aria-label="A seated woman gently brings her hands together in meditation, surrounded by golden sparkles"
    >
      <g className={styles.meditationFigure}>
        <g className={styles.meditationHead}>
          <path
            fill="#34204f"
            d="M126 66 C120 38 128 14 159 13 C189 11 199 34 194 65 C192 82 210 87 217 98 Q226 111 212 122 L107 122 Q91 101 109 91 Q125 85 126 66 Z"
          />
          <path
            fill="#d69a70"
            d="M135 43 Q158 33 184 47 L188 70 Q184 87 168 100 Q160 108 153 102 Q134 90 130 72 L129 58 Z"
          />
          <path
            fill="#34204f"
            d="M129 57 Q154 55 158 24 Q160 47 178 50 Q187 55 190 68 L192 44 Q185 20 161 19 Q130 20 129 57 Z"
          />
        </g>
        <path
          fill="#8b5cf6"
          d="M108 116 Q130 108 146 108 Q160 118 174 108 Q196 109 211 117 L195 156 Q190 181 193 205 L211 256 Q160 280 109 256 L126 207 Q129 185 123 161 Z"
        />
        <path
          fill="#59417d"
          d="M109 247 C88 247 46 264 24 276 L148 299 Q153 276 176 267 Q143 247 109 247 Z"
        />
        <path
          fill="#59417d"
          d="M207 246 C228 247 269 262 296 276 L171 301 Q168 278 148 268 Q175 246 207 246 Z"
        />
        <path
          fill="#b77a4f"
          d="M27 268 C53 263 91 279 138 286 L222 295 Q234 303 218 310 L128 315 Q88 310 45 315 C15 319 6 309 8 289 Q9 274 27 268 Z"
        />
        <path
          fill="#d69a70"
          d="M288 268 C267 263 226 281 184 288 L91 289 Q78 289 83 300 L88 310 Q94 317 127 313 L181 315 Q219 316 248 310 L294 310 Q312 310 313 291 Q314 275 288 268 Z"
        />
        <g className={styles.meditationLeftArm}>
          <path
            fill="#d69a70"
            d="M110 115 C101 113 90 145 72 174 C64 187 44 199 42 209 Q40 217 58 217 L151 216 Q165 214 159 205 L82 189 C97 167 126 137 110 115 Z"
          />
          <path
            fill="#d69a70"
            d="M151 209 Q144 191 150 171 Q155 150 160 151 Q165 150 165 174 L164 203 Q164 218 151 216 Z"
          />
        </g>
        <g className={styles.meditationRightArm}>
          <path
            fill="#d69a70"
            d="M210 115 C219 113 230 145 248 174 C256 187 276 199 278 209 Q280 217 262 217 L169 216 Q155 214 161 205 L238 189 C223 167 194 137 210 115 Z"
          />
          <path
            fill="#d69a70"
            d="M169 209 Q176 191 170 171 Q165 150 160 151 Q155 150 155 174 L156 203 Q156 218 169 216 Z"
          />
        </g>
      </g>
      <g className={styles.meditationSparkles} fill="#f1d16a">
        <path d="M70 42 Q74 41 75 57 L77 64 L96 68 Q101 71 96 74 L77 77 L74 96 Q71 102 68 96 L65 77 L47 74 Q40 71 47 68 L65 65 L68 46 Z" />
        <circle cx="267" cy="119" r="11" />
        <circle cx="36" cy="168" r="4.5" />
      </g>
    </svg>
  );
}
