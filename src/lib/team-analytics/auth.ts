import { randomBytes, createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { AccessError, policy } from "./policy";
export function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function generate() {
  return "ar_read_" + randomBytes(32).toString("base64url");
}
export async function authorize(req: Request, protocol: "rest" | "mcp") {
  const token = /^Bearer (ar_read_[A-Za-z0-9_-]{43})$/i.exec(
    req.headers.get("authorization") || "",
  )?.[1];
  const deny = () =>
    new AccessError(
      401,
      "A valid analytics key for this interface is required.",
    );
  if (!token) throw deny();
  const db = getSupabaseAdmin({ fresh: true });
  const { data, error } = await db.rpc("team_analytics_use", {
    p_hash: digest(token),
    p_protocol: protocol,
  });
  if (error) throw new Error("Access unavailable");
  if (!data) throw deny();
  if (data.limited)
    throw new AccessError(429, "Rate limit reached. Retry next minute.");
  return {
    db,
    grant: policy(data),
    async confirm() {
      const result = await db
        .from("team_analytics_access")
        .select("revision")
        .eq("id", data.id)
        .eq("revision", data.revision)
        .is("revoked_at", null)
        .maybeSingle();
      if (result.error || !result.data) throw deny();
    },
  };
}
