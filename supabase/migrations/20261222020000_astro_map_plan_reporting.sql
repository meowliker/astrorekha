begin;
-- Reuse the dashboard's filtered paid orders. Legacy collections have no plan_id
-- and must remain separate even if their charge matches today's price.
do $migration$
declare
  dashboard text := pg_get_functiondef('public.us_astro_map_admin_dashboard(date,date,boolean)'::regprocedure);
  claim text := pg_get_functiondef('public.claim_us_astro_map_tracking(text,integer)'::regprocedure);
begin
  if position('''products'',(select' in dashboard)=0 or position('''plans'',' in dashboard)>0
    or position('''event'',to_jsonb(e),' in claim)=0 or position('us_astro_map_orders o on o.id=e.order_id' in claim)=0
  then raise exception 'Unexpected Astro Map reporting functions'; end if;

  execute replace(dashboard,'''products'',(select',$body$
    'plans',(select coalesce(jsonb_agg(p),'[]') from (
      select plan_id,count(*) orders,sum(amount_cents) gross,sum(refunded_cents) refunds
      from paid group by plan_id
    ) p),
    'products',(select$body$);

  -- The claim already joins the order. Return its immutable package and paid
  -- amount for validation, leaving event IDs, leases and acknowledgements intact.
  execute replace(claim,'''event'',to_jsonb(e),',$body$
    'event',to_jsonb(e),'plan_id',o.plan_id,'order_amount_cents',o.amount_cents,$body$);
end $migration$;
commit;
