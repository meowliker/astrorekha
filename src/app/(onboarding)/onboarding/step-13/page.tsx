"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect, useRef } from "react";
import { fadeUp } from "@/lib/motion";
import { OnboardingHeader, ProgressBar } from "@/components/onboarding/OnboardingHeader";
import { Button } from "@/components/ui/button";
import { PalmAnalysis } from "@/components/onboarding/PalmAnalysis";
import { useGoogleAdsExperience, useOnboardingAssets } from "@/components/onboarding/OnboardingExperience";
import { PALM_PHOTO_KEY, setPalmSkipped, usePalmPreviewAllowed } from "@/hooks/useOnboardingPalm";
import { useOnboardingAdvisor } from "@/hooks/useOnboardingAdvisor";
import { removeSessionHint } from "@/lib/session-storage";
import { usePalmScan } from "@/hooks/usePalmScan";
import { useOnboardingRouter as useRouter } from "@/components/onboarding/OnboardingExperience";
import Image from "next/image";
import { Flashlight, FlashlightOff } from "lucide-react";

type PageState = "intro" | "camera" | "preview" | "analysis";

const fakeEmails = [
  { name: "Rohan", email: "Roh***@gmail.com" },
  { name: "Priya", email: "Pri***@yahoo.com" },
  { name: "Ananya", email: "Anay***@gmail.com" },
  { name: "Karthik", email: "Kapi***@outlook.com" },
  { name: "Sneha", email: "Sneh***@rediffmail.com" },
  { name: "Aarav", email: "Aaru***@gmail.com" },
];

