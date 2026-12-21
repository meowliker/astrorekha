begin;
-- Internal dispatch time only. Customer delivery promises and invoice snapshots are unchanged.
create function public.schedule_us_astro_map_report_delivery() returns trigger
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare paid timestamptz;
begin
 if new.kind='report' and new.submitted_at is null and new.provider_message_id is null then
  select paid_at into paid from "astro-map".us_astro_map_orders where id=new.order_id;
  if paid is not null then new.scheduled_at:=paid+interval '12 hours'; end if;
 end if;
 return new;
end $$;
create trigger us_astro_map_report_schedule before insert or update on "astro-map".us_astro_map_deliveries
for each row execute function public.schedule_us_astro_map_report_delivery();
-- Never modify or requeue a message that may already have been submitted.
update "astro-map".us_astro_map_deliveries d set scheduled_at=o.paid_at+interval '12 hours'
from "astro-map".us_astro_map_orders o where d.order_id=o.id and d.kind='report'
and d.submitted_at is null and d.provider_message_id is null and d.status in ('queued','failed','sending') and o.paid_at is not null;
create or replace function public.claim_us_astro_map_delivery() returns setof "astro-map".us_astro_map_deliveries
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare job "astro-map".us_astro_map_deliveries;
begin
 update "astro-map".us_astro_map_deliveries set status=case when submitted_at is null then 'queued' else 'needs_review' end,last_error='Worker interrupted; submitted messages require reconciliation',updated_at=now() where status='sending' and lease_until<now();
 update "astro-map".us_astro_map_deliveries d set status='cancelled',updated_at=now() from "astro-map".us_astro_map_orders o where o.id=d.order_id and d.status='queued' and o.refunded_cents>0;
 select d.* into job from "astro-map".us_astro_map_deliveries d join "astro-map".us_astro_map_orders o on o.id=d.order_id
 where d.status='queued' and d.submitted_at is null and d.provider_message_id is null and d.scheduled_at<=now()
 and o.payment_status='paid' and o.payment_mode='live' and o.environment='production' and o.refunded_cents=0
 and (d.kind='confirmation' or (o.paid_at is not null and o.paid_at+interval '12 hours'<=now() and o.report_bundle_approved_at is not null and public.us_astro_map_bundle_ready(o.id)
 and exists(select 1 from "astro-map".us_astro_map_deliveries c where c.order_id=o.id and c.kind='confirmation' and c.status in ('accepted','delivered'))))
 order by d.scheduled_at,d.id for update of d skip locked limit 1;
 if not found then return;end if;
 return query update "astro-map".us_astro_map_deliveries set status='sending',lease_id=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now() where id=job.id returning *;
end $$;

-- Fence stale workers immediately before the external POST. A crash after this barrier is
-- deliberately held for reconciliation, never interpreted as permission to send again.
create or replace function public.begin_us_astro_map_delivery(p_id uuid,p_lease uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders; d "astro-map".us_astro_map_deliveries;
begin
 select o1.* into o from "astro-map".us_astro_map_orders o1 join "astro-map".us_astro_map_deliveries d1 on d1.order_id=o1.id where d1.id=p_id for update of o1;
 select * into d from "astro-map".us_astro_map_deliveries where id=p_id for update;
 if d.id is null or d.status<>'sending' or d.lease_id is distinct from p_lease or d.lease_until<=now() or d.submitted_at is not null or d.provider_message_id is not null
 or o.payment_status<>'paid' or o.environment<>'production' or o.payment_mode<>'live' or o.refunded_cents>0 then return false;end if;
 if d.kind='report' and (o.paid_at is null or o.paid_at+interval '12 hours'>now() or d.scheduled_at>now() or o.report_bundle_approved_at is null or not public.us_astro_map_bundle_ready(o.id)) then return false;end if;
 update "astro-map".us_astro_map_deliveries set submitted_at=now(),updated_at=now() where id=p_id;
 return true;
end $$;


revoke all on function public.schedule_us_astro_map_report_delivery() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
