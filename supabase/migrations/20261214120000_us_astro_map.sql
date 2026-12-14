begin;
create table public.us_astro_map_sessions (
 id uuid primary key, token_hash text not null check(length(token_hash)=64),
 answers jsonb not null default '{}', revision bigint not null default 0,
 customer_email text, attribution jsonb not null default '{}',
 environment text not null check(environment in ('production','preview','local')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.us_astro_map_events (
 id bigint generated always as identity primary key,
 session_id uuid not null references public.us_astro_map_sessions(id),
 event text not null check(event in ('landing','quiz_started','quiz_step','quiz_completed','email_saved','offer','checkout')),
 step text not null default '', created_at timestamptz not null default now(),
 unique(session_id,event,step)
);
create table public.us_astro_map_orders (
 id text primary key check(id ~ '^us_am_[a-f0-9]{20}$'),
 funnel text not null default 'us_astro_map' check(funnel='us_astro_map'),
 session_id uuid not null references public.us_astro_map_sessions(id),
 checkout_key uuid not null unique, checkout_fingerprint text not null,
 customer_name text not null, customer_email text not null, answers jsonb not null,
 attribution jsonb not null default '{}', environment text not null check(environment in ('production','preview','local')),
 amount_cents integer not null check(amount_cents=3700), currency text not null default 'USD' check(currency='USD'),
 payment_mode text not null check(payment_mode in ('live','test')),
 payment_status text not null default 'created' check(payment_status in ('created','pending','paid','failed')),
 stripe_session_id text unique, stripe_payment_id text unique, stripe_charge_id text unique,
 stripe_fee_cents integer check(stripe_fee_cents>=0), refunded_cents integer not null default 0 check(refunded_cents between 0 and amount_cents),
 paid_at timestamptz, delivery_due_at timestamptz, last_verified_at timestamptz,
 review_status text not null default 'pending' check(review_status in ('pending','approved')),
 reviewed_at timestamptz, reviewed_by text, review_note text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(payment_status<>'paid' or (paid_at is not null and stripe_payment_id is not null and delivery_due_at is not null))
);
create index us_astro_map_orders_created on public.us_astro_map_orders(environment,created_at desc);
create index us_astro_map_orders_paid on public.us_astro_map_orders(paid_at) where payment_status='paid';
create table public.us_astro_map_assets (
 order_id text primary key references public.us_astro_map_orders(id),
 storage_path text not null unique, sha256 text not null check(length(sha256)=64),
 size_bytes integer not null check(size_bytes between 5 and 3145728), uploaded_at timestamptz not null default now()
);
create sequence public.us_astro_map_invoice_seq;
create table public.us_astro_map_invoices (
 order_id text primary key references public.us_astro_map_orders(id),
 number text not null unique, issued_at timestamptz not null, snapshot jsonb not null
);
create table public.us_astro_map_deliveries (
 id uuid primary key default gen_random_uuid(), order_id text not null references public.us_astro_map_orders(id),
 kind text not null check(kind in ('confirmation','report')), status text not null default 'queued' check(status in ('queued','sending','accepted','delivered','failed','needs_review','cancelled')),
 scheduled_at timestamptz not null default now(), lease_id uuid, lease_until timestamptz,
 submitted_at timestamptz, provider_message_id text, delivered_at timestamptz, last_error text,
 updated_at timestamptz not null default now(), unique(order_id,kind)
);
create table public.us_astro_map_costs (
 day date primary key, ad_spend_cents integer not null check(ad_spend_cents>=0),
 fulfillment_cents integer not null check(fulfillment_cents>=0), note text not null default '',
 updated_by text not null, updated_at timestamptz not null default now()
);
create table public.us_astro_map_audit (
 id bigint generated always as identity primary key, actor text not null, action text not null,
 order_id text, detail jsonb not null default '{}', created_at timestamptz not null default now()
);

create function public.guard_us_astro_map_order() returns trigger language plpgsql set search_path=public as $$
begin
 if row(new.id,new.funnel,new.session_id,new.checkout_key,new.checkout_fingerprint,new.customer_name,new.customer_email,new.answers,new.attribution,new.environment,new.amount_cents,new.currency,new.payment_mode,new.created_at)
 is distinct from row(old.id,old.funnel,old.session_id,old.checkout_key,old.checkout_fingerprint,old.customer_name,old.customer_email,old.answers,old.attribution,old.environment,old.amount_cents,old.currency,old.payment_mode,old.created_at) then raise exception 'Order snapshot is immutable';end if;
 if old.stripe_session_id is not null and new.stripe_session_id is distinct from old.stripe_session_id then raise exception 'Session is immutable';end if;
 if old.payment_status='paid' and row(new.payment_status,new.paid_at,new.delivery_due_at,new.stripe_payment_id,new.stripe_charge_id) is distinct from row(old.payment_status,old.paid_at,old.delivery_due_at,old.stripe_payment_id,old.stripe_charge_id) then raise exception 'Paid state is immutable';end if;
 if old.review_status='approved' and row(new.review_status,new.reviewed_at,new.reviewed_by) is distinct from row(old.review_status,old.reviewed_at,old.reviewed_by) then raise exception 'Approval is immutable';end if;
 new.updated_at=now();return new;
end $$;
create trigger us_astro_map_order_guard before update on public.us_astro_map_orders for each row execute function public.guard_us_astro_map_order();
create function public.queue_us_astro_map_purchase() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.payment_status='paid' and old.payment_status<>'paid' then
  insert into us_astro_map_invoices(order_id,number,issued_at,snapshot) values(new.id,'ARAM-'||to_char(new.paid_at,'YY')||'-'||lpad(nextval('us_astro_map_invoice_seq')::text,7,'0'),new.paid_at,jsonb_build_object('name',new.customer_name,'email',new.customer_email,'amount_cents',new.amount_cents,'currency',new.currency,'product','Personalized Astro Map Report'));
  insert into us_astro_map_deliveries(order_id,kind,scheduled_at) values(new.id,'confirmation',now()),(new.id,'report',new.delivery_due_at) on conflict(order_id,kind) do nothing;
 end if;return new;
end $$;
create trigger us_astro_map_purchase after update on public.us_astro_map_orders for each row execute function public.queue_us_astro_map_purchase();
create function public.register_us_astro_map_asset(p_order text,p_path text,p_sha text,p_size integer,p_actor text) returns void language plpgsql security definer set search_path=public as $$
declare o us_astro_map_orders;
begin
 select * into o from us_astro_map_orders where id=p_order for update;
 if not found or o.payment_status<>'paid' or o.review_status<>'pending' or o.refunded_cents>0 then raise exception 'Paid, unapproved, nonrefunded order required';end if;
 if p_path not like p_order||'/%' or p_path like '%..%' then raise exception 'Invalid asset path';end if;
 insert into us_astro_map_assets(order_id,storage_path,sha256,size_bytes)values(p_order,p_path,p_sha,p_size) on conflict(order_id) do update set storage_path=excluded.storage_path,sha256=excluded.sha256,size_bytes=excluded.size_bytes,uploaded_at=now();
 insert into us_astro_map_audit(actor,action,order_id)values(p_actor,'upload_report',p_order);
end $$;
create function public.approve_us_astro_map_order(p_order text,p_actor text,p_note text) returns void language plpgsql security definer set search_path=public as $$
declare o us_astro_map_orders;
begin
 select * into o from us_astro_map_orders where id=p_order for update;
 if not found or o.payment_status<>'paid' or o.refunded_cents>0 or not exists(select 1 from us_astro_map_assets where order_id=p_order) then raise exception 'Paid order and PDF required';end if;
 if o.review_status='approved' then return;end if;
 update us_astro_map_orders set review_status='approved',reviewed_at=now(),reviewed_by=p_actor,review_note=left(p_note,2000) where id=p_order;
 -- Approval sends the reviewed report as soon as the worker runs (within the promised 24 hours).
 update us_astro_map_deliveries set scheduled_at=now() where order_id=p_order and kind='report' and status='queued';
 insert into us_astro_map_audit(actor,action,order_id)values(p_actor,'approve_report',p_order);
end $$;
create function public.claim_us_astro_map_delivery() returns setof public.us_astro_map_deliveries language plpgsql security definer set search_path=public as $$
declare job us_astro_map_deliveries;
begin
 -- An interrupted send is ambiguous: never automatically POST it again.
 update us_astro_map_deliveries set status='needs_review',last_error='Interrupted send; reconcile provider events before retrying',updated_at=now() where status='sending' and lease_until<now();
 update us_astro_map_deliveries d set status='cancelled',updated_at=now() from us_astro_map_orders o where o.id=d.order_id and d.status='queued' and o.refunded_cents>0;
 select d.* into job from us_astro_map_deliveries d join us_astro_map_orders o on o.id=d.order_id where d.status='queued' and d.scheduled_at<=now() and o.payment_status='paid' and o.payment_mode='live' and o.environment='production' and o.refunded_cents=0 and (d.kind='confirmation' or o.review_status='approved') order by d.scheduled_at for update of d skip locked limit 1;
 if not found then return;end if;
 return query update us_astro_map_deliveries set status='sending',lease_id=gen_random_uuid(),lease_until=now()+interval '5 minutes',submitted_at=now(),updated_at=now() where id=job.id returning *;
end $$;
create function public.freeze_us_astro_map_invoice() returns trigger language plpgsql as $$ begin raise exception 'Invoice is immutable';end $$;
create trigger us_astro_map_invoice_guard before update or delete on public.us_astro_map_invoices for each row execute function public.freeze_us_astro_map_invoice();

-- New workspace is opt-in for delegated staff; administrator already has access.
alter table public.admin_workspace_members drop constraint admin_workspace_members_workspaces_check;
alter table public.admin_workspace_members add constraint admin_workspace_members_workspaces_check check(workspaces <@ array['astrorekha','us-main','soulmate','us-soulmate','us-astro-map','operations']::text[]);

create or replace function public.set_admin_workspace_access(p_actor text,p_target text,p_active boolean,p_workspaces text[])
returns void language plpgsql security definer set search_path=public as $$
declare old_state jsonb; new_state jsonb;
begin
 perform 1 from admin_workspace_members where admin_id=p_actor and active and is_administrator for update;
 if not found then raise exception 'Administrator access required'; end if;
 if p_target='Anay' then raise exception 'Administrator access cannot be removed'; end if;
 if p_workspaces is null or not(p_workspaces <@ array['astrorekha','us-main','soulmate','us-soulmate','us-astro-map','operations']::text[]) then raise exception 'Invalid workspaces'; end if;
 select to_jsonb(m) into old_state from admin_workspace_members m where admin_id=p_target for update;
 insert into admin_workspace_members(admin_id,active,workspaces) values(p_target,p_active,p_workspaces)
 on conflict(admin_id) do update set active=excluded.active,workspaces=excluded.workspaces,updated_at=now();
 select to_jsonb(m) into new_state from admin_workspace_members m where admin_id=p_target;
 insert into admin_access_audit(actor_id,target_id,before_state,after_state) values(p_actor,p_target,old_state,new_state);
end $$;

create or replace function public.create_workspace_admin(p_actor text,p_id text,p_hash text,p_workspaces text[]) returns void language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from admin_workspace_members where admin_id=p_actor and is_administrator and active)then raise exception 'Administrator required';end if;
 if p_id !~ '^[A-Za-z0-9_.-]{3,50}$' or p_hash !~ '^\$2[aby]\$' then raise exception 'Invalid credentials';end if;
 if not p_workspaces <@ array['astrorekha','us-main','soulmate','us-soulmate','us-astro-map','operations']::text[] then raise exception 'Invalid workspace';end if;
 insert into admins(id,password_hash)values(p_id,p_hash);
 insert into admin_workspace_members(admin_id,workspaces)values(p_id,p_workspaces);
 insert into admin_access_audit(actor_id,target_id,after_state)values(p_actor,p_id,jsonb_build_object('active',true,'workspaces',p_workspaces,'created',true));
end;$$;

do $$ declare t text; begin
 foreach t in array array['us_astro_map_sessions','us_astro_map_events','us_astro_map_orders','us_astro_map_assets','us_astro_map_invoices','us_astro_map_deliveries','us_astro_map_costs','us_astro_map_audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
grant usage,select on sequence public.us_astro_map_events_id_seq,public.us_astro_map_invoice_seq,public.us_astro_map_audit_id_seq to service_role;
revoke all on function public.register_us_astro_map_asset(text,text,text,integer,text),public.approve_us_astro_map_order(text,text,text),public.claim_us_astro_map_delivery() from public,anon,authenticated;
grant execute on function public.register_us_astro_map_asset(text,text,text,integer,text),public.approve_us_astro_map_order(text,text,text),public.claim_us_astro_map_delivery() to service_role;
revoke all on function public.queue_us_astro_map_purchase(),public.guard_us_astro_map_order(),public.freeze_us_astro_map_invoice() from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('us-astro-map-reports-private','us-astro-map-reports-private',false,3145728,array['application/pdf']) on conflict(id) do nothing;

create function public.us_astro_map_dashboard(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare result jsonb;
begin
 if p_end<p_start or p_end-p_start>92 then raise exception 'Choose up to 93 days';end if;
 with sessions as (
  select * from us_astro_map_sessions where environment='production' and created_at>=p_start::timestamp at time zone 'UTC' and created_at<(p_end+1)::timestamp at time zone 'UTC'
 ), events as (
  select e.* from us_astro_map_events e join sessions s on s.id=e.session_id
 ), paid as (
  select * from us_astro_map_orders where environment='production' and payment_mode='live' and payment_status='paid' and paid_at>=p_start::timestamp at time zone 'UTC' and paid_at<(p_end+1)::timestamp at time zone 'UTC'
 ), days as (select generate_series(p_start::timestamp,p_end::timestamp,interval '1 day')::date as day),
 daily_sales as (
  select (paid_at at time zone 'UTC')::date as day,count(*) orders,sum(amount_cents) gross,sum(refunded_cents) refunds,
   case when count(stripe_fee_cents)=count(*) then sum(stripe_fee_cents) end fees from paid group by 1
 ), daily as (
  select d.day,coalesce(s.orders,0) orders,coalesce(s.gross,0) gross,coalesce(s.refunds,0) refunds,
   case when s.orders is null then 0 else s.fees end fees,c.ad_spend_cents ad_spend,c.fulfillment_cents fulfillment,
   case when c.day is not null and (s.orders is null or s.fees is not null) then coalesce(s.gross,0)-coalesce(s.refunds,0)-coalesce(s.fees,0)-c.ad_spend_cents-c.fulfillment_cents end profit,
   c.note from days d left join daily_sales s on s.day=d.day left join us_astro_map_costs c on c.day=d.day
 ), campaign_sessions as (
  select coalesce(nullif(attribution->'lastTouch'->>'utm_source',''),'direct') source,
   coalesce(nullif(attribution->'lastTouch'->>'utm_campaign',''),'unattributed') campaign,
   coalesce(attribution->'lastTouch'->>'campaign_id','') campaign_id,count(*) visits,
   count(*) filter(where customer_email is not null) leads from sessions group by 1,2,3
 ), campaign_orders as (
  select coalesce(nullif(attribution->'lastTouch'->>'utm_source',''),'direct') source,
   coalesce(nullif(attribution->'lastTouch'->>'utm_campaign',''),'unattributed') campaign,
   coalesce(attribution->'lastTouch'->>'campaign_id','') campaign_id,count(*) orders,sum(amount_cents) revenue,sum(refunded_cents) refunds from paid group by 1,2,3
 ), campaigns as (
  select coalesce(s.source,o.source) source,coalesce(s.campaign,o.campaign) campaign,coalesce(s.campaign_id,o.campaign_id) campaign_id,
   coalesce(s.visits,0) visits,coalesce(s.leads,0) leads,coalesce(o.orders,0) orders,coalesce(o.revenue,0) revenue,coalesce(o.refunds,0) refunds
  from campaign_sessions s full join campaign_orders o using(source,campaign,campaign_id)
 )
 select jsonb_build_object(
  'visits',(select count(*) from sessions),
  'stages',(select coalesce(jsonb_object_agg(event,n),'{}') from (select event,count(distinct session_id) n from events group by event) x),
  'steps',(select coalesce(jsonb_agg(x),'[]') from (select step,count(distinct session_id) completed from events where event='quiz_step' group by step) x),
  'paidOrders',(select count(*) from paid),'gross',(select coalesce(sum(amount_cents),0) from paid),'refunds',(select coalesce(sum(refunded_cents),0) from paid),
  'cohortPurchases',(select count(distinct o.session_id) from us_astro_map_orders o join sessions s on s.id=o.session_id where o.payment_status='paid' and o.payment_mode='live' and o.environment='production'),
  'awaitingReview',(select count(*) from us_astro_map_orders where environment='production' and payment_status='paid' and review_status='pending' and refunded_cents=0),
  'deliveryIssues',(select count(*) from us_astro_map_deliveries d join us_astro_map_orders o on o.id=d.order_id where o.environment='production' and d.status in ('failed','needs_review')),
  'daily',(select coalesce(jsonb_agg(daily order by day desc),'[]') from daily),
  'campaigns',(select coalesce(jsonb_agg(campaigns order by revenue desc),'[]') from campaigns)
 ) into result;
 return result;
end $$;
revoke all on function public.us_astro_map_dashboard(date,date) from public,anon,authenticated;
grant execute on function public.us_astro_map_dashboard(date,date) to service_role;

commit;
