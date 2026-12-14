"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import styles from "./astro-map.module.css";
const places = [
  {
    city: "Dubai",
    goal: "Career",
    lat: 25.2048,
    lon: 55.2708,
    color: "#60a5fa",
  },
  { city: "Bali", goal: "Love", lat: -8.3405, lon: 115.092, color: "#fb4972" },
  {
    city: "Sydney",
    goal: "Life purpose",
    lat: -33.8688,
    lon: 151.2093,
    color: "#f5b448",
  },
  {
    city: "Lisbon",
    goal: "Inner peace",
    lat: 38.7223,
    lon: -9.1393,
    color: "#a78bfa",
  },
  {
    city: "New York",
    goal: "Career",
    lat: 40.7128,
    lon: -74.006,
    color: "#60a5fa",
  },
  {
    city: "Los Angeles",
    goal: "Love",
    lat: 34.0522,
    lon: -118.2437,
    color: "#fb4972",
  },
];
export function Globe({ locked = false }: { locked?: boolean }) {
  const mount = useRef<HTMLDivElement>(null),
    labels = useRef<(HTMLDivElement | null)[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false,
      frame = 0,
      cleanup = () => {};
    void import("three")
      .then((THREE) => {
        if (disposed || !mount.current) return;
        const target = mount.current,
          scene = new THREE.Scene(),
          camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
        camera.position.z = 7;
        let renderer: InstanceType<typeof THREE.WebGLRenderer>;
        try {
          renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        } catch {
          return;
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(target.clientWidth, target.clientHeight);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        target.appendChild(renderer.domElement);
        // The north pole leans toward the upper right; spin occurs on this tilted axis.
        const tilt = new THREE.Group(),
          spin = new THREE.Group();
        tilt.rotation.set(0.14, 0, -0.4);
        spin.rotation.y = -2.52;
        tilt.add(spin);
        scene.add(tilt);
        const texture = new THREE.TextureLoader().load(
          "/astro-map/earth.webp",
          () => {
            if (!disposed) setReady(true);
          },
        );
        texture.colorSpace = THREE.SRGBColorSpace;
        const earth = new THREE.Mesh(
          new THREE.SphereGeometry(1.8, 80, 64),
          new THREE.MeshBasicMaterial({ map: texture }),
        );
        spin.add(earth);
        const geo = (lat: number, lon: number, r = 1.816) =>
          new THREE.Vector3(
            r *
              Math.cos((lat * Math.PI) / 180) *
              Math.cos((lon * Math.PI) / 180),
            r * Math.sin((lat * Math.PI) / 180),
            -r *
              Math.cos((lat * Math.PI) / 180) *
              Math.sin((lon * Math.PI) / 180),
          );
        const arcs = places.map((place) => {
          const points = Array.from({ length: 173 }, (_, i) =>
            geo(86 - i, place.lon),
          );
          const curve = new THREE.CatmullRomCurve3(points),
            geometry = new THREE.TubeGeometry(curve, 172, 0.009, 6, false),
            material = new THREE.MeshBasicMaterial({
              color: place.color,
              transparent: true,
              opacity: 1,
            });
          const mesh = new THREE.Mesh(geometry, material);
          spin.add(mesh);
          return {
            geometry,
            material,
            position: geo(place.lat, place.lon, 1.83),
            fraction: (86 - place.lat) / 172,
          };
        });
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        let inView = true,
          last = 0,
          elapsed = 0;
        const visibility = new IntersectionObserver((entries) => {
          inView = entries[0].isIntersecting;
        });
        visibility.observe(target);
        const resize = new ResizeObserver(() => {
          if (!target.clientWidth) return;
          renderer.setSize(target.clientWidth, target.clientHeight);
          camera.aspect = target.clientWidth / target.clientHeight;
          camera.updateProjectionMatrix();
        });
        resize.observe(target);
        const render = (time: number) => {
          if (disposed) return;
          const dt = last ? Math.min(time - last, 80) : 0;
          last = time;
          if (inView && !document.hidden) {
            if (!reduced.matches) {
              elapsed += dt;
              spin.rotation.y -= dt * 0.00014;
            }
            spin.updateWorldMatrix(true, false);
            const candidates = arcs
              .map((arc, i) => {
                // Trace in, hold, then erase the line on the globe itself. Depth testing hides its back half.
                const phase = reduced.matches
                  ? 0.45
                  : (elapsed / 14000 + i * 0.13) % 1;
                const end = Math.min(1, phase / 0.28),
                  start = phase > 0.72 ? (phase - 0.72) / 0.28 : 0;
                const first = Math.floor(start * 172),
                  count = Math.max(0, Math.floor(end * 172) - first);
                arc.geometry.setDrawRange(first * 36, count * 36);
                const world = spin.localToWorld(arc.position.clone()),
                  facing = world
                    .clone()
                    .normalize()
                    .dot(camera.position.clone().sub(world).normalize()),
                  projected = world.clone().project(camera);
                return {
                  i,
                  world,
                  x: (projected.x * 0.5 + 0.5) * target.clientWidth,
                  y: (-projected.y * 0.5 + 0.5) * target.clientHeight,
                  opacity: Math.min(1, Math.max(0, (facing - 0.12) / 0.3)),
                  visible:
                    arc.fraction > start + 0.02 && arc.fraction < end - 0.02,
                };
              })
              .sort((a, b) => b.world.z - a.world.z);
            const shown: { x: number; y: number }[] = [];
            candidates.forEach((p) => {
              const el = labels.current[p.i];
              if (!el) return;
              const overlap = shown.some(
                (v) => Math.abs(v.x - p.x) < 155 && Math.abs(v.y - p.y) < 64,
              );
              const visible =
                p.visible && p.opacity > 0 && !overlap && shown.length < 3;
              el.style.opacity = visible ? String(p.opacity) : "0";
              el.style.transform = `translate3d(${p.x}px,${p.y}px,0)`;
              if (visible) shown.push(p);
            });
            renderer.render(scene, camera);
          }
          frame = requestAnimationFrame(render);
        };
        frame = requestAnimationFrame(render);
        cleanup = () => {
          resize.disconnect();
          visibility.disconnect();
          texture.dispose();
          earth.geometry.dispose();
          earth.material.dispose();
          arcs.forEach((a) => {
            a.geometry.dispose();
            a.material.dispose();
          });
          renderer.dispose();
          renderer.domElement.remove();
        };
      })
      .catch(() => {});
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      cleanup();
    };
  }, []);
  return (
    <div
      className={styles.globe}
      role="img"
      aria-label="Illustrative globe rotating on a tilted axis, with planetary lines and geographically anchored city labels"
    >
      <div className={styles.globeHalo} />
      <Image
        src="/astro-map/globe.webp"
        width={420}
        height={420}
        alt=""
        priority
        className={styles.globePoster}
        style={{ opacity: ready ? 0 : 1 }}
      />
      <div
        ref={mount}
        className={styles.globeCanvas}
        style={{ opacity: ready ? 1 : 0 }}
      />
      <div
        aria-hidden="true"
        className={styles.geoLabels}
        style={{ opacity: ready ? 1 : 0 }}
      >
        {places.map((place, i) => (
          <div
            key={place.city}
            ref={(el) => {
              labels.current[i] = el;
            }}
            className={styles.geoAnchor}
            style={{ "--line-color": place.color } as CSSProperties}
          >
            <span className={styles.geoPin} />
            <span className={styles.geoPill}>
              <span>{place.city}</span>
              <strong>
                {locked ? "✧ " : ""}
                {place.goal}
              </strong>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
export function Planet({
  kind = "moon",
  className = "",
}: {
  kind?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`${styles.planet} ${styles[kind]} ${className}`}
    >
      <span />
      <span />
      <span />
    </div>
  );
}
