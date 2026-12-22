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
  ASTRO_MAP_PLANS,
  getMapPlan,
  type MapPlan,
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
import { OfferCountdown, OfferMessages } from "./offer-banner";
import { JourneyStrip } from "./journey-strip";
import { PlanetCards } from "./planet-cards";
import { CheckoutSummary } from "./checkout-summary";
import { WhyAstroRekha } from "./why-astrorekha";
import { OrderReceipt } from "./order-receipt";
import { StripeFields, type PayAction } from "./stripe-fields";
import styles from "./astro-map.module.css";
import { ASTRO_MAP_SUPPORT_EMAIL, astroMapLegalUrl } from "@/lib/astro-map/legal";

import { saveMapProgress as saveProgress, trackMapEvent, newMapEventId } from "@/lib/astro-map/tracking-client";

const DEFAULT_PLAN = getMapPlan("complete") ?? ASTRO_MAP_PLANS[0];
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
      <a href={astroMapLegalUrl("terms")} target="_blank" rel="noreferrer">
        Terms & Conditions
      </a>{" "}
      and{" "}
      <a href={astroMapLegalUrl("privacy")} target="_blank" rel="noreferrer">
        Privacy Policy
      </a>
      . Have a question? Reach our support team{" "}
      <a href={`mailto:${ASTRO_MAP_SUPPORT_EMAIL}`}>here</a>.<br />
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
        <a href={`${astroMapLegalUrl("contact")}#support`} target="_blank" rel="noopener noreferrer">Contact us</a>
        <a href={`${astroMapLegalUrl("contact")}#business`} target="_blank" rel="noopener noreferrer">Business information</a>
      </div>
      <div>
        <h3>Legal information</h3>
        <a href={astroMapLegalUrl("terms")} target="_blank" rel="noopener noreferrer">Terms & Conditions</a>
        <a href={astroMapLegalUrl("refunds")} target="_blank" rel="noopener noreferrer">Refund policy</a>
        <a href={astroMapLegalUrl("privacy")} target="_blank" rel="noopener noreferrer">Privacy policy</a>
        <a href={astroMapLegalUrl("billing")} target="_blank" rel="noopener noreferrer">Billing & payments</a>
        <a href={astroMapLegalUrl("delivery")} target="_blank" rel="noopener noreferrer">Delivery policy</a>
        <a href={astroMapLegalUrl("cookies")} target="_blank" rel="noopener noreferrer">Cookies & tracking</a>
      </div>
      <p className={styles.footerNote}>
        Astrological readings are for entertainment and self-reflection. ©{" "}
        {new Date().getFullYear()} AstroRekha. All rights reserved.
      </p>
    </footer>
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
    preview = process.env.NODE_ENV === "development" && page === "offer" && params.get("preview") === "pricing",
    [plan, setPlan] = useState<MapPlan>(DEFAULT_PLAN),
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
      if (!preview && saved && saved.savedAt > Date.now() - 7 * 86400000) {
        setPlan(getMapPlan(saved.plan) ?? DEFAULT_PLAN);
        setAnswers(sanitizeAnswers(saved.answers));
        setEmail(typeof saved.email === "string" ? saved.email : "");
      }
    } catch {}
    setHydrated(true);
  }, [preview]);
  useEffect(() => {
    if (!hydrated || preview) return;
    try {
      sessionStorage.setItem(
        STORAGE,
        JSON.stringify({ answers, email, plan: plan.id, savedAt: Date.now() }),
      );
    } catch {}
  }, [answers, email, hydrated, preview, plan.id]);
  useEffect(() => {
    if (!hydrated || preview) return;
    const event =
      page === "welcome"
        ? "landing"
        : page === "quiz"
          ? "quiz_started"
          : offer
            ? "offer"
            : undefined;
    if (event) void saveProgress({ event }).catch(() => {});
  }, [page, hydrated, offer, preview]);
  const lastTrackedPage = useRef("");
  useEffect(() => {
    const key = `${page}:${stepIndex}`;
    if (preview || !hydrated || lastTrackedPage.current === key) return;
    lastTrackedPage.current = key;
    if (page === "payment") return;
    trackMapEvent("page_view", { step: page === "quiz" ? quizSteps[stepIndex]?.id : undefined, eventKey: newMapEventId() });
  }, [page, stepIndex, hydrated, preview]);
  useEffect(() => {
    setError("");
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page, stepIndex]);
  useEffect(() => {
    if (
      hydrated && !preview &&
      ["email", "offer", "checkout"].includes(page) &&
      !completeAnswers(answersRef.current)
    )
      router.replace(`${ASTRO_MAP_PATH}/quiz`);
  }, [hydrated, page, router, preview]);
  useEffect(() => {
    if (!offer || !hydrated) return;
    const panel = document.getElementById("checkout");
    if (!panel) return;
    if (preview) {
      const target = window.matchMedia("(max-width: 700px)").matches
        ? document.getElementById("package-selection")
        : panel;
      target?.scrollIntoView({ block: "center" });
    }
    const observer = new IntersectionObserver(([entry]) =>
      setCheckoutVisible(entry.isIntersecting),
    );
    observer.observe(panel);
    return () => observer.disconnect();
  }, [offer, hydrated, preview]);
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
      go("offer");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save your details.");
    } finally {
      setSaving(false);
    }
  }
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (offer && cardPaymentOpen && !preview && !checkoutTracked.current) {
      checkoutTracked.current = true;
      trackMapEvent("checkout_view", { plan: plan.id });
    }
  }, [offer, cardPaymentOpen, preview, plan.id]);
  const paymentChange = useCallback(
    (value: PayAction | null) => setPayment(value),
    [],
  );
  async function pay() {
    if (!payment?.ready || !consent || saving || preview || !live) return;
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
      const signature = JSON.stringify({ answers, email, plan: plan.id, amount: plan.price });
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
          {offer && email && (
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
                      <Image
                        src={`/astro-map/gender-${option.toLowerCase()}.svg`}
                        alt=""
                        width={140}
                        height={140}
                        unoptimized
                      />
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
                    href={astroMapLegalUrl("terms")}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Terms & Conditions
                  </a>{" "}
                  and acknowledge the{" "}
                  <a
                    href={astroMapLegalUrl("privacy")}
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
                Your order is delivered by email after purchase.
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
                    <Mail />Personalized guidance delivered to your inbox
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
                      text: "Receive your selected package within 24 hours of confirming your details after payment. Every PDF is yours to keep.",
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
                  id="package-selection"
                  className={styles.paymentPanel}
                  aria-label="Astro Map checkout"
                >
                  <CheckoutSummary
                    plan={plan}
                    disabled={saving}
                    onSelect={(next) => {
                      setPayment(null);
                      setConsent(false);
                      setError("");
                      setPlan(next);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.cardPaymentButton}
                    disabled={saving}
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
                      {!preview && <StripeFields key={plan.id} plan={plan} onChange={paymentChange} />}
                      <label className={styles.consent}>
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                        />
                        <span>
                          I agree to the{" "}
                          <a
                            href={astroMapLegalUrl("terms")}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Terms
                          </a>{" "}
                          and{" "}
                          <a
                            href={astroMapLegalUrl("refunds")}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Refund Policy
                          </a>, including the{" "}
                          <a href={astroMapLegalUrl("billing")} target="_blank" rel="noreferrer">Billing Terms</a>{" "}
                          and{" "}<a href={astroMapLegalUrl("delivery")} target="_blank" rel="noreferrer">Delivery Policy</a>.
                        </span>
                      </label>
                      <button
                        className={styles.primary}
                        disabled={!payment?.ready || saving || !consent || !live}
                        onClick={() => void pay()}
                      >
                        {saving
                          ? "Processing securely…"
                          : `Get My Astro Map — ${money(plan.price)}`}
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
                  "Your map and reading arrive within 24 hours after payment and confirmation of your details. Your planetary lines are calculated from the birth details you confirm. If your birth time is unknown, time-sensitive results are approximate.",
                ],
                [
                  "What does my map include?",
                  "Your map includes a detailed visualization of your planetary lines across the world, created based on your confirmed birth details and designed to show the locations most aligned with your goals. Along with the map, you'll receive location insights about where you'll thrive in love, career, and life purpose, providing deeper guidance into your ideal destinations.",
                ],
                [
                  "Will I need to move to benefit from my map?",
                  "Many users have found incredible value in understanding their power locations without relocating immediately. While the map is based on your birth chart and planetary alignment, it's also a guide to help you make informed decisions about travel, relocation, and life planning. It opens your mind to new possibilities!",
                ],
                [
                  "What can I expect from the service?",
                  "Our service provides a personalized experience where you'll receive a detailed astrocartography map created using your confirmed birth details. Along with the map, you'll get location insights offering meaningful guidance about where you'll thrive and what makes each place special.",
                ],
                [
                  "Is this a subscription?",
                  `No. You pay once for your selected package. There are no recurring charges, subscription fees, or renewals. You can download and keep every PDF in your package. You don't need to renew or cancel anything.`,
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
      {page === "payment" && <OrderReceipt />}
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
