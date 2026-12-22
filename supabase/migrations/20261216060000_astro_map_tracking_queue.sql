begin;

-- A blocked Meta delivery has no matching identity in its fixed event snapshot.
-- Keep the record and reason, but do not spend another worker slot on it.
-- Provider failures are separate ('retry') and still use exponential backoff.
create or replace function public.claim_us_astro_map_tracking(p_provider text, p_limit integer default 10)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
  if p_provider not in ('meta','ga') then raise exception 'Invalid provider'; end if;
  return query
  with candidates as (
    select d.event_id
    from "astro-map".tracking_deliveries d
    join "astro-map".tracking_events e using(event_id)
    where d.provider=p_provider and e.environment='production'
      and d.accepted_at is null and d.next_attempt_at<=now()
      and (d.status in ('pending','retry')
        or (p_provider='ga' and d.status='blocked')
        or (d.status='sending' and d.lease_until<now()))
    -- Give new Meta events first access to each batch, purchases first.
    order by (p_provider='meta' and d.status='pending') desc,
             (e.event='purchase') desc, e.created_at, d.event_id
    for update of d skip locked limit greatest(1,least(p_limit,20))
  ), claimed as (
    update "astro-map".tracking_deliveries d
    set status='sending', attempts=d.attempts+1, lease_id=gen_random_uuid(),
        lease_until=now()+interval '2 minutes'
    from candidates c
    where d.event_id=c.event_id and d.provider=p_provider
    returning d.*
  )
  select to_jsonb(c)||jsonb_build_object('event',to_jsonb(e),
    'email',case when e.event in ('email_saved','purchase') then coalesce(o.customer_email,s.customer_email) end)
  from claimed c join "astro-map".tracking_events e using(event_id)
  join "astro-map".us_astro_map_sessions s on s.id=e.session_id
  left join "astro-map".us_astro_map_orders o on o.id=e.order_id;
end $$;

create or replace function public.finish_us_astro_map_tracking(
  p_event text, p_provider text, p_lease uuid, p_status text, p_error text default null
)
returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
  if p_status not in ('accepted','retry','blocked','expired') then raise exception 'Invalid status'; end if;
  update "astro-map".tracking_deliveries
  set status=p_status, lease_id=null, lease_until=null, last_error=left(p_error,200),
      accepted_at=case when p_status='accepted' then now() end,
      next_attempt_at=case
        when p_status='blocked' and p_provider='meta' then 'infinity'::timestamptz
        when p_status='blocked' then now()+interval '15 minutes'
        else now()+least(interval '6 hours',interval '30 seconds'*power(2,least(attempts,10)))
      end
  where event_id=p_event and provider=p_provider and status='sending'
    and lease_id=p_lease and accepted_at is null;
end $$;

update "astro-map".tracking_deliveries
set next_attempt_at='infinity'::timestamptz
where provider='meta' and status='blocked' and accepted_at is null and isfinite(next_attempt_at);

create index astro_map_tracking_due on "astro-map".tracking_deliveries(provider,next_attempt_at)
where accepted_at is null and (status in ('pending','retry','sending') or (provider='ga' and status='blocked'));

commit;
