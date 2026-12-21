import { withAdminAccess } from "@/lib/admin-access";
import { database,json,limitedJson } from "@/lib/astro-map/server";
import { mapSettings } from "@/lib/astro-map/admin-reporting";
import { listSoulmateCampaigns } from "@/lib/us-soulmate-campaigns";
export const dynamic="force-dynamic";
export const maxDuration=60;
export const POST=withAdminAccess(async request=>{
 const body=await limitedJson(request);const accountId=String(body.accountId||"").trim().replace(/^act_/i,"");
 const settings=await mapSettings(database());
 const accessToken=String(body.accessToken||"").trim()||settings.accounts.find(a=>a.accountId===accountId)?.accessToken;
 try{return json({campaigns:await listSoulmateCampaigns({accountId,accessToken})});}
 catch{return json({error:"Unable to read campaigns. Check the account ID and ads_read token."},400);}
},"us-astro-map");
