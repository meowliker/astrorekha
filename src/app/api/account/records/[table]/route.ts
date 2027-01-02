import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { NextRequest, NextResponse } from "next/server";
import { privateCustomerHeaders } from "@/lib/customer-email-auth";
import { sameOrigin } from "@/lib/purchase-access/security";
import { reportSessionUser } from "@/lib/report-session";

const birth = ["gender", "relationship_status", "birth_month", "birth_day", "birth_year",
  "birth_hour", "birth_minute", "birth_period", "birth_place", "knows_birth_time",
  "sun_sign", "moon_sign", "ascendant_sign"];
const userFields = ["name", ...birth.filter(field => field !== "knows_birth_time"), "timezone", "birth_chart_timer_active", "updated_at"];
const profile = [...birth, "goals", "color_preference", "element_preference", "zodiac_sign",
  "palm_image", "palm_image_url", "palm_reading_result", "palm_reading_date", "created_at", "updated_at"];
type Table = { read?: string[]; write?: string[]; insert?: boolean; key?: string };
const tables: Record<string, Table> = {
  users: { read: ["id", "email", ...userFields, "created_at", "coins", "purchase_type", "bundle_purchased",
    "unlocked_features", "birth_chart_timer_started_at", "whatsapp_number"], write: userFields },
  user_profiles: { read: ["id", "email", ...profile], write: profile, insert: true },
  payments: { key: "user_id", read: ["created_at", "fulfilled_at"] },
  palm_readings: { read: ["id", "reading", "palm_image_url", "created_at", "birth_date", "zodiac_sign"] },
  chat_messages: { read: ["id", "messages", "created_at", "updated_at"], write: ["messages", "updated_at"], insert: true },
  natal_charts: { read: ["id", "chart", "dasha", "active_transits", "calculated_at"] },
  birth_charts: { read: ["id", "data", "cached_at"], write: ["data", "cached_at"], insert: true },
  birth_chart_user_links: { key: "user_id", write: ["birth_chart_id", "updated_at", "last_accessed_at"], insert: true },
};

function chartKey(key: unknown, user: string): key is string {
  return typeof key === "string" && key.startsWith(`account_${user}_chart_`) && /^[a-zA-Z0-9_-]{1,300}$/.test(key);
}

async function customerRecords(request: NextRequest, context: { params: Promise<{ table: string }> }) {
  const reply = (status: number, message: string) =>
    NextResponse.json({ message, code: "customer_records" }, { status, headers: privateCustomerHeaders });
  const user = reportSessionUser(request);
  if (!user) return reply(401, "Sign in to access your account.");
  const { table } = await context.params;
  const method = request.method;
  const reading = method === "GET";
  const spec = Object.hasOwn(tables, table) ? tables[table] : null;
  if (!spec || (reading ? !spec.read : !spec.write)) return reply(404, "Account data not available.");
  if (!reading && !sameOrigin(request)) return reply(403, "Invalid origin.");
  if (method === "POST" && !spec.insert) return reply(405, "Operation unavailable.");
  const key = spec.key || "id";
  const params = request.nextUrl.searchParams;
  const allowed = ["select", key, "on_conflict"];
  if (table === "payments") allowed.push("payment_status", "order", "limit");
  if ([...params.keys()].some(name => !allowed.includes(name))) return reply(400, "Unsupported account query.");
  const select = params.get("select");
  const fields = select && select !== "*" ? select.split(",") : spec.read;
  if (select && (!spec.read || !fields?.length || fields.some(field => !spec.read!.includes(field))))
    return reply(400, "Unsupported account fields.");

  const chart = table === "birth_charts";
  const requested = params.get(key);
  const search = new URLSearchParams();
  if (reading && fields) search.set("select", fields.join(","));
  if (chart && reading) {
    const id = requested?.startsWith("eq.") ? requested.slice(3) : null;
    if (!chartKey(id, user)) return reply(403, "This chart does not belong to your account.");
    search.set(key, `eq.${id}`);
  } else if (!chart) {
    if (requested && requested !== `eq.${user}`) return reply(403, "This record does not belong to your account.");
    if (method !== "POST") search.set(key, `eq.${user}`);
  } else if (!reading && method !== "POST") {
    return reply(405, "Operation unavailable.");
  }
  if (table === "payments") {
    search.set("payment_status", "in.(paid,success,captured)");
    search.set("account_reset_at", "is.null");
    search.set("order", "created_at.desc");
    search.set("limit", "1");
  }

  let body: string | undefined;
  if (!reading) {
    const input = await request.text();
    if (input.length > 3_600_000) return reply(413, "Account update is too large.");
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(input);
      if (!data || typeof data !== "object" || Array.isArray(data)) return reply(400, "Invalid account update.");
    } catch { return reply(400, "Invalid account update."); }
    if (table === "user_profiles") delete data.email;
    if (Object.keys(data).some(field => !(method === "POST" && field === key) && !spec.write!.includes(field)))
      return reply(400, "Unsupported account fields.");
    if (table === "birth_chart_user_links" && !chartKey(data.birth_chart_id, user))
      return reply(403, "This chart does not belong to your account.");
    if (method === "POST") {
      if (chart ? !chartKey(data.id, user) : data[key] !== user) return reply(403, "This record does not belong to your account.");
      search.set("on_conflict", table === "birth_chart_user_links" ? "user_id,birth_chart_id" : "id");
    }
    if (table === "users" && "birth_chart_timer_active" in data && data.birth_chart_timer_active !== false)
      return reply(400, "The birth chart timer can only be cleared.");
    if (table === "user_profiles" && method === "POST") {
      const account = await getSupabaseAdmin().from("users").select("email").eq("id", user).maybeSingle();
      if (account.error) return reply(503, "Unable to save your profile.");
      if (!account.data) return reply(401, "Sign in to save your profile.");
      data.email = account.data.email;
    }
    body = JSON.stringify(data);
  }

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRole) return reply(503, "Account data is temporarily unavailable.");
  const url = new URL(`/rest/v1/${table}`, process.env.NEXT_PUBLIC_SUPABASE_URL);
  url.search = search.toString();
  const accept = request.headers.get("accept") === "application/vnd.pgrst.object+json"
    ? "application/vnd.pgrst.object+json" : "application/json";
  try {
    const upstream = await fetch(url, {
      method, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: {
        apikey: serviceRole, Authorization: `Bearer ${serviceRole}`,
        Accept: accept, "Content-Type": "application/json",
        ...(method === "POST" ? { Prefer: "resolution=merge-duplicates,return=minimal" } : {}),
      },
    });
    return new NextResponse(upstream.body, { status: upstream.status, headers: {
      ...privateCustomerHeaders, "Content-Type": "application/json",
    } });
  } catch {
    return reply(503, "Unable to load or save account data.");
  }
}

export const GET = customerRecords;
export const PATCH = customerRecords;
export const POST = customerRecords;
