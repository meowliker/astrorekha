"use client";

import { useEffect, useState } from "react";
import { PalmScan, PalmStorageError, scanPalm, warmPalmScan } from "@/lib/palm-scan";

type Result = { scan?: PalmScan; error?: string; retry?: boolean };
export function usePalmScan(key: string) {
  const [source, setSource] = useState<string | null>(null);
  const [result, setResult] = useState<Result>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { void warmPalmScan(); }, []);
  useEffect(() => () => {
    if (source?.startsWith("blob:")) URL.revokeObjectURL(source);
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    const {signal} = controller;
    const timer = setTimeout(() => {
      controller.abort();
      setResult({error: "Photo check is taking longer than usual. Retry with this photo.", retry:true});
    }, 5500);
    scanPalm(source, key, signal).then(scan => {
      if (signal.aborted) return;
      setResult(scan ? {scan} : {error:"No palm detected. Please use a clear photo of your left palm."});
    }).catch(error => {
      if (signal.aborted) return;
      setResult({error: error instanceof PalmStorageError
        ? "Couldn’t save your photo. Allow site storage or free some space and retry."
        : "Couldn’t check this photo. Retry or choose another photo.", retry:true});
    }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, source, attempt]);

  function select(value: string | null) {
    setResult({});
    setSource(value);
    setAttempt(n => n + 1);
  }
  return {source, ...result, select, retryCheck: () => select(source)};
}
