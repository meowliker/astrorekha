begin;
create table public.team_analytics_access (
 id uuid primary key default gen_random_uuid(),
 name text not null, email text not null,
 role text not null check(role in ('administrator','analyst','media_buyer','developer')),
 funnels text[] not null, channels text[] not null, protocols text[] not null,
 token_hash text unique check(token_hash ~ '^[0-9a-f]{64}$'),
 revision integer not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 updated_by text not null, revoked_at timestamptz, last_used_at timestamptz,
 requests bigint not null default 0, minute_at timestamptz, minute_calls integer not null default 0,
 check ((token_hash is null) = (revoked_at is not null))
);
alter table public.team_analytics_access enable row level security;
revoke all on public.team_analytics_access from public,anon,authenticated;
grant select,insert,update,delete on public.team_analytics_access to service_role;
create function public.team_analytics_use(p_hash text,p_protocol text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.team_analytics_access; m timestamptz := date_trunc('minute',now());
begin
 update public.team_analytics_access set last_used_at=now(),requests=requests+1,minute_at=m,
 minute_calls=case when minute_at=m then minute_calls+1 else 1 end
 where token_hash=p_hash and revoked_at is null and p_protocol=any(protocols) returning * into r;
 if not found then return null; end if;
 if r.minute_calls>60 then return '{"limited":true}'::jsonb; end if;
 return jsonb_build_object('id',r.id,'revision',r.revision,'role',r.role,'funnels',r.funnels,'channels',r.channels,'protocols',r.protocols);
end $$;
revoke all on function public.team_analytics_use(text,text) from public,anon,authenticated;
grant execute on function public.team_analytics_use(text,text) to service_role;
notify pgrst,'reload schema';
commit;
