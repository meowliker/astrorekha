begin;

-- Keep this migration local until the complete release is approved.
-- The original single-file asset remains compatible with the map generator.
alter table "astro-map".us_astro_map_orders add column report_bundle_approved_at timestamptz;
create or replace view public.us_astro_map_orders with (security_invoker=true) as select * from "astro-map".us_astro_map_orders;
create table "astro-map".us_astro_map_report_files (
 order_id text not null references "astro-map".us_astro_map_orders(id),
 kind text not null check(kind in ('astrocartography','natal','love','numerology')),
 storage_path text not null unique,
 sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 size_bytes integer not null check(size_bytes between 100 and 3145728),
 input_confirmed_at timestamptz not null,
 uploaded_at timestamptz not null default now(),
 primary key(order_id,kind), unique(order_id,sha256)
);
alter table "astro-map".us_astro_map_report_files enable row level security;
create view public.us_astro_map_report_files with (security_invoker=true) as select * from "astro-map".us_astro_map_report_files;
revoke all on "astro-map".us_astro_map_report_files,public.us_astro_map_report_files from public,anon,authenticated;
grant select,insert,update,delete on "astro-map".us_astro_map_report_files,public.us_astro_map_report_files to service_role;

-- Preserve any previously calculated map; never treat one PDF as the complete bundle.
insert into "astro-map".us_astro_map_report_files(order_id,kind,storage_path,sha256,size_bytes,input_confirmed_at,uploaded_at)
 select a.order_id,'astrocartography',a.storage_path,a.sha256,a.size_bytes,coalesce(o.birth_details_confirmed_at,o.paid_at),a.uploaded_at
 from "astro-map".us_astro_map_assets a join "astro-map".us_astro_map_orders o on o.id=a.order_id
 where o.payment_status='paid' and public.us_astro_map_details_ready(o.id) and a.size_bytes>=100 and a.sha256 ~ '^[a-f0-9]{64}$';

create function public.us_astro_map_bundle_ready(p_order text) returns boolean
language sql stable security definer set search_path=pg_catalog,"astro-map",public as $$
 select coalesce((select public.us_astro_map_details_ready(o.id) and count(f.kind)=4 and sum(f.size_bytes)<=6291456
 from "astro-map".us_astro_map_orders o left join "astro-map".us_astro_map_report_files f
 on f.order_id=o.id and f.input_confirmed_at=coalesce(o.birth_details_confirmed_at,o.paid_at)
 where o.id=p_order group by o.id),false)
$$;

create function public.guard_us_astro_map_report_file() returns trigger
language plpgsql set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 if tg_op='UPDATE' and row(new.order_id,new.kind) is distinct from row(old.order_id,old.kind) then raise exception 'Report identity is immutable';end if;
 select * into o from "astro-map".us_astro_map_orders where id=case when tg_op='DELETE' then old.order_id else new.order_id end for update;
 if o.id is null or o.payment_status<>'paid' or o.refunded_cents>0 or o.report_bundle_approved_at is not null or not public.us_astro_map_details_ready(o.id)
 or exists(select 1 from "astro-map".us_astro_map_deliveries where order_id=o.id and kind='report' and submitted_at is not null)
 then raise exception 'Report files are not editable for this order';end if;
 if tg_op='DELETE' then return old;end if;
 if new.input_confirmed_at is distinct from coalesce(o.birth_details_confirmed_at,o.paid_at) or new.storage_path not like o.id||'/%' or new.storage_path like '%..%' then raise exception 'Report must belong to this order and its confirmed inputs';end if;
 return new;
end $$;
create trigger us_astro_map_report_file_guard before insert or update or delete on "astro-map".us_astro_map_report_files for each row execute function public.guard_us_astro_map_report_file();

create function public.register_us_astro_map_report_file(p_order text,p_kind text,p_path text,p_sha text,p_size integer,p_actor text) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 if o.id is null then raise exception 'Order not found';end if;
 insert into "astro-map".us_astro_map_report_files(order_id,kind,storage_path,sha256,size_bytes,input_confirmed_at)
 values(p_order,p_kind,p_path,p_sha,p_size,coalesce(o.birth_details_confirmed_at,o.paid_at))
 on conflict(order_id,kind) do update set storage_path=excluded.storage_path,sha256=excluded.sha256,size_bytes=excluded.size_bytes,input_confirmed_at=excluded.input_confirmed_at,uploaded_at=now();
 if p_kind='astrocartography' then
  insert into "astro-map".us_astro_map_assets(order_id,storage_path,sha256,size_bytes) values(p_order,p_path,p_sha,p_size)
  on conflict(order_id) do update set storage_path=excluded.storage_path,sha256=excluded.sha256,size_bytes=excluded.size_bytes,uploaded_at=now();
 end if;
 insert into "astro-map".us_astro_map_audit(actor,action,order_id,detail) values(p_actor,'upload_report',p_order,jsonb_build_object('kind',p_kind,'sha256',p_sha));
