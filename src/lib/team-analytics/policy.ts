export const funnels = [
  "astrorekha",
  "soulmate",
  "us-main",
  "us-soulmate",
  "us-astro-map",
] as const;
export type Funnel = (typeof funnels)[number];
export const channels = ["meta", "google", "other"] as const;
export const protocols = ["rest", "mcp"] as const;
export const roles = {
  developer: "Traffic and funnel steps",
  media_buyer: "Traffic, paid orders, revenue, refunds, ad performance and native conversions",
  analyst:
    "Media buyer reports plus profit, ad balances, billing, top-ups, Astro Map delivery and A/B results within scope",
  administrator: "All analytics for every funnel and source",
};
export type Role = keyof typeof roles;
export type Grant = {
  role: Role;
  funnels: Funnel[];
  channels: (typeof channels)[number][];
  protocols: (typeof protocols)[number][];
};
export type Profile = Grant & { name: string; email: string };
export type Member = Profile & {
  id: string;
  revision: number;
  last_used_at: string | null;
  requests: number;
  revoked_at: string | null;
};
export class AccessError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function list<T extends string>(items: unknown, options: readonly T[]): T[] {
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some((x) => !options.includes(x))
  )
    throw new AccessError(400, "Select valid permissions.");
  return [...new Set(items)];
}
export function policy(input: Record<string, unknown>): Grant {
  if (typeof input.role !== "string" || !Object.hasOwn(roles, input.role))
    throw new AccessError(400, "Choose a role.");
  const all = input.role === "administrator";
  return {
    role: input.role as Role,
    funnels: all ? [...funnels] : list(input.funnels, funnels),
    channels: all ? [...channels] : list(input.channels, channels),
    protocols: list(input.protocols, protocols),
  };
}
export function profile(input: Record<string, unknown>): Profile {
  if (
    typeof input.name !== "string" ||
    !input.name.trim() ||
    input.name.length > 80 ||
    typeof input.email !== "string" ||
    input.email.length > 254 ||
    !/^\S+@\S+\.\S+$/.test(input.email)
  )
    throw new AccessError(400, "Enter a name and valid email.");
  return {
    ...policy(input),
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
  };
}
