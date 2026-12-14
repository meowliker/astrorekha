begin;
create table public.us_astro_map_report_jobs (
 order_id text primary key references public.us_astro_map_orders(id),
 status text not null default 'queued' check(status in ('queued','running','ready','failed','cancelled')),
 stage text not null default 'birth' check(stage in ('birth','map','pdf','complete')),
 checkpoint jsonb not null default '{}', attempts integer not null default 0,
 lease_id uuid, lease_until timestamptz, next_attempt_at timestamptz not null default now(),
 last_error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.us_astro_map_report_jobs enable row level security;
revoke all on public.us_astro_map_report_jobs from anon,authenticated;
grant all on public.us_astro_map_report_jobs to service_role;
create function public.queue_us_astro_map_report() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.payment_status='paid' and new.environment='production' and new.payment_mode='live' and new.refunded_cents=0 and new.review_status='pending' then
  insert into us_astro_map_report_jobs(order_id) values(new.id) on conflict do nothing;
 end if;return new;
end $$;
create trigger us_astro_map_report_purchase after update on public.us_astro_map_orders for each row execute function public.queue_us_astro_map_report();
insert into us_astro_map_report_jobs(order_id)
 select id from us_astro_map_orders where payment_status='paid' and environment='production' and payment_mode='live' and refunded_cents=0 and review_status='pending';

create function public.claim_us_astro_map_report() returns setof public.us_astro_map_report_jobs language plpgsql security definer set search_path=public as $$
declare job us_astro_map_report_jobs;
begin
 update us_astro_map_report_jobs set status=case when attempts>=4 then 'failed' else 'queued' end,lease_id=null,lease_until=null,last_error='Worker interrupted; resuming saved calculation',updated_at=now() where status='running' and lease_until<now();
 update us_astro_map_report_jobs j set status='cancelled',lease_id=null,lease_until=null,updated_at=now() from us_astro_map_orders o where o.id=j.order_id and j.status in ('queued','running','failed') and (o.refunded_cents>0 or o.review_status='approved');
 select j.* into job from us_astro_map_report_jobs j join us_astro_map_orders o on o.id=j.order_id where j.status='queued' and j.next_attempt_at<=now() and o.environment='production' and o.payment_mode='live' and o.payment_status='paid' and o.refunded_cents=0 and o.review_status='pending' order by j.created_at for update of j skip locked limit 1;
 if not found then return;end if;
 return query update us_astro_map_report_jobs set status='running',attempts=attempts+1,lease_id=gen_random_uuid(),lease_until=now()+interval '6 minutes',updated_at=now() where order_id=job.order_id returning *;
end $$;

create function public.finish_us_astro_map_report(p_order text,p_lease uuid,p_path text,p_sha text,p_size integer) returns void language plpgsql security definer set search_path=public as $$
declare o us_astro_map_orders; j us_astro_map_report_jobs;
begin
 select * into o from us_astro_map_orders where id=p_order for update;
 select * into j from us_astro_map_report_jobs where order_id=p_order for update;
 if o.id is null or j.order_id is null or j.status<>'running' or j.lease_id is distinct from p_lease or j.lease_until<=now() or j.stage<>'pdf' or not(j.checkpoint ? 'report') or o.environment<>'production' or o.payment_mode<>'live' or o.payment_status<>'paid' or o.refunded_cents>0 or o.review_status<>'pending' then raise exception 'Report lease or paid order is no longer eligible';end if;
 if p_path<>p_order||'/generated-'||p_sha||'.pdf' or p_sha !~ '^[a-f0-9]{64}$' or p_size<5000 or p_size>3145728 then raise exception 'Invalid generated PDF';end if;
 perform register_us_astro_map_asset(p_order,p_path,p_sha,p_size,'astro-map-automation');
 perform approve_us_astro_map_order(p_order,'astro-map-automation','Calculated map, content, layout and private file checksum validated automatically.');
 update us_astro_map_report_jobs set status='ready',stage='complete',lease_id=null,lease_until=null,last_error=null,updated_at=now() where order_id=p_order;
 insert into us_astro_map_audit(actor,action,order_id,detail)values('astro-map-automation','generate_report',p_order,jsonb_build_object('sha256',p_sha,'size',p_size));
end $$;

create function public.retry_us_astro_map_report(p_order text,p_actor text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform 1 from us_astro_map_orders where id=p_order and environment='production' and payment_mode='live' and payment_status='paid' and refunded_cents=0 and review_status='pending' for update;
 if not found then raise exception 'Eligible paid order required';end if;
 update us_astro_map_report_jobs set status='queued',attempts=0,lease_id=null,lease_until=null,last_error=null,next_attempt_at=now(),updated_at=now() where order_id=p_order and status='failed';
 if not found then raise exception 'Only failed jobs can be retried';end if;
 insert into us_astro_map_audit(actor,action,order_id)values(p_actor,'retry_generation',p_order);
end $$;
revoke all on function public.queue_us_astro_map_report(),public.claim_us_astro_map_report(),public.finish_us_astro_map_report(text,uuid,text,text,integer),public.retry_us_astro_map_report(text,text) from public,anon,authenticated;
grant execute on function public.claim_us_astro_map_report(),public.finish_us_astro_map_report(text,uuid,text,text,integer),public.retry_us_astro_map_report(text,text) to service_role;
commit;
