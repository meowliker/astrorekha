import { NextRequest } from "next/server";
import { readAdminAccess, withAdminAccess } from "@/lib/admin-access";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { digest, generate } from "@/lib/team-analytics/auth";
import { AccessError, profile } from "@/lib/team-analytics/policy";

const fields =
  "id,name,email,role,funnels,channels,protocols,revision,created_at,last_used_at,revoked_at,requests";
export const GET = withAdminAccess(async () => {
  const { data, error } = await getSupabaseAdmin({ fresh: true })
    .from("team_analytics_access")
    .select(fields)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Access list unavailable");
  return Response.json({ members: data });
}, "administrator");
export const POST = withAdminAccess(async (req: NextRequest) => {
  const actor = await readAdminAccess(req);
  if (
    !actor?.isAdministrator ||
    (req.headers.get("origin") &&
      req.headers.get("origin") !== req.nextUrl.origin)
  )
    return Response.json({ error: "Unauthorized" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (
    !["create", "edit", "rotate", "revoke"].includes(action) ||
    (action !== "create" &&
      (!Number.isSafeInteger(body.revision) ||
        !/^([a-f0-9-]{36})$/.test(body.id)))
  )
    return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    const secret =
      action === "create" || action === "rotate" ? generate() : undefined;
    const permissions =
      action === "create" || action === "edit" ? profile(body) : {};
    const now = new Date().toISOString();
    const patch = {
      ...permissions,
      ...(secret ? { token_hash: digest(secret) } : {}),
      ...(action === "revoke" ? { revoked_at: now, token_hash: null } : {}),
      updated_by: actor.id,
      updated_at: now,
    };
    const table = getSupabaseAdmin({ fresh: true }).from(
      "team_analytics_access",
    );
    const query =
      action === "create"
        ? table.insert(patch)
        : table
            .update({ ...patch, revision: body.revision + 1 })
            .eq("id", body.id)
            .eq("revision", body.revision)
            .is("revoked_at", null);
    const { data, error } = await query.select(fields).maybeSingle();
    if (error) throw new Error("Could not save access");
    if (!data)
      return Response.json(
        { error: "Permissions changed. Reload and retry." },
        { status: 409 },
      );
    return Response.json({ member: data, secret });
  } catch (e) {
    if (e instanceof AccessError)
      return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}, "administrator");
