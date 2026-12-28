import type { Metadata } from "next";
import { Merriweather } from "next/font/google";
import Image from "next/image";
import { ATTRIBUTION_QUERY_KEYS, cleanCampaignTag } from "@/lib/attribution";
import { StoryDate } from "./story-date";
import styles from "./story.module.css";

const merriweather = Merriweather({
  subsets: ["latin"],
  weight: ["700", "900"],
  variable: "--font-story-heading",
  display: "swap",
});

const articleImageSizes = "(max-width: 760px) calc(100vw - 36px), 704px";

type StoryImage = { src: string; alt: string; caption: string; height?: number };

export type PrelanderStory = {
  path: string;
  title: string;
  description: string;
  author: string;
  hero: StoryImage;
  intro: string[];
  process: string[];
  scanCaption: string;
  steps: string[];
  takeaways: { title: string; body: string }[];
  takeawayIntro: string;
  quote: string;
  closing: StoryImage;
  questions: { question: string; answer: string }[];
  readingNote: string;
  closingCopy: string[];
};

export type PrelanderSearchParams = Record<string, string | string[] | undefined>;

export function prelanderMetadata(story: PrelanderStory): Metadata {
  const url = `https://astrorekha.com${story.path}`;

  return {
    title: `${story.title} | AstroRekha`,
    description: story.description,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      title: story.title,
      description: story.description,
      url,
      images: [{ url: `https://astrorekha.com${story.hero.src}`, width: 1440, height: 960 }],
    },
  };
}

function ReadingLink({ href, note }: { href: string; note: string }) {
  return (
    <div className={styles.action}>
      <a className={styles.button} href={href}>
        Start my palm reading <span aria-hidden="true">→</span>
      </a>
      <p>{note}</p>
    </div>
  );
}

export async function Prelander({
  story,
  searchParams,
}: {
  story: PrelanderStory;
  searchParams: Promise<PrelanderSearchParams>;
}) {
  const incoming = await searchParams;
  const campaign = new URLSearchParams();
  for (const key of [...ATTRIBUTION_QUERY_KEYS, "tblci"]) {
    const value = cleanCampaignTag(incoming[key]);
    if (value) campaign.set(key, value);
  }
  const readingPath = campaign.size ? `/?${campaign.toString()}` : "/";

  return (
    <div className={`${styles.page} ${merriweather.variable}`}>
      <header className={styles.masthead}>
        <div className={styles.edition}>
          <strong>Advertisement</strong>
          <span>Presented by AstroRekha</span>
        </div>
        <div className={styles.wordmark}>The Daily Orbit</div>
      </header>
      <nav className={styles.navigation} aria-label="In this article">
        <a href="#process">The reading</a>
        <a href="#takeaways">The takeaways</a>
        <a href="#questions">FAQ</a>
      </nav>

      <main className={styles.article}>
        <article>
          <header className={styles.headline}>
            <p className={styles.kicker}>Self &amp; Stars</p>
            <h1>{story.title}</h1>
            <p className={styles.dek}>{story.description}</p>
            <div className={styles.byline}>
              <strong>By {story.author}</strong>
              <StoryDate />
              <span>4 min read</span>
            </div>
          </header>

          <figure className={styles.lead}>
            <Image src={story.hero.src} alt={story.hero.alt} width={1440} height={960} sizes={articleImageSizes} priority />
            <figcaption>{story.hero.caption}</figcaption>
          </figure>

          <section className={styles.intro} aria-label="The story">
            {story.intro.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
          </section>
          <ReadingLink href={readingPath} note="Start with your birth details and a clear palm photo." />

          <section id="process" className={styles.section}>
            <h2>What the reading actually started with</h2>
            {story.process.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            <figure className={styles.processImage}>
              <Image
                src="/discover-assets/india/palm-reading-story-scan-india.webp"
                alt="An illustrated example of taking a clear palm photo using a phone"
                width={1440}
                height={960}
                sizes={articleImageSizes}
              />
              <figcaption>{story.scanCaption}</figcaption>
            </figure>
            <div className={styles.processBox}>
              <h3>How the AstroRekha reading works</h3>
              <ol className={styles.steps}>
                {story.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
            </div>
          </section>

          <section id="takeaways" className={styles.section}>
            <h2>What made me keep reading</h2>
            <p>{story.takeawayIntro}</p>
            <div className={styles.observations}>
              {story.takeaways.map(({ title, body }) => (
                <div key={title}>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              ))}
            </div>
            <blockquote className={styles.callout}><p>{story.quote}</p></blockquote>
          </section>

          <ReadingLink href={readingPath} note={story.readingNote} />

          <figure className={styles.closingImage}>
            <Image src={story.closing.src} alt={story.closing.alt} width={1440} height={story.closing.height ?? 960} sizes={articleImageSizes} />
            <figcaption>{story.closing.caption}</figcaption>
          </figure>

          <section id="questions" className={styles.section}>
            <h2>The fair questions</h2>
            <dl className={styles.faq}>
              {story.questions.map(({ question, answer }) => (
                <div key={question}>
                  <dt>{question}</dt>
                  <dd>{answer}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={styles.offer} aria-labelledby="offer-heading">
            <p className={styles.kicker}>Your AstroRekha reading</p>
            <h2 id="offer-heading">Start with your palm. See where the reading takes you.</h2>
            {story.closingCopy.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
          </section>
        </article>
      </main>

      <footer className={styles.footer}>
        <div>
          <span>© AstroRekha</span>
          <a href="/Terms/privacy-policy.html">Privacy Policy</a>
          <a href="/Terms/terms-of-service.html">Terms of Service</a>
          <a href="/Terms/contact-us.html">Contact</a>
        </div>
      </footer>
    </div>
  );
}
