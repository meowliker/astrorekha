-- Independent of legacy browser-conversion AB counters. No payment/history rewrites.
create table if not exists public.bundle_price_test_config (
 id text primary key check(id='bundle-prices-729-999-1769-v1'),
 status text not null default 'paused' check(status in ('active','paused')),
 b_percent integer not null default 30 check(b_percent between 0 and 100),
 updated_at timestamptz not null default now()
);
insert into public.bundle_price_test_config(id) values ('bundle-prices-729-999-1769-v1') on conflict do nothing;
create table if not exists public.bundle_price_assignments (
 id uuid primary key,
 visitor_id uuid not null unique,
 variant text not null check(variant in ('A','B')),
 prices jsonb not null,
 route text not null,
 created_at timestamptz not null default now(),
 exposed_at timestamptz
);
alter table public.payments add column if not exists price_assignment_id uuid references public.bundle_price_assignments(id);
create index if not exists payments_price_assignment_idx on public.payments(price_assignment_id) where price_assignment_id is not null;
alter table public.bundle_price_test_config enable row level security;
alter table public.bundle_price_assignments enable row level security;
revoke all on public.bundle_price_test_config, public.bundle_price_assignments from anon, authenticated;
grant all on public.bundle_price_test_config, public.bundle_price_assignments to service_role;

create or replace function public.bundle_price_test_analytics(p_start timestamptz default '-infinity', p_end timestamptz default 'infinity')
returns jsonb language sql stable security definer set search_path=public as $$
with cohort as (
 select * from bundle_price_assignments where created_at >= p_start and created_at < p_end
), orders as (
 select p.*, a.variant as assigned_variant, a.id as assignment_id,
   (p.payment_status in ('paid','success','captured','refunded') and p.fulfilled_at is not null) as paid
 from payments p join cohort a on a.id=p.price_assignment_id
 where p.amount>0 and p.currency='INR' and p.type='bundle'
 and coalesce(to_jsonb(p)->>'payment_mode','live') <> 'test'
 and coalesce(to_jsonb(p)->>'is_internal_order','false') <> 'true'
 and coalesce(to_jsonb(p)->>'is_test','false') <> 'true'
), variants as (
 select v.variant,
 (select count(*) from cohort a where a.variant=v.variant) as assigned,
 (select count(*) from cohort a where a.variant=v.variant and exposed_at is not null) as exposures,
 (select count(distinct assignment_id) from orders o where o.assigned_variant=v.variant) as checkout_visitors,
 (select count(*) from orders o where o.assigned_variant=v.variant) as checkout_attempts,
 (select count(distinct assignment_id) from orders o where o.assigned_variant=v.variant and paid) as buyers,
 (select count(*) from orders o where o.assigned_variant=v.variant and paid) as paid_orders,
 (select coalesce(sum(amount),0) from orders o where o.assigned_variant=v.variant and paid) as revenue_minor
 from (values ('A'),('B')) v(variant)
), breakdown as (
 select assigned_variant as variant,
 coalesce(nullif(utm_source,''),'Unattributed') as source,
 coalesce(nullif(meta_campaign_id,''),nullif(utm_id,''),'') as campaign_id,
 coalesce(nullif(utm_campaign,''),'Unattributed') as campaign,
 coalesce(meta_adset_id,'') as adset_id,coalesce(utm_term,'') as adset,
 coalesce(meta_ad_id,'') as ad_id,coalesce(utm_content,'') as ad,
 count(*) as checkout_attempts,count(*) filter(where paid) as paid_orders,
 coalesce(sum(amount) filter(where paid),0) as revenue_minor
 from orders group by assigned_variant,utm_source,meta_campaign_id,utm_id,utm_campaign,meta_adset_id,utm_term,meta_ad_id,utm_content
), daily as (
 select to_char(a.created_at at time zone 'Asia/Kolkata','YYYY-MM-DD') as day,a.variant,
 count(*) as assigned,count(*) filter(where a.exposed_at is not null) as exposures,
 count(*) filter(where exists(select 1 from orders o where o.assignment_id=a.id and paid)) as buyers
 from cohort a group by 1,2
)
select jsonb_build_object('variants',(select coalesce(jsonb_agg(to_jsonb(v)),'[]') from variants v),
 'attribution',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from breakdown b),
 'daily',(select coalesce(jsonb_agg(to_jsonb(d) order by day,variant),'[]') from daily d));
$$;
revoke all on function public.bundle_price_test_analytics(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.bundle_price_test_analytics(timestamptz,timestamptz) to service_role;
