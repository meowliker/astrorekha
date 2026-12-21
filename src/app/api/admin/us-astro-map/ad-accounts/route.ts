import { NextRequest } from "next/server";
import { withAdminAccess } from "@/lib/admin-access";
import { database, json, limitedJson } from "@/lib/astro-map/server";
import { mapSettings, publicMapSettings, validateMapAccounts } from "@/lib/astro-map/admin-reporting";
import { listSoulmateCampaigns } from "@/lib/us-soulmate-campaigns";
export const dynamic="force-dynamic";
export const maxDuration=300;
export const GET=withAdminAccess(async()=>json(publicMapSettings(await mapSettings(database()))),"us-astro-map");
export const PUT=withAdminAccess(async(request:NextRequest)=>{
 const db=database();const body=await limitedJson(request);
 const settings=await mapSettings(db);
 if(body.revision!==settings.revision)return json({error:"Settings changed. Reload and try again."},409);
 try {
  const accounts=validateMapAccounts(body.accounts,settings.accounts);
  for(const account of accounts){
   const available=new Set((await listSoulmateCampaigns(account)).map(c=>c.id));
   if(account.campaignIds!.some(id=>!available.has(id)))throw new Error("A selected campaign is unavailable in its account.");
  }
  const saved=await db.rpc("save_us_astro_map_admin_settings",{p_revision:settings.revision,p_accounts:accounts});
  if(saved.error)return json({error:saved.error.message.includes("already assigned")?"This campaign is already assigned to another funnel. Select a dedicated Astro Map campaign.":"Settings changed or could not be saved. Reload and try again."},409);
  return json(publicMapSettings({accounts,revision:saved.data,exchange_rate:1}));
 }catch(e){return json({error:e instanceof Error?e.message:"Unable to save settings."},400);}
},"us-astro-map");
