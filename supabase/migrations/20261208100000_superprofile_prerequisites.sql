-- SuperProfile is disabled until configuration and acceptance checks pass. No gateway selection or existing row changes.
alter table public.payments
 add column if not exists app_id text,
 add column if not exists funnel_id text,
 add column if not exists gateway_merchant_id text,
 add column if not exists checkout_attempt_id text,
 add column if not exists report_inputs jsonb,
 add column if not exists consent_snapshot jsonb,
 add column if not exists superprofile_consent_finalized boolean not null default false,
 add column if not exists is_internal_order boolean not null default false,
 add column if not exists coupon_code text,
 add column if not exists is_test boolean not null default false,
 add column if not exists invoice_issued_at timestamptz,
 add column if not exists gateway_lease_owner text;
create table public.superprofile_outbox (
 id bigint generated always as identity primary key,
 order_id text not null references public.payments(id), kind text not null,
 state text not null default 'pending' check(state in ('pending','running','waiting_input','held','done')),
 attempts integer not null default 0, available_at timestamptz not null default now(),
 lease_owner text, lease_until timestamptz, last_error text, completed_at timestamptz,
 created_at timestamptz not null default now(), unique(order_id,kind)
);
create index superprofile_outbox_ready on public.superprofile_outbox(available_at) where state<>'done';
create table public.superprofile_report_locks(user_id text not null,feature text not null,owner text not null,expires_at timestamptz not null,primary key(user_id,feature));
alter table public.superprofile_report_locks enable row level security;
revoke all on public.superprofile_report_locks from public,anon,authenticated;
grant all on public.superprofile_report_locks to service_role;
create function public.claim_superprofile_report(p_user text,p_feature text,p_owner text) returns boolean language plpgsql security definer set search_path=public as $$
declare acquired boolean;
begin
 insert into public.superprofile_report_locks values(p_user,p_feature,p_owner,now()+interval '5 minutes')
 on conflict(user_id,feature) do update set owner=excluded.owner,expires_at=excluded.expires_at where superprofile_report_locks.expires_at<now() returning true into acquired;
 return coalesce(acquired,false);
end; $$;
revoke all on function public.claim_superprofile_report(text,text,text) from public,anon,authenticated;
grant execute on function public.claim_superprofile_report(text,text,text) to service_role;
-- Additive rollout: existing workers keep their RPC until the new deployment is ready.
-- No payment, entitlement, completed job, or original timestamp is rewritten.
create function public.claim_superprofile_lane_job(p_owner text, p_lane text)
returns setof public.superprofile_outbox language plpgsql security definer set search_path=public as $$
begin
 if p_lane not in ('all','commerce','reports') or p_lane is null then
  raise exception 'Invalid SuperProfile queue lane';
 end if;
 return query with candidate as (
  select id from public.superprofile_outbox
  where (state in ('pending','running') or (state='waiting_input' and kind like 'report:%'))
   and available_at<=now() and (lease_until is null or lease_until<now())
   and (p_lane='all' or (p_lane='reports' and kind like 'report:%')
     or (p_lane='commerce' and kind not like 'report:%'))
  order by available_at,id for update skip locked limit 1
 )
 update public.superprofile_outbox j set state='running',lease_owner=p_owner,
  lease_until=now()+interval '5 minutes',attempts=j.attempts+1
 from candidate c where j.id=c.id returning j.*;
end; $$;
revoke all on function public.claim_superprofile_lane_job(text,text) from public,anon,authenticated;
grant execute on function public.claim_superprofile_lane_job(text,text) to service_role;
create index if not exists superprofile_outbox_ready_lane_idx
 on public.superprofile_outbox ((kind like 'report:%'),available_at,id)
 where state in ('pending','running','waiting_input');

alter table public.superprofile_outbox enable row level security;
revoke all on public.superprofile_outbox from public,anon,authenticated;
grant select,insert,update on public.superprofile_outbox to service_role;
grant usage on sequence public.superprofile_outbox_id_seq to service_role;
create policy superprofile_outbox_service on public.superprofile_outbox for all to service_role using(true) with check(true);
create policy superprofile_report_lock_service on public.superprofile_report_locks for all to service_role using(true) with check(true);
