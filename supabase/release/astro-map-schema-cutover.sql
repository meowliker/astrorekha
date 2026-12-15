-- Apply together with the application release that uses record_us_astro_map_stage and set_us_astro_map_cost.
-- Moving the live tables earlier would break legacy PostgREST upserts on public views.
begin;
create schema if not exists "astro-map";
do $$ declare t text; f record; definition text; begin
 foreach t in array array['us_astro_map_events','us_astro_map_costs'] loop
  execute format('alter table public.%I set schema "astro-map"',t);
  execute format('create view public.%I with (security_invoker=true) as select * from "astro-map".%I',t,t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
 -- Public RPC names remain stable for workers, admin, webhooks and old receipts.
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like '%us_astro_map%' loop
  definition:=pg_get_functiondef(f.oid);
  definition:=replace(replace(definition,'public.us_astro_map_events','"astro-map".us_astro_map_events'),'public.us_astro_map_costs','"astro-map".us_astro_map_costs');
  -- Keep function declarations in public while qualifying any explicit table references.
  definition:=regexp_replace(definition,'CREATE OR REPLACE FUNCTION "astro-map"\.','CREATE OR REPLACE FUNCTION public.');
  execute definition;
  execute format('alter function %s set search_path=pg_catalog,"astro-map",public',f.oid::regprocedure);
 end loop;
end $$;
revoke all on all tables in schema "astro-map" from public,anon,authenticated;
grant usage on schema "astro-map" to service_role;
grant all on all tables in schema "astro-map" to service_role;
grant usage,select on all sequences in schema "astro-map" to service_role;
notify pgrst,'reload schema';
commit;
