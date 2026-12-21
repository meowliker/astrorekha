import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { ASTRO_MAP_LEGAL_VERSION, ASTRO_MAP_SUPPORT_EMAIL, astroMapLegalUrl, astroMapPolicies, type AstroMapPolicy } from "@/lib/astro-map/legal";
import { legalContent } from "./legal-content";
import styles from "./legal.module.css";

export function policyMetadata(policy: AstroMapPolicy): Metadata {
  const item = astroMapPolicies.find(p => p.slug === policy)!;
  return { title: `${item.title} | Astro Map | AstroRekha`, description: legalContent[policy].summary,
    alternates: { canonical: `https://astrorekha.com${astroMapLegalUrl(policy)}` } };
}
export function PolicyDocument({ policy }: { policy: AstroMapPolicy }) {
  const item = astroMapPolicies.find(p => p.slug === policy)!;
  const content = legalContent[policy];
  return <div className={styles.page}>
    <a className={styles.skip} href="#policy-content">Skip to policy</a>
    <header className={styles.header}><div>
      <Link prefetch={false} className={styles.brand} href="/us/astro-map" aria-label="AstroRekha Astro Map home">astrorekha<span aria-hidden="true">✦</span></Link>
      <Link prefetch={false} className={styles.back} href="/us/astro-map"><ArrowLeft size={16} aria-hidden="true" /> Back to Astro Map</Link>
    </div></header>
    <main id="policy-content" className={styles.main}>
      <div className={styles.intro}>
        <p className={styles.eyebrow}>ASTRO MAP · CUSTOMER INFORMATION</p>
        <h1>{item.title}</h1>
        <p className={styles.summary}>{content.summary}</p>
        <p className={styles.date}>Effective <time dateTime={ASTRO_MAP_LEGAL_VERSION}>December 16, 2026</time><span aria-hidden="true"> · </span>Visionary Era</p>
      </div>
      <div className={styles.layout}>
        <div className={styles.contents}><nav aria-label="On this page"><h2>Table of contents</h2><ol>
          {content.sections.map((s, i) => <li key={s.id}><a href={`#${s.id}`}><span>{String(i + 1).padStart(2, "0")}</span>{s.title}</a></li>)}
        </ol></nav></div>
        <article className={styles.article} aria-label={item.title}>
          {content.sections.map((s, i) => <section id={s.id} key={s.id} className={policy === "contact" && s.id === "business" ? styles.businessCard : undefined}><div className={styles.sectionTitle}><span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span><h2>{s.title}</h2></div>{s.content}</section>)}
          <div className={styles.help}><p className={styles.eyebrow}>WE’RE HERE TO HELP</p><h2>Questions about your order?</h2><p>Include your order ID so we can help with the right purchase.</p><a href={`mailto:${ASTRO_MAP_SUPPORT_EMAIL}`}>{ASTRO_MAP_SUPPORT_EMAIL}<ArrowUpRight size={18} aria-hidden="true" /></a></div>
        </article>
      </div>
    </main>
    <footer className={styles.footer}><span>© 2026 Visionary Era · AstroRekha</span><p>All rights reserved.</p><Link prefetch={false} href="/us/astro-map">Return to Astro Map <ArrowUpRight size={14} aria-hidden="true" /></Link></footer>
  </div>;
}
