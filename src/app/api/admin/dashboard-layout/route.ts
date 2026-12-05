import {NextRequest,NextResponse} from 'next/server';
import {readAdminAccess} from '@/lib/admin-access';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {defaultDashboardLayout,normalizeDashboardLayout} from '@/lib/admin-dashboard-layout';
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
async function handle(req:NextRequest,write:boolean){
  try{
    const access=await readAdminAccess(req);if(!access)return json({error:'Sign in to admin'},401);
    if(write&&!req.headers.get('authorization')&&!req.headers.get('x-admin-session')&&req.headers.get('origin')!==req.nextUrl.origin)return json({error:'Invalid request origin'},403);
    const db=getSupabaseAdmin();
    if(!write){const {data,error}=await db.from('admin_dashboard_layouts').select('layout,revision').eq('admin_id',access.id).maybeSingle();if(error)throw error;return json({layout:data?normalizeDashboardLayout(data.layout):defaultDashboardLayout(),revision:data?.revision||0});}
    const text=await req.text();if(text.length>40000)return json({error:'Layout is too large'},413);
    let body;try{body=JSON.parse(text);}catch{return json({error:'Invalid layout'},400);}
    if(!body||!Number.isSafeInteger(body.revision)||body.revision<0||body.revision>=2147483647||body.layout?.version!==1||!Array.isArray(body.layout.groups))return json({error:'Invalid layout'},400);
    const layout=normalizeDashboardLayout(body.layout),revision=body.revision+1;
    const values={layout,revision,updated_at:new Date().toISOString()};
    const result=body.revision===0
      ?await db.from('admin_dashboard_layouts').insert({admin_id:access.id,...values}).select('revision').single()
      :await db.from('admin_dashboard_layouts').update(values).eq('admin_id',access.id).eq('revision',body.revision).select('revision').maybeSingle();
    if(result.error?.code==='23505'||(!result.error&&!result.data))return json({error:'Your layout changed in another tab. Cancel and reload the saved layout before editing again.'},409);
    if(result.error)throw result.error;
    return json({layout,revision});
  }catch{return json({error:'Unable to load or save your dashboard layout. Please retry.'},503);}
}
export const GET=(req:NextRequest)=>handle(req,false);
export const PUT=(req:NextRequest)=>handle(req,true);
