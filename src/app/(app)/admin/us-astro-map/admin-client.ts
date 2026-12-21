import { readAstroMapAdmin } from "@/lib/astro-map/admin-fetch";
export function auth() {
  return {
    "x-admin-session": localStorage.getItem("admin_session_token") || "",
  };
}
export async function api(params: URLSearchParams, signal?: AbortSignal) {
  return readAstroMapAdmin(params, auth(), signal);
}
export async function action(body: Record<string, unknown> | FormData, signal?: AbortSignal) {
  const form = body instanceof FormData;
  const r = await fetch("/api/admin/us-astro-map", {
    method: "POST",
    signal,
    headers: {
      ...auth(),
      ...(!form ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Unable to save changes.");
  return data;
}
