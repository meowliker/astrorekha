"use client";

import { useEffect, useRef, useState } from "react";
import { PalmScan, PalmStorageError, scanPalm, warmPalmScan } from "@/lib/palm-scan";

type Result = { scan?: PalmScan; error?: string; retry?: boolean; slow?: boolean };
export function usePalmScan(key: string, recover = false) {
  const current = useRef<AbortController | null>(null);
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
    current.current = controller;
    // Keep the original download alive on slow mobile connections.
    const notice = recover ? setTimeout(() => {
      if (!signal.aborted) setResult({slow: true});
    }, 4000) : undefined;
    const timer = setTimeout(() => {
      if (signal.aborted) return;
      controller.abort();
      setResult({error: "Photo check is taking longer than usual. Retry with this photo.", retry:true});
    }, recover ? 15000 : 5500);
    scanPalm(source, key, signal, recover).then(scan => {
      if (signal.aborted) return;
      setResult(scan ? {scan} : {error:"No palm detected. Please use a clear photo of your left palm."});
    }).catch(error => {
      if (signal.aborted) return;
      setResult({error: error instanceof PalmStorageError
        ? "Couldn’t save your photo. Allow site storage or free some space and retry."
        : "Couldn’t check this photo. Retry or choose another photo.", retry:true});
    }).finally(() => {
      clearTimeout(notice);
      clearTimeout(timer);
    });
    return () => { clearTimeout(notice); clearTimeout(timer); controller.abort(); };
  }, [key, source, attempt, recover]);

  function select(value: string | null) {
    // Cancel synchronously, before navigation or React effect cleanup.
    current.current?.abort();
    setResult({});
    setSource(value);
    setAttempt(n => n + 1);
  }
  return {source, ...result, select, retryCheck: () => select(source)};
}
