/** Read-only admin requests: bounded retries, cancellation and a useful network error. */
export class AstroMapAdminReadError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
export async function readAstroMapAdmin(
  params: URLSearchParams,
  headers: HeadersInit,
  signal?: AbortSignal,
  { timeoutMs = 12000, retryDelayMs = 500 } = {},
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    let failure: unknown;
    try {
      const response = await fetch(`/api/admin/us-astro-map?${params}`, {
        headers, cache: "no-store", signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new AstroMapAdminReadError(data.error || "Unable to load Astro Map data.", response.status);
      return data;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof AstroMapAdminReadError && error.status && error.status < 500 && error.status !== 429) throw error;
      failure = error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    if (attempt === 2) {
      if (failure instanceof AstroMapAdminReadError) throw failure;
      throw new AstroMapAdminReadError("The dashboard connection was interrupted or took too long. Please retry.");
    }
    await new Promise<void>((resolve, reject) => {
      const cancel = () => { clearTimeout(delay); signal?.removeEventListener("abort", cancel); reject(signal?.reason); };
      const delay = setTimeout(() => { signal?.removeEventListener("abort", cancel); resolve(); }, retryDelayMs * (attempt + 1));
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  }
  throw new AstroMapAdminReadError("Unable to load Astro Map data.");
}