export default function Step13Page() {
  const router = useRouter();
  const googleAds = useGoogleAdsExperience();
  useEffect(() => { router.prefetch("/onboarding/step-14"); }, [router]);
  const indiaAdVisit = useOnboardingAdvisor();
  const previewAllowed = usePalmPreviewAllowed();
  const canSkip = !googleAds || (indiaAdVisit && previewAllowed);
  useEffect(() => { setPalmSkipped(false); }, []);
  const assets = useOnboardingAssets();
  const [pageState, setPageState] = useState<PageState>("intro");
  const {source: capturedImage, scan, error: scanError, retry, retryCheck, select, slow} = usePalmScan(PALM_PHOTO_KEY, !googleAds);
  const [currentEmailIndex, setCurrentEmailIndex] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);

  // Rotate emails
  useEffect(() => {
    if (googleAds) return;
    const interval = setInterval(() => {
      setCurrentEmailIndex((prev) => (prev + 1) % fakeEmails.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [googleAds]);

  // Start camera when entering camera state
  useEffect(() => {
    let activeStream: MediaStream | null = null;
    let stopped = false;
    if (pageState === "camera") {
      const startCamera = async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment", width: 640, height: 480 },
          });
          activeStream = stream;
          if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            setHasCamera(true);
            const [track] = stream.getVideoTracks();
            const capabilities = (track?.getCapabilities?.() || {}) as { torch?: boolean };
            setTorchSupported(!!capabilities.torch);
            setTorchEnabled(false);
          }
        } catch (err) {
          console.error("Camera error:", err);
          setCameraError("Camera access denied. Please use upload instead.");
        }
      };
      startCamera();
    }

    return () => {
      stopped = true;
      activeStream?.getTracks().forEach(track => track.stop());
    };
  }, [pageState]);

  const handleTakePhoto = () => {
    setCameraError(null);
    setHasCamera(false);
    setPageState("camera");
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";
    select(URL.createObjectURL(file));
    setPageState("preview");
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");

    if (!ctx || !video.videoWidth || !video.videoHeight) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);

    const imageData = canvas.toDataURL("image/jpeg", 0.9);

    // Stop camera immediately after capture
    if (video.srcObject) {
      const tracks = (video.srcObject as MediaStream).getTracks();
      tracks.forEach((track) => track.stop());
      video.srcObject = null;
    }
    setTorchEnabled(false);
    setTorchSupported(false);

    select(imageData);
    setPageState("preview");
  };

  const handleRetake = () => {
    select(null);
    handleTakePhoto();
  };

  const handleProceed = () => {
    if (scan) setPageState("analysis");
  };

  const handleCameraBack = () => {
    // Stop camera and go back to intro
    if (videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((track) => track.stop());
    }
    setTorchEnabled(false);
    setTorchSupported(false);
    setPageState("intro");
  };

  const toggleTorch = async () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    const [track] = stream?.getVideoTracks?.() || [];
    if (!track) return;

    try {
      await track.applyConstraints({
        advanced: [{ torch: !torchEnabled } as MediaTrackConstraintSet],
      });
      setTorchEnabled((prev) => !prev);

    } catch (err) {
      console.error("Torch toggle failed:", err);
      setTorchEnabled(false);
    }
  };

  const handleSkip = () => {
    // A previous attempt on this browser must not become this order's photo.
    select(null);
    removeSessionHint(PALM_PHOTO_KEY);
    setPalmSkipped(true);
    router.push("/onboarding/step-14");
  };

  const handleAnalysisComplete = () => {
    router.push("/onboarding/step-14");
  };

  const checkStatus = scanError ? (
    <p role="alert" className="text-red-400 text-sm text-center mb-2">{scanError}</p>
  ) : !scan && (
    <p role="status" className="text-muted-foreground text-center text-sm mb-2">
      {slow ? "Still checking your photo. You can wait or skip for now." : "Checking photo..."}
    </p>
  );

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={fadeUp}
      className="flex-1 flex flex-col min-h-full bg-background"
    >
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
      {/* Intro State */}
      {pageState === "intro" && (
        <>
          <OnboardingHeader showBack currentStep={13} totalSteps={14} />
          <ProgressBar currentStep={13} totalSteps={14} />

          <div className="flex-1 flex flex-col items-center justify-between px-6 py-8">
            <div className={canSkip ? "flex flex-col items-center" : undefined}>
              <motion.h1
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-xl md:text-2xl font-bold text-center mb-8"
              >
                Take a photo of your left palm
              </motion.h1>

              {/* Palm image with animated lines */}
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.2 }}
              >
                <div className="w-[240px] h-[240px] rounded-2xl overflow-hidden bg-black/20">
                  <video
                    src={assets.palmScanner}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full"
                  />
                </div>
              </motion.div>
            </div>

            <div className="flex flex-col items-center gap-4 w-full max-w-sm">
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="text-muted-foreground text-center text-xs"
              >
                {googleAds ? "AI-generated interpretations for personal reflection. Outcomes are not guaranteed." : "These readings are AI-generated spiritual insights and should not be taken as 100% accurate"}
              </motion.p>

              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.5 }}
                className="text-muted-foreground text-center text-xs"
              >
                {googleAds ? <>Your palm photo and details are used to prepare your reading. See our <a href="/Terms/privacy-policy.html" className="underline">Privacy Policy</a>.</> : "Privacy is a priority for us. We only process non-identifiable data to ensure anonymity"}
              </motion.p>

              {!googleAds && <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.6 }}
                className="flex flex-col items-center gap-1"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-xs font-medium">
                    {fakeEmails[currentEmailIndex].name.charAt(0)}
                  </div>
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={currentEmailIndex}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.3 }}
                      className="text-primary text-sm"
                    >
                      {fakeEmails[currentEmailIndex].email}
                    </motion.span>
                  </AnimatePresence>
                </div>
                <span className="text-muted-foreground text-xs">just got predictions</span>
              </motion.div>}
            </div>
          </div>

          <div className="onboarding-cta space-y-3">
            <Button
              onClick={handleTakePhoto}
              className="w-full h-14 text-lg font-semibold"
              size="lg"
            >
              Take a photo
            </Button>
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={handleUploadClick}
                className={`w-full ${googleAds ? "" : "min-h-11"} text-primary text-sm font-medium hover:underline`}
              >
                Upload palm photo
              </button>
              {canSkip && (
                <button
                  type="button"
                  onClick={handleSkip}
                  className="w-full min-h-11 text-primary text-sm font-medium hover:underline"
                >
                  Skip
                </button>
              )}
            </div>
          </div>

        </>
      )}

      {/* Camera State */}
      {pageState === "camera" && (
        <div className="flex-1 flex flex-col">
          <div className="relative flex-1 bg-black">
            {cameraError ? (
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <p className="text-white text-center text-sm">{cameraError}</p>
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            )}

            {/* Hand outline overlay */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Image
                src={assets.palmOutline}
                alt="Palm outline"
                width={380}
                height={470}
                unoptimized
                className="object-contain opacity-70"
                style={{ transform: "scaleX(-1) scale(1.15)" }}
              />
            </div>

            {/* Back button */}
            <button
              onClick={handleCameraBack}
              className="absolute top-4 left-4 w-10 h-10 rounded-full bg-black/30 flex items-center justify-center"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
            </button>

            {hasCamera && !cameraError && (
              <button
                onClick={toggleTorch}
                aria-label={torchEnabled ? "Turn torch off" : "Turn torch on"}
                title={torchEnabled ? "Torch off" : "Torch on"}
                className="absolute top-4 right-4 w-10 h-10 rounded-full bg-black/45 text-white border border-white/20 flex items-center justify-center"
              >
                {torchEnabled ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
              </button>
            )}

            <canvas ref={canvasRef} className="hidden" />
          </div>

          <div className="onboarding-cta flex flex-col items-center gap-4">
            <p className="text-muted-foreground text-center text-sm">
              Place left palm inside outline and take a photo
            </p>

            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              aria-label="Capture palm photo"
              onClick={capturePhoto}
              disabled={!hasCamera || !!cameraError}
              className="w-16 h-16 rounded-full bg-primary border-4 border-primary/30 flex items-center justify-center disabled:opacity-50"
            >
              <div className="w-12 h-12 rounded-full bg-primary" />
            </motion.button>
            <button onClick={handleUploadClick} className="text-primary text-sm font-medium">Upload palm photo</button>
          </div>
        </div>
      )}

      {/* Preview State - Show captured image with options */}
      {pageState === "preview" && capturedImage && (
        <div className="flex-1 flex flex-col">
          <OnboardingHeader showBack currentStep={13} totalSteps={14} onBack={handleRetake} />
          <ProgressBar currentStep={13} totalSteps={14} />

          <div className="flex-1 flex flex-col items-center px-6 pt-6 pb-2">
            <motion.h2
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-xl font-bold text-center mb-6"
            >
              Review your palm photo
            </motion.h2>

            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className={googleAds
                ? "w-full max-w-sm h-[52vh] rounded-2xl overflow-hidden border border-border mb-4"
                : "relative w-full max-w-sm flex-1 min-h-24 max-h-[52vh] rounded-2xl overflow-hidden border border-border mb-4"}
            >
              <img
                src={capturedImage}
                alt="Captured palm"
                className={googleAds ? "w-full h-full object-cover" : "absolute inset-0 w-full h-full object-contain"}
              />
            </motion.div>

            {googleAds && checkStatus}
            {(googleAds || !scanError) && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.2 }}
                className="text-muted-foreground text-center text-sm mb-6"
              >
                Make sure your palm is clearly visible with good lighting
              </motion.p>
            )}
          </div>

          <div className="onboarding-cta space-y-3">
            {!googleAds && checkStatus}
            <Button
              onClick={retry ? retryCheck : handleProceed}
              disabled={!scan && !retry}
              className="w-full h-14 text-lg font-semibold"
              size="lg"
            >
              {retry ? "Retry check" : "Proceed"}
            </Button>
            {canSkip && (
              <button type="button" onClick={handleSkip} className="w-full min-h-11 text-primary text-sm font-medium hover:underline">
                Skip
              </button>
            )}
            <button
              onClick={handleRetake}
              className="w-full text-primary text-sm font-medium hover:underline"
            >
              Capture again
            </button>
            {scanError && <button onClick={handleUploadClick} className="w-full text-primary text-sm font-medium">
              Choose another photo
            </button>}
          </div>
        </div>
      )}

      {/* Analysis State */}
      {pageState === "analysis" && scan && (
        <div className="flex-1 flex flex-col items-center justify-center px-4 py-6">
          <PalmAnalysis
            scan={scan}
            onComplete={handleAnalysisComplete}
          />
        </div>
      )}
    </motion.div>
  );
}
