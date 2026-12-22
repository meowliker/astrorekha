begin;
-- A null package belongs to the legacy collection. Its contents cannot be
-- inferred from the charge: historical $27 and $37 orders included all PDFs.
alter table "astro-map".us_astro_map_orders
  add column plan_id text,
  drop constraint us_astro_map_orders_amount_cents_check,
  add constraint us_astro_map_orders_package_price check (
    case plan_id
      when 'map' then amount_cents = 2700
      when 'love' then amount_cents = 3700
      when 'complete' then amount_cents = 4700
      else plan_id is null and amount_cents in (2700,3700)
    end
  );
create or replace view public.us_astro_map_orders with (security_invoker=true)
as select * from "astro-map".us_astro_map_orders;

create function public.guard_us_astro_map_plan() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if new.plan_id is distinct from old.plan_id then raise exception 'Order package is immutable'; end if;
  return new;
end $$;
revoke all on function public.guard_us_astro_map_plan() from public,anon,authenticated;
create trigger us_astro_map_plan_guard before update on "astro-map".us_astro_map_orders
for each row execute function public.guard_us_astro_map_plan();

create function public.us_astro_map_plan_reports(plan_id text) returns text[]
language sql immutable set search_path=pg_catalog as $$
  select case
    when plan_id = 'map' then array['astrocartography']
    when plan_id = 'love' then array['astrocartography','love']
    when plan_id = 'complete' or plan_id is null then array['astrocartography','natal','love','numerology']
    else array[]::text[]
  end
$$;
revoke all on function public.us_astro_map_plan_reports(text) from public,anon,authenticated;
grant execute on function public.us_astro_map_plan_reports(text) to service_role;

create or replace function public.us_astro_map_bundle_ready(p_order text) returns boolean
language sql stable security definer set search_path=pg_catalog,"astro-map",public as $$
 select coalesce((select public.us_astro_map_details_ready(o.id) and count(f.kind)=cardinality(public.us_astro_map_plan_reports(o.plan_id))
 and bool_and(f.kind=any(public.us_astro_map_plan_reports(o.plan_id))) and sum(f.size_bytes)<=6291456
 from "astro-map".us_astro_map_orders o left join "astro-map".us_astro_map_report_files f
 on f.order_id=o.id and f.input_confirmed_at=coalesce(o.birth_details_confirmed_at,o.paid_at)
 where o.id=p_order group by o.id),false)
$$;

create or replace function public.guard_us_astro_map_report_file() returns trigger
language plpgsql set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 if tg_op='UPDATE' and row(new.order_id,new.kind) is distinct from row(old.order_id,old.kind) then raise exception 'Report identity is immutable';end if;
 select * into o from "astro-map".us_astro_map_orders where id=case when tg_op='DELETE' then old.order_id else new.order_id end for update;
 if o.id is null or o.payment_status<>'paid' or o.refunded_cents>0 or o.report_bundle_approved_at is not null or not public.us_astro_map_details_ready(o.id)
 or exists(select 1 from "astro-map".us_astro_map_deliveries where order_id=o.id and kind='report' and submitted_at is not null)
 then raise exception 'Report files are not editable for this order';end if;
 if tg_op='DELETE' then return old;end if;
 if not (new.kind=any(public.us_astro_map_plan_reports(o.plan_id))) then raise exception 'Report not purchased';end if;
 if new.input_confirmed_at is distinct from coalesce(o.birth_details_confirmed_at,o.paid_at) or new.storage_path not like o.id||'/%' or new.storage_path like '%..%' then raise exception 'Report must belong to this order and its confirmed inputs';end if;
 return new;
end $$;

create or replace function public.approve_us_astro_map_order(p_order text,p_actor text,p_note text) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 if o.id is null or o.payment_status<>'paid' or o.refunded_cents>0 or not public.us_astro_map_bundle_ready(p_order) then raise exception 'Paid order and all purchased PDFs required';end if;
 if o.report_bundle_approved_at is not null then return;end if;
 update "astro-map".us_astro_map_orders set review_status='approved',reviewed_at=coalesce(reviewed_at,now()),reviewed_by=coalesce(reviewed_by,p_actor),review_note=left(p_note,2000),report_bundle_approved_at=now() where id=p_order;
 update "astro-map".us_astro_map_deliveries set scheduled_at=now() where order_id=p_order and kind='report' and status='queued';
 insert into "astro-map".us_astro_map_audit(actor,action,order_id) values(p_actor,'approve_report_bundle',p_order);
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
    'plan_id',new.plan_id,'subtotal_cents',case when new.plan_id is null and new.amount_cents=2700 then 5200 else new.amount_cents end,
    'discount_cents',case when new.plan_id is null and new.amount_cents=2700 then 2500 else 0 end,'tax_cents',0,
    'promotion_code',case when new.plan_id is null and new.amount_cents=2700 then 'ASTRO48' else null end,'pricing_version',case when new.plan_id is null then 'astro-map-v1' else 'astro-map-v2' end,
    'product','Astro Map report collection'));
  insert into "astro-map".us_astro_map_deliveries(order_id,kind,scheduled_at) values(new.id,'confirmation',now()),(new.id,'report',new.delivery_due_at) on conflict(order_id,kind) do nothing;
 end if;return new;
