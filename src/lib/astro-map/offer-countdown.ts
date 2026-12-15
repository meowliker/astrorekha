export const OFFER_COUNTDOWN_SECONDS = 10 * 60;
export const OFFER_COUNTDOWN_STORAGE = "ar_us_astro_map_offer_deadline_v1";

export function offerDeadline(saved: string | null, now: number): number {
  const deadline = Number(saved);
  return Number.isFinite(deadline) && deadline > 0 &&
    deadline <= now + OFFER_COUNTDOWN_SECONDS * 1000
    ? deadline
    : now + OFFER_COUNTDOWN_SECONDS * 1000;
}

export function offerSecondsRemaining(deadline: number, now: number): number {
  return Math.min(OFFER_COUNTDOWN_SECONDS, Math.max(0, Math.ceil((deadline - now) / 1000)));
}

export function formatOfferCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}
