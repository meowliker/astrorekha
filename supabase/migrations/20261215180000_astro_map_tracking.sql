begin;
create schema if not exists "astro-map";
revoke all on schema "astro-map" from public, anon, authenticated;
grant usage on schema "astro-map" to service_role;

-- Preserve historical $37 snapshots while accepting the new server-owned $27 offer.
alter table public.us_astro_map_orders drop constraint us_astro_map_orders_amount_cents_check;
alter table public.us_astro_map_orders add constraint us_astro_map_orders_amount_cents_check check(amount_cents in (2700,3700));

create table "astro-map".tracking_events (
 event_id text primary key,
 session_id uuid not null references public.us_astro_map_sessions(id),
 order_id text references public.us_astro_map_orders(id),
 event text not null check(event in ('page_view','landing','quiz_started','quiz_step','quiz_completed','email_saved','promo_view','offer','checkout_view','payment_info','checkout','checkout_error','purchase')),
 step text not null default '', page_path text not null,
 environment text not null check(environment in ('local','preview','production')),
 attribution jsonb not null default '{}',
 amount_cents integer check(amount_cents>=0), currency text not null default 'USD' check(currency='USD'),
 created_at timestamptz not null default now(),
 check(event<>'purchase' or order_id is not null)
);
create unique index astro_map_purchase_event on "astro-map".tracking_events(order_id) where event='purchase';
create index astro_map_events_session on "astro-map".tracking_events(session_id,created_at);
create index astro_map_events_reporting on "astro-map".tracking_events(environment,event,created_at);
create table "astro-map".tracking_deliveries (
 event_id text not null references "astro-map".tracking_events(event_id),
 provider text not null check(provider in ('meta','ga')),
 status text not null default 'pending' check(status in ('pending','sending','accepted','retry','blocked','expired')),
 attempts integer not null default 0,
 lease_id uuid, lease_until timestamptz,
 next_attempt_at timestamptz not null default now(),
 accepted_at timestamptz, last_error text,
 primary key(event_id,provider)
);
alter table "astro-map".tracking_events enable row level security;
alter table "astro-map".tracking_deliveries enable row level security;
revoke all on all tables in schema "astro-map" from public,anon,authenticated;
grant all on all tables in schema "astro-map" to service_role;

