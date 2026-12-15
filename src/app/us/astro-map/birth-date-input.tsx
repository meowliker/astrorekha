"use client";

import { Fragment, useRef, useState } from "react";
import { birthDatePartsToIso, editBirthDatePart, type BirthDateParts } from "@/lib/astro-map/birth-date-input";
import styles from "./birth-date-input.module.css";

const placeholders = ["mm", "dd", "yyyy"];
const labels = ["Birth month", "Birth day", "Birth year"];

/** Separate editable sections keep the US date order and separators fixed. */
export function BirthDateInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [parts, setParts] = useState<BirthDateParts>(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? [match[2], match[3], match[1]] : ["", "", ""];
  });
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  function focus(index: number) {
    inputs.current[index]?.focus();
    inputs.current[index]?.select();
  }
  function commit(next: BirthDateParts) {
    setParts(next);
    onChange(birthDatePartsToIso(next));
  }

  return (
    <div className={styles.field} role="group" aria-label="Birth date">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <span className={styles.separator} aria-hidden="true">/</span>}
          <div className={styles.segment}>
            <input
              ref={(element) => { inputs.current[index] = element; }}
              id={index === 0 ? "birth-date" : undefined}
              aria-label={labels[index]}
              type="text"
              inputMode="numeric"
              autoComplete={["bday-month", "bday-day", "bday-year"][index]}
              placeholder={placeholders[index]}
              maxLength={placeholders[index].length}
              style={{ width: `${placeholders[index].length}ch` }}
              value={part}
              onChange={(event) => {
                const result = editBirthDatePart(parts, index, event.target.value);
                if (!result) return;
                commit(result.parts);
                if (result.focus !== index) focus(result.focus);
              }}
              onKeyDown={(event) => {
                if (event.key === "Backspace" && !part && index > 0) {
                  event.preventDefault();
                  const next: BirthDateParts = [...parts];
                  next[index - 1] = next[index - 1].slice(0, -1);
                  commit(next);
                  inputs.current[index - 1]?.focus();
                } else if ((event.key === "/" || event.key === "ArrowRight") && index < 2 && event.currentTarget.selectionStart === part.length) {
                  event.preventDefault();
                  focus(index + 1);
                } else if (event.key === "ArrowLeft" && index > 0 && event.currentTarget.selectionStart === 0) {
                  event.preventDefault();
                  focus(index - 1);
                }
              }}
              onPaste={(event) => {
                const text = event.clipboardData.getData("text").trim();
                const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
                if (!match) return;
                event.preventDefault();
                const next: BirthDateParts = [match[1].padStart(2, "0"), match[2].padStart(2, "0"), match[3]];
                if (birthDatePartsToIso(next)) { commit(next); focus(2); }
              }}
            />
            {part.length > 0 && part.length < placeholders[index].length && (
              <span className={styles.mask} aria-hidden="true">
                <span className={styles.entered}>{part}</span>{placeholders[index].slice(part.length)}
              </span>
            )}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
