/** Coalesce expansion reads across collapse/reopen and React effect restarts. Never used for edits. */
export class TrackingDetailError extends Error {
  constructor(message: string, public readonly retryAfterSeconds = 0, public readonly source?: string) { super(message); }
}
const pending = new Map<string, Promise<unknown>>();
const cooldowns = new Map<string, { until: number; message: string; source?: string }>();
export function requestTrackingDetail<T>(url: string, token: string): Promise<T> {
  const key = `${token}:${url}`;
  const cooldown = cooldowns.get(key);
  if (cooldown && cooldown.until > Date.now()) {
    return Promise.reject(new TrackingDetailError(cooldown.message, Math.ceil((cooldown.until - Date.now()) / 1000), cooldown.source));
  }
  if (cooldown) cooldowns.delete(key);
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const request = (async () => {
    const response = await fetch(url, { headers: { "x-admin-session": token }, cache: "no-store", signal: AbortSignal.timeout(55_000) });
    const data = await response.json();
    if (!response.ok) {
      const seconds = Number(data.retryAfterSeconds || response.headers.get("Retry-After"));
      const delay = response.status === 429 ? Number.isFinite(seconds) && seconds > 0 ? seconds : 60 : 0;
      if (delay) {
        for (const [id, value] of cooldowns) if (value.until <= Date.now()) cooldowns.delete(id);
        if (cooldowns.size >= 128) cooldowns.delete(cooldowns.keys().next().value!);
        cooldowns.set(key, { until: Date.now() + delay * 1000, message: data.error || "Meta details unavailable", source: data.source });
      }
      throw new TrackingDetailError(data.error || "Meta details unavailable", delay, data.source);
    }
    return data as T;
  })();
  pending.set(key, request);
  void request.finally(() => { if (pending.get(key) === request) pending.delete(key); }).catch(() => {});
  return request;
}
