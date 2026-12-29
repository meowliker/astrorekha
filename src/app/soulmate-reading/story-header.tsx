import Image from "next/image";
import { StoryDate } from "./story-date";
import styles from "./story.module.css";

export function StoryHeader({
  title,
  description,
  author,
  minutes,
}: {
  title: string;
  description: string;
  author: string;
  minutes: number;
}) {
  return (
    <header className={styles.headline}>
      <div className={styles.brand}>
        <Image src="/logo.webp" alt="" width={38} height={38} />
        <span>AstroRekha</span>
      </div>
      <h1>{title}</h1>
      <p className={styles.dek}>{description}</p>
      <div className={styles.byline}>
        <strong>By {author}</strong>
        <StoryDate />
        <span>{minutes} min read</span>
      </div>
    </header>
  );
}
