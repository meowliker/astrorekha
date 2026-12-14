import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { parseTouch } from "@/lib/order-attribution";
import { validUuid, type Answers } from "./catalog";

export const SESSION_COOKIE = "ar_us_astro_map_session";
export const digest = (value: string) =>
  crypto.createHash("sha256").update(value).digest("hex");
export type MapSession = {
  id: string;
  answers: Answers;
  customer_email: string | null;
  revision: number;
  environment: "local" | "preview" | "production";
  attribution: Record<string, unknown>;
};
export const database = () => getSupabaseAdmin({ fresh: true });
export function sameOrigin(request: NextRequest) {
  try {
    const origin = new URL(request.headers.get("origin") || "");
    return (
      ["https:", "http:"].includes(origin.protocol) &&
      origin.host === (request.headers.get("host") || request.nextUrl.host)
    );
  } catch {
    return false;
  }
}
export const environment = (request: NextRequest) =>
  ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)
    ? "local"
    : process.env.VERCEL_ENV === "production" &&
        ["astrorekha.com", "www.astrorekha.com"].includes(
          request.nextUrl.hostname,
        )
      ? "production"
      : "preview";
export async function readSession(
  request: NextRequest,
): Promise<MapSession | null> {
  const [id, token] = (request.cookies.get(SESSION_COOKIE)?.value || "").split(
    ".",
  );
  if (!validUuid(id) || !/^[a-f0-9]{64}$/.test(token || "")) return null;
  const { data, error } = await database()
    .from("us_astro_map_sessions")
    .select("id,answers,customer_email,revision,environment,attribution")
    .eq("id", id)
    .eq("token_hash", digest(token))
    .maybeSingle();
  if (error) throw new Error("Session unavailable");
  return data;
}
export async function startSession(request: NextRequest) {
  const session = await readSession(request);
  if (session) {
    const lastTouch = parseTouch(
      request.cookies.get("ar_us_astro_map_utm_last")?.value,
    );
    if (
      lastTouch &&
      JSON.stringify(lastTouch) !==
        JSON.stringify(session.attribution.lastTouch)
    ) {
      session.attribution = { ...session.attribution, lastTouch };
      const saved = await database()
        .from("us_astro_map_sessions")
        .update({ attribution: session.attribution })
        .eq("id", session.id);
      if (saved.error) throw new Error("Attribution unavailable");
    }
    return { session, cookie: null };
  }
  const id = crypto.randomUUID(),
    token = crypto.randomBytes(32).toString("hex");
  const attribution = {
    firstTouch: parseTouch(
      request.cookies.get("ar_us_astro_map_utm_first")?.value,
    ),
    lastTouch: parseTouch(
      request.cookies.get("ar_us_astro_map_utm_last")?.value,
    ),
  };
  const { data, error } = await database()
    .from("us_astro_map_sessions")
    .insert({
      id,
      token_hash: digest(token),
      environment: environment(request),
      attribution,
    })
    .select("id,answers,customer_email,revision,environment,attribution")
    .single();
  if (error || !data) throw new Error("Unable to start session");
  return {
    session: data as MapSession,
    cookie: {
      name: SESSION_COOKIE,
      value: `${id}.${token}`,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/api/us/astro-map",
      maxAge: 30 * 24 * 3600,
    },
  };
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function limitedJson(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 24000) throw new Error("Request too large");
  return JSON.parse(raw);
}
export const validEmail = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@<>|]+@[^\s@<>|]+\.[^\s@<>|]+$/.test(value);
