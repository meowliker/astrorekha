"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Star } from "lucide-react";
import styles from "./why-astrorekha.module.css";

const benefits = [
  {
    title: "A Fresh Perspective on Moving",
    description: "The location insights gave me a fresh perspective on the places I’ve been considering for a move. It was fun to see how different cities connected with the themes I’m looking for in this next chapter.",
    category: "Lena Morris",
  },
  {
    title: "A Fun Way to Plan a Trip",
    description: "I’ve always wondered why certain places feel energizing while others feel more peaceful. The personalized map gave me interesting ideas to reflect on as I plan future trips.",
    category: "Marcus Reed",
  },
  {
    title: "Helped Me Think About My Next Chapter",
    description: "This helped me look at my upcoming move from a new angle. I enjoyed exploring the themes associated with different locations and thinking about what kind of environment might suit me best.",
    category: "Emily Carter",
  },
  {
    title: "A More Personal Travel Guide",
    description: "I used the location insights while planning a longer trip, and they made comparing destinations feel more personal. It was a thoughtful way to explore what I’m hoping to experience.",
    category: "Sophie Turner",
  },
  {
    title: "Made Me Curious About New Places",
    description: "The map sparked my curiosity about places I’d never considered living. I liked having a personal starting point for researching cities and imagining what life there might be like.",
    category: "Daniel Brooks",
  },
  {
    title: "Thought-Provoking Location Insights",
    description: "I found the location insights easy to explore and surprisingly thought-provoking. They helped me put words to the different qualities I’m drawn to when choosing where to travel or settle.",
    category: "Ava Bennett",
  },
];

function cardStep(track: HTMLDivElement) {
  return (track.firstElementChild?.getBoundingClientRect().width ?? 0)
    + (Number.parseFloat(window.getComputedStyle(track).columnGap) || 0);
}

export function WhyAstroRekha() {
  const trackRef = useRef<HTMLDivElement>(null);
  const carouselRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ start: true, end: false });

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () => setPosition({
      start: track.scrollLeft <= 2,
      end: track.scrollLeft + track.clientWidth >= track.scrollWidth - 2,
    });
    const observer = new ResizeObserver(update);
    observer.observe(track);
    track.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    const carousel = carouselRef.current;
    if (!track || !carousel) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let focusFrame = 0;
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      if (!visible || document.hidden || reducedMotion.matches || carousel.matches(":hover, :focus-within")) return;
      timer = setInterval(() => {
        const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
        track.scrollTo({
          left: atEnd ? 0 : track.scrollLeft + cardStep(track),
          behavior: "smooth",
        });
      }, 9000);
    };
    const resumeAfterFocus = () => {
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(start);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    }, { threshold: 0.25 });
    observer.observe(track);
    carousel.addEventListener("mouseenter", stop);
    carousel.addEventListener("mouseleave", start);
    carousel.addEventListener("focusin", stop);
    carousel.addEventListener("focusout", resumeAfterFocus);
    carousel.addEventListener("touchstart", stop, { passive: true });
    carousel.addEventListener("touchend", start);
    carousel.addEventListener("touchcancel", start);
    document.addEventListener("visibilitychange", start);
    reducedMotion.addEventListener("change", start);
    return () => {
      stop();
      cancelAnimationFrame(focusFrame);
      observer.disconnect();
      carousel.removeEventListener("mouseenter", stop);
      carousel.removeEventListener("mouseleave", start);
      carousel.removeEventListener("focusin", stop);
      carousel.removeEventListener("focusout", resumeAfterFocus);
      carousel.removeEventListener("touchstart", stop);
      carousel.removeEventListener("touchend", start);
      carousel.removeEventListener("touchcancel", start);
      document.removeEventListener("visibilitychange", start);
      reducedMotion.removeEventListener("change", start);
    };
  }, []);

  function move(direction: number) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({
      left: direction * cardStep(track),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section className={styles.section} aria-labelledby="why-astrorekha-heading">
      <h2 id="why-astrorekha-heading">Why People love <span>AstroRekha?</span></h2>
      <div className={styles.carousel} ref={carouselRef}>
        <button className={styles.previous} type="button" aria-label="Previous benefits" aria-controls="astrorekha-benefits" disabled={position.start} onClick={() => move(-1)}><ArrowLeft aria-hidden="true" /></button>
        <div
          id="astrorekha-benefits"
          className={styles.track}
          ref={trackRef}
          role="region"
          aria-label="Reasons people love AstroRekha"
          aria-roledescription="carousel"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            move(event.key === "ArrowLeft" ? -1 : 1);
          }}
        >
          {benefits.map(({ title, description, category }, index) => (
            <article key={title} className={styles.card} aria-roledescription="slide" aria-label={`${index + 1} of ${benefits.length}`}>
              <div className={styles.stars} aria-hidden="true">
                {Array.from({ length: 5 }, (_, star) => (
                  <span key={star}><Star fill="currentColor" strokeWidth={0} /></span>
                ))}
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
              <strong>{category}</strong>
            </article>
          ))}
        </div>
        <button className={styles.next} type="button" aria-label="Next benefits" aria-controls="astrorekha-benefits" disabled={position.end} onClick={() => move(1)}><ArrowRight aria-hidden="true" /></button>
      </div>
    </section>
  );
}
