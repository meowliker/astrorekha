export type UsFunnel = "us_main" | "us_soulmate";
export type UsAd = {
  id: string; accountId: string; name: string; campaignId: string; campaignName: string;
  adsetId: string; adsetName: string; status: string; createdAt: string | null;
  urls: string[]; destination: UsFunnel | null; reason: string;
};

/** Only known entry routes, never campaign names, UTMs or display URLs. No external redirects are fetched. */
export function destinationFunnel(value: string): UsFunnel | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port ||
        !['astrorekha.com', 'www.astrorekha.com'].includes(url.hostname)) return null;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (['/us/soulmate', '/us/soulmate/discover'].includes(path)) return 'us_soulmate';
    if (['/us', '/us/discover', '/us/onboarding'].includes(path)) return 'us_main';
    return null;
  } catch { return null; }
}

type Json = Record<string, unknown>;
const object = (x: unknown): Json => x && typeof x === 'object' && !Array.isArray(x) ? x as Json : {};
export function classifyCreative(creative: unknown): Pick<UsAd, 'urls' | 'destination' | 'reason'> {
  const c = object(creative), story = object(c.object_story_spec), asset = object(c.asset_feed_spec);
  const urls: string[] = [];
  const add = (x: unknown) => { if (typeof x === 'string' && x.trim()) urls.push(x.trim()); };
  const link = (x: unknown) => {
    const data = object(x); add(data.link);
    add(object(object(data.call_to_action).value).link);
    if (Array.isArray(data.child_attachments)) data.child_attachments.forEach(link);
  };
  add(c.object_url); link(story.link_data); link(story.video_data); link(story.photo_data);
  if (Array.isArray(asset.link_urls)) asset.link_urls.forEach(x => add(object(x).website_url));
  const unique = [...new Set(urls)];
  const destinations = unique.map(destinationFunnel);
  // Dynamic catalog/template URLs can override the visible link; leave these for a human.
  const dynamic = c.product_set_id || c.template_url || c.template_url_spec || story.template_data;
  const destination = !dynamic && destinations.length && destinations.every(x => x && x === destinations[0]) ? destinations[0] : null;
  return { urls: unique, destination, reason: destination ? 'Verified destination' : dynamic ? 'Dynamic destination: select manually' : !unique.length ? 'Destination unavailable: select manually' : 'Unknown or mixed destinations: select manually' };
}

export function selectedIn(account: { accountId: string; campaignIds?: string[]; adIds?: string[] }, ad: UsAd) {
  return account.accountId === ad.accountId && !!account.campaignIds?.includes(ad.campaignId) &&
    (account.adIds === undefined || account.adIds.includes(ad.id));
}
