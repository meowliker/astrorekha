-- Separate experiment. Nothing enrolls until an administrator starts it.
begin;
set local lock_timeout = '3s';
create table if not exists public.gateway_test_config (
 id text primary key check(id='in-bundle-gateway-v1'),
 status text not null default 'paused' check(status in ('paused','active','completed')),
 b_percent integer not null default 30 check(b_percent between 1 and 99),
 winner text check(winner in ('A','B')),
 started_at timestamptz, updated_at timestamptz not null default now(),
 check (winner is null or status='completed')
);
insert into public.gateway_test_config(id) values('in-bundle-gateway-v1') on conflict do nothing;
create table if not exists public.gateway_test_assignments (
 id uuid primary key default gen_random_uuid(), visitor_id uuid unique not null,
 variant text not null check(variant in ('A','B')),
 created_at timestamptz not null default now(), exposed_at timestamptz
);
alter table public.gateway_test_config enable row level security;
alter table public.gateway_test_assignments enable row level security;
revoke all on public.gateway_test_config,public.gateway_test_assignments from public,anon,authenticated;
grant select,update on public.gateway_test_config to service_role;
grant select on public.gateway_test_assignments to service_role;
alter table public.payments add column if not exists gateway_test_assignment_id uuid references public.gateway_test_assignments(id);

