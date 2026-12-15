begin;
-- Keep the purchased quiz/price/attribution snapshot immutable. Confirmed report inputs are separate.
alter table "astro-map".us_astro_map_orders
 add column birth_details_required boolean not null default false,
 add column birth_details jsonb,
 add column birth_details_confirmed_at timestamptz,
 add constraint astro_map_birth_confirmation_pair check ((birth_details is null)=(birth_details_confirmed_at is null));
-- The new checkout explicitly opts orders in. Older deployed code and existing orders stay compatible.
create or replace view public.us_astro_map_orders with (security_invoker=true) as select * from "astro-map".us_astro_map_orders;

create function public.us_astro_map_details_ready(p_order text) returns boolean
language sql stable security definer set search_path=pg_catalog,"astro-map",public as $$
 select coalesce((select not birth_details_required or birth_details_confirmed_at is not null from "astro-map".us_astro_map_orders where id=p_order),false)
$$;

create function public.valid_us_astro_map_birth_details(p_details jsonb) returns boolean
language plpgsql stable set search_path=pg_catalog as $$
declare birthday date;
begin
 if p_details is null or jsonb_typeof(p_details)<>'object' or not(p_details ?& array['birthPlace','birthDate','birthTime','unknownTime']) then return false; end if;
 if jsonb_typeof(p_details->'birthPlace')<>'string' or length(p_details->>'birthPlace') not between 3 and 240 or (p_details->>'birthPlace') ~ '[[:cntrl:]<>]' then return false;end if;
 if jsonb_typeof(p_details->'birthDate')<>'string' or (p_details->>'birthDate') !~ '^\d{4}-\d{2}-\d{2}$' then return false;end if;
 birthday:=(p_details->>'birthDate')::date;
 if to_char(birthday,'YYYY-MM-DD')<>p_details->>'birthDate' or birthday<'1900-01-01'::date or birthday>(current_date-interval '18 years')::date then return false;end if;
 if jsonb_typeof(p_details->'unknownTime')<>'boolean' or jsonb_typeof(p_details->'birthTime')<>'string' then return false;end if;
 if (p_details->>'birthTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return false;end if;
 if (p_details->>'unknownTime')::boolean and p_details->>'birthTime'<>'12:00' then return false;end if;
 return true;
exception when others then return false;
end $$;

create function public.guard_us_astro_map_birth_details() returns trigger
language plpgsql set search_path=pg_catalog,"astro-map",public as $$
begin
 if tg_op='INSERT' then
  if new.birth_details is not null or new.birth_details_confirmed_at is not null then raise exception 'Confirm birth details after verified payment';end if;
  return new;
 end if;
 if new.birth_details_required is distinct from old.birth_details_required then raise exception 'Confirmation requirement is immutable';end if;
 if row(new.birth_details,new.birth_details_confirmed_at) is distinct from row(old.birth_details,old.birth_details_confirmed_at) then
  if old.birth_details_confirmed_at is not null then raise exception 'Confirmed birth details are immutable';end if;
  if new.payment_status<>'paid' or new.refunded_cents>0 or not new.birth_details_required or new.birth_details_confirmed_at is null or new.birth_details_confirmed_at<new.paid_at or new.birth_details_confirmed_at>now()+interval '1 minute' or not public.valid_us_astro_map_birth_details(new.birth_details) then raise exception 'Valid birth details and eligible paid order required';end if;
 end if;
 return new;
end $$;
create trigger us_astro_map_birth_details_guard before insert or update on "astro-map".us_astro_map_orders for each row execute function public.guard_us_astro_map_birth_details();

create function public.confirm_us_astro_map_birth_details(p_order text,p_details jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
declare o "astro-map".us_astro_map_orders;
begin
 if not public.valid_us_astro_map_birth_details(p_details) then raise exception 'Invalid birth details' using errcode='22023';end if;
 -- Lock serializes double clicks, retries after lost responses and conflicting tabs.
 select * into o from "astro-map".us_astro_map_orders where id=p_order for update;
 if o.id is null or o.payment_status<>'paid' or o.refunded_cents>0 or not o.birth_details_required then raise exception 'Eligible paid order required' using errcode='P0001';end if;
 if o.birth_details_confirmed_at is not null then
  if o.birth_details<>p_details then raise exception 'Birth details already confirmed' using errcode='23505';end if;
 else
  update "astro-map".us_astro_map_orders set birth_details=p_details,birth_details_confirmed_at=now() where id=p_order returning * into o;
  insert into "astro-map".us_astro_map_audit(actor,action,order_id,detail) values('customer','confirm_birth_details',p_order,jsonb_build_object('confirmed_at',o.birth_details_confirmed_at));
 end if;
 return jsonb_build_object('confirmedAt',o.birth_details_confirmed_at,'birthDetails',o.birth_details);
end $$;

create or replace function public.queue_us_astro_map_report() returns trigger
language plpgsql security definer set search_path=pg_catalog,"astro-map",public as $$
begin
 if new.payment_status='paid' and new.environment='production' and new.payment_mode='live' and new.refunded_cents=0 and new.review_status='pending' and (not new.birth_details_required or new.birth_details_confirmed_at is not null) then
  insert into "astro-map".us_astro_map_report_jobs(order_id) values(new.id) on conflict do nothing;
 end if;return new;
end $$;

-- Gate every fulfillment entry point, including admin uploads and stale worker finalization.
do $$ declare f text; definition text; original text; begin
 foreach f in array array['register_us_astro_map_asset(text,text,text,integer,text)','approve_us_astro_map_order(text,text,text)','finish_us_astro_map_report(text,uuid,text,text,integer)','retry_us_astro_map_report(text,text)'] loop
  definition:=pg_get_functiondef(('public.'||f)::regprocedure);
  original:=definition;
  definition:=replace(definition,E'begin\n',E'begin\n if not public.us_astro_map_details_ready(p_order) then raise exception ''Birth details must be confirmed before fulfillment'';end if;\n');
  if definition=original then raise exception 'Unable to gate %',f;end if;
  execute definition;
 end loop;
 definition:=pg_get_functiondef('public.claim_us_astro_map_report()'::regprocedure);
 original:=definition;
 definition:=replace(definition,'o.review_status=''pending'' order by','o.review_status=''pending'' and public.us_astro_map_details_ready(o.id) order by');
 if definition=original then raise exception 'Unable to gate report claim';end if;
 execute definition;
 definition:=pg_get_functiondef('public.claim_us_astro_map_delivery()'::regprocedure);
 original:=definition;
 definition:=replace(definition,'(d.kind=''confirmation'' or o.review_status=''approved'')','(d.kind=''confirmation'' or (o.review_status=''approved'' and public.us_astro_map_details_ready(o.id)))');
 if definition=original then raise exception 'Unable to gate report delivery';end if;
 execute definition;
end $$;
revoke all on function public.valid_us_astro_map_birth_details(jsonb),public.us_astro_map_details_ready(text),public.guard_us_astro_map_birth_details(),public.confirm_us_astro_map_birth_details(text,jsonb) from public,anon,authenticated;
grant execute on function public.valid_us_astro_map_birth_details(jsonb),public.us_astro_map_details_ready(text),public.confirm_us_astro_map_birth_details(text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
