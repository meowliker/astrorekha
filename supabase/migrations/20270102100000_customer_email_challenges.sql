begin;

-- Legacy OTPs and reset links are server-only. New challenges are stored as digests.
revoke all on table public.otp_codes from public, anon, authenticated;

create table if not exists public.customer_email_challenges (
  email text not null,
  purpose text not null check (purpose in ('signin', 'reset')),
  digest text not null,
  expires_at timestamptz not null,
  failures integer not null default 0,
  primary key (email, purpose)
);
create table if not exists public.customer_auth_rate_limits (
  scope text not null,
  subject text not null,
  hits integer not null,
  expires_at timestamptz not null,
  primary key (scope, subject)
);
alter table public.customer_email_challenges enable row level security;
alter table public.customer_auth_rate_limits enable row level security;
revoke all on public.customer_email_challenges, public.customer_auth_rate_limits from public, anon, authenticated;
grant all on public.customer_email_challenges, public.customer_auth_rate_limits to service_role;

create or replace function public.take_customer_auth_attempt(
  p_scope text, p_subject text, p_limit integer, p_seconds integer
) returns boolean language plpgsql set search_path = public, pg_temp as $$
declare accepted boolean;
begin
  insert into public.customer_auth_rate_limits as old (scope,subject,hits,expires_at)
  values (p_scope,p_subject,1,now()+make_interval(secs=>p_seconds))
  on conflict (scope,subject) do update set
    hits = case when old.expires_at <= now() then 1 else old.hits+1 end,
    expires_at = case when old.expires_at <= now() then excluded.expires_at else old.expires_at end
  where old.expires_at <= now() or old.hits < p_limit
  returning true into accepted;
  return coalesce(accepted,false);
end;
$$;

create or replace function public.consume_customer_email_challenge(p_email text, p_purpose text, p_digest text)
returns boolean language plpgsql set search_path = public, pg_temp as $$
declare challenge public.customer_email_challenges%rowtype;
begin
  select * into challenge from public.customer_email_challenges
    where email=p_email and purpose=p_purpose for update;
  if not found then return false; end if;
  if challenge.expires_at <= now() or challenge.failures >= 5 then
    delete from public.customer_email_challenges where email=p_email and purpose=p_purpose;
    return false;
  end if;
  if challenge.digest <> p_digest then
    if challenge.failures = 4 then
      delete from public.customer_email_challenges where email=p_email and purpose=p_purpose;
    else
      update public.customer_email_challenges set failures=challenge.failures+1
        where email=p_email and purpose=p_purpose;
    end if;
    return false;
  end if;
  delete from public.customer_email_challenges where email=p_email and purpose=p_purpose;
  return true;
end;
$$;
revoke all on function public.take_customer_auth_attempt(text,text,integer,integer),
  public.consume_customer_email_challenge(text,text,text) from public, anon, authenticated;
grant execute on function public.take_customer_auth_attempt(text,text,integer,integer),
  public.consume_customer_email_challenge(text,text,text) to service_role;
commit;
