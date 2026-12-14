import { createHash } from "node:crypto";

/** Reporting GETs only. Never use this for mutations, conversion delivery or edit authorization. */
export class MetaReportingRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number, public readonly source: "meta" | "app_cooldown" = "meta", public readonly metaCode?: number, public readonly metaSubcode?: number) {
    super(source === "meta" ? `Meta temporarily limited this report. Retry in ${retryAfterSeconds} seconds.` : `Waiting ${retryAfterSeconds} seconds before retrying Meta after its rate-limit response.`);
    this.name = "MetaReportingRateLimitError";
  }
}
type Snapshot = { body: string; status: number; headers: [string, string][]; until: number };
type Gate = { active: number; waiting: (() => void)[] };
export type MetaReportingScope = { accountId?: string; refresh?: boolean };
type Cooldown = { until: number; code?: number; subcode?: number; failures: number; lastFailureAt: number; endpoint: string };
const cooldowns = new Map<string, Cooldown>();
const snapshots = new Map<string, Snapshot>();
const pending = new Map<string, Promise<Snapshot>>();
const gates = new Map<string, Gate>();
const TTL = 60_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const toResponse = (value: Snapshot) => new Response(value.body, { status: value.status, headers: value.headers });

function cooldown(response: Response, error: { code?: number; message?: string } | undefined): number {
  const limited = response.status === 429 || [4, 17, 32, 613, 80000, 80004, 80003, 80006].includes(Number(error?.code)) ||
    /request limit|too many calls|rate limit/i.test(error?.message || "");
  if (!limited) return 0;
  const retry = response.headers.get("retry-after");
  let seconds = retry ? Number(retry) : 0;
  if (retry && !Number.isFinite(seconds)) seconds = Math.max(0, (Date.parse(retry) - Date.now()) / 1000);
  try {
    const usage = JSON.parse(response.headers.get("x-business-use-case-usage") || "{}");
    for (const items of Object.values(usage)) {
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const minutes = Number(item?.estimated_time_to_regain_access);
        if (Number.isFinite(minutes)) seconds = Math.max(seconds || 0, minutes * 60);
      }
    }
  } catch { /* A malformed usage header must not bypass the default cooldown. */ }
  return Math.max(60, Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
}

