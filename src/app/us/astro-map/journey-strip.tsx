import styles from "./journey-strip.module.css";

const themes = ["Love", "Career", "Inner peace", "Life purpose"];

export function JourneyStrip() {
  return (
    <div className={styles.strip}>
      <span className={styles.label}>Made for<br />your journey</span>
      <div className={styles.viewport} role="region" aria-label="Made for your journey" tabIndex={0}>
        <div className={styles.track}>
          {[0, 1, 2].map((copy) => (
            <div key={copy} className={styles.group} aria-hidden={copy > 0 ? true : undefined}>
              {themes.map((theme) => <span key={theme}>{theme}</span>)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
