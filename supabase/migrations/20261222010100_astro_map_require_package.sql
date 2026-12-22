-- Apply once the plan-aware checkout is serving production. Existing untagged
-- orders keep their purchased collection and may still complete or be refunded.
begin;
create or replace function public.guard_us_astro_map_plan() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if tg_op='INSERT' then
    if new.plan_id is null then raise exception 'Order package required'; end if;
  elsif new.plan_id is distinct from old.plan_id then
    raise exception 'Order package is immutable';
  end if;
  return new;
end $$;
create trigger us_astro_map_plan_required before insert on "astro-map".us_astro_map_orders
for each row execute function public.guard_us_astro_map_plan();
commit;
