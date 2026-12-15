"use client";

import { useEffect, useRef, type RefObject } from "react";
import styles from "./planet-insight.module.css";
import common from "./astro-map.module.css";

type PlanetKind = "neptune" | "uranus";

// A seamless illustrated surface, wrapped around a sphere rather than rotating
// a flat disc. The bands and cloud shapes remain attached to the planet.
function planetSurface(kind: PlanetKind) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.createImageData(canvas.width, canvas.height);
  const palette = kind === "neptune"
    ? [[69, 52, 123], [88, 68, 151], [111, 88, 175], [135, 110, 196], [157, 131, 212]]
    : [[125, 120, 169], [150, 144, 191], [177, 170, 210], [198, 190, 225], [219, 209, 239]];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const u = (x / canvas.width) * Math.PI * 2;
      const v = (y / canvas.height) * Math.PI;
      const clouds = Math.sin(u * 7 + Math.cos(v * 13) * 1.8)
        + Math.cos(u * 11 - v * 17) * 0.5
        + Math.sin(u * 17 + v * 31) * 0.22;
      const band = Math.sin(v * 15 + Math.sin(u * 3) * 0.15);
      const tone = kind === "neptune"
        ? Math.floor((band + 1) * 1.5 + (clouds > 0.25 ? 1 : 0))
        : Math.floor((clouds + 1.75) * 1.3);
      const color = palette[Math.min(4, Math.max(0, tone))];
      const offset = (y * canvas.width + x) * 4;
      pixels.data.set([...color, 255], offset);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if (kind === "neptune") {
    ctx.fillStyle = "#39275f";
    ctx.beginPath();
    ctx.ellipse(710, 210, 52, 14, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2a1b48";
    ctx.beginPath();
    ctx.ellipse(715, 211, 31, 8, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#eee6ff";
    for (const [x, y, width] of [[360, 155, 62], [780, 325, 48], [160, 290, 30]]) {
      ctx.beginPath();
      ctx.ellipse(x, y, width, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

function RotatingPlanet({ kind }: { kind: PlanetKind }) {
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    void import("three").then((THREE) => {
      if (disposed || !mount.current) return;
      const target = mount.current;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      } catch {
        return; // Keep the CSS planet visible when WebGL is unavailable.
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.setAttribute("aria-hidden", "true");
      target.appendChild(renderer.domElement);
      const texture = new THREE.CanvasTexture(planetSurface(kind));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      const geometry = new THREE.SphereGeometry(1, 80, 64);
      const material = new THREE.MeshBasicMaterial({ map: texture });
      const sphere = new THREE.Mesh(geometry, material);
      const tilt = new THREE.Group();
      tilt.rotation.z = kind === "neptune" ? 0.15 : -0.32;
      sphere.rotation.y = kind === "neptune" ? 2.2 : 0.8;
      tilt.add(sphere);
      const scene = new THREE.Scene();
      scene.add(tilt);
      const camera = new THREE.OrthographicCamera(-1.005, 1.005, 1.005, -1.005, 0.1, 10);
      camera.position.z = 4;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
      let frame = 0;
      let last = 0;
      let inView = true;
      const draw = () => renderer.render(scene, camera);
      const resize = new ResizeObserver(() => {
        if (!target.clientWidth) return;
        renderer.setSize(target.clientWidth, target.clientHeight);
        draw();
      });
      resize.observe(target);
      const visibility = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
      });
      visibility.observe(target);
      const animate = (time: number) => {
        const dt = last ? Math.min(time - last, 80) : 0;
        last = time;
        if (inView && !document.hidden && !reduced.matches) {
          sphere.rotation.y -= dt * (kind === "neptune" ? 0.00012 : 0.000085);
          draw();
        }
        frame = requestAnimationFrame(animate);
      };
      renderer.setSize(target.clientWidth, target.clientHeight);
      draw();
      frame = requestAnimationFrame(animate);
      cleanup = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        visibility.disconnect();
        geometry.dispose();
        material.dispose();
        texture.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [kind]);
  return <div ref={mount} className={`${styles.sphere} ${styles[kind]}`} />;
}

export function PlanetInsight({ headingRef, description, onContinue }: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  description: string;
  onContinue: () => void;
}) {
  return (
    <section className={styles.page} aria-labelledby="planet-insight-title">
      <div className={styles.art} aria-hidden="true">
        <div className={styles.neptunePosition}><RotatingPlanet kind="neptune" /></div>
        <div className={styles.uranusPosition}><RotatingPlanet kind="uranus" /></div>
      </div>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h1 ref={headingRef} tabIndex={-1} id="planet-insight-title" className={styles.srOnly}>Your planetary lines</h1>
          <ul className={styles.lines}>
            <li>
              <span className={styles.symbol} aria-hidden="true">♆</span>
              <div><h2>Neptune Line</h2><p>Spirituality, Intuition, Dreams</p></div>
            </li>
            <li>
              <span className={styles.symbol} aria-hidden="true">♅</span>
              <div><h2>Uranus Line</h2><p>Change, Awakening, Freedom</p></div>
            </li>
          </ul>
          <p className={styles.description}>{description}</p>
          <button className={`${common.primary} ${styles.continue}`} onClick={onContinue}>Continue</button>
        </div>
      </div>
    </section>
  );
}