end $$;
create or replace function public.register_us_astro_map_asset(p_order text,p_path text,p_sha text,p_size integer,p_actor text) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 perform public.register_us_astro_map_report_file(p_order,'astrocartography',p_path,p_sha,p_size,p_actor);
end $$;

create function public.guard_us_astro_map_bundle_approval() returns trigger
language plpgsql set search_path=pg_catalog,"astro-map",public as $$
begin
 if tg_op='INSERT' and new.report_bundle_approved_at is not null then raise exception 'Approve reports after payment';end if;
 if tg_op='UPDATE' and new.report_bundle_approved_at is distinct from old.report_bundle_approved_at then
  if old.report_bundle_approved_at is not null or new.report_bundle_approved_at is null or new.payment_status<>'paid' or new.refunded_cents>0 or not public.us_astro_map_bundle_ready(new.id) then raise exception 'Complete, confirmed report bundle required';end if;
 end if;
 return new;
end $$;
create trigger us_astro_map_bundle_approval_guard before insert or update on "astro-map".us_astro_map_orders for each row execute function public.guard_us_astro_map_bundle_approval();
create or replace function public.approve_us_astro_map_order(p_order text,p_actor text,p_note text) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 if o.id is null or o.payment_status<>'paid' or o.refunded_cents>0 or not public.us_astro_map_bundle_ready(p_order) then raise exception 'Paid order and all four confirmed PDFs required';end if;
 if o.report_bundle_approved_at is not null then return;end if;
 update "astro-map".us_astro_map_orders set review_status='approved',reviewed_at=coalesce(reviewed_at,now()),reviewed_by=coalesce(reviewed_by,p_actor),review_note=left(p_note,2000),report_bundle_approved_at=now() where id=p_order;
 update "astro-map".us_astro_map_deliveries set scheduled_at=now() where order_id=p_order and kind='report' and status='queued';
 insert into "astro-map".us_astro_map_audit(actor,action,order_id) values(p_actor,'approve_report_bundle',p_order);
end $$;
-- Finishing the automated map is only one of four prerequisites. Approval belongs to the bundle.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.finish_us_astro_map_report(text,uuid,text,text,integer)'::regprocedure);
 if position('perform approve_us_astro_map_order' in definition)=0 then raise exception 'Map completion hook not found';end if;
 definition:=regexp_replace(definition,' perform approve_us_astro_map_order\([^;]+;','');
 execute definition;
end $$;

create or replace function public.queue_us_astro_map_purchase() returns trigger
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare serial text;
begin
 if new.payment_status='paid' and old.payment_status<>'paid' then
  serial:=nextval('"astro-map".us_astro_map_invoice_seq')::text;
  insert into "astro-map".us_astro_map_invoices(order_id,number,issued_at,snapshot)
  values(new.id,'ARM-INV-'||lpad(serial,greatest(5,length(serial)),'0'),new.paid_at,
   jsonb_build_object('name',new.customer_name,'email',new.customer_email,'amount_cents',new.amount_cents,'currency',new.currency,
    'subtotal_cents',case when new.amount_cents=2700 then 5200 else new.amount_cents end,
    'discount_cents',case when new.amount_cents=2700 then 2500 else 0 end,'tax_cents',0,
    'promotion_code',case when new.amount_cents=2700 then 'ASTRO48' else null end,'pricing_version','astro-map-v1','product','Astro Map report collection'));
  insert into "astro-map".us_astro_map_deliveries(order_id,kind,scheduled_at) values(new.id,'confirmation',now()),(new.id,'report',new.delivery_due_at) on conflict(order_id,kind) do nothing;
 end if;return new;
end $$;

