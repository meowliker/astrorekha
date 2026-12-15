"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DEFAULT_US_PLACE } from "@/lib/astro-map/location-default";
import styles from "./astro-map.module.css";

type Place = { name: string; detail: string; label: string };
type SearchResult = { query: string; options: Place[]; failed: boolean };

export function PlaceInput({ value, onChange, autoDetect = true }: { value: string; onChange: (value: string) => void; autoDetect?: boolean }) {
  const [query, setQuery] = useState(value.trim());
  const [result, setResult] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const cache = useRef(new Map<string, SearchResult>());
  const edited = useRef(Boolean(value.trim()));
  const onChangeRef = useRef(onChange);
  const current = result?.query === query ? result : null;
  const options = current?.options || [];
  const expanded = open && query.length >= 2 && current !== null;

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  useEffect(() => {
    if (!autoDetect || edited.current) return;
    let cancelled = false;
    const controller = new AbortController();
    const applyDefault = (place: string) => {
      if (cancelled || edited.current) return;
      onChangeRef.current(place);
      setQuery(place);
    };
    applyDefault(DEFAULT_US_PLACE);
    const timeout = setTimeout(() => controller.abort(), 3500);
    void (async () => {
      try {
        const response = await fetch("/api/us/astro-map/location", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (data.source === "detected" && typeof data.place === "string" && data.place.trim()) applyDefault(data.place);
      } catch {
        // The US default remains in place when location is unavailable.
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
  }, [autoDetect]);

  useEffect(() => {
    if (query.length < 2) return;
    const cached = cache.current.get(query);
    if (cached) { setResult(cached); return; }
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.split(",")[0].trim())}&count=20&language=en&format=json`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Place search unavailable");
        const data = await response.json();
        if (cancelled) return;
        const seen = new Set<string>();
        const places: Place[] = [];
        for (const item of data.results || []) {
          if (typeof item.name !== "string") continue;
          const detail = [...new Set([item.admin1, item.country].filter((part): part is string => typeof part === "string" && part.length > 0))].join(", ");
          const label = [item.name, detail].filter(Boolean).join(", ");
          if (seen.has(label)) continue;
          seen.add(label);
          places.push({ name: item.name, detail, label });
        }
        const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const searchName = normalize(query.split(",")[0].trim());
        const rank = (place: Place) => {
          const name = normalize(place.name);
          return name === searchName ? 0 : name.startsWith(searchName) ? 1 : 2;
        };
        places.sort((a, b) => rank(a) - rank(b));
        const next = { query, options: places, failed: false };
        // Keep repeated searches fast without retaining an unbounded typing history.
        if (cache.current.size >= 30) cache.current.clear();
        cache.current.set(query, next);
        setResult(next);
      } catch {
        if (!cancelled) setResult({ query, options: [], failed: true });
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [query]);

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(place: Place) {
    edited.current = true;
    onChange(place.label);
    setQuery(place.label);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className={styles.placeField} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <label className={styles.srOnly} htmlFor="birth-place">Place of birth</label>
      <div className={styles.placeControl}>
        <input
          ref={input}
          id="birth-place"
          autoComplete="off"
          placeholder="City, state, country"
          value={value}
          onChange={(event) => {
            edited.current = true;
            onChange(event.target.value);
            setQuery(event.target.value.trim());
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => { setQuery(value.trim()); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) { event.stopPropagation(); event.preventDefault(); setOpen(false); setActive(-1); }
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) {
              event.preventDefault();
              setOpen(true);
              setActive((index) => event.key === "ArrowDown" ? (index + 1) % options.length : (index <= 0 ? options.length : index) - 1);
            }
            if (event.key === "Enter" && expanded && active >= 0) {
              event.preventDefault();
              choose(options[active]);
            }
          }}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? "place-options" : undefined}
          aria-activedescendant={expanded && active >= 0 ? `place-option-${active}` : undefined}
        />
        <button
          type="button"
          className={styles.placeToggle}
          aria-label={expanded ? "Hide place suggestions" : "Show place suggestions"}
          aria-expanded={expanded}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const next = !open;
            input.current?.focus();
            setOpen(next);
          }}
        ><ChevronDown size={18} style={{ transform: expanded ? "rotate(180deg)" : undefined }} /></button>
      </div>
      {expanded && (
        <ul ref={list} id="place-options" role="listbox" className={styles.suggestions} aria-label="Place suggestions">
          {options.map((place, index) => (
            <li key={place.label} role="presentation">
              <button
                id={`place-option-${index}`}
                type="button"
                role="option"
                aria-selected={active === index}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(place)}
              >
                <span className={styles.placeName}>{place.name}</span>
                {place.detail && <span className={styles.placeDetail}>, {place.detail}</span>}
              </button>
            </li>
          ))}
          {options.length === 0 && (
            <li role="presentation" className={styles.placeMessage}>
              {current?.failed ? "Suggestions are unavailable. You can enter your city, state, and country." : "No matching places. Try a nearby city or add the state or country."}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
