import { NextRequest } from "next/server";
import {database,json} from "@/lib/astro-map/server";
import {syncMapSpend} from "@/lib/astro-map/admin-reporting";
import {ASTRO_MAP_ADMIN_START,businessDay,istDay,shiftDay} from "@/lib/astro-map/admin-metrics";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(request:NextRequest){
 if(!process.env.CRON_SECRET||request.headers.get('authorization')!==`Bearer ${process.env.CRON_SECRET}`)return json({error:"Unauthorized"},401);
 if(process.env.VERCEL_ENV!=="production")return json({skipped:"Production reporting only"});
 const end=businessDay(),start=[ASTRO_MAP_ADMIN_START,shiftDay(end,-1)].sort().at(-1)!;
 try{
  const db=database();
  const business=await syncMapSpend(db,start,end);
  const calendarEnd=istDay(),calendarStart=[ASTRO_MAP_ADMIN_START,shiftDay(calendarEnd,-1)].sort().at(-1)!;
  const calendar=await syncMapSpend(db,calendarStart,calendarEnd,"calendar_ist");
  return json({business,calendar});
 }catch{return json({error:"Astro Map spend refresh failed; saved rows retained."},503);}
}
