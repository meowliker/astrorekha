import { notFound, permanentRedirect } from "next/navigation";
import { astroMapLegalUrl, astroMapPolicies } from "@/lib/astro-map/legal";

export const dynamicParams = false;
export function generateStaticParams() { return astroMapPolicies.map(({ slug }) => ({ policy: slug })); }
/** Preserve old preview links while each policy has its own standalone route. */
export default async function LegacyPolicyPage({ params }: { params: Promise<{ policy: string }> }) {
  const slug = (await params).policy;
  const policy = astroMapPolicies.find(p => p.slug === slug);
  if (!policy) notFound();
  permanentRedirect(astroMapLegalUrl(policy.slug));
}
