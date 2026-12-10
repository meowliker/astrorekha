-- Read-only analytics update. No payment, assignment or experiment configuration writes.
create or replace function public.bundle_price_test_analytics(p_start timestamptz default '-infinity', p_end timestamptz default 'infinity')
returns jsonb language sql stable security definer set search_path=public as $$
with cohort as (
 select * from bundle_price_assignments where created_at >= p_start and created_at < p_end
), eligible_orders as (
 select p.*, a.variant as assigned_variant, a.id as assignment_id,
   (p.payment_status in ('paid','success','captured','refunded') and p.fulfilled_at is not null) as paid
 from payments p join bundle_price_assignments a on a.id=p.price_assignment_id
 where p.amount>0 and p.currency='INR' and p.type='bundle'
 and coalesce(to_jsonb(p)->>'payment_mode','live') <> 'test'
 and coalesce(to_jsonb(p)->>'is_internal_order','false') <> 'true'
 and coalesce(to_jsonb(p)->>'is_test','false') <> 'true'
 and p.bundle_id in ('palm-reading','palm-birth','palm-birth-sketch')
 and nullif(btrim(p.coupon_code),'') is null
 and coalesce(p.app_id,'astrorekha')='astrorekha'
 and coalesce(p.funnel_id,'main')='main'
 and p.paywall_test_id='bundle-prices-729-999-1769-v1'
 and p.paywall_variant=a.variant
), ranked_captures as (
 -- Rank before cohort filtering so the same capture cannot move to another date/variant.
 -- Gateways without a provider capture ID keep their canonical local order identity.
 select id,row_number() over (
   partition by coalesce(nullif(gateway,''),'payu'),coalesce(gateway_merchant_id,''),
     case when coalesce(nullif(gateway_transaction_id,''),nullif(payu_payment_id,''),nullif(razorpay_payment_id,'')) is null
       then 'order:'||id
       else 'capture:'||coalesce(nullif(gateway_transaction_id,''),nullif(payu_payment_id,''),nullif(razorpay_payment_id,'')) end
   order by created_at,id
 ) as capture_rank
 from eligible_orders where paid
), orders as (
 select o.*,coalesce(c.capture_rank=1,false) as counted_paid
 from eligible_orders o join cohort a on a.id=o.assignment_id
 left join ranked_captures c on c.id=o.id
), variants as (
 select v.variant,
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
 count(*) as assigned,count(*) filter(where a.exposed_at is not null) as exposures,
 count(*) filter(where exists(select 1 from orders o where o.assignment_id=a.id and counted_paid)) as buyers
 from cohort a group by 1,2
)
select jsonb_build_object('variants',(select coalesce(jsonb_agg(to_jsonb(v)),'[]') from variants v),
 'bundles',(select jsonb_agg(to_jsonb(b)) from bundle_metrics b),
 'attribution',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from breakdown b),
 'daily',(select coalesce(jsonb_agg(to_jsonb(d) order by day,variant),'[]') from daily d));
$$;
revoke all on function public.bundle_price_test_analytics(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.bundle_price_test_analytics(timestamptz,timestamptz) to service_role;
