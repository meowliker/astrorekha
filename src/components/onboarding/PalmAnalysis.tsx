"use client";

import { useRef, useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { PalmScan } from "@/lib/palm-scan";
import { useGoogleAdsExperience } from "@/components/onboarding/OnboardingExperience";

interface PalmAnalysisProps {
  scan: PalmScan;
  onComplete: () => void;
}

export function PalmAnalysis({ scan, onComplete }: PalmAnalysisProps) {
  const googleAds = useGoogleAdsExperience();
  const {photo: imageData, points, width, height} = scan;
  const [progress, setProgress] = useState(0);
  const complete = useRef(onComplete);
  useEffect(() => { complete.current = onComplete; }, [onComplete]);

  // Validation and durable browser storage have already succeeded. Only animate the preview.
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => {
      const percent = Math.min(100, Math.floor((performance.now() - start) / 12));
      setProgress(percent);
      if (percent === 100) clearInterval(timer);
    }, 50);
    const finish = setTimeout(() => complete.current(), 1400);
    return () => { clearInterval(timer); clearTimeout(finish); };
  }, [scan]);

  // Match the 3:4 object-cover crop when drawing the detected fingertips.
  const scale = Math.max(100 / width, 133 / height);
  const fingertips = [4, 8, 12, 16, 20].map(index => ({
    x: 50 + (points[index].x - 0.5) * width * scale,
    y: 66.5 + (points[index].y - 0.5) * height * scale,
  }));
  const statusText = progress < 100 ? "Preparing your palm photo…" : "Palm photo saved";

  return (
    <div className="flex flex-col items-center w-full">
      <div
        className="relative w-full max-w-sm aspect-[3/4] bg-black/50 rounded-lg overflow-hidden"
      >
        {/* Captured palm image */}
        <img
          src={imageData}
          alt="Captured palm"
          className="w-full h-full object-cover"
        />

        {/* Scanning line - pure CSS animation, completely independent */}
        {progress < 100 && (
          <div 
            className="absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-red-400 to-transparent animate-scan-line"
            style={{
              boxShadow: "0 0 10px 2px rgba(239, 107, 107, 0.6)",
            }}
          />
        )}

        {/* SVG overlay for fingertips */}
        <svg
          viewBox="0 0 100 133"
          className="absolute inset-0 w-full h-full pointer-events-none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
        >
          {/* Fingertip dots */}
          {fingertips.map((tip, index) => (
            <motion.circle
              key={index}
              cx={tip.x}
              cy={tip.y}
              r="1.5"
              fill="white"
              initial={{ scale: 0.9, opacity: 0.55 }}
              animate={{ scale: [0.9, 1.35, 0.9], opacity: [0.55, 1, 0.55] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut", delay: index * 0.08 }}
            />
          ))}
        </svg>

      </div>

      {/* Progress section */}
      <div className="w-full max-w-sm mt-6 px-4">
        <motion.p
          className="text-2xl font-bold text-center mb-3"
          key={progress}
          initial={{ scale: 1.1 }}
          animate={{ scale: 1 }}
        >
          {progress}%
        </motion.p>

        {/* Progress bar */}
        <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-gradient-to-r from-primary to-primary/70"
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.3 }}
          />
        </div>

        <p className="text-muted-foreground text-center text-sm mt-3">
          {googleAds ? (progress < 100 ? "Preparing your palm preview…" : "Your palm preview is ready") : statusText}
        </p>
      </div>
    </div>
  );
}
