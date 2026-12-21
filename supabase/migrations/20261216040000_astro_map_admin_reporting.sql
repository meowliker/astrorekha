begin;
create table "astro-map".us_astro_map_admin_costs (
 day date primary key,ad_spend_cents integer not null check(ad_spend_cents>=0),fulfillment_cents integer not null check(fulfillment_cents>=0),
 note text not null default '',updated_by text not null,updated_at timestamptz not null default now());
alter table "astro-map".us_astro_map_admin_costs enable row level security;
create view public.us_astro_map_admin_costs with (security_invoker=true) as select * from "astro-map".us_astro_map_admin_costs;
create table "astro-map".us_astro_map_admin_settings (
 id boolean primary key default true check(id),accounts jsonb not null default '[]' check(jsonb_typeof(accounts)='array'),revision integer not null default 1,
 updated_at timestamptz not null default now());
insert into "astro-map".us_astro_map_admin_settings(id) values(true);
alter table "astro-map".us_astro_map_admin_settings enable row level security;
create view public.us_astro_map_admin_settings with(security_invoker=true) as select * from "astro-map".us_astro_map_admin_settings;
create table "astro-map".us_astro_map_spend (day date primary key,revision integer not null,amount_cents bigint not null check(amount_cents>=0),accounts jsonb not null,synced_at timestamptz not null default now());
alter table "astro-map".us_astro_map_spend enable row level security;
create view public.us_astro_map_spend with(security_invoker=true) as select * from "astro-map".us_astro_map_spend;
revoke all on public.us_astro_map_admin_costs,public.us_astro_map_admin_settings,public.us_astro_map_spend from public,anon,authenticated;
grant select,insert,update on public.us_astro_map_admin_costs,public.us_astro_map_admin_settings,public.us_astro_map_spend,"astro-map".us_astro_map_admin_costs,"astro-map".us_astro_map_admin_settings,"astro-map".us_astro_map_spend to service_role;
-- Atomic optimistic settings update. Tokens never leave service-role storage.
create function public.save_us_astro_map_admin_settings(p_revision integer,p_accounts jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare version integer;
begin
 if jsonb_typeof(p_accounts)<>'array' or jsonb_array_length(p_accounts)>20 then raise exception 'Invalid accounts';end if;
 update "astro-map".us_astro_map_admin_settings set accounts=p_accounts,revision=revision+1,updated_at=now() where id and revision=p_revision returning revision into version;
 if version is null then raise exception 'Settings changed. Reload and try again.';end if;
 return version;
end $$;
revoke all on function public.save_us_astro_map_admin_settings(integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_us_astro_map_admin_settings(integer,jsonb) to service_role;
create function public.us_astro_map_admin_dashboard(p_start date,p_end date,p_business boolean default false) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,"astro-map",public as $$
declare result jsonb; boundary interval:=case when p_business then interval '6 hours' else interval '-330 minutes' end;
begin
 if p_end<p_start or p_end-p_start>365 then raise exception 'Choose up to 366 days';end if;
 with sessions as (
  select * from us_astro_map_sessions where environment='production' and created_at>=((p_start::timestamp at time zone 'UTC')+boundary) and created_at<(((p_end+1)::timestamp at time zone 'UTC')+boundary)
 ), events as (
  select e.* from us_astro_map_events e join sessions s on s.id=e.session_id
 ), paid as (
  select * from us_astro_map_orders where environment='production' and payment_mode='live' and payment_status='paid' and paid_at>=((p_start::timestamp at time zone 'UTC')+boundary) and paid_at<(((p_end+1)::timestamp at time zone 'UTC')+boundary)
 ), days as (select generate_series(p_start::timestamp,p_end::timestamp,interval '1 day')::date as day),
 daily_sales as (
  select ((paid_at-boundary) at time zone 'UTC')::date as day,count(*) orders,sum(amount_cents) gross,sum(refunded_cents) refunds,
   case when count(stripe_fee_cents)=count(*) then sum(stripe_fee_cents) end fees from paid group by 1
 ), daily as (
  select d.day,coalesce(s.orders,0) orders,coalesce(s.gross,0) gross,coalesce(s.refunds,0) refunds,
   case when s.orders is null then 0 else s.fees end fees,c.ad_spend_cents ad_spend,c.fulfillment_cents fulfillment,
   case when c.day is not null and (s.orders is null or s.fees is not null) then coalesce(s.gross,0)-coalesce(s.refunds,0)-coalesce(s.fees,0)-c.ad_spend_cents-c.fulfillment_cents end profit,
   c.note from days d left join daily_sales s on s.day=d.day left join us_astro_map_admin_costs c on c.day=d.day
 ), campaign_sessions as (
  select coalesce(nullif(attribution->'lastTouch'->>'utm_source',''),'direct') source,
   coalesce(nullif(attribution->'lastTouch'->>'utm_campaign',''),'unattributed') campaign,
   coalesce(attribution->'lastTouch'->>'campaign_id','') campaign_id,count(*) visits,
   count(*) filter(where customer_email is not null) leads from sessions group by 1,2,3
 ), campaign_orders as (
  select coalesce(nullif(attribution->'lastTouch'->>'utm_source',''),'direct') source,
   coalesce(nullif(attribution->'lastTouch'->>'utm_campaign',''),'unattributed') campaign,
   coalesce(attribution->'lastTouch'->>'campaign_id','') campaign_id,count(*) orders,sum(amount_cents) revenue,sum(refunded_cents) refunds from paid group by 1,2,3
 ), campaigns as (
  select coalesce(s.source,o.source) source,coalesce(s.campaign,o.campaign) campaign,coalesce(s.campaign_id,o.campaign_id) campaign_id,
   coalesce(s.visits,0) visits,coalesce(s.leads,0) leads,coalesce(o.orders,0) orders,coalesce(o.revenue,0) revenue,coalesce(o.refunds,0) refunds
  from campaign_sessions s full join campaign_orders o using(source,campaign,campaign_id)
 )
 select jsonb_build_object(
  'visits',(select count(*) from sessions),
  'stages',(select coalesce(jsonb_object_agg(event,n),'{}') from (select event,count(distinct session_id) n from events group by event) x),
  'steps',(select coalesce(jsonb_agg(x),'[]') from (select step,count(distinct session_id) completed from events where event='quiz_step' group by step) x),
  'paidOrders',(select count(*) from paid),'gross',(select coalesce(sum(amount_cents),0) from paid),'refunds',(select coalesce(sum(refunded_cents),0) from paid),
  'cohortPurchases',(select count(distinct o.session_id) from paid o join sessions s on s.id=o.session_id where o.payment_status='paid' and o.payment_mode='live' and o.environment='production'),
  'awaitingReview',(select count(*) from us_astro_map_orders where environment='production' and payment_status='paid' and review_status='pending' and refunded_cents=0),
  'deliveryIssues',(select count(*) from us_astro_map_deliveries d join us_astro_map_orders o on o.id=d.order_id where o.environment='production' and d.status in ('failed','needs_review')),
  'generated',(select count(*) from us_astro_map_report_files f join paid o on o.id=f.order_id),
  'bundlesReady',(select count(*) from paid where report_bundle_approved_at is not null),
  'delivered',(select count(*) from us_astro_map_deliveries d join paid o on o.id=d.order_id where d.kind='report' and d.status='delivered'),
  'products',(select coalesce(jsonb_agg(x),'[]') from (select f.kind,count(*) generated from us_astro_map_report_files f join paid o on o.id=f.order_id group by f.kind) x),
  'tracking',(select coalesce(jsonb_agg(x),'[]') from (select e.event,d.provider,d.status,count(*) events,max(d.accepted_at) accepted_at,max(d.last_error) last_error from tracking_events e join tracking_deliveries d using(event_id) where e.environment='production' and e.created_at>=((p_start::timestamp at time zone 'UTC')+boundary) and e.created_at<(((p_end+1)::timestamp at time zone 'UTC')+boundary) group by e.event,d.provider,d.status order by e.event,d.provider,d.status) x),
  'daily',(select coalesce(jsonb_agg(daily order by day desc),'[]') from daily),
  'campaigns',(select coalesce(jsonb_agg(campaigns order by revenue desc),'[]') from campaigns)
 ) into result;
 return result;
end $$;
revoke all on function public.us_astro_map_admin_dashboard(date,date,boolean) from public,anon,authenticated;
grant execute on function public.us_astro_map_admin_dashboard(date,date,boolean) to service_role;



-- Prevent a campaign from contributing spend to Astro Map and another US funnel.
create function public.guard_astro_map_ad_scope() returns trigger language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare others jsonb:='[]'; a jsonb; b jsonb; name text; value jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('us_profit_ad_assignments',0));
 if tg_table_name='us_astro_map_admin_settings' then
  foreach name in array array['us_main_admin_settings','us_soulmate_admin_settings'] loop
   if to_regclass('public.'||name) is not null then execute format('select accounts from public.%I where id=true',name) into value;others:=others||coalesce(value,'[]');end if;
  end loop;
 else select accounts into others from "astro-map".us_astro_map_admin_settings where id;end if;
 for a in select * from jsonb_array_elements(new.accounts) loop
  for b in select * from jsonb_array_elements(others) loop
   if a->>'accountId'=b->>'accountId' and exists(select 1 from jsonb_array_elements_text(a->'campaignIds') x join jsonb_array_elements_text(b->'campaignIds') y using(value)) then
    raise exception 'Campaign already assigned to another funnel. Use separate Astro Map campaigns.';
   end if;
  end loop;
 end loop;
 return new;
end $$;
create trigger astro_map_ad_scope before update of accounts on "astro-map".us_astro_map_admin_settings for each row execute function public.guard_astro_map_ad_scope();
do $$ declare name text;begin
 foreach name in array array['us_main_admin_settings','us_soulmate_admin_settings'] loop
  if to_regclass('public.'||name) is not null then execute format('create trigger astro_map_ad_scope before update of accounts on public.%I for each row execute function public.guard_astro_map_ad_scope()',name);end if;
 end loop;
end $$;
revoke all on function public.guard_astro_map_ad_scope() from public,anon,authenticated;

create function public.save_us_astro_map_spend(p_revision integer,p_rows jsonb) returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 perform 1 from us_astro_map_admin_settings where id and revision=p_revision for share;
 if not found then raise exception 'Settings changed; refresh again';end if;
 insert into "astro-map".us_astro_map_spend(day,revision,amount_cents,accounts,synced_at)
 select x.day,p_revision,x.amount_cents,x.accounts,x.synced_at from jsonb_to_recordset(p_rows) x(day date,amount_cents bigint,accounts jsonb,synced_at timestamptz)
 on conflict(day) do update set revision=excluded.revision,amount_cents=excluded.amount_cents,accounts=excluded.accounts,synced_at=excluded.synced_at
 where excluded.synced_at>=us_astro_map_spend.synced_at;
end $$;
create function public.set_us_astro_map_admin_cost(p_day date,p_ad integer,p_fulfillment integer,p_note text,p_actor text) returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 if p_day<'2026-12-14' or p_ad<0 or p_fulfillment<0 then raise exception 'Invalid costs';end if;
 insert into us_astro_map_admin_costs(day,ad_spend_cents,fulfillment_cents,note,updated_by) values(p_day,p_ad,p_fulfillment,left(p_note,1000),p_actor)
 on conflict(day) do update set ad_spend_cents=p_ad,fulfillment_cents=p_fulfillment,note=left(p_note,1000),updated_by=p_actor,updated_at=now();
 insert into us_astro_map_audit(actor,action,detail) values(p_actor,'admin_costs',jsonb_build_object('day',p_day,'adSpend',p_ad,'fulfillment',p_fulfillment));
end $$;
revoke all on function public.save_us_astro_map_spend(integer,jsonb),public.set_us_astro_map_admin_cost(date,integer,integer,text,text) from public,anon,authenticated;
grant execute on function public.save_us_astro_map_spend(integer,jsonb),public.set_us_astro_map_admin_cost(date,integer,integer,text,text) to service_role;
notify pgrst,'reload schema';
commit;
