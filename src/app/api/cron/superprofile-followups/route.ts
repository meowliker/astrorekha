import {NextRequest,NextResponse} from "next/server";
import {runSuperProfileOutbox} from "@/lib/superprofile-outbox";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(request:NextRequest){
  const headers={"Cache-Control":"private, no-store"};
  if(!process.env.CRON_SECRET||request.headers.get("authorization")!==`Bearer ${process.env.CRON_SECRET}`)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
  try{return NextResponse.json(await runSuperProfileOutbox(request.nextUrl.searchParams.get("lane")==="reports"?"reports":"commerce"),{headers});}
  catch{return NextResponse.json({error:"SuperProfile follow-ups need attention"},{status:503,headers});}
}