export async function metaReportingFetch(input: string | URL, init: RequestInit = {}, scope: MetaReportingScope = {}): Promise<Response> {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.hostname !== "graph.facebook.com" || (init.method && init.method !== "GET") || init.body) {
    throw new Error("Meta reporting cache only accepts Graph API GET requests.");
  }
  const headers = new Headers(init.headers);
  const token = url.searchParams.get("access_token") || headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!token) throw new Error("Meta reporting credential is missing.");
  // Normalize query ordering; the full query (dates, fields, campaign filters, etc.) is part of the key.
  url.searchParams.delete("access_token");
  url.searchParams.sort();
  headers.set("Authorization", `Bearer ${token}`);
  const credentialKey = hash(token);
  const accountId = scope.accountId || url.pathname.match(/\/act_(\d+)(?:\/|$)/)?.[1];
  const useCase = /\/insights$/.test(url.pathname) ? "ads_insights" : "ads_management";
  const scopedKey = accountId ? `${credentialKey}:${accountId}:${useCase}` : credentialKey;
  const key = hash(`${credentialKey}:${url.toString()}`);
  // Editable amounts must reflect a just-saved budget/bid on the next refresh.
  const cacheable = !/daily_budget|lifetime_budget|bid_amount|bid_strategy/.test(url.searchParams.get("fields") || "");
  const cached = cacheable && !scope.refresh ? snapshots.get(key) : undefined;
  if (cached && cached.until > Date.now()) return toResponse(cached);
  if (pending.has(key)) return toResponse(await pending.get(key)!);
  let gate = gates.get(credentialKey);
  if (!gate) { gate = { active: 0, waiting: [] }; gates.set(credentialKey, gate); }
  const state = gate;
  const promise = (async () => {
    // Two concurrent reads per credential, including across accounts sharing the same token.
    if (state.active >= 2) await new Promise<void>(resolve => state.waiting.push(resolve));
    else state.active++;
    try {
      for (const limitKey of new Set([credentialKey, scopedKey])) {
        const limit = cooldowns.get(limitKey);
        if (limit && limit.until > Date.now()) throw new MetaReportingRateLimitError(Math.ceil((limit.until - Date.now()) / 1000), "app_cooldown", limit.code, limit.subcode);
        // Keep recent failures after expiry so another provider rejection backs off.
        if (limit && Date.now() - limit.lastFailureAt > 30 * 60_000) cooldowns.delete(limitKey);
      }
      const response = await fetch(url, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      const body = await response.text();
      let data: { error?: { code?: number; error_subcode?: number; message?: string } } | null = null;
      try { data = JSON.parse(body); } catch { /* Invalid responses are never cached. */ }
      const delay = cooldown(response, data?.error);
      if (delay) {
        const code = Number(data?.error?.code) || undefined;
        const subcode = Number(data?.error?.error_subcode) || undefined;
        // App/user-wide limits remain global; BUC limits belong to one account/use case.
        const globalLimit = code === 4 || (code === 17 && subcode !== 2446079) || !accountId;
        const limitedUseCase = code === 80000 ? "ads_insights" : code === 80004 || (code === 17 && subcode === 2446079) ? "ads_management" : useCase;
        const limitKey = globalLimit ? credentialKey : `${credentialKey}:${accountId}:${limitedUseCase}`;
        const previous = cooldowns.get(limitKey);
        const failures = previous && Date.now() - previous.lastFailureAt <= 30 * 60_000 ? previous.failures + 1 : 1;
        // A default 60s is a minimum retry delay, not a promised provider recovery time.
        const backoff = Math.max(delay, Math.min(900, 60 * 2 ** Math.min(failures - 1, 4)));
        cooldowns.set(limitKey, { until: Math.max(previous?.until || 0, Date.now() + backoff * 1000), code, subcode, failures, lastFailureAt: Date.now(), endpoint: url.pathname });
        for (const [id, value] of cooldowns) if (Date.now() - value.lastFailureAt > 30 * 60_000) cooldowns.delete(id);
        if (cooldowns.size > 256) cooldowns.delete(cooldowns.keys().next().value!);
        console.warn("[meta/reporting/rate-limit]", { source: "meta", accountId, endpoint: url.pathname, code, subcode, retryAfterSeconds: backoff });
        throw new MetaReportingRateLimitError(backoff, "meta", code, subcode);
      }
      if (response.ok && data && !data.error) {
        for (const limitKey of new Set([credentialKey, scopedKey])) {
          if (cooldowns.get(limitKey)?.endpoint === url.pathname) cooldowns.delete(limitKey);
        }
      }
      const snapshot = { body, status: response.status, headers: [...response.headers.entries()], until: Date.now() + TTL };
      if (cacheable && response.ok && data && !data.error && body.length <= 1_000_000) {
        // Bound warm-instance memory; expired snapshots are never served as fresh or as zeroes.
        for (const [id, item] of snapshots) if (item.until <= Date.now()) snapshots.delete(id);
        if (snapshots.size >= 64) snapshots.delete(snapshots.keys().next().value!);
        snapshots.set(key, snapshot);
      }
      return snapshot;
    } finally {
      const next = state.waiting.shift();
      if (next) next(); else state.active--;
      if (!state.active && !state.waiting.length) gates.delete(credentialKey);
    }
  })();
  pending.set(key, promise);
  try { return toResponse(await promise); }
  finally { if (pending.get(key) === promise) pending.delete(key); }
}

/** Keep authentication across cursor pages without trusting credentials or hosts in paging.next. */
export async function metaReportingPages<T>(input: string, maxPages = 20, scope: MetaReportingScope = {}): Promise<{ rows: T[]; truncated: boolean }> {
  const token = new URL(input).searchParams.get("access_token");
  if (!token) throw new Error("Meta reporting credential is missing.");
  const rows: T[] = [];
  let next: string | undefined = input;
  for (let page = 0; next && page < maxPages; page++) {
    const pageUrl = new URL(next);
    // metaReportingFetch validates the Graph host before it can send this header.
    pageUrl.searchParams.delete("access_token");
    const response = await metaReportingFetch(pageUrl, { headers: { Authorization: `Bearer ${token}` } }, scope);
    const payload = await response.json().catch(() => null) as {data?: T[]; paging?: {next?: string}; error?: {message?: string}} | null;
    if (!response.ok || payload?.error || !Array.isArray(payload?.data)) {
      throw new Error(payload?.error?.message || `Meta returned incomplete reporting data (HTTP ${response.status}).`);
    }
    rows.push(...payload.data);
    next = payload.paging?.next;
  }
  return { rows, truncated: Boolean(next) };
}
