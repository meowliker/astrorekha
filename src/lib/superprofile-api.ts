import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "./supabase-admin";
import { ReceiptError } from "./superprofile-receipts";
import type { SuperProfileNotification } from "./superprofile-notifications";
import { verifySuperProfileSale } from "./superprofile-sales";

const RESOURCE = "https://mcp.superprofile.bio/mcp";
type Tokens = { access_token: string; refresh_token: string; expires_at: number };
function key() {
  const text = process.env.SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/.test(text)) throw new ReceiptError("SuperProfile credentials are not configured", 503);
  return Buffer.from(text, "hex");
}
export function sealSuperProfileTokens(tokens: Tokens) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from("astrorekha:superprofile:read-only:v1"));
  const body = Buffer.concat([cipher.update(JSON.stringify(tokens)), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map(v => v.toString("base64url")).join(".");
}
function openTokens(value: string): Tokens {
  try {
    const parts = value.split(".");
    if (parts.length !== 3) throw new Error();
    const [iv, tag, body] = parts.map(v => Buffer.from(v, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAAD(Buffer.from("astrorekha:superprofile:read-only:v1")); decipher.setAuthTag(tag);
    const tokens = JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString());
    if (!tokens.access_token || !tokens.refresh_token || !Number.isFinite(tokens.expires_at)) throw new Error();
    return tokens;
  } catch { throw new ReceiptError("SuperProfile connection needs attention", 503); }
}
async function accessToken() {
  const creatorId = process.env.SUPERPROFILE_CREATOR_ID || "";
  if (!/^[a-f0-9]{24}$/.test(creatorId)) throw new ReceiptError("SuperProfile creator is not configured", 503);
  const db = getSupabaseAdmin({ fresh: true });
  const read = async () => {
    const result = await db.from("superprofile_api_credentials").select("*").eq("creator_id", creatorId).single();
    if (result.error || !result.data) throw new ReceiptError("SuperProfile connection unavailable", 503);
    return result.data;
  };
  const row = await read();
  if (row.needs_reconnect) throw new ReceiptError("SuperProfile connection needs to be reauthorized", 503);
  let tokens = openTokens(row.encrypted_tokens);
  if (tokens.expires_at > Date.now() + 60000) return tokens.access_token;
  const owner = randomUUID(), now = new Date().toISOString();
  const claim = await db.from("superprofile_api_credentials").update({ lease_owner: owner,
    lease_until: new Date(Date.now() + 60000).toISOString() }).eq("creator_id", creatorId)
    .eq("revision", row.revision).or(`lease_until.is.null,lease_until.lt.${now}`).select("creator_id").maybeSingle();
  if (claim.error || !claim.data) throw new ReceiptError("SuperProfile connection is refreshing; retry shortly", 503);
  // Rotating refresh tokens must be saved before any payment lookup. An uncertain
  // refresh is not retried with the consumed token; require operator reconnection.
  try {
    const response = await fetch("https://mcp.superprofile.bio/token", { method: "POST", redirect: "error",
      signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token,
        client_id: row.client_id, resource: RESOURCE }), cache: "no-store" });
    if (!response.ok) throw new Error();
    const next = await response.json();
    if (typeof next.access_token !== "string" || typeof next.refresh_token !== "string"
      || !Number.isFinite(next.expires_in) || next.expires_in <= 0) throw new Error();
    tokens = { access_token: next.access_token, refresh_token: next.refresh_token, expires_at: Date.now() + next.expires_in * 1000 };
    const saved = await db.from("superprofile_api_credentials").update({ encrypted_tokens: sealSuperProfileTokens(tokens),
      revision: row.revision + 1, lease_owner: null, lease_until: null, needs_reconnect: false })
      .eq("creator_id", creatorId).eq("lease_owner", owner).select("creator_id").maybeSingle();
    if (saved.error || !saved.data) throw new Error();
    return tokens.access_token;
  } catch {
    await db.from("superprofile_api_credentials").update({ needs_reconnect: true,
      lease_until: "9999-01-01T00:00:00Z" }).eq("creator_id", creatorId).eq("lease_owner", owner);
    throw new ReceiptError("SuperProfile connection needs to be reauthorized", 503);
  }
}

const READ_TOOLS = new Set(["get_product_context", "list_products", "get_product", "get_product_sales"]);
export async function superProfileRead<T = Record<string, unknown>>(tool: string, args: Record<string, unknown>, token?: string): Promise<T> {
  if (!READ_TOOLS.has(tool)) throw new ReceiptError("Unsupported SuperProfile operation", 400);
  const response = await fetch(RESOURCE, { method: "POST", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${token || await accessToken()}`,
      "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) });
  if (!response.ok) throw new ReceiptError("SuperProfile verification is temporarily unavailable", 503);
  const text = await response.text();
  if (text.length > 1000000) throw new ReceiptError("SuperProfile response is too large", 503);
  let rpc;
  try { rpc = JSON.parse(text.startsWith("event:") || text.startsWith("data:") ? text.split("\n").find(l => l.startsWith("data:"))!.slice(5) : text); }
  catch { throw new ReceiptError("SuperProfile verification response is invalid", 503); }
  if (rpc.error || rpc.result?.isError || !rpc.result?.structuredContent) throw new ReceiptError("SuperProfile verification failed", 503);
  return rpc.result.structuredContent;
}

export async function verifySuperProfilePayment(receipt: SuperProfileNotification) {
  if (!receipt.provider_date) throw new ReceiptError("Payment creation evidence is missing", 409);
  const token = await accessToken();
  const context = await superProfileRead("get_product_context", {}, token);
  if (typeof context.creatorId !== "string" || context.creatorId !== process.env.SUPERPROFILE_CREATOR_ID) throw new ReceiptError("SuperProfile account mismatch", 409);
  const created = Date.parse(receipt.provider_date);
  let cursor: string | undefined;
  // Provider date is only a lookup bound, never treated as paid time. Each page
  // is verified independently and no merchant-wide sales are imported.
  for (let page = 0; page < 10; page++) {
    const result = await superProfileRead("get_product_sales", { productId: receipt.page_id,
      start: new Date(created - 1000).toISOString(), end: new Date(created + 1000).toISOString(),
      timezone: "Asia/Kolkata", limit: 50, ...(cursor ? { cursor } : {}) }, token);
    const evidence = verifySuperProfileSale(result, receipt, context.creatorId, receipt.page_id);
    if (evidence) return evidence;
    if (!result.nextCursor) return null;
    if (typeof result.nextCursor !== "string" || result.nextCursor === cursor) throw new ReceiptError("Invalid payment page cursor", 503);
    cursor = result.nextCursor;
  }
  throw new ReceiptError("Payment verification requires another lookup", 503);
}
