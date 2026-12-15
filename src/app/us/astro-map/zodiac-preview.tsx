import Image from "next/image";
import {
  birthDateZodiacPreview,
  previewSigns,
} from "@/lib/astro-map/zodiac-preview";
import styles from "./zodiac-preview.module.css";

type Sign = (typeof previewSigns)[number];
function SignArt({ sign }: { sign: Sign }) {
  return (
    <span className={styles.art} aria-hidden="true">
      <Image src={sign.image} alt="" width={160} height={160} className={styles.illustration} unoptimized />
    </span>
  );
}

export function ZodiacPreview({ birthDate }: { birthDate: string }) {
  const signs = birthDateZodiacPreview(birthDate);
  return (
    <div className={styles.preview}>
      {signs ? (
        <div className={styles.signs} key={signs.current.name}>
          <div className={styles.neighbor} aria-hidden="true">
            <SignArt sign={signs.previous} />
            <span>{signs.previous.name}</span>
          </div>
          <div className={styles.current}>
            <SignArt sign={signs.current} />
            <strong aria-live="polite" aria-atomic="true">
              {signs.current.name}
            </strong>
          </div>
          <div className={styles.neighbor} aria-hidden="true">
            <SignArt sign={signs.next} />
            <span>{signs.next.name}</span>
          </div>
        </div>
      ) : (
        <div className={styles.empty}>
          <span aria-hidden="true">♑ · ♒ · ♓</span>
          <p>Enter your birth date to reveal your sign</p>
        </div>
      )}
    </div>
  );
}