-- Once a POST may have reached the provider, its durable ledger cannot be reset or deleted.
-- Provider idempotency alone expires; this guard is permanent for the order/kind pair.
create function public.guard_us_astro_map_delivery() returns trigger
language plpgsql set search_path=pg_catalog,"astro-map",public as $$
begin
 if tg_op='DELETE' then raise exception 'Delivery ledger cannot be deleted';end if;
 if row(new.id,new.order_id,new.kind) is distinct from row(old.id,old.order_id,old.kind) then raise exception 'Delivery identity is immutable';end if;
 if old.submitted_at is not null and (new.submitted_at is distinct from old.submitted_at or new.lease_id is distinct from old.lease_id or new.status in ('queued','sending')) then raise exception 'Submitted email cannot be requeued';end if;
 if old.provider_message_id is not null and new.provider_message_id is distinct from old.provider_message_id then raise exception 'Provider message is immutable';end if;
 if old.status='delivered' and new.status<>'delivered' then raise exception 'Delivered email is final';end if;
 return new;
end $$;
create trigger us_astro_map_delivery_guard before update or delete on "astro-map".us_astro_map_deliveries for each row execute function public.guard_us_astro_map_delivery();
revoke delete,truncate on "astro-map".us_astro_map_deliveries from service_role;
revoke delete on public.us_astro_map_deliveries from service_role;

create or replace function public.claim_us_astro_map_delivery() returns setof "astro-map".us_astro_map_deliveries
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare job "astro-map".us_astro_map_deliveries;
begin
 update "astro-map".us_astro_map_deliveries set status=case when submitted_at is null then 'queued' else 'needs_review' end,last_error='Worker interrupted; submitted messages require reconciliation',updated_at=now() where status='sending' and lease_until<now();
 update "astro-map".us_astro_map_deliveries d set status='cancelled',updated_at=now() from "astro-map".us_astro_map_orders o where o.id=d.order_id and d.status='queued' and o.refunded_cents>0;
 select d.* into job from "astro-map".us_astro_map_deliveries d join "astro-map".us_astro_map_orders o on o.id=d.order_id
 where d.status='queued' and d.submitted_at is null and d.provider_message_id is null and d.scheduled_at<=now()
 and o.payment_status='paid' and o.payment_mode='live' and o.environment='production' and o.refunded_cents=0
 and (d.kind='confirmation' or (o.report_bundle_approved_at is not null and public.us_astro_map_bundle_ready(o.id)
 and exists(select 1 from "astro-map".us_astro_map_deliveries c where c.order_id=o.id and c.kind='confirmation' and c.status in ('accepted','delivered'))))
 order by d.scheduled_at,d.id for update of d skip locked limit 1;
 if not found then return;end if;
 return query update "astro-map".us_astro_map_deliveries set status='sending',lease_id=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now() where id=job.id returning *;
end $$;

-- Fence stale workers immediately before the external POST. A crash after this barrier is
-- deliberately held for reconciliation, never interpreted as permission to send again.
create function public.begin_us_astro_map_delivery(p_id uuid,p_lease uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders; d "astro-map".us_astro_map_deliveries;
begin
 select o1.* into o from "astro-map".us_astro_map_orders o1 join "astro-map".us_astro_map_deliveries d1 on d1.order_id=o1.id where d1.id=p_id for update of o1;
 select * into d from "astro-map".us_astro_map_deliveries where id=p_id for update;
 if d.id is null or d.status<>'sending' or d.lease_id is distinct from p_lease or d.lease_until<=now() or d.submitted_at is not null or d.provider_message_id is not null
 or o.payment_status<>'paid' or o.environment<>'production' or o.payment_mode<>'live' or o.refunded_cents>0 then return false;end if;
 if d.kind='report' and (o.report_bundle_approved_at is null or not public.us_astro_map_bundle_ready(o.id)) then return false;end if;
 update "astro-map".us_astro_map_deliveries set submitted_at=now(),updated_at=now() where id=p_id;
 return true;
end $$;

create function public.us_astro_map_email_pipeline_version() returns integer
language sql stable set search_path=pg_catalog as $$ select 2 $$;
revoke all on function public.us_astro_map_email_pipeline_version() from public,anon,authenticated;
grant execute on function public.us_astro_map_email_pipeline_version() to service_role;
revoke all on function public.us_astro_map_bundle_ready(text),public.guard_us_astro_map_report_file(),public.guard_us_astro_map_bundle_approval(),public.guard_us_astro_map_delivery(),public.register_us_astro_map_report_file(text,text,text,text,integer,text),public.begin_us_astro_map_delivery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.us_astro_map_bundle_ready(text),public.register_us_astro_map_report_file(text,text,text,text,integer,text),public.begin_us_astro_map_delivery(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
