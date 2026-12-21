begin;
-- Apply only with the bundle worker and the matching engine endpoint.
create function public.us_astro_map_generation_version() returns integer language sql immutable as $$select 1$$;
create function public.finish_us_astro_map_report_bundle(p_order text,p_lease uuid,p_input jsonb,p_files jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders; j "astro-map".us_astro_map_report_jobs; f jsonb; k text;
begin
 if p_input is null or jsonb_typeof(p_input)<>'object' or p_input->>'version' is distinct from 'astro-map-bundle-v1' or p_files is null or jsonb_typeof(p_files)<>'array' then raise exception 'Valid generation input and PDF manifest required';end if;
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 select * into j from "astro-map".us_astro_map_report_jobs where order_id=p_order for update;
 if o.id is null or j.order_id is null or o.environment<>'production' or o.payment_mode<>'live' or o.payment_status<>'paid' or o.refunded_cents>0 or not public.us_astro_map_details_ready(p_order)
 then raise exception 'Eligible confirmed paid order required';end if;
 -- Lost HTTP responses may be retried, but only for the identical already-committed manifest.
 if j.status='ready' and o.report_bundle_approved_at is not null and j.checkpoint->'input'=p_input and j.checkpoint->'completedFiles'=p_files then return;end if;
 if j.status<>'running' or j.lease_id is distinct from p_lease or j.lease_until<=now() or o.review_status<>'pending' or j.stage<>'pdf'
 or (j.checkpoint->>'inputHash') is null or (j.checkpoint->>'inputHash') !~ '^[a-f0-9]{64}$'
 or j.checkpoint->'input' is distinct from p_input or not(j.checkpoint ?& array['report','context','inputHash','files'])
 or p_input->>'version'<>'astro-map-bundle-v1' or p_input->'answers' is distinct from o.answers
 or p_input->'details' is distinct from coalesce(o.birth_details,'null'::jsonb)
 or (p_input->>'confirmedAt')::timestamptz is distinct from o.birth_details_confirmed_at
 then raise exception 'Report lease or input snapshot mismatch';end if;
 if jsonb_typeof(p_files)<>'array' or jsonb_array_length(p_files)<>4 then raise exception 'Four PDFs required';end if;
 if (select count(distinct value->>'kind') from jsonb_array_elements(p_files))<>4 then raise exception 'Distinct report kinds required';end if;
 for f in select value from jsonb_array_elements(p_files) loop
  k:=f->>'kind';
  if k not in ('astrocartography','natal','love','numerology') or f is distinct from j.checkpoint->'files'->k
  or f->>'sha' !~ '^[a-f0-9]{64}$' or (f->>'size')::integer not between 5000 and 3145728
  or f->>'path' is distinct from p_order||'/'||(j.checkpoint->>'inputHash')||'/'||k||'-'||(f->>'sha')||'.pdf'
  then raise exception 'Invalid verified report manifest';end if;
  perform public.register_us_astro_map_report_file(p_order,k,f->>'path',f->>'sha',(f->>'size')::integer,'astro-map-automation');
 end loop;
 -- Registration, approval and job completion commit together. Delivery sees all four or none.
 perform public.approve_us_astro_map_order(p_order,'astro-map-automation','All four reports calculated from confirmed details; chart, layout and private file checksums verified.');
 update "astro-map".us_astro_map_report_jobs set status='ready',stage='complete',lease_id=null,lease_until=null,last_error=null,
 checkpoint=checkpoint||jsonb_build_object('completedFiles',p_files),updated_at=now() where order_id=p_order;
 insert into "astro-map".us_astro_map_audit(actor,action,order_id,detail)values('astro-map-automation','generate_report_bundle',p_order,jsonb_build_object('version',p_input->>'version','files',p_files));
end $$;
-- An old worker must not mark a single PDF complete after this cutover.
create or replace function public.finish_us_astro_map_report(p_order text,p_lease uuid,p_path text,p_sha text,p_size integer) returns void
language plpgsql security definer set search_path=pg_catalog as $$begin raise exception 'Four-report bundle worker required';end$$;
-- Resume earlier one-map jobs, but never overwrite an approved bundle or an attempted delivery.
update "astro-map".us_astro_map_report_jobs j set status='queued',stage='birth',checkpoint='{}',attempts=0,lease_id=null,lease_until=null,next_attempt_at=now(),updated_at=now()
 from "astro-map".us_astro_map_orders o where o.id=j.order_id and j.status='ready' and o.review_status='pending' and o.report_bundle_approved_at is null and o.payment_status='paid' and o.refunded_cents=0 and public.us_astro_map_details_ready(o.id)
 and not exists(select 1 from "astro-map".us_astro_map_deliveries d where d.order_id=o.id and d.kind='report' and d.submitted_at is not null);
revoke all on function public.us_astro_map_generation_version(),public.finish_us_astro_map_report_bundle(text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.us_astro_map_generation_version(),public.finish_us_astro_map_report_bundle(text,uuid,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
