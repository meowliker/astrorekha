"use client";

import { validCheckoutPalm } from "./report-input-snapshot";

type Point = { x: number; y: number };
export type PalmScan = { photo: string; points: Point[]; width: number; height: number };
const modelPath = "/palm-v1";
let pending: Promise<Worker> | undefined;
let active: Worker | undefined;
let idleTimer: ReturnType<typeof setTimeout>;

// Keep just the last result for the preview crop. Never use it to validate another photo.
let preview: PalmScan | undefined;
export function previewLandmarks(photo: string) {
  return preview?.photo === photo ? preview.points : undefined;
}

function stop(worker: Worker) {
  worker.terminate();
  if (worker === active) {
    active = undefined;
    pending = undefined;
    clearTimeout(idleTimer);
  }
}

function detector() {
  if (pending) return pending;
  const worker = new Worker(modelPath + "/check.js");
  active = worker;
  pending = new Promise<Worker>((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      stop(worker);
      reject(new Error("Palm detector unavailable"));
    };
    const timer = setTimeout(fail, 30000);
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({data}) => {
      if (!data?.ready) return fail();
      clearTimeout(timer);
      idleTimer = setTimeout(() => stop(worker), 60000);
      resolve(worker);
    };
  });
  return pending;
}

function supportsWorker() {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
}

export async function warmPalmScan() {
  try {
    if (supportsWorker()) await detector();
  } catch { /* A scan can start a fresh worker. */ }
}

function draw(image: HTMLImageElement, limit: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot prepare photo");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return ctx;
}

async function checkInWorker(ctx: CanvasRenderingContext2D, signal: AbortSignal): Promise<Point[]> {
  const worker = await detector();
  // A slow download can finish in the background for Retry. Never submit a stale photo.
  if (signal.aborted) throw new Error("Cancelled");
  clearTimeout(idleTimer);
  return new Promise<Point[]>((resolve, reject) => {
    const finish = (points?: Point[]) => {
      signal.removeEventListener("abort", fail);
      stop(worker);
      if (points) resolve(points);
      else reject(new Error("Palm check interrupted"));
    };
    const fail = () => finish();
    signal.addEventListener("abort", fail, {once:true});
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({data}) => finish(Array.isArray(data?.points) ? data.points : undefined);
    try {
      const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
      worker.postMessage(pixels, [pixels.data.buffer]);
    } catch { fail(); }
  });
}

async function check(image: HTMLImageElement, signal: AbortSignal, recoverWorker: boolean): Promise<Point[]> {
  const ctx = draw(image, 640);
  if (supportsWorker()) {
    try {
      return await checkInWorker(ctx, signal);
    } catch (error) {
      // Some browsers expose OffscreenCanvas but cannot run this worker.
      // Fall back once, never on cancellation or a valid "no hand" result.
      if (!recoverWorker || signal.aborted) throw error;
    }
  }
  const {HandLandmarker, FilesetResolver} = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(modelPath + "/runtime");
  if (signal.aborted) throw new Error("Cancelled");
  const model = await HandLandmarker.createFromOptions(files, {
    baseOptions: {delegate: "CPU", modelAssetPath: modelPath + "/hand.task"},
    runningMode: "IMAGE", numHands: 1, minHandDetectionConfidence: 0.3,
    minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3,
  });
  try { return signal.aborted ? [] : model.detect(ctx.canvas).landmarks[0] || []; }
  finally { model.close(); }
}

export async function scanPalm(source: string, key: string, signal: AbortSignal, recoverWorker = false): Promise<PalmScan | null> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Cannot open photo"));
    image.src = source;
  });
  if (signal.aborted) return null;
  const points = await check(image, signal, recoverWorker);
  if (signal.aborted || !points.length) return null;
  if (points.length !== 21 || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) {
    throw new Error("Incomplete landmarks");
  }
  // The detector's thumbnail is never used for the report. Preserve camera JPEGs
  // and resize large uploads to a full-frame photo within the checkout limit.
  for (const size of [1440, 1024, 800]) {
    const photo = size === 1440 && validCheckoutPalm(source)
      ? source : draw(image, size).canvas.toDataURL("image/jpeg", size === 1440 ? 0.9 : 0.83);
    if (!validCheckoutPalm(photo)) continue;
    try {
      localStorage.setItem(key, photo);
      if (localStorage.getItem(key) === photo) {
        preview = { photo, points, width: image.naturalWidth, height: image.naturalHeight };
        return preview;
      }
    } catch { /* Retry at a smaller size on quota errors. */ }
  }
  throw new PalmStorageError();
}

export class PalmStorageError extends Error {}
