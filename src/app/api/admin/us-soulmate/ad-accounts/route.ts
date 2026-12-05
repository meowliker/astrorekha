import { assertSelectedAds } from "@/lib/meta-ad-scope";
import {withAdminAccess} from "@/lib/admin-access";
import { NextRequest, NextResponse } from "next/server";
import { soulmateAdmin } from "@/lib/us-soulmate-admin";
import { loadSoulmateProfitSettings, publicSoulmateSettings, validateSoulmateAccounts } from "@/lib/us-soulmate-profit-settings";
import { listSoulmateCampaigns } from "@/lib/us-soulmate-campaigns";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function handleGET(request: NextRequest) {
  const db = await soulmateAdmin(request);
  if (!db) return json({ error: "Unauthorized" }, 401);
  try { return json(publicSoulmateSettings(await loadSoulmateProfitSettings(db))); }
  catch { return json({ error: "Unable to load US Soulmate ad accounts." }, 503); }
}
async function handlePUT(request: NextRequest) {
  const db = await soulmateAdmin(request);
  if (!db) return json({ error: "Unauthorized" }, 401);
  try {
    const body = await request.json();
    const settings = await loadSoulmateProfitSettings(db);
    if (body.revision !== settings.revision) return json({ error: "Settings changed. Reload and try again." }, 409);
    const accounts = body.accounts === undefined ? settings.accounts : validateSoulmateAccounts(body.accounts, settings.accounts);
    if (body.accounts !== undefined) for (const account of accounts) {
      const previous = settings.accounts.find(saved => saved.accountId === account.accountId);
      const tokenChanged = !previous || previous.accessToken !== account.accessToken;
      const removedCampaign = previous?.campaignIds?.some(id => !account.campaignIds?.includes(id));
      const addedAds = account.adIds?.filter(id => !previous?.adIds?.includes(id));
      if (tokenChanged || removedCampaign) await assertSelectedAds(account);
      else if (addedAds?.length) await assertSelectedAds({ ...account, adIds: addedAds });
      const addedCampaigns = account.campaignIds!.filter(id => !previous?.campaignIds?.includes(id));
      if (!tokenChanged && !addedCampaigns.length) continue;
      const available = new Set((await listSoulmateCampaigns(account)).map((campaign) => campaign.id));
      if ((tokenChanged ? account.campaignIds! : addedCampaigns).some((id) => !available.has(id))) return json({ error: "A selected campaign is unavailable in its ad account. Reload campaigns and select again." }, 400);
    }
    const rate = 1;
    const { data, error } = await db.rpc("save_us_soulmate_profit_settings", { p_revision: settings.revision, p_accounts: accounts, p_rate: rate });
    if (error) return json({ error: error.message.includes("already assigned") ? "An ad or full campaign is already assigned to the other US funnel. Remove that assignment first." : "Settings changed or could not be saved. Reload and try again." }, 409);
    return json(publicSoulmateSettings({ accounts, exchange_rate: rate, revision: data }));
  } catch (e) { return json({ error: e instanceof Error ? e.message : "Unable to save ad accounts." }, 400); }
}

export const GET=withAdminAccess(handleGET);
export const PUT=withAdminAccess(handlePUT);
