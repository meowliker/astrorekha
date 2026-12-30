import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const CUSTOMER_ACCESS_REVOCATIONS_KEY = "customer_access_revocations";

type CustomerIdentity = {
  email?: string | null;
  userId?: string | null;
};

function identityHash(kind: "email" | "user", value: string): string {
  return createHash("sha256").update(`${kind}:${value}`).digest("hex");
}

export function customerIdentityHashes(identity: CustomerIdentity): string[] {
  const hashes: string[] = [];
  const email = identity.email?.trim().toLowerCase();
  const userId = identity.userId?.trim();
  if (email) hashes.push(identityHash("email", email));
  if (userId) hashes.push(identityHash("user", userId));
  return hashes;
}

export async function isCustomerAccessRevoked(
  supabase: SupabaseClient,
  identity: CustomerIdentity
): Promise<boolean> {
  const candidates = customerIdentityHashes(identity);
  if (candidates.length === 0) return false;

  const { data, error } = await supabase
    .from("settings")
    .select("value")
    .eq("key", CUSTOMER_ACCESS_REVOCATIONS_KEY)
    .maybeSingle();

  if (error) throw new Error("Unable to verify customer access status");
  const value = data?.value;
  const stored = value && typeof value === "object" && "identityHashes" in value
    ? (value as { identityHashes?: unknown }).identityHashes
    : [];
  const revoked = new Set(Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : []);
  return candidates.some((candidate) => revoked.has(candidate));
}
