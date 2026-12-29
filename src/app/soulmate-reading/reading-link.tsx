import styles from "./story.module.css";

export function ReadingLink({ href, note }: { href: string; note?: string }) {
  return (
    <div className={styles.action}>
      <a className={styles.button} href={href} data-taboola-control="cta">
        Start my palm reading <span aria-hidden="true">→</span>
      </a>
      {note && <p>{note}</p>}
    </div>
  );
}
