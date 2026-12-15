"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, LockKeyhole } from "lucide-react";
import { planets } from "@/lib/astro-map/catalog";
import styles from "./astro-map.module.css";

export function PlanetCards() {
  const viewport = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const moving = useRef(false);
  const pointer = useRef<number | null>(null);
  const [stride, setStride] = useState(0);
  const [pageSize, setPageSize] = useState(4);
  const [position, setPosition] = useState({ index: 0, animate: true });

  useEffect(() => {
    const target = viewport.current;
    if (!target) return;
    const resize = new ResizeObserver(() => {
      const card = target.querySelector("article");
      const track = target.firstElementChild;
      if (!card || !track) return;
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      const step = card.getBoundingClientRect().width + gap;
      setStride(step);
      setPageSize(Math.max(1, Math.floor((target.clientWidth + gap + 1) / step)));
    });
    resize.observe(target);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    const target = viewport.current;
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(target);
    const timer = window.setInterval(() => {
      if (visible && !document.hidden && !paused.current && !moving.current && !reduced.matches) {
        moving.current = true;
        setPosition((current) => ({ index: current.index + pageSize, animate: true }));
      }
    }, 9000);
    return () => { observer.disconnect(); window.clearInterval(timer); };
  }, [pageSize]);

  useEffect(() => {
    if (position.animate) return;
    const frame = requestAnimationFrame(() => {
      setPosition((current) => ({ ...current, animate: true }));
    });
    return () => cancelAnimationFrame(frame);
  }, [position.animate]);

  function advance(direction: number) {
    if (moving.current || (direction < 0 && position.index === 0)) return;
    moving.current = true;
    setPosition((current) => ({
      index: direction > 0 ? current.index + pageSize : Math.max(0, current.index - pageSize),
      animate: true,
    }));
  }

  return (
    <div
      className={styles.planetCarousel}
      onMouseEnter={() => { paused.current = true; }}
      onMouseLeave={() => { paused.current = false; }}
      onFocusCapture={() => { paused.current = true; }}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) paused.current = false; }}
    >
      <div
        ref={viewport}
        className={styles.planetViewport}
        role="region"
        aria-label="Planetary lines carousel"
        onPointerDown={(event) => { pointer.current = event.clientX; }}
        onPointerUp={(event) => {
          if (pointer.current !== null && Math.abs(event.clientX - pointer.current) > 40) {
            advance(event.clientX < pointer.current ? 1 : -1);
          }
          pointer.current = null;
        }}
        onPointerCancel={() => { pointer.current = null; }}
      >
        <div
          className={styles.planetTrack}
          style={{ transform: `translateX(${-position.index * stride}px)`, transition: position.animate ? undefined : "none" }}
          onTransitionEnd={(event) => {
            if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
            moving.current = false;
            if (position.index >= planets.length) {
              setPosition({ index: position.index % planets.length, animate: false });
            }
          }}
        >
          {[0, 1].flatMap((copy) => planets.map((planet) => (
            <article key={`${copy}-${planet.id}`} className={styles.planetCard} aria-hidden={copy === 1 ? true : undefined}>
              <div className={styles.planetCardArt}>
                <Image src={`/astro-map/planets/${planet.id}.webp`} alt="" width={1056} height={520} sizes="(max-width: 640px) 300px, 300px" draggable={false} />
                <span className={styles.lockBadge}><LockKeyhole size={20} /></span>
              </div>
              <h3>{planet.name.toUpperCase()} LINE</h3>
              <p className={styles.planetTags}>{planet.tags}</p>
              <p>{planet.text}</p>
            </article>
          )))}
        </div>
      </div>
      <div className={styles.planetControls}>
        <button type="button" onClick={() => advance(-1)} disabled={position.index === 0} aria-label="Previous planet cards"><ChevronLeft size={18} /></button>
        <button type="button" onClick={() => advance(1)} aria-label="Next planet cards"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
}