-- Public RPC entry points keep the private schema unexposed to the browser/Data API.
create function public.record_us_astro_map_tracking(p_event_id text,p_session uuid,p_event text,p_step text,p_path text,p_amount integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.us_astro_map_sessions; e "astro-map".tracking_events;
begin
 select * into s from public.us_astro_map_sessions where id=p_session;
 if not found or p_event='purchase' or p_event_id !~ '^am_[a-f0-9]{64}$' or p_path !~ '^/us/astro-map(/|$)' then raise exception 'Invalid tracking event';end if;
 insert into "astro-map".tracking_events(event_id,session_id,event,step,page_path,environment,attribution,amount_cents)
 values(p_event_id,s.id,p_event,p_step,p_path,s.environment,s.attribution,p_amount)
 on conflict(event_id) do nothing;
 select * into e from "astro-map".tracking_events where event_id=p_event_id;
 if e.session_id<>s.id or e.event<>p_event then raise exception 'Event identity mismatch';end if;
 if s.environment='production' then
  insert into "astro-map".tracking_deliveries(event_id,provider)values(e.event_id,'meta') on conflict do nothing;
 end if;
 return jsonb_build_object('eventId',e.event_id,'event',e.event,'step',e.step,'environment',e.environment);
end $$;

create function public.queue_us_astro_map_tracking_purchase() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.payment_status='paid' and old.payment_status<>'paid' and new.payment_mode='live' and new.environment='production' then
  insert into "astro-map".tracking_events(event_id,session_id,order_id,event,page_path,environment,attribution,amount_cents,created_at)
  values(new.id,new.session_id,new.id,'purchase','/us/astro-map/payment','production',new.attribution,new.amount_cents,new.paid_at) on conflict do nothing;
  insert into "astro-map".tracking_deliveries(event_id,provider)values(new.id,'meta'),(new.id,'ga') on conflict do nothing;
 end if;return new;
end $$;
create trigger us_astro_map_tracking_purchase after update on public.us_astro_map_orders for each row execute function public.queue_us_astro_map_tracking_purchase();

create function public.claim_us_astro_map_tracking(p_provider text,p_limit integer default 10)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_provider not in ('meta','ga') then raise exception 'Invalid provider';end if;
 return query with candidates as (
  select d.event_id from "astro-map".tracking_deliveries d join "astro-map".tracking_events e using(event_id)
  where d.provider=p_provider and e.environment='production' and d.next_attempt_at<=now()
  and (d.status in ('pending','retry','blocked') or (d.status='sending' and d.lease_until<now()))
  order by (e.event='purchase') desc,e.created_at for update of d skip locked limit greatest(1,least(p_limit,20))
 ), claimed as (
  update "astro-map".tracking_deliveries d set status='sending',attempts=attempts+1,lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  from candidates c where d.event_id=c.event_id and d.provider=p_provider returning d.*
 ) select to_jsonb(c)||jsonb_build_object('event',to_jsonb(e),'email',case when e.event in ('email_saved','purchase') then coalesce(o.customer_email,s.customer_email) end)
 from claimed c join "astro-map".tracking_events e using(event_id)
 join public.us_astro_map_sessions s on s.id=e.session_id left join public.us_astro_map_orders o on o.id=e.order_id;
end $$;
create function public.finish_us_astro_map_tracking(p_event text,p_provider text,p_lease uuid,p_status text,p_error text default null)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_status not in ('accepted','retry','blocked','expired') then raise exception 'Invalid status';end if;
 update "astro-map".tracking_deliveries set status=p_status,lease_id=null,lease_until=null,
 accepted_at=case when p_status='accepted' then now() else null end,last_error=left(p_error,200),
 next_attempt_at=now()+case when p_status='blocked' then interval '15 minutes' else least(interval '6 hours',interval '30 seconds'*power(2,least(attempts,10))) end
 where event_id=p_event and provider=p_provider and status='sending' and lease_id=p_lease;
end $$;

create function public.merge_us_astro_map_attribution(p_session uuid,p_attribution jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 update public.us_astro_map_sessions set attribution=attribution||p_attribution||
 jsonb_build_object('firstTouch',coalesce(nullif(attribution->'firstTouch','null'::jsonb),p_attribution->'firstTouch'))||
 case when coalesce(attribution->'lastTouch'->>'captured_at','')>coalesce(p_attribution->'lastTouch'->>'captured_at','') then jsonb_build_object('lastTouch',attribution->'lastTouch') else '{}'::jsonb end
 where id=p_session returning attribution into result;
 return result;
end $$;
revoke all on function public.record_us_astro_map_tracking(text,uuid,text,text,text,integer),public.queue_us_astro_map_tracking_purchase(),public.claim_us_astro_map_tracking(text,integer),public.finish_us_astro_map_tracking(text,text,uuid,text,text),public.merge_us_astro_map_attribution(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_us_astro_map_tracking(text,uuid,text,text,text,integer),public.claim_us_astro_map_tracking(text,integer),public.finish_us_astro_map_tracking(text,text,uuid,text,text),public.merge_us_astro_map_attribution(uuid,jsonb) to service_role;
-- Service-only RPCs support both the current public tables and the final schema cutover.
create function public.record_us_astro_map_stage(p_session uuid,p_event text,p_step text default '')
returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 insert into us_astro_map_events(session_id,event,step) values(p_session,p_event,p_step) on conflict(session_id,event,step) do nothing;
end $$;
create function public.set_us_astro_map_cost(p_day date,p_ad integer,p_fulfillment integer,p_note text,p_actor text)
returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 insert into us_astro_map_costs(day,ad_spend_cents,fulfillment_cents,note,updated_by)values(p_day,p_ad,p_fulfillment,p_note,p_actor)
 on conflict(day) do update set ad_spend_cents=excluded.ad_spend_cents,fulfillment_cents=excluded.fulfillment_cents,note=excluded.note,updated_by=excluded.updated_by,updated_at=now();
end $$;
revoke all on function public.record_us_astro_map_stage(uuid,text,text),public.set_us_astro_map_cost(date,integer,integer,text,text) from public,anon,authenticated;
grant execute on function public.record_us_astro_map_stage(uuid,text,text),public.set_us_astro_map_cost(date,integer,integer,text,text) to service_role;

-- Move core data without copying rows. Compatibility views preserve deployed API readers/writers.
-- Legacy events and costs stay as public tables until the app's upsert calls use the RPCs above.
do $$ declare t text; f record; definition text; moved text[]:=array['us_astro_map_sessions','us_astro_map_orders','us_astro_map_assets','us_astro_map_invoices','us_astro_map_deliveries','us_astro_map_audit','us_astro_map_report_jobs']; begin
 foreach t in array moved loop
  execute format('alter table public.%I set schema "astro-map"',t);
  execute format('create view public.%I with (security_invoker=true) as select * from "astro-map".%I',t,t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
 alter sequence public.us_astro_map_invoice_seq set schema "astro-map";
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like '%us_astro_map%' loop
  definition:=pg_get_functiondef(f.oid);
  foreach t in array moved loop definition:=replace(definition,'public.'||t,'"astro-map".'||t);end loop;
  execute definition;
  execute format('alter function %s set search_path=pg_catalog,"astro-map",public',f.oid::regprocedure);
 end loop;
end $$;
revoke all on all tables in schema "astro-map" from public,anon,authenticated;
grant all on all tables in schema "astro-map" to service_role;
grant usage,select on all sequences in schema "astro-map" to service_role;
notify pgrst,'reload schema';
commit;
