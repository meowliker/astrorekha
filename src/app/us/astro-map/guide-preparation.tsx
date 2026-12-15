"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LockKeyhole } from "lucide-react";
import { preparationLimit, preparationPercent, preparationStages } from "@/lib/astro-map/preparation";
import common from "./astro-map.module.css";
import styles from "./guide-preparation.module.css";

function PreparationDialog({ children, label }: { children: ReactNode; label: string }) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <div className={styles.backdrop}>
      <section ref={dialog} className={styles.dialog} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []);
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (!first) { event.preventDefault(); return; }
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
            event.preventDefault(); last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first.focus();
          }
        }}>
        {children}
      </section>
    </div>
  );
}

export function GuidePreparation({ onReflection, onComplete, saving, error }: {
  onReflection: (key: string, value: string) => void;
  onComplete: () => void;
  saving: boolean;
  error: string;
}) {
  const [progress, setProgress] = useState(0);
  const [answered, setAnswered] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const limit = preparationLimit(answered);
  const questionOpen = answered < 2 && progress === limit;
  const complete = progress === 300;
  useEffect(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, []);
  useEffect(() => {
    if (questionOpen || complete) return;
    const timer = setInterval(() => setProgress((value) => Math.min(limit, value + 1)), 50);
    return () => clearInterval(timer);
  }, [limit, questionOpen, complete]);

  return (
    <main className={styles.page}>
      <div inert={questionOpen || complete}>
        <h1 ref={heading} tabIndex={-1}>Preparing your cosmic location guide...</h1>
        <div className={styles.stages}>
          {preparationStages.map((label, index) => {
            const percent = preparationPercent(progress, index);
            return (
              <div key={label} className={`${styles.stage} ${percent > 0 ? styles.active : ""}`}>
                <div className={styles.label}><span>{label}</span><span>{percent}%</span></div>
                <div className={styles.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                  <span style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {questionOpen && (
        <PreparationDialog key={answered} label="Your perspective">
          <h2>{answered === 0 ? "Do you believe the universe guides you to the right places?" : "Have you ever felt a location was ‘meant for you’?"}</h2>
          <div className={styles.actions}>
            {["No", "Yes"].map((value) => (
              <button key={value} className={value === "Yes" ? common.primary : common.secondary} onClick={() => {
                onReflection(`reflection${answered}`, value);
                setAnswered((current) => current + 1);
              }}>{value}</button>
            ))}
          </div>
        </PreparationDialog>
      )}
      {complete && (
        <PreparationDialog label="Important insight">
          <h2 className={styles.insightTitle}>IMPORTANT INSIGHT</h2>
          <p>Different planetary lines are associated with different opportunities and challenges. Your guide will help you explore these themes alongside the places and goals that matter to you.</p>
          <p className={styles.privacy}><LockKeyhole size={16} aria-hidden="true" /> Your birth details are used to prepare your guide.</p>
          <button className={`${common.primary} ${styles.finish}`} disabled={saving} onClick={onComplete}>{saving ? "Saving…" : "I Understand"}</button>
          {error && <p className={common.error} role="alert">{error}</p>}
        </PreparationDialog>
      )}
    </main>
  );
}