end $$;

create or replace function public.finish_us_astro_map_report_bundle(p_order text,p_lease uuid,p_input jsonb,p_files jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders; j "astro-map".us_astro_map_report_jobs; f jsonb; k text; expected text[];
begin
 if p_input is null or jsonb_typeof(p_input)<>'object' or p_input->>'version' is distinct from 'astro-map-bundle-v1' or p_files is null or jsonb_typeof(p_files)<>'array' then raise exception 'Valid generation input and PDF manifest required';end if;
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 select * into j from "astro-map".us_astro_map_report_jobs where order_id=p_order for update;
 if o.id is null or j.order_id is null or o.environment<>'production' or o.payment_mode<>'live' or o.payment_status<>'paid' or o.refunded_cents>0 or not public.us_astro_map_details_ready(p_order)
 then raise exception 'Eligible confirmed paid order required';end if;
 -- Lost HTTP responses may be retried, but only for the identical already-committed manifest.
 if j.status='ready' and o.report_bundle_approved_at is not null and j.checkpoint->'input'=p_input and j.checkpoint->'completedFiles'=p_files then return;end if;
 expected:=public.us_astro_map_plan_reports(o.plan_id);
 if p_input->>'plan' is distinct from o.plan_id then raise exception 'Order package mismatch';end if;
 if j.status<>'running' or j.lease_id is distinct from p_lease or j.lease_until<=now() or o.review_status<>'pending' or j.stage<>'pdf'
 or (j.checkpoint->>'inputHash') is null or (j.checkpoint->>'inputHash') !~ '^[a-f0-9]{64}$'
 or j.checkpoint->'input' is distinct from p_input or not(j.checkpoint ?& array['report','context','inputHash','files'])
 or p_input->>'version'<>'astro-map-bundle-v1' or p_input->'answers' is distinct from o.answers
 or p_input->'details' is distinct from coalesce(o.birth_details,'null'::jsonb)
 or (p_input->>'confirmedAt')::timestamptz is distinct from o.birth_details_confirmed_at
 then raise exception 'Report lease or input snapshot mismatch';end if;
 if jsonb_typeof(p_files)<>'array' or jsonb_array_length(p_files)<>cardinality(expected) then raise exception 'Purchased PDFs required';end if;
 if (select count(distinct value->>'kind') from jsonb_array_elements(p_files))<>cardinality(expected) then raise exception 'Distinct report kinds required';end if;
 for f in select value from jsonb_array_elements(p_files) loop
  k:=f->>'kind';
  if not (k=any(expected)) or f is distinct from j.checkpoint->'files'->k
  or f->>'sha' !~ '^[a-f0-9]{64}$' or (f->>'size')::integer not between 5000 and 3145728
  or f->>'path' is distinct from p_order||'/'||(j.checkpoint->>'inputHash')||'/'||k||'-'||(f->>'sha')||'.pdf'
  then raise exception 'Invalid verified report manifest';end if;
  perform public.register_us_astro_map_report_file(p_order,k,f->>'path',f->>'sha',(f->>'size')::integer,'astro-map-automation');
 end loop;
 -- Registration, approval and job completion commit together. Delivery sees the entire purchase or none.
 perform public.approve_us_astro_map_order(p_order,'astro-map-automation','All purchased reports calculated from confirmed details; chart, layout and private file checksums verified.');
 update "astro-map".us_astro_map_report_jobs set status='ready',stage='complete',lease_id=null,lease_until=null,last_error=null,
 checkpoint=checkpoint||jsonb_build_object('completedFiles',p_files),updated_at=now() where order_id=p_order;
 insert into "astro-map".us_astro_map_audit(actor,action,order_id,detail)values('astro-map-automation','generate_report_bundle',p_order,jsonb_build_object('version',p_input->>'version','files',p_files));
end $$;

-- Keep the existing reporting window, attribution and accounting logic intact.
do $$ declare
  definition text := pg_get_functiondef('public.us_astro_map_admin_dashboard(date,date,boolean)'::regprocedure);
  previous text := 'select f.kind,count(*) generated from us_astro_map_report_files f join paid o on o.id=f.order_id group by f.kind';
begin
  if position(previous in definition)=0 then raise exception 'Unexpected dashboard product query'; end if;
  execute replace(definition,previous,
    'select r.kind,count(*) purchased,count(f.kind) generated from paid o
     cross join lateral unnest(public.us_astro_map_plan_reports(o.plan_id)) r(kind)
     left join us_astro_map_report_files f on f.order_id=o.id and f.kind=r.kind group by r.kind');
end $$;
notify pgrst,'reload schema';
commit;
