"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  Compass,
  Gift,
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
  planets,
  quizSteps,
  sanitizeAnswers,
  type Answers,
} from "@/lib/astro-map/catalog";
import { Globe, Planet } from "./globe";
import { IntroMap } from "./intro-map";
import { StripeFields, type PayAction } from "./stripe-fields";
import styles from "./astro-map.module.css";

const STORAGE = "ar_us_astro_map_draft_v1";
let saveQueue: Promise<unknown> = Promise.resolve();
function saveProgress(body: Record<string, unknown>) {
  const next = saveQueue
    .catch(() => {})
    .then(async () => {
      const response = await fetch("/api/us/astro-map/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Unable to save progress.");
      }
    });
  saveQueue = next;
  return next;
}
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
function PlaceInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [options, setOptions] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (query.length < 2) {
      setOptions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      setFailed(false);
      try {
        const r = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=en&format=json`,
          { signal: controller.signal },
        );
        if (!r.ok) throw new Error();
        const data = await r.json();
        setOptions(
          (data.results || []).map(
            (x: { name: string; admin1?: string; country?: string }) =>
              [x.name, x.admin1, x.country].filter(Boolean).join(", "),
          ),
        );
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return (
    <div className={styles.placeField}>
      <label className={styles.srOnly} htmlFor="birth-place">
        Place of birth
      </label>
      <input
        id="birth-place"
        autoComplete="off"
        placeholder="City, state, country"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery(e.target.value);
        }}
        aria-expanded={options.length > 0}
        aria-controls="place-options"
        role="combobox"
      />
      {options.length > 0 && (
        <ul
          id="place-options"
          className={styles.suggestions}
          aria-label="Place suggestions"
        >
          {options.map((o, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => {
                  onChange(o);
                  setOptions([]);
                  setQuery("");
                }}
              >
                {o}
              </button>
            </li>
          ))}
        </ul>
      )}
      {busy && (
        <p role="status" className={styles.muted}>
          Finding places…
        </p>
      )}
      {failed && (
        <p className={styles.muted}>
          Suggestions are unavailable. You can type your city, state, and
          country.
        </p>
      )}
    </div>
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
    [analysis, setAnalysis] = useState(0),
    [analysisChoice, setAnalysisChoice] = useState(0),
    [payment, setPayment] = useState<PayAction | null>(null),
    [checkoutVisible, setCheckoutVisible] = useState(false);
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
    if (!analyzing) return;
    const timer = setInterval(
      () => setAnalysis((v) => Math.min(100, v + 2)),
      130,
    );
    return () => clearInterval(timer);
  }, [analyzing]);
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
      setAnalysis(0);
      setAnalysisChoice(0);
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
      const signature = JSON.stringify({ answers, email });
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
  if (step.kind === "name" || step.kind === "place")
    canContinue = typeof value === "string" && value.trim().length > 0;
  if (step.kind === "multi")
    canContinue = Array.isArray(value) && value.length > 0 && value.length <= 3;
  if (step.kind === "time")
    canContinue =
      value === "unknown" ||
      /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
  const maximumBirth = new Date();
  maximumBirth.setFullYear(maximumBirth.getFullYear() - 18);
  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <div>
          {page !== "welcome" && page !== "payment" && (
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
          {offer && (
            <span className={styles.account}>
              <Mail size={14} />
              {email}
            </span>
          )}
        </div>
        {page === "quiz" && !analyzing && (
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
          className={`${styles.quiz} ${step.kind === "info" ? styles.infoQuiz : ""} ${styles.enter}`}
        >
          {step.kind === "info" ? (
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
                  “{step.statement}”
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
                    <span>Strongly disagree</span>
                    <span>Strongly agree</span>
                  </div>
                </>
              ) : step.options ? (
                <div className={styles.options}>
                  {step.options.map((option, i) => {
                    const selected = Array.isArray(value)
                      ? value.includes(option)
                      : value === option;
                    return (
                      <button
                        key={option}
                        aria-pressed={selected}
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
                        <span className={styles.optionIcon}>
                          {icons[i % icons.length]}
                        </span>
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
                  <div className={styles.zodiac}>
                    <span>♑</span>
                    <strong>✧</strong>
                    <span>♓</span>
                  </div>
                  <label className={styles.fieldLabel} htmlFor="birth-date">
                    Birth date
                  </label>
                  <input
                    id="birth-date"
                    type="date"
                    min="1900-01-01"
                    max={maximumBirth.toISOString().slice(0, 10)}
                    value={String(value || "")}
                    onChange={(e) => update(e.target.value)}
                  />
                  <p className={styles.hint}>
                    You must be at least 18 to order.
                  </p>
                </>
              ) : step.kind === "place" ? (
                <>
                  <PlaceInput value={String(value || "")} onChange={update} />
                  <p className={styles.hint}>
                    <ShieldCheck size={15} />
                    Your birth details are used to prepare your report.
                  </p>
                </>
              ) : step.kind === "time" ? (
                <>
                  <label className={styles.fieldLabel} htmlFor="birth-time">
                    Local birth time
                  </label>
                  <input
                    id="birth-time"
                    type="time"
                    disabled={value === "unknown"}
                    value={value === "unknown" ? "" : String(value || "")}
                    onChange={(e) => update(e.target.value)}
                  />
                  <label className={styles.consent}>
                    <input
                      type="checkbox"
                      checked={value === "unknown"}
                      onChange={(e) =>
                        update(e.target.checked ? "unknown" : "")
                      }
                    />
                    I don’t know my birth time
                  </label>
                  {value === "unknown" && (
                    <p className={styles.hint}>
                      We’ll explain the limits of an approximate-time map in
                      your report. Exact lines depend on birth time.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <label className={styles.srOnly} htmlFor="first-name">
                    First name
                  </label>
                  <input
                    id="first-name"
                    autoComplete="given-name"
                    placeholder="Your first name"
                    maxLength={80}
                    value={String(value || "")}
                    onChange={(e) => update(e.target.value)}
                  />
                </>
              )}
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
        <main className={`${styles.analysis} ${styles.enter}`}>
          <h1 ref={heading} tabIndex={-1}>
            Preparing your cosmic location guide…
          </h1>
          {[
            "Organizing Your Birth Details",
            "Exploring Your Location Preferences",
            "Preparing Your Personal Guide",
          ].map((label, i) => (
            <div className={styles.analysisRow} key={label}>
              <div>
                <span>{label}</span>
                <span>
                  {Math.max(0, Math.min(100, (analysis - i * 33) * 3))}%
                </span>
              </div>
              <div className={styles.analysisBar}>
                <span
                  style={{
                    width: `${Math.max(0, Math.min(100, (analysis - i * 33) * 3))}%`,
                  }}
                />
              </div>
            </div>
          ))}
          <p className={styles.hint}>
            Your personalized report is generated automatically after purchase.
          </p>
          {((analysis >= 23 && analysisChoice === 0) ||
            (analysis >= 50 && analysisChoice === 1)) && (
            <div className={styles.modalBackdrop}>
              <section
                className={styles.modal}
                role="dialog"
                aria-modal="true"
                aria-label="Your perspective"
              >
                <h2>
                  {analysisChoice === 0
                    ? "Do you believe the universe guides you to the right places?"
                    : "Have you ever felt a location was “meant for you”?"}
                </h2>
                <div>
                  {["No", "Yes"].map((v) => (
                    <button
                      key={v}
                      className={
                        v === "Yes" ? styles.primary : styles.secondary
                      }
                      onClick={() => {
                        setAnswers((a) => ({
                          ...a,
                          [`reflection${analysisChoice}`]: v,
                        }));
                        setAnalysisChoice((n) => n + 1);
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}
          {analysis === 100 && analysisChoice >= 2 && (
            <div className={styles.modalBackdrop}>
              <section
                className={styles.modal}
                role="dialog"
                aria-modal="true"
                aria-label="Your guide"
              >
                <Compass size={38} />
                <p className={styles.eyebrow}>A NEW PERSPECTIVE</p>
                <h2>Your next chapter starts with possibility</h2>
                <p>
                  Explore the places that could support your goals,
                  relationships, and sense of home.
                </p>
                <button
                  className={styles.primary}
                  disabled={saving}
                  onClick={() => void finishAnalysis()}
                >
                  {saving ? "Saving…" : "Continue"}
                </button>
                {error && (
                  <p role="alert" className={styles.error}>
                    {error}
                  </p>
                )}
              </section>
            </div>
          )}
        </main>
      )}
      {page === "email" && hydrated && (
        <main className={`${styles.emailPage} ${styles.enter}`}>
          <div className={styles.emailPanel}>
            <section>
              <h1 ref={heading} tabIndex={-1}>
                Your Cosmic Map journey is ready!
              </h1>
              <div className={styles.mapPreview}>
                <Globe locked />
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
      {offer && hydrated && (
        <>
          <div className={styles.offerBanner}>
            <Gift size={17} />
            Your personalized Astro Map · {money(ASTRO_MAP_PRICE)} · One-time
            purchase
          </div>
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
              <Globe locked />
            </section>
            <section className={styles.planetSection}>
              <h2>Discover Your Planetary Lines</h2>
              <p>These are the key energies that shape your ideal locations</p>
              <div className={styles.planetTrack}>
                {planets.map((p) => (
                  <article key={p.id} className={styles.planetCard}>
                    <Planet kind={p.id} />
                    <span className={styles.lockBadge}>
                      <LockKeyhole size={16} />
                    </span>
                    <h3>{p.name.toUpperCase()} LINE</h3>
                    <p className={styles.planetTags}>{p.tags}</p>
                    <p>{p.text}</p>
                  </article>
                ))}
              </div>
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
                  <p className={styles.hint}>
                    If your birth time is unknown, your report will clearly
                    explain the limits of approximate-time location insights.
                  </p>
                </section>
                <section
                  className={styles.paymentPanel}
                  aria-label="Astro Map checkout"
                >
                  <div className={styles.checkoutBenefits}>
                    <p>
                      <Check />
                      Personalized Astro Map PDF
                    </p>
                    <p>
                      <Check />
                      Planetary line explanations
                    </p>
                    <p>
                      <Check />
                      Location insights for your goals
                    </p>
                  </div>
                  <div className={styles.softBanner}>
                    <Gift size={21} />
                    <div>
                      <strong>Your complete Astro Map report</strong>
                      <span>One payment. Yours to keep.</span>
                    </div>
                  </div>
                  <p className={styles.eyebrow}>YOUR SUMMARY</p>
                  <div className={styles.summaryLine}>
                    <span>Astrocartography report</span>
                    <strong>{money(ASTRO_MAP_PRICE)}</strong>
                  </div>
                  <div className={styles.summaryLine}>
                    <span>Email delivery</span>
                    <span>Included</span>
                  </div>
                  <div className={styles.total}>
                    <span>Due today (USD)</span>
                    <strong>{money(ASTRO_MAP_PRICE)}</strong>
                  </div>
                  <p className={styles.hint}>
                    One-time payment · No subscription
                  </p>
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
                </section>
              </div>
            </section>
            <section className={styles.faq}>
              <h2>Frequently Asked Questions</h2>
              {[
                [
                  "How soon can I expect to receive my map and reading?",
                  "Your personalized report arrives by email within 24 hours of payment. It is generated and emailed automatically after payment.",
                ],
                [
                  "What does my map include?",
                  "Your report includes your astrocartography map, explanations of planetary lines, and location insights for love, career, home, and personal growth.",
                ],
                [
                  "Will I need to move to benefit from my map?",
                  "No. Use the report for reflection, travel ideas, or exploring future possibilities at your own pace.",
                ],
                [
                  "What if I don’t know my birth time?",
                  "Choose “I don’t know my birth time” in the quiz. Your report will explain what can be explored and which location details remain uncertain without an exact time.",
                ],
                [
                  "Is this a subscription?",
                  "No. Your $37 payment is a one-time purchase of your personalized Astro Map PDF report.",
                ],
                [
                  "How can I get help with my order?",
                  "Email team@astrorekha.com with your order reference. We’ll help with payment questions or report delivery.",
                ],
              ].map(([q, a], i) => (
                <details key={q} open={i === 0}>
                  <summary>
                    {q}
                    <span>+</span>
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
