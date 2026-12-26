import type { Metadata } from "next";
import { Merriweather } from "next/font/google";
import Image from "next/image";
import { ATTRIBUTION_QUERY_KEYS, cleanCampaignTag } from "@/lib/attribution";
import { StoryDate } from "./story-date";
import styles from "./story.module.css";

const title = "I Scanned My Palm for a Reading and a Soulmate Sketch Made Me Look Twice";
const description = "I came to AstroRekha to see what it would make of my palm lines. The reading led me to a birth chart, a future partner report, and a portrait with an expression I couldn’t quite place.";
const storyPath = "/soulmate-reading";
const heroImage = "/discover-assets/india/soulmate-story-india.webp";
const merriweather = Merriweather({
  subsets: ["latin"],
  weight: ["700", "900"],
  variable: "--font-story-heading",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${title} | AstroRekha`,
  description,
  alternates: { canonical: `https://astrorekha.com${storyPath}` },
  openGraph: {
    type: "article",
    title,
    description,
    url: `https://astrorekha.com${storyPath}`,
    images: [{ url: `https://astrorekha.com${heroImage}`, width: 1440, height: 960 }],
  },
};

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

const steps = [
  "Answer the onboarding questions and enter your birth date, time and birthplace.",
  "Take or upload a clear photo of your left palm and continue to the reading options.",
  "Look for the bundle that includes Palm Reading, Birth Chart, Soulmate Sketch and Future Partner Report. You can open each part from Reports once it’s unlocked.",
] as const;

const questions = [
  ["Does every palm reading include the Soulmate Sketch?", "The sketch is included in the bundle with Palm Reading, Birth Chart and Future Partner Report. Look for Soulmate Sketch in the bundle description."],
  ["What kind of photo do I need?", "Take or upload a clear photo of your left palm. Use even light and keep your whole palm and fingers in the frame."],
  ["Where do I open the sketch?", "Open Soulmate Sketch from Reports in your AstroRekha account once it’s unlocked. The sketch screen will prompt you for any remaining preferences."],
  ["Could the sketch show someone I’ll actually meet?", "The digital portrait depicts an imagined person shaped by your answers. It’s for reflection and entertainment."],
] as const;

type StorySearchParams = Record<string, string | string[] | undefined>;

export default async function PalmAndSoulmateStory({ searchParams }: { searchParams: Promise<StorySearchParams> }) {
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
        <a href="#portrait">The sketch</a>
        <a href="#questions">FAQ</a>
      </nav>

      <main className={styles.article}>
        <article>
          <header className={styles.headline}>
            <p className={styles.kicker}>Self &amp; Stars</p>
            <h1>{title}</h1>
            <p className={styles.dek}>{description}</p>
            <div className={styles.byline}>
              <strong>By Ananya Rao</strong>
              <StoryDate />
              <span>5 min read</span>
            </div>
          </header>

          <figure className={styles.lead}>
            <Image src={heroImage} alt="A person looking at a black-and-white portrait on their phone by a window" width={1440} height={960} sizes="(max-width: 760px) calc(100vw - 36px), 704px" priority />
            <figcaption>Opening the Soulmate Sketch after the palm reading. Illustrated scene.</figcaption>
          </figure>

          <section className={styles.intro} aria-label="The story">
            <p>I took the palm photo by the kitchen window, with my left hand flat and my fingers spread. I’d always wondered what people were looking at when they turned a hand over and pointed to one of its creases. I thought I’d read AstroRekha’s explanation while my tea brewed and move on with my morning.</p>
            <p>The night before, a friend had asked what I wanted an ordinary Tuesday with a partner to feel like. I could describe the kind of person I thought I’d fall for, but I had to think harder about the Tuesday. When I saw a bundle that put a palm reading and birth chart alongside a future partner report and a soulmate sketch, I remembered her question.</p>
            <p>I opened the reading first. Then I opened the sketch. There was a man with untidy hair and just the hint of a smile. I put my phone down, picked it back up, and went looking for what I’d noticed the first time.</p>
          </section>
          <ReadingLink href={readingPath} note="Start with your birth details and a clear palm photo." />

          <section id="process" className={styles.section}>
            <h2>What the reading actually started with</h2>
            <p>The palm photo came after a series of questions. Before my hand ever went in front of the camera, I’d entered my birth date, birth time and birthplace. Those details go into the birth chart. The palm reading has its own starting point, which is the photo of the lines and shape of your hand.</p>
            <p>I chose the bundle that also includes the Future Partner Report and Soulmate Sketch. They appear as separate items in Reports. The written report gives you relationship themes to think about, while the portrait takes shape from the preferences you share. I opened them in that order and was glad I’d read the words before seeing the face.</p>
            <figure className={styles.processImage}>
              <Image src="/discover-assets/india/palm-reading-story-scan-india.webp" alt="A woman holding an open palm beside her phone in daylight" width={1440} height={960} sizes="(max-width: 760px) calc(100vw - 36px), 704px" />
              <figcaption>I used the light from the kitchen window to get a clear palm photo. Illustrated scene.</figcaption>
            </figure>
            <div className={styles.processBox}>
              <h3>How the AstroRekha reading works</h3>
              <ol className={styles.steps}>
                {steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </div>
          </section>

          <section id="portrait" className={styles.section}>
            <h2>What made me keep reading</h2>
            <p>I expected the portrait to be the whole story. By the time I saw it, I’d already thought about a few things I rarely put into words.</p>
            <div className={styles.observations}>
              <div>
                <h3>I went back to the heart line</h3>
                <p>I’d barely noticed the crease near the top of my palm when I took the photo. When I read the interpretation of the heart line, I stopped and looked at my hand again. It gave me an excuse to ask something more interesting than what a line supposedly meant. How easy is it for me to say what I feel when I actually care how the conversation goes?</p>
              </div>
              <div>
                <h3>The birth chart gave me more to read</h3>
                <p>I’m used to seeing a sun sign and calling that a horoscope. The birth chart was where my birth time and place came into the reading. I took it slowly. I was especially curious about the relationship parts and how different the idea of getting along can look when you think about habits, conversations and how you handle a disagreement.</p>
              </div>
              <div>
                <h3>The Future Partner Report brought me back to Tuesday</h3>
                <p>I read it with my friend’s question in mind. I pictured someone I could make tea with after a long day, even if neither of us had anything important to say. That was an easier scene to imagine once I’d spent a few minutes thinking about what I value in a connection.</p>
              </div>
              <div>
                <h3>And then there was the half-smile</h3>
                <p>That was the detail that made me look twice. One corner of his mouth looked as if it was about to lift. I thought he looked like he was listening. My friend said he looked like he was about to tell a terrible joke. The sketch was the same for both of us. What I noticed in it was the thing I’d been trying to describe all morning: how comfortable I’d like to feel around someone.</p>
              </div>
            </div>
            <blockquote className={styles.callout}><p>I started by looking at the lines on my hand. I ended up picturing an ordinary Tuesday with someone.</p></blockquote>
          </section>

          <ReadingLink href={readingPath} note="Look for Soulmate Sketch in the reading bundle." />

          <figure className={styles.closingImage}>
            <Image src="/discover-assets/india/soulmate-story-tuesday.webp" alt="Two mugs and an open notebook on a kitchen table in warm afternoon light" width={1440} height={960} sizes="(max-width: 760px) calc(100vw - 36px), 704px" />
            <figcaption>The question I kept coming back to was how an ordinary day together would feel.</figcaption>
          </figure>

          <section id="questions" className={styles.section}>
            <h2>The fair questions</h2>
            <dl className={styles.faq}>
              {questions.map(([question, answer]) => (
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
            <p>I came for the palm lines. The tiny smile in the sketch was the bit I kept thinking about afterward.</p>
            <p>Begin with your own palm photo and birth details. If you’re curious about the portrait, look for the bundle with Soulmate Sketch and Future Partner Report.</p>
            <ReadingLink href={readingPath} note="Readings and sketches for personal reflection · Ages 18+" />
          </section>
        </article>
      </main>

      <footer className={styles.footer}>
        <p>This sponsored feature uses a fictional story to illustrate the AstroRekha experience. Sketches and readings are for personal reflection and entertainment.</p>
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