-- A checkout always rechecks live state. No assignment or exposure is created on checkout.
create or replace function public.gateway_test_visit(p_action text,p_id uuid,p_bucket integer default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg gateway_test_config%rowtype; a gateway_test_assignments%rowtype; recorded boolean:=false;
begin
 select * into cfg from gateway_test_config where id='in-bundle-gateway-v1' for share;
 if cfg.status is distinct from 'active'
   or not exists(select 1 from settings where key='payment_gateway' and value->>'active'='shiprocket')
   or exists(select 1 from bundle_price_test_config where status<>'completed')
 then return null; end if;
 if p_action='assign' and p_bucket between 0 and 9999 then
   insert into gateway_test_assignments(visitor_id,variant)
   values(p_id,case when p_bucket<cfg.b_percent*100 then 'B' else 'A' end)
   on conflict(visitor_id) do nothing;
   select * into a from gateway_test_assignments where visitor_id=p_id;
 elsif p_action in ('exposure','checkout') then
   if p_action='exposure' then
     update gateway_test_assignments set exposed_at=now() where id=p_id and exposed_at is null;
     recorded:=found;
   end if;
   select * into a from gateway_test_assignments where id=p_id;
 end if;
 if a.id is null then return null; end if;
 return jsonb_build_object('id',a.id,'variant',a.variant,'recorded',recorded);
end $$;
revoke all on function public.gateway_test_visit(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.gateway_test_visit(text,uuid,integer) to service_role;

create or replace function public.gateway_test_analytics(p_start timestamptz default '-infinity', p_end timestamptz default 'infinity')
returns jsonb language sql stable security definer set search_path=public as $$
with cohort as (
 select * from gateway_test_assignments where created_at >= p_start and created_at < p_end
), eligible_orders as (
 select p.id,p.created_at,p.amount,p.bundle_id,p.gateway,p.gateway_merchant_id,p.gateway_transaction_id,p.gateway_order_id,
   p.payment_status,p.utm_source,p.utm_campaign,p.utm_id,p.meta_campaign_id,p.meta_adset_id,p.meta_ad_id,p.utm_term,p.utm_content,
   a.variant as assigned_variant, a.id as assignment_id,
   (p.payment_status in ('paid','success','captured','refunded') and p.fulfilled_at is not null) as paid
 from payments p join gateway_test_assignments a on a.id=p.gateway_test_assignment_id
 where p.amount>0 and p.currency='INR' and p.type='bundle'

 and coalesce(to_jsonb(p)->>'is_internal_order','false') <> 'true'
 and coalesce(to_jsonb(p)->>'is_test','false') <> 'true'
 and p.bundle_id in ('palm-reading','palm-birth','palm-birth-sketch')
 and nullif(btrim(p.coupon_code),'') is null
 and coalesce(p.app_id,'astrorekha')='astrorekha'
 and coalesce(p.funnel_id,'main')='main'
 and p.paywall_test_id='in-bundle-gateway-v1'
 and p.paywall_variant=a.variant and p.price_assignment_id is null
 and p.gateway=case a.variant when 'A' then 'shiprocket' else 'pinelabs' end
 and p.payment_mode='live' and p.created_at>=a.created_at
), ranked_captures as (
 -- Rank globally before filtering by cohort. Never infer a capture from a redirect.
 select id,row_number() over (
   partition by gateway,coalesce(gateway_merchant_id,''),nullif(btrim(gateway_transaction_id),'')
   order by created_at,id
 ) as capture_rank
 from eligible_orders where paid and nullif(btrim(gateway_transaction_id),'') is not null
), orders as (
 select o.*,coalesce(c.capture_rank=1,false) as counted_paid
 from eligible_orders o join cohort a on a.id=o.assignment_id
 left join ranked_captures c on c.id=o.id
), attempts as (
 select *,case when counted_paid then 'completed'
    when paid then 'unverified_or_duplicate'
    when payment_status in ('failed','cancelled','canceled','expired') then 'failed'
    when payment_status in ('paid','success','captured','refunded') then 'fulfilling'
    when nullif(gateway_order_id,'') is null then 'unconfirmed'
    else 'pending' end as stage from orders
), variants as (
 select v.variant,
 (select count(*) from attempts where assigned_variant=v.variant and stage='failed') as failed,
 (select count(*) from attempts where assigned_variant=v.variant and stage='pending') as pending,
 (select count(*) from attempts where assigned_variant=v.variant and stage='unconfirmed') as unconfirmed,
 (select count(*) from attempts where assigned_variant=v.variant and stage='fulfilling') as fulfilling,
 (select count(*) from attempts where assigned_variant=v.variant and stage='unverified_or_duplicate') as excluded,
 (select count(distinct assignment_id) from orders where assigned_variant=v.variant and nullif(gateway_order_id,'') is not null) as gateway_visitors,
 (select count(*) from cohort a where a.variant=v.variant) as assigned,
 (select count(*) from cohort a where a.variant=v.variant and exposed_at is not null) as exposures,
 (select count(distinct assignment_id) from orders o where o.assigned_variant=v.variant) as checkout_visitors,
 (select count(*) from orders o where o.assigned_variant=v.variant) as checkout_attempts,
 (select count(distinct assignment_id) from orders o where o.assigned_variant=v.variant and counted_paid) as buyers,
 (select count(*) from orders o where o.assigned_variant=v.variant and counted_paid) as paid_orders,
 (select coalesce(sum(amount),0) from orders o where o.assigned_variant=v.variant and counted_paid) as revenue_minor
 from (values ('A'),('B')) v(variant)
), breakdown as (
 select assigned_variant as variant,
 coalesce(nullif(utm_source,''),'Unattributed') as source,
 coalesce(nullif(meta_campaign_id,''),nullif(utm_id,''),'') as campaign_id,
 coalesce(nullif(utm_campaign,''),'Unattributed') as campaign,
 coalesce(meta_adset_id,'') as adset_id,coalesce(utm_term,'') as adset,
 coalesce(meta_ad_id,'') as ad_id,coalesce(utm_content,'') as ad,
 count(distinct assignment_id) as checkout_visitors,count(distinct assignment_id) filter(where counted_paid) as buyers,
 count(*) as checkout_attempts,count(*) filter(where counted_paid) as paid_orders,
 coalesce(sum(amount) filter(where counted_paid),0) as revenue_minor
 from orders group by assigned_variant,utm_source,meta_campaign_id,utm_id,utm_campaign,meta_adset_id,utm_term,meta_ad_id,utm_content
), bundle_metrics as (
 select v.variant,b.bundle_id,count(distinct o.assignment_id) as buyers,
   count(o.id) as paid_orders,coalesce(sum(o.amount),0) as revenue_minor
 from (values ('A'),('B')) v(variant)
 cross join (values ('palm-reading',1),('palm-birth',2),('palm-birth-sketch',3)) b(bundle_id,tier)
 left join orders o on o.assigned_variant=v.variant and o.bundle_id=b.bundle_id and o.counted_paid
 group by v.variant,b.bundle_id,b.tier
 order by v.variant,b.tier
), daily as (
 select to_char(a.created_at at time zone 'Asia/Kolkata','YYYY-MM-DD') as day,a.variant,
 count(distinct a.id) as assigned,count(distinct a.id) filter(where exposed_at is not null) as exposures,
 count(distinct o.assignment_id) as checkout_visitors,count(o.id) as checkout_attempts,
 count(distinct o.assignment_id) filter(where counted_paid) as buyers,
 count(o.id) filter(where counted_paid) as paid_orders,coalesce(sum(o.amount) filter(where counted_paid),0) as revenue_minor
 from cohort a left join orders o on o.assignment_id=a.id group by 1,2
)
select jsonb_build_object('variants',(select coalesce(jsonb_agg(to_jsonb(v)),'[]') from variants v),
 'bundles',(select jsonb_agg(to_jsonb(b)) from bundle_metrics b),
 'attribution',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from breakdown b),
 'daily',(select coalesce(jsonb_agg(to_jsonb(d) order by day,variant),'[]') from daily d));
$$;
revoke all on function public.gateway_test_analytics(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.gateway_test_analytics(timestamptz,timestamptz) to service_role;

notify pgrst,'reload schema';
commit;
