import type { PalmReadingData } from "./palm-reading-data";

export function isUsablePalmReading(value: unknown): value is PalmReadingData {
  if (!value || typeof value !== "object") return false;
  const reading = value as PalmReadingData;
  const text = (value: unknown) => typeof value === "string" && !!value.trim();
  return typeof reading.cosmicInsight === "string" && !!reading.cosmicInsight.trim()
    && Array.isArray(reading.tabs?.ageTimeline?.stages)
    && reading.tabs.ageTimeline.stages.length > 0
    && reading.tabs.ageTimeline.stages.every(stage => stage && text(stage.description))
    && text(reading.tabs?.wealth?.financialPotential?.details)
    && Array.isArray(reading.tabs?.mounts?.mounts)
    && reading.tabs.mounts.mounts.length > 0
    && reading.tabs.mounts.mounts.every(mount => mount && text(mount.description))
    && text(reading.tabs?.love?.partnerCharacteristics);
}

