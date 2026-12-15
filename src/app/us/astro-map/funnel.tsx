"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import {
  BriefcaseBusiness,
  Heart,
  UsersRound,
  CircleDollarSign,
  Palette,
  Flower2,
  Sprout,
  Plane,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Compass,
  CreditCard,
  LockKeyhole,
  Mail,
  Map,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  ASTRO_MAP_PATH,
  ASTRO_MAP_PRICE,
  completeAnswers,
  money,
  personalizedStep,
  quizSteps,
  sanitizeAnswers,
  type Answers,
} from "@/lib/astro-map/catalog";
import { Globe, Planet } from "./globe";
import { IntroMap } from "./intro-map";
import { ZodiacPreview } from "./zodiac-preview";
import { BirthDateInput } from "./birth-date-input";
import { PlaceInput } from "./place-input";
import { ElementArt } from "./element-art";
import { AnimatedInsight } from "./animated-insight";
import { PlanetInsight } from "./planet-insight";
import { GuidePreparation } from "./guide-preparation";
import { PromoPage } from "./promo-page";
import { OfferCountdown, OfferMessages } from "./offer-banner";
import { JourneyStrip } from "./journey-strip";
import { PlanetCards } from "./planet-cards";
import { CheckoutSummary } from "./checkout-summary";
import { WhyAstroRekha } from "./why-astrorekha";
import { StripeFields, type PayAction } from "./stripe-fields";
import styles from "./astro-map.module.css";

import { saveMapProgress as saveProgress, trackMapEvent, newMapEventId } from "@/lib/astro-map/tracking-client";

