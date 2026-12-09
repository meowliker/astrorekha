-- Disabled providers must remain queued without attempts, leases or frozen receipt
-- membership. Filter atomically before claiming so other gateways cannot starve.
-- Existing two-argument RPC stays available for older deployed workers.
create function public.claim_purchase_access_emails_for_delivery(p_claim uuid,p_limit integer,p_superprofile_enabled boolean)
returns setof public.purchase_access_emails language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(704211906);
 -- Refresh membership and pending-payment holds atomically before claiming.
 perform public.enqueue_purchase_access_emails();
 if not exists(select 1 from public.purchase_access_config where id and enabled) then return; end if;
 -- Never retry an ambiguous delivery beyond the short provider idempotency window.
 update public.purchase_access_emails e set status='needs_review',last_error='delivery_not_confirmed'
 where status in ('sending','retry') and (first_attempt_at<now()-interval '10 minutes' or attempts>=5)
   and (claimed_at is null or claimed_at<now()-interval '2 minutes')
   and (p_superprofile_enabled is true or not (e.source='IN' and exists (
     select 1 from unnest(coalesce(e.order_ids,array[e.order_id])) ids(order_id)
     left join public.payments p on p.id=ids.order_id
     where ids.order_id like 'ARSP%' or p.gateway='superprofile'
   )));
 return query
 with chosen as (
   select e.id from public.purchase_access_emails e
   where ((status in ('queued','retry') and next_attempt_at<=now())
      or (status='sending' and claimed_at<now()-interval '2 minutes' and first_attempt_at>=now()-interval '10 minutes'))
   and (p_superprofile_enabled is true or not (e.source='IN' and exists (
     select 1 from unnest(coalesce(e.order_ids,array[e.order_id])) ids(order_id)
     left join public.payments p on p.id=ids.order_id
     where ids.order_id like 'ARSP%' or p.gateway='superprofile'
   )))
   order by created_at limit greatest(1,least(p_limit,5)) for update skip locked
 ) update public.purchase_access_emails e set status='sending',claim_id=p_claim,claimed_at=now(),
   first_attempt_at=coalesce(e.first_attempt_at,now()),attempts=e.attempts+1
 from chosen c where e.id=c.id returning e.*;
end $$;


revoke all on function public.claim_purchase_access_emails_for_delivery(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.claim_purchase_access_emails_for_delivery(uuid,integer,boolean) to service_role;
