-- US-only reporting inventory and a durable, silent backfill queue. No ad/payment mutations.
create table public.us_meta_ad_catalog (
  account_id text not null, ad_id text not null, created_at timestamptz,
  data jsonb not null, scanned_at timestamptz not null default now(),
  primary key(account_id,ad_id)
);
create table public.us_ad_discovery_state (
  id boolean primary key default true check(id), owner uuid, lease_until timestamptz,
  checked_at timestamptz, result jsonb
);
insert into public.us_ad_discovery_state(id) values(true);
create table public.us_ad_backfill_jobs (
  funnel text primary key check(funnel in ('us_main','us_soulmate')),
  revision integer not null, next_date text not null, end_date text not null,
  updated_at timestamptz not null default now()
);
alter table public.us_meta_ad_catalog enable row level security;
alter table public.us_ad_discovery_state enable row level security;
alter table public.us_ad_backfill_jobs enable row level security;
revoke all on public.us_meta_ad_catalog,public.us_ad_discovery_state,public.us_ad_backfill_jobs from public,anon,authenticated;
grant all on public.us_meta_ad_catalog,public.us_ad_discovery_state,public.us_ad_backfill_jobs to service_role;

create function public.claim_us_ad_discovery(p_owner uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 update us_ad_discovery_state set owner=p_owner,lease_until=now()+interval '6 minutes'
 where id=true and (lease_until is null or lease_until<now());
 return found;
end $$;

-- Canonical reporting configuration, excluding credentials, labels and discovery exclusions.
create function public.us_reporting_scope(p_accounts jsonb, p_base boolean default false) returns jsonb
language sql immutable set search_path=public as $$
 select coalesce(jsonb_agg(case when p_base then a-'accessToken'-'label'-'excludedAdIds'-'adIds'-'campaignIds'
 else a-'accessToken'-'label'-'excludedAdIds' end order by a->>'accountId'),'[]'::jsonb)
 from jsonb_array_elements(p_accounts) a
$$;

-- One lock covers BOTH funnels, including manual saves and discovery. Revisions reject stale clients.
create function public.save_us_reporting_settings(p_funnel text,p_revision integer,p_accounts jsonb,p_rate numeric)
returns integer language plpgsql security definer set search_path=public as $$
declare
 v_old jsonb; v_other jsonb; v_revision integer; v_from text; v_floor text;
 v_today text:=to_char(now() at time zone 'UTC'-interval '6 hours','YYYY-MM-DD');
 v_table text; v_sheet text; v_a jsonb; v_b jsonb; v_new_scope text;
begin
 if p_funnel not in ('us_main','us_soulmate') or jsonb_typeof(p_accounts)<>'array' then raise exception 'Invalid US reporting settings.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('us_profit_ad_assignments',0));
 perform 1 from us_main_admin_settings where id=true for update;
 perform 1 from us_soulmate_admin_settings where id=true for update;
 v_table:=p_funnel||'_admin_settings'; v_sheet:=p_funnel||'_profit_sheet';
 v_floor:=case when p_funnel='us_main' then '2026-11-12' else '2026-10-28' end;
 execute format('select accounts,revision from %I where id=true',v_table) into v_old,v_revision;
 if v_revision<>p_revision then raise exception 'Settings changed. Reload and try again.'; end if;
 execute format('select accounts from %I where id=true',case when p_funnel='us_main' then 'us_soulmate_admin_settings' else 'us_main_admin_settings' end) into v_other;
 for v_a in select value from jsonb_array_elements(p_accounts) loop
   for v_b in select value from jsonb_array_elements(v_other) where value->>'accountId'=v_a->>'accountId' loop
     if (v_a ? 'adIds' and v_b ? 'adIds' and exists(select 1 from jsonb_array_elements_text(v_a->'adIds') x join jsonb_array_elements_text(v_b->'adIds') y on x.value=y.value))
       or ((not(v_a ? 'adIds') or not(v_b ? 'adIds')) and exists(select 1 from jsonb_array_elements_text(v_a->'campaignIds') x join jsonb_array_elements_text(v_b->'campaignIds') y on x.value=y.value)) then
       raise exception 'An ad or full campaign is already assigned to the other US funnel. Remove that assignment first.';
     end if;
   end loop;
 end loop;
 -- Token/exclusion/label-only edits do not invalidate spend or create needless jobs.
 if us_reporting_scope(v_old)=us_reporting_scope(p_accounts) then
   if v_old=p_accounts then return v_revision; end if;
   execute format('update %I set accounts=$1,exchange_rate=$2,revision=revision+1,updated_at=now() where id=true returning revision',v_table)
   into v_revision using p_accounts,p_rate;
   execute format('update %I set config_revision=$1 where config_revision=$2',v_sheet) using v_revision,p_revision;
   update us_ad_backfill_jobs set revision=v_revision where funnel=p_funnel;
   return v_revision;
 end if;
 v_from:=v_floor;
 -- For ad-only changes the earliest creation time is a conservative lower bound on delivery.
 -- Unknown creation times or full-campaign changes recheck all history instead.
 if us_reporting_scope(v_old,true)=us_reporting_scope(p_accounts,true)
    and not exists(
      select 1 from jsonb_array_elements(v_old) o join jsonb_array_elements(p_accounts) n on o->>'accountId'=n->>'accountId'
      where (o->'adIds' is distinct from n->'adIds' or o->'campaignIds' is distinct from n->'campaignIds')
      and (not(o ? 'adIds') or not(n ? 'adIds'))
    ) then
   with old_ads as (select a->>'accountId' account_id,jsonb_array_elements_text(a->'adIds') ad_id from jsonb_array_elements(v_old) a),
   new_ads as (select a->>'accountId' account_id,jsonb_array_elements_text(a->'adIds') ad_id from jsonb_array_elements(p_accounts) a),
   changed as ((select * from old_ads except select * from new_ads) union (select * from new_ads except select * from old_ads))
   select case when count(*)=0 or count(c.created_at)<>count(*) then v_floor
     else greatest(v_floor,least(v_today,to_char(min(c.created_at) at time zone 'UTC'-interval '6 hours','YYYY-MM-DD'))) end
   into v_from from changed x left join us_meta_ad_catalog c using(account_id,ad_id);
 end if;
 v_new_scope:=case when exists(select 1 from jsonb_array_elements(p_accounts) a where a ? 'adIds') then 'selected_ads_v1' else 'selected_campaigns_v1' end;
 execute format('update %I set accounts=$1,exchange_rate=$2,revision=revision+1,updated_at=now() where id=true returning revision',v_table)
 into v_revision using p_accounts,p_rate;
 -- Preserve only proven unaffected, already-current history; stale rows stay stale.
 execute format('update %I set config_revision=$1 where config_revision=$2 and date<$3 and data->>''adScope''=$4',v_sheet)
 using v_revision,p_revision,v_from,v_new_scope;
 insert into us_ad_backfill_jobs(funnel,revision,next_date,end_date)
 values(p_funnel,v_revision,v_from,v_today)
 on conflict(funnel) do update set revision=excluded.revision,
   next_date=least(us_ad_backfill_jobs.next_date,excluded.next_date),end_date=greatest(us_ad_backfill_jobs.end_date,excluded.end_date),updated_at=now();
 return v_revision;
end $$;

create or replace function public.save_us_main_profit_settings(p_revision integer,p_accounts jsonb,p_rate numeric)
returns integer language sql security definer set search_path=public as $$
 select save_us_reporting_settings('us_main',p_revision,p_accounts,p_rate)
$$;
create or replace function public.save_us_soulmate_profit_settings(p_revision integer,p_accounts jsonb,p_rate numeric)
returns integer language sql security definer set search_path=public as $$
 select save_us_reporting_settings('us_soulmate',p_revision,p_accounts,p_rate)
$$;
revoke all on function public.claim_us_ad_discovery(uuid),public.us_reporting_scope(jsonb,boolean),public.save_us_reporting_settings(text,integer,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.claim_us_ad_discovery(uuid),public.us_reporting_scope(jsonb,boolean),public.save_us_reporting_settings(text,integer,jsonb,numeric) to service_role;
