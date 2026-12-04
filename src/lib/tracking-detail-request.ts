/** Coalesce expansion reads across collapse/reopen and React effect restarts. Never used for edits. */
export class TrackingDetailError extends Error {
  constructor(message: string, public readonly retryAfterSeconds = 0, public readonly source?: string) { super(message); }
}
const pending = new Map<string, Promise<unknown>>();
export function requestTrackingDetail<T>(url: string, token: string): Promise<T> {
  const key = `${token}:${url}`;
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const request = (async () => {
    const response = await fetch(url, { headers: { "x-admin-session": token }, cache: "no-store", signal: AbortSignal.timeout(55_000) });
    const data = await response.json();
    if (!response.ok) {
      const seconds = Number(data.retryAfterSeconds || response.headers.get("Retry-After"));
      throw new TrackingDetailError(data.error || "Meta details unavailable", response.status === 429 && Number.isFinite(seconds) ? Math.max(1, seconds) : 0, data.source);
    }
    return data as T;
  })();
  pending.set(key, request);
  void request.finally(() => { if (pending.get(key) === request) pending.delete(key); }).catch(() => {});
  return request;
}
