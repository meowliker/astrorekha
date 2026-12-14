"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "./astro-map.module.css";
export function Globe({ locked = false }: { locked?: boolean }) {
  const mount = useRef<HTMLDivElement>(null);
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
        const group = new THREE.Group();
        scene.add(group);
        group.rotation.z = 0.12;
        const texture = new THREE.TextureLoader().load(
          "/astro-map/earth.webp",
          () => {
            if (!disposed) setReady(true);
          },
        );
        texture.colorSpace = THREE.SRGBColorSpace;
        const earth = new THREE.Mesh(
          new THREE.SphereGeometry(1.8, 64, 48),
          new THREE.MeshBasicMaterial({ map: texture }),
        );
        group.add(earth);
        const geometry: InstanceType<typeof THREE.BufferGeometry>[] = [];
        const materials: InstanceType<typeof THREE.LineBasicMaterial>[] = [];
        ["#c85173", "#65a5e8", "#e1bd6b", "#82d1bd"].forEach((color, index) => {
          const points = [];
          for (let n = 0; n <= 160; n++) {
            const t = (n / 160) * Math.PI * 2;
            points.push(
              new THREE.Vector3(1.811 * Math.cos(t), 1.811 * Math.sin(t), 0),
            );
          }
          const g = new THREE.BufferGeometry().setFromPoints(points),
            m = new THREE.LineBasicMaterial({ color });
          geometry.push(g);
          materials.push(m);
          const line = new THREE.Line(g, m);
          line.rotation.y = 0.4 + index * 0.72;
          line.rotation.z = 0.18 * index;
          group.add(line);
        });
        const reduced = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        const observer = new ResizeObserver(() => {
          if (!target.clientWidth) return;
          renderer.setSize(target.clientWidth, target.clientHeight);
          camera.aspect = target.clientWidth / target.clientHeight;
          camera.updateProjectionMatrix();
        });
        observer.observe(target);
        let last = 0;
        const render = (time: number) => {
          if (disposed) return;
          if (last && !reduced)
            group.rotation.y += Math.min(time - last, 100) * 0.00008;
          last = time;
          renderer.render(scene, camera);
          frame = requestAnimationFrame(render);
        };
        frame = requestAnimationFrame(render);
        cleanup = () => {
          observer.disconnect();
          texture.dispose();
          earth.geometry.dispose();
          earth.material.dispose();
          geometry.forEach((g) => g.dispose());
          materials.forEach((m) => m.dispose());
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
      aria-label="Illustration of planetary lines around the world"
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
      <div ref={mount} className={styles.globeCanvas} />
      {locked ? (
        <>
          <span className={`${styles.mapLabel} ${styles.labelOne}`}>
            ◈ Inner peace <i>♧</i>
          </span>
          <span className={`${styles.mapLabel} ${styles.labelTwo}`}>
            <i>♡</i> Love ◈
          </span>
          <span className={`${styles.mapLabel} ${styles.labelThree}`}>
            ◈ Life purpose <i>✧</i>
          </span>
          <span className={`${styles.mapLabel} ${styles.labelFour}`}>
            <i>♙</i> Career ◈
          </span>
        </>
      ) : (
        <span className={`${styles.mapLabel} ${styles.travelLabel}`}>
          <span className={styles.dot} /> Lisbon <strong>Love</strong>
        </span>
      )}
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
