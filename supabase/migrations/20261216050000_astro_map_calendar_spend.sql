-- Calendar-day spend is isolated from the existing 11:30 AM snapshots.
create table "astro-map".us_astro_map_calendar_spend (like "astro-map".us_astro_map_spend including all);
alter table "astro-map".us_astro_map_calendar_spend enable row level security;
create view public.us_astro_map_calendar_spend with (security_invoker=true) as select * from "astro-map".us_astro_map_calendar_spend;
revoke all on public.us_astro_map_calendar_spend,"astro-map".us_astro_map_calendar_spend from public,anon,authenticated;
grant select,insert,update on public.us_astro_map_calendar_spend,"astro-map".us_astro_map_calendar_spend to service_role;
create function public.save_us_astro_map_calendar_spend(p_revision integer,p_rows jsonb) returns void language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 perform 1 from us_astro_map_admin_settings where id and revision=p_revision for share;
 if not found then raise exception 'Settings changed; refresh again';end if;
 insert into "astro-map".us_astro_map_calendar_spend(day,revision,amount_cents,accounts,synced_at)
 select x.day,p_revision,x.amount_cents,x.accounts,x.synced_at from jsonb_to_recordset(p_rows) x(day date,amount_cents bigint,accounts jsonb,synced_at timestamptz)
 on conflict(day) do update set revision=excluded.revision,amount_cents=excluded.amount_cents,accounts=excluded.accounts,synced_at=excluded.synced_at
 where excluded.synced_at>=us_astro_map_calendar_spend.synced_at;
end $$;
revoke all on function public.save_us_astro_map_calendar_spend(integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_us_astro_map_calendar_spend(integer,jsonb) to service_role;
notify pgrst,'reload schema';