const STORAGE = "ar_us_astro_map_draft_v1";
const goalIcons = [
  { Icon: BriefcaseBusiness, color: "#d3a262" },
  { Icon: Heart, color: "#fb7185" },
  { Icon: UsersRound, color: "#ec80be" },
  { Icon: CircleDollarSign, color: "#dbb936" },
  { Icon: Palette, color: "#f79b57" },
  { Icon: Flower2, color: "#ad92ed" },
  { Icon: Sprout, color: "#70bd91" },
  { Icon: Plane, color: "#72b5e8" },
];
const icons = ["✧", "♡", "☀", "⌁", "◈", "✦", "☾", "♧"];
function Legal() {
  return (
    <p className={styles.legal}>
      By continuing, you agree to our{" "}
      <a href="/Terms/terms-of-service.html" target="_blank" rel="noreferrer">
        Terms & Conditions
      </a>{" "}
      and{" "}
      <a href="/Terms/privacy-policy.html" target="_blank" rel="noreferrer">
        Privacy Policy
      </a>
      . Have a question? Reach our support team{" "}
      <a href="mailto:team@astrorekha.com">here</a>.<br />
      <span>For entertainment purposes only.</span>
    </p>
  );
}
function Footer() {
  return (
    <footer className={styles.footer}>
      <div>
        <a className={styles.brand} href={ASTRO_MAP_PATH}>
          astrorekha<span>✦</span>
        </a>
        <p>Find your place in the world.</p>
      </div>
      <div>
        <h3>Customer support</h3>
        <a href="mailto:team@astrorekha.com">Contact us</a>
        <a href="/Terms/contact-us.html">Business information</a>
      </div>
      <div>
        <h3>Legal information</h3>
        <a href="/Terms/terms-of-service.html">Terms & Conditions</a>
        <a href="/Terms/money-back-policy.html">Refund policy</a>
        <a href="/Terms/privacy-policy.html">Privacy policy</a>
      </div>
      <p className={styles.footerNote}>
        Astrological readings are for entertainment and self-reflection. ©{" "}
        {new Date().getFullYear()} AstroRekha. All rights reserved.
      </p>
    </footer>
  );
}
function Avatar({ female }: { female: boolean }) {
  return (
    <svg viewBox="0 0 140 145" aria-hidden="true">
      <path
        fill="#332a27"
        d={
          female
            ? "M25 119C18 79 24 14 70 14s52 61 45 105Z"
            : "M37 63C18 26 46 14 58 17 76 0 113 21 108 55Z"
        }
      />
      <path fill="#8d8b9f" d="M14 141v-17c0-25 32-35 56-35s56 10 56 35v17Z" />
      <path fill="#bd8a61" d="M58 79h24v25c-9 13-19 13-24 0Z" />
      <ellipse fill="#c99b73" cx="70" cy="62" rx="31" ry="39" />
      <path
        fill="#332a27"
        d={
          female
            ? "M39 65C31 23 70 10 89 27c13 6 18 25 16 43-13-9-22-26-23-36-14 17-29 22-43 31Z"
            : "M37 51V31l19-10 30 1 20 15-5 13-12-20-12 11-17-2-13 16Z"
        }
      />
      <path
        fill="none"
        stroke="#594331"
        strokeWidth="3"
        strokeLinecap="round"
        d="M48 55l10-2m23 0 10 2"
      />
      <ellipse cx="54" cy="63" rx="2" ry="3" fill="#332a27" />
      <ellipse cx="86" cy="63" rx="2" ry="3" fill="#332a27" />
      <path
        fill="none"
        stroke="#a36950"
        strokeWidth="2"
        strokeLinecap="round"
        d="M69 66l-3 10h5m-9 9q8 5 16-1"
      />
      {female && (
        <path
          fill="#332a27"
          d="M38 55q-14 45-7 73l16-5q-8-29-6-48m59-27q18 49 10 80l-16-4q13-34 6-76"
        />
      )}
    </svg>
  );
}
export function AstroMapFunnel({
  page,
  live,
}: {
  page: string;
  live: boolean;
}) {
  const router = useRouter(),
    params = useSearchParams(),
    [answers, setAnswers] = useState<Answers>({}),
    [email, setEmail] = useState(""),
    [hydrated, setHydrated] = useState(false),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [consent, setConsent] = useState(false),
    [analyzing, setAnalyzing] = useState(false),
    [payment, setPayment] = useState<PayAction | null>(null),
    [checkoutVisible, setCheckoutVisible] = useState(false),
    [cardPaymentOpen, setCardPaymentOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null),
    answersRef = useRef(answers);
  answersRef.current = answers;
  const rawStep = Number(params.get("step") || 0),
    stepIndex = Number.isInteger(rawStep)
      ? Math.max(0, Math.min(quizSteps.length - 1, rawStep))
      : 0;
  const step = personalizedStep(quizSteps[stepIndex], answers),
    offer = page === "offer" || page === "checkout";
  const go = (to: string) => {
    setError("");
    router.push(`${ASTRO_MAP_PATH}/${to}`);
  };
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE) || "null");
      if (saved && saved.savedAt > Date.now() - 7 * 86400000) {
        setAnswers(sanitizeAnswers(saved.answers));
        setEmail(typeof saved.email === "string" ? saved.email : "");
      }
    } catch {}
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(
        STORAGE,
        JSON.stringify({ answers, email, savedAt: Date.now() }),
      );
    } catch {}
  }, [answers, email, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    const event =
      page === "welcome"
        ? "landing"
        : page === "quiz"
          ? "quiz_started"
          : offer
            ? "offer"
            : undefined;
    if (event) void saveProgress({ event }).catch(() => {});
  }, [page, hydrated, offer]);
  const lastTrackedPage = useRef("");
  useEffect(() => {
    const key = `${page}:${stepIndex}`;
    if (!hydrated || lastTrackedPage.current === key) return;
    lastTrackedPage.current = key;
    trackMapEvent("page_view", { step: page === "quiz" ? quizSteps[stepIndex]?.id : undefined, eventKey: newMapEventId() });
    if (page === "promo-code") trackMapEvent("promo_view");
  }, [page, stepIndex, hydrated]);
  useEffect(() => {
    setError("");
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page, stepIndex]);
  useEffect(() => {
    if (
      hydrated &&
      ["email", "offer", "checkout"].includes(page) &&
      !completeAnswers(answersRef.current)
    )
      router.replace(`${ASTRO_MAP_PATH}/quiz`);
  }, [hydrated, page, router]);
  useEffect(() => {
    if (!offer || !hydrated) return;
    const panel = document.getElementById("checkout");
    if (!panel) return;
    const observer = new IntersectionObserver(([entry]) =>
      setCheckoutVisible(entry.isIntersecting),
    );
    observer.observe(panel);
    return () => observer.disconnect();
  }, [offer, hydrated]);
  function update(value: string | string[]) {
    setAnswers((current) => ({ ...current, [step.id]: value }));
  }
  async function next(value?: string | string[]) {
    const snapshot =
      value === undefined ? answers : { ...answers, [step.id]: value };
    if (value !== undefined) setAnswers(snapshot);
    void saveProgress({
      answers: snapshot,
      revision: Date.now(),
      event: "quiz_step",
      step: step.id,
    }).catch(() => {});
    if (stepIndex === quizSteps.length - 1) {
      if (!completeAnswers(snapshot)) {
        setError("Please complete all your details before continuing.");
        return;
      }
      setAnalyzing(true);
    } else go(`quiz?step=${stepIndex + 1}`);
  }
  async function finishAnalysis() {
    setSaving(true);
    setError("");
    try {
      await saveProgress({
        answers,
        revision: Date.now(),
        event: "quiz_completed",
      });
      setAnalyzing(false);
      go("email");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  }
  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await saveProgress({
        answers,
        revision: Date.now(),
        email: email.trim().toLowerCase(),
        consent,
        event: "email_saved",
      });
      go("promo-code");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save your details.");
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (offer && cardPaymentOpen) trackMapEvent("checkout_view");
  }, [offer, cardPaymentOpen]);
  const paymentChange = useCallback(
    (value: PayAction | null) => setPayment(value),
    [],
  );
  async function pay() {
    if (!payment || saving) return;
    setSaving(true);
    setError("");
    try {
      await saveProgress({
        answers,
        revision: Date.now(),
        email: email.trim().toLowerCase(),
        consent: true,
        event: "email_saved",
      });
      const signature = JSON.stringify({ answers, email, amount: ASTRO_MAP_PRICE });
      let attempt;
      try {
        attempt = JSON.parse(
          sessionStorage.getItem("ar_us_astro_map_checkout") || "null",
        );
      } catch {}
      if (!attempt || attempt.signature !== signature) {
        attempt = { signature, key: crypto.randomUUID() };
        sessionStorage.setItem(
          "ar_us_astro_map_checkout",
          JSON.stringify(attempt),
        );
      }
      window.location.assign(await payment.pay(email, attempt.key));
    } catch (e) {
      trackMapEvent("checkout_error");
      setError(
        e instanceof Error ? e.message : "Payment could not be completed.",
      );
      setSaving(false);
    }
  }
  const back = () => {
    if (analyzing) {
      setAnalyzing(false);
      return;
    }
    if (page === "quiz") {
      if (stepIndex) go(`quiz?step=${stepIndex - 1}`);
      else go("review");
    } else if (page === "review") router.push(ASTRO_MAP_PATH);
    else if (page === "email") go(`quiz?step=${quizSteps.length - 1}`);
    else if (offer) go("promo-code");
    else go("email");
  };
  const value = answers[step.id];
  let canContinue = step.kind === "info" || Boolean(value);
  if (step.kind === "date") {
    const d = String(value || ""),
      date = new Date(d + "T12:00:00Z"),
      adult = new Date();
    adult.setFullYear(adult.getFullYear() - 18);
    canContinue =
      /^\d{4}-\d{2}-\d{2}$/.test(d) &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === d &&
      date <= adult &&
      date.getFullYear() >= 1900;
  }
  if (step.kind === "place")
    canContinue = typeof value === "string" && value.trim().length > 0;
  if (step.kind === "multi")
    canContinue = Array.isArray(value) && value.length > 0 && value.length <= 3;
  return (
    <div className={styles.app}>
      {offer && <OfferMessages />}
      <header className={styles.header}>
        <div>
          {page !== "welcome" && page !== "payment" && !analyzing && (
            <button
              type="button"
              aria-label="Go back"
              onClick={back}
              className={styles.back}
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <a href={ASTRO_MAP_PATH} className={styles.brand}>
            astrorekha<span>✦</span>
          </a>
          {(offer || page === "promo-code") && email && (
            <span className={styles.account}>
              <Mail size={14} />
              {email}
            </span>
          )}
        </div>
        {page === "quiz" && !analyzing && step.id !== "planetInsight" && (
          <div
            className={styles.progress}
            role="progressbar"
            aria-label="Quiz progress"
            aria-valuemin={0}
            aria-valuemax={quizSteps.length}
            aria-valuenow={stepIndex + 1}
          >
            <span
              style={{
                width: `${((stepIndex + 1) / quizSteps.length) * 100}%`,
              }}
            />
          </div>
        )}
      </header>
      {page === "welcome" && (
        <>
          <main className={styles.welcome}>
            <div className={styles.hero}>
              <div className={styles.heroCopy}>
                <h1 ref={heading} tabIndex={-1}>
                  Find places <br />
                  aligned with you
                  <br />
                  in just 3 minutes
                </h1>
                <div className={styles.benefits}>
                  <span>
                    <Clock3 />
                    3-min quiz
                  </span>
                  <span>
                    <Map />
                    Map your lines
                  </span>
                  <span>
                    <Compass />
                    Personalized guide
                  </span>
                </div>
                <button className={styles.primary} onClick={() => go("review")}>
                  Let’s begin
                </button>
              </div>
              <Globe />
            </div>
            <div className={styles.welcomeBottom}>
              <div className={styles.assurances}>
                <span>MADE FOR YOUR JOURNEY</span>
                <span>Love</span>
                <span>Career</span>
                <span>Inner peace</span>
                <span>Life purpose</span>
              </div>
              <Legal />
            </div>
          </main>
          <Footer />
        </>
      )}
      {page === "review" && (
        <main className={`${styles.review} ${styles.enter}`}>
          <IntroMap />
          <h1 ref={heading} tabIndex={-1}>
            Some places suit you
            <br />
            more than others
          </h1>
          <ul
            className={styles.introLines}
            aria-label="What planetary lines can reveal"
          >
            {[
              {
                id: "venus",
                name: "Venus",
                detail: "Places that bring you love",
              },
              {
                id: "moon",
                name: "Moon",
                detail: "Places that feel like home",
              },
              {
                id: "jupiter",
                name: "Jupiter",
                detail: "Places that bring luck",
              },
              {
                id: "sun",
                name: "Sun",
                detail: "Places to shine and feel confident",
              },
            ].map((line) => (
              <li key={line.id} className={styles[`intro${line.name}`]}>
                <span className={styles.introPlanet}>
                  <Planet kind={line.id} />
                </span>
                <strong>{line.name} line</strong>
                <span>{line.detail}</span>
              </li>
            ))}
          </ul>
          <div className={styles.introContinue}>
            <p>Let’s see where happiness awaits</p>
            <button className={styles.primary} onClick={() => go("quiz")}>
              Continue
            </button>
          </div>
          <p className={styles.introFootnote}>
            Your birth chart. A world of possibilities.
          </p>
        </main>
      )}
      {page === "quiz" && hydrated && !analyzing && (
        <main
          key={step.id}
          className={step.id === "planetInsight" ? styles.enter : `${styles.quiz} ${step.id === "goals" ? styles.goalsQuiz : ""} ${step.kind === "info" && !step.illustration ? styles.infoQuiz : ""} ${styles.enter}`}
        >
          {step.id === "planetInsight" ? (
            <PlanetInsight headingRef={heading} description={step.subtitle!} onContinue={() => void next()} />
          ) : step.illustration ? (
            <AnimatedInsight
              illustration={step.illustration}
              headingRef={heading}
              title={step.title}
              subtitle={step.subtitle}
              onContinue={() => void next()}
            />
          ) : step.kind === "info" ? (
            <>
              <div className={styles.infoCopy}>
                <p className={styles.eyebrow}>YOUR WORLD, YOUR POSSIBILITIES</p>
                <h1 ref={heading} tabIndex={-1}>
                  {step.title}
                </h1>
                <p>{step.subtitle}</p>
                <button className={styles.primary} onClick={() => void next()}>
                  Continue
                </button>
              </div>
              <Planet kind={step.art} className={styles.infoPlanet} />
            </>
          ) : (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {step.title}
              </h1>
              {step.subtitle && (
                <p className={styles.subtitle}>{step.subtitle}</p>
              )}
              {step.statement && (
                <blockquote className={styles.statement}>
                  <span className={styles.quoteMark} aria-hidden="true">
                    “
                  </span>
                  <p>“{step.statement}”</p>
                </blockquote>
              )}
              {step.id === "gender" ? (
                <div className={styles.genderOptions}>
                  {step.options!.map((option) => (
                    <button
                      key={option}
                      onClick={() => void next(option)}
                      aria-pressed={value === option}
                    >
                      <Avatar female={option === "Female"} />
                      <span>{option}</span>
                    </button>
                  ))}
                </div>
              ) : step.id === "element" ? (
                <div className={styles.elementOptions}>
                  {step.options!.map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => void next(option)}
                      aria-pressed={value === option}
                    >
                      <ElementArt element={option} />
                      <span>{option}</span>
                    </button>
                  ))}
                </div>
              ) : step.kind === "scale" ? (
                <>
                  <div className={styles.scale}>
                    {step.options!.map((option, i) => (
                      <button
                        key={option}
                        onClick={() => void next(option)}
                        aria-label={`${i + 1} — ${option}`}
                        aria-pressed={value === option}
                      >
                        <span>{i + 1}</span>
                      </button>
                    ))}
                  </div>
                  <div className={styles.scaleLabels}>
                    <span>
                      Strongly
                      <br />
                      disagree
                    </span>
                    <span>
                      Strongly
                      <br />
                      agree
                    </span>
                  </div>
                </>
              ) : step.options ? (
                <div
                  className={`${styles.options} ${step.id === "goals" ? styles.goalOptions : ""}`}
                >
                  {step.options.map((option, i) => {
                    const selected = Array.isArray(value)
                      ? value.includes(option)
                      : value === option;
                    const goalIcon =
                      step.id === "goals" ? goalIcons[i] : undefined;
                    return (
                      <button
                        key={option}
                        aria-pressed={selected}
                        disabled={
                          step.kind === "multi" &&
                          Array.isArray(value) &&
                          value.length >= 3 &&
                          !selected
                        }
                        onClick={() => {
                          if (step.kind === "multi") {
                            const current = Array.isArray(value) ? value : [];
                            update(
                              selected
                                ? current.filter((v) => v !== option)
                                : current.length < 3
                                  ? [...current, option]
                                  : current,
                            );
                          } else void next(option);
                        }}
                      >
                        {goalIcon ? (
                          <goalIcon.Icon
                            size={23}
                            color={goalIcon.color}
                            aria-hidden="true"
                            className={styles.goalIcon}
                          />
                        ) : (
                          <span className={styles.optionIcon}>
                            {icons[i % icons.length]}
                          </span>
                        )}
                        <span>{option}</span>
                        {step.kind === "multi" ? (
                          <span
                            className={`${styles.checkbox} ${selected ? styles.checked : ""}`}
                          >
                            {selected && <Check size={14} />}
                          </span>
                        ) : (
                          <ArrowRight size={17} className={styles.chevron} />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : step.kind === "date" ? (
                <>
                  <ZodiacPreview birthDate={String(value || "")} />
                  <label className={styles.fieldLabel} htmlFor="birth-date">
                    Birth date
                  </label>
                  <BirthDateInput
                    value={String(value || "")}
                    onChange={update}
                  />
                </>
              ) : step.kind === "place" ? (
                <>
                  <PlaceInput value={String(value || "")} onChange={update} />
                  <p className={styles.hint}>
                    <ShieldCheck size={15} />
                    Your birth details are used to prepare your report.
                  </p>
                </>
              ) : null}
              {(!step.options || step.kind === "multi") && (
                <button
                  className={styles.primary}
                  disabled={!canContinue}
                  onClick={() => void next()}
                >
                  Continue
                </button>
              )}
            </>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
        </main>
      )}
      {page === "quiz" && analyzing && (
        <GuidePreparation
          onReflection={(key, value) => setAnswers((current) => ({ ...current, [key]: value }))}
          onComplete={() => void finishAnalysis()}
          saving={saving}
          error={error}
        />
      )}
      {page === "email" && hydrated && (
        <main className={`${styles.emailPage} ${styles.enter}`}>
          <div className={styles.emailPanel}>
            <section>
              <h1 ref={heading} tabIndex={-1}>
                Your Cosmic Journey is ready!
              </h1>
              <div className={styles.mapPreview}>
                <Image
                  src="/astro-map/map-preview.svg"
                  alt="Blurred illustrative map with planetary lines"
                  width={800}
                  height={500}
                  unoptimized
                />
              </div>
            </section>
            <form onSubmit={submitEmail}>
              <h2>
                Where should we <br />
                send your map?
              </h2>
              <label className={styles.srOnly} htmlFor="report-email">
                Email
              </label>
              <input
                id="report-email"
                required
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <label className={styles.consent}>
                <input
                  required
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  I accept the{" "}
                  <a
                    href="/Terms/terms-of-service.html"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Terms & Conditions
                  </a>{" "}
                  and{" "}
                  <a
                    href="/Terms/privacy-policy.html"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Privacy Policy
                  </a>
                </span>
              </label>
              <button
                className={styles.primary}
                disabled={saving || !consent || !email}
              >
                {saving ? "Saving…" : "Continue"}
              </button>
              <p className={styles.hint}>
                <ShieldCheck size={19} />
                Your report is delivered by email after purchase.
              </p>
              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}
            </form>
          </div>
        </main>
      )}
      {page === "promo-code" && hydrated && (
        <PromoPage headingRef={heading} onContinue={() => go("offer")} />
      )}
      {offer && hydrated && (
        <>
          <OfferCountdown />
          <main className={styles.offer}>
            <section className={styles.hero}>
              <div className={styles.heroCopy}>
                <h1 ref={heading} tabIndex={-1}>
                  Your world.
                  <br />
                  <em>Your possibilities.</em>
                </h1>
                <p className={styles.offerLead}>
                  Discover where you could feel more at home, more connected,
                  and more yourself.
                </p>
                <div className={styles.offerPoints}>
                  <p>
                    <Compass />
                    Planetary lines based on your birth details
                  </p>
                  <p>
                    <Mail />A personal report delivered to your inbox
                  </p>
                </div>
                <a href="#checkout" className={styles.primary}>
                  Show Me Where I Belong
                </a>
              </div>
              <Globe locked fixedLabels />
            </section>
            <JourneyStrip />
            <section className={styles.planetSection}>
              <h2>Discover Your Planetary Lines</h2>
              <p>These are the key energies that shape your ideal locations</p>
              <PlanetCards />
            </section>
            <section id="checkout" className={styles.checkoutSection}>
              <h2>Find the places that speak to you</h2>
              <div className={styles.checkoutGrid}>
                <section className={styles.trustPanel}>
                  <div className={styles.softBanner}>
                    <Sparkles size={20} />A guide created around your birth
                    details
                  </div>
                  <h3>YOUR PERSONAL ASTROCARTOGRAPHY GUIDE</h3>
                  {[
                    {
                      Icon: Map,
                      title: "Your planetary map",
                      text: "Explore planetary lines across the globe, with explanations of what each line represents.",
                    },
                    {
                      Icon: Sparkles,
                      title: "Astrology-driven insights",
                      text: "Understand the themes of love, career, home, and personal growth in your map.",
                    },
                    {
                      Icon: Compass,
                      title: "Personalized location guidance",
                      text: "A personalized PDF report shaped by your birth information and the goals you shared.",
                    },
                    {
                      Icon: Mail,
                      title: "Delivered by email",
                      text: "Receive your report within 24 hours of payment. Download it and keep it.",
                    },
                  ].map(({ Icon, title, text }) => (
                    <div className={styles.trustItem} key={title}>
                      <span>
                        <Icon size={21} />
                      </span>
                      <div>
                        <h4>{title}</h4>
                        <p>{text}</p>
                      </div>
                    </div>
                  ))}
                </section>
                <section
                  className={styles.paymentPanel}
                  aria-label="Astro Map checkout"
                >
                  <CheckoutSummary />
                  <button
                    type="button"
                    className={styles.cardPaymentButton}
                    aria-expanded={cardPaymentOpen}
                    aria-controls="astro-map-card-payment"
                    onClick={() => setCardPaymentOpen((open) => !open)}
                  >
                    <CreditCard size={23} /> Credit or debit card
                  </button>
                  {cardPaymentOpen && (
                    <div id="astro-map-card-payment">
                      <div className={styles.emailSummary}>
                        <Mail size={15} />
                        <span>{email}</span>
                        <button
                          className={styles.textButton}
                          onClick={() => go("email")}
                        >
                          Edit
                        </button>
                      </div>
                      <StripeFields onChange={paymentChange} />
                      <label className={styles.consent}>
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                        />
                        <span>
                          I agree to the{" "}
                          <a
                            href="/Terms/terms-of-service.html"
                            target="_blank"
                            rel="noreferrer"
                          >
                            Terms
                          </a>{" "}
                          and{" "}
                          <a
                            href="/Terms/money-back-policy.html"
                            target="_blank"
                            rel="noreferrer"
                          >
                            Refund Policy
                          </a>
                          .
                        </span>
                      </label>
                      <button
                        className={styles.primary}
                        disabled={!payment?.ready || saving || !consent || !live}
                        onClick={() => void pay()}
                      >
                        {saving
                          ? "Processing securely…"
                          : `Get My Astro Map — ${money(ASTRO_MAP_PRICE)}`}
                      </button>
                      {!live && (
                        <p className={styles.hint}>
                          Preview checkout. Payments are available on the live
                          website after release.
                        </p>
                      )}
                      {error && (
                        <p role="alert" className={styles.error}>
                          {error}
                        </p>
                      )}
                      <p className={styles.secure}>
                        <LockKeyhole size={14} />
                        Secure payment powered by Stripe
                      </p>
                    </div>
                  )}
                </section>
              </div>
            </section>
            <WhyAstroRekha />
            <section className={styles.faq}>
              <h2>Frequently Asked Questions</h2>
              {[
                [
                  "How soon can I expect to receive my map and reading?",
                  "Your map and reading arrive within 24 hours. Every planetary line is calculated from your exact birth details.",
                ],
                [
                  "What does my map include?",
                  "Your map includes a detailed visualization of your planetary lines across the world, created based on your exact birth details and designed to show the locations most aligned with your goals. Along with the map, you'll receive location insights about where you'll thrive in love, career, and life purpose, providing deeper guidance into your ideal destinations.",
                ],
                [
                  "Will I need to move to benefit from my map?",
                  "Many users have found incredible value in understanding their power locations without relocating immediately. While the map is based on your birth chart and planetary alignment, it's also a guide to help you make informed decisions about travel, relocation, and life planning. It opens your mind to new possibilities!",
                ],
                [
                  "What can I expect from the service?",
                  "Our service provides a personalized experience where you'll receive a detailed astrocartography map created using your exact birth details. Along with the map, you'll get location insights offering meaningful guidance about where you'll thrive and what makes each place special.",
                ],
                [
                  "Is this a subscription?",
                  `No. Your ${money(ASTRO_MAP_PRICE)} payment is a one-time purchase of your personalized Astro Map PDF report. There are no recurring charges, subscription fees, or renewals. Once your report arrives by email, you can download it and keep it to revisit whenever you like. You don't need to renew or cancel anything.`,
                ],
              ].map(([q, a], i) => (
                <details key={q} open={i === 0}>
                  <summary>
                    {q}
                    <ChevronDown className={styles.faqChevron} aria-hidden="true" />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </section>
          </main>
          <Footer />
          {!checkoutVisible && (
            <a className={styles.mobileCta} href="#checkout">
              Show Me Where I Belong <ArrowRight size={17} />
            </a>
          )}
        </>
      )}
      {page === "payment" && <Receipt />}
      {!hydrated &&
        page !== "welcome" &&
        page !== "review" &&
        page !== "payment" && (
          <p className={styles.loading} role="status">
            Loading your journey…
          </p>
        )}
    </div>
  );
}
function Receipt() {
  const params = useSearchParams(),
    id = params.get("order") || "",
    [data, setData] = useState<{
      status: string;
      amount: number;
      deliveryDueAt: string;
      reportStatus: string;
      refundedCents: number;
    } | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>,
      tries = 0;
    const controller = new AbortController();
    async function check() {
      try {
        const r = await fetch(
          `/api/us/astro-map/payment/status?order=${encodeURIComponent(id)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const value = await r.json();
        if (!r.ok) throw new Error(value.error || "Unable to check payment.");
        if (!active) return;
        setData(value);
        setError("");
        if (
          value.status !== "paid" &&
          value.status !== "failed" &&
          ++tries < 12
        )
          timer = setTimeout(check, 5000);
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : "Unable to check payment.");
      }
    }
    void check();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, retry]);
  const paid = data?.status === "paid";
  return (
    <main className={styles.receipt}>
      <div className={styles.receiptIcon}>
        {paid ? <Check size={36} /> : <Clock3 size={36} />}
      </div>
      <h1>
        {paid
          ? "Your Astro Map journey has begun"
          : data?.status === "failed"
            ? "Your payment wasn’t completed"
            : "Checking your payment"}
      </h1>
      {paid ? (
        <>
          <p>Thank you. Your {money(data.amount)} payment is confirmed.</p>
          <p>
            {data.refundedCents > 0
              ? "A refund has been recorded for this order. Contact us with any questions."
              : data.reportStatus === "delivered"
                ? "Your Astro Map report has been delivered to your email."
                : data.reportStatus === "accepted"
                  ? "Your report email has been sent. Please check your inbox and spam folder."
                  : `Your personalized report will arrive by email within 24 hours${data.deliveryDueAt ? ` (by ${new Date(data.deliveryDueAt).toLocaleString("en-US")})` : ""}.`}
          </p>
          <p>
            Your order confirmation and payment receipt will also be emailed to
            you.
          </p>
        </>
      ) : (
        <>
          <p>
            Payment is confirmed securely with Stripe. You can safely check
            again.
          </p>
          <button
            className={styles.primary}
            onClick={() => setRetry((n) => n + 1)}
          >
            Check payment status
          </button>
          {data?.status === "failed" && (
            <a
              className={styles.textButton}
              href={`${ASTRO_MAP_PATH}/checkout`}
              onClick={() =>
                sessionStorage.removeItem("ar_us_astro_map_checkout")
              }
            >
              Return to checkout
            </a>
          )}
        </>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <p className={styles.orderReference}>Order reference: {id}</p>
      <p>
        <a href="mailto:team@astrorekha.com">Contact support</a>
      </p>
    </main>
  );
}
