import {withAdminAccess} from "@/lib/admin-access";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { authorizeNormalMetaEdit } from "@/lib/normal-meta-campaigns";
import { changeMetaBid, MetaBidError, readMetaBid } from "@/lib/tracking-meta-bid";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const isId = (value: unknown): value is string => typeof value === "string" && /^\d{5,30}$/.test(value);

function respondToError(error: unknown) {
  if (error instanceof MetaBidError) return json({ error: error.message }, error.status);
  console.error("[admin/tracking/bid]", error instanceof Error ? error.message : error);
  return json({ error: "Unable to reach Meta for this bid." }, 502);
}

async function handleGET(request: NextRequest) {
  try {
    const params = new URL(request.url).searchParams;
    const accountId = params.get("accountId");
    const adsetId = params.get("adsetId");
    if (!isId(accountId) || !isId(adsetId)) return json({ error: "Choose a valid Meta ad set." }, 400);
    const credential = await authorizeNormalMetaEdit(getSupabaseAdmin(), accountId, "adset", adsetId);
    return json({ bid: await readMetaBid(credential, adsetId) });
  } catch (error) { return respondToError(error); }
}

async function handlePOST(request: NextRequest) {
  try {
    const input = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!input || !isId(input.accountId) || !isId(input.adsetId) ||
      typeof input.expectedAmountMinor !== "number" || typeof input.newAmountMinor !== "number") {
      return json({ error: "Choose a valid bid change." }, 400);
    }
    const credential = await authorizeNormalMetaEdit(getSupabaseAdmin(), input.accountId, "adset", input.adsetId);
    return json({ bid: await changeMetaBid(credential, input.adsetId, input.expectedAmountMinor, input.newAmountMinor) });
  } catch (error) { return respondToError(error); }
}

export const GET=withAdminAccess(handleGET);
export const POST=withAdminAccess(handlePOST);
