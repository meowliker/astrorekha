-- Extend the existing combined receipt policy; no second email sender.
create or replace function public.enqueue_purchase_access_emails() returns integer
language plpgsql set search_path='' as $$
declare p record; parent_email public.purchase_access_emails%rowtype; n integer:=0; merge_enabled boolean;
begin
 -- Enqueue, completion and claim use the same short transaction lock. A receipt's
 -- contents cannot change once a sender has claimed it (including retries).
 perform pg_advisory_xact_lock(704211906);
 for p in
 select s.*,lower(trim(u.email)) as email,c.combined_receipts_starts_at,c.combined_receipts_enabled
 from (
   select 'IN' as source,pay.id,pay.user_id,pay.customer_email,pay.amount::bigint as amount,'INR' as currency,pay.created_at,pay.type,pay.receipt_parent_order_id as parent_id,pay.fulfilled_at
   from public.payments pay,public.purchase_access_config c
   where c.id and c.enabled and pay.fulfilled_at>=c.starts_at and pay.payment_status='paid' and pay.fulfilled_at is not null
     and pay.amount>0 and pay.currency='INR' and pay.type in ('bundle','bundle_payment','report','upsell','coins','chat_pass')
     and pay.id !~ '^(sm_|us_sm_)' and coalesce(to_jsonb(pay)->>'payment_mode','live')='live'
     and coalesce(to_jsonb(pay)->>'utm_source','')<>'codex_qa'
     and coalesce(to_jsonb(pay)->'metadata'->>'trackingEnvironment','production')='production'
     and coalesce(to_jsonb(pay)->>'landing_url','') !~* '^https?://(localhost|127\.0\.0\.1)(:|/|$)'
     and (pay.gateway is distinct from 'superprofile' or (not pay.is_internal_order and not pay.is_test))
     and coalesce(to_jsonb(pay)->>'gateway','payu') in ('payu','paytm','pinelabs','airpay','shiprocket','superprofile')
   union all
   select 'US',pay.id,pay.user_id,pay.customer_email,coalesce(pay.paid_amount_cents,pay.amount_cents)::bigint,'USD',pay.created_at,pay.type,pay.parent_order_id,pay.fulfilled_at
   from public.us_main_orders pay,public.purchase_access_config c
   where c.id and c.enabled and pay.fulfilled_at>=c.starts_at and pay.payment_status='paid' and pay.fulfilled_at is not null
     and coalesce(pay.paid_amount_cents,pay.amount_cents)>0 and pay.payment_mode='live'
     and pay.attribution->>'trackingEnvironment'='production'

 ) s join public.users u on u.id=s.user_id cross join public.purchase_access_config c
 where c.id and lower(trim(u.email))=lower(trim(s.customer_email)) and u.email like '%@%'
 and not exists(select 1 from public.purchase_access_emails e where e.source=s.source
   and (e.order_id=s.id or e.order_ids @> array[s.id]))
 order by s.created_at,s.id limit 1000
 loop
   merge_enabled := p.combined_receipts_enabled and p.created_at >= p.combined_receipts_starts_at;
   parent_email := null;
   if p.type='upsell' and p.parent_id is not null then
     select e.* into parent_email from public.purchase_access_emails e
     where e.source=p.source and e.order_id=p.parent_id and e.user_id=p.user_id and e.email=p.email
       and e.currency=p.currency and e.is_combined_receipt and e.status='queued' and e.first_attempt_at is null
       -- Only a verified bundle is a group root. No grouping by email or proximity.
       and ((p.source='IN' and exists(select 1 from public.payments b where b.id=p.parent_id
         and b.type in ('bundle','bundle_payment') and b.payment_status='paid' and b.fulfilled_at is not null
         and b.created_at>=p.combined_receipts_starts_at))
       or (p.source='US' and exists(select 1 from public.us_main_orders b where b.id=p.parent_id
         and b.type='bundle' and b.payment_status='paid' and b.fulfilled_at is not null
         and b.created_at>=p.combined_receipts_starts_at))) for update;
   end if;
   if parent_email.id is not null then
     update public.purchase_access_emails set order_ids=order_ids||array[p.id],
       amount_minor=amount_minor+p.amount,
       next_attempt_at=greatest(next_attempt_at,p.fulfilled_at+interval '30 minutes')
     where id=parent_email.id;
   else
     -- A late add-on after a receipt was sent gets its own receipt, never a second
     -- bundle charge or a rewritten invoice. Existing receipts remain immutable.
     insert into public.purchase_access_emails(source,order_id,order_ids,user_id,email,amount_minor,currency,next_attempt_at,include_access_code,is_combined_receipt)
     values(p.source,p.id,array[p.id],p.user_id,p.email,p.amount,p.currency,
       case when merge_enabled and p.type in ('bundle','bundle_payment') then p.fulfilled_at+interval '30 minutes' else now() end,
       case when p.type='upsell' and p.parent_id is not null then false else null end,
       merge_enabled and p.type in ('bundle','bundle_payment'))
     on conflict(source,order_id) do nothing;
   end if;
   n:=n+1;
 end loop;
 -- Browser completion releases the group promptly; abandoned checkouts still get
 -- a receipt after the 30-minute grace period. Allow pending add-ons up to 24h.
 update public.purchase_access_emails e set next_attempt_at=case
   when exists(select 1 from public.payments a where e.source='IN' and a.receipt_parent_order_id=e.order_id
     and a.type='upsell' and (a.user_id=e.user_id or a.user_id is null)
     and lower(trim(a.customer_email))=e.email and a.created_at>now()-interval '24 hours'
     and (a.payment_status in ('created','pending','processing') or (a.payment_status='paid' and a.fulfilled_at is null)))
     or exists(select 1 from public.us_main_orders a where e.source='US' and a.parent_order_id=e.order_id
     and a.type='upsell' and (a.user_id=e.user_id or a.user_id is null)
     and lower(trim(a.customer_email))=e.email and a.created_at>now()-interval '24 hours'
     and (a.payment_status in ('created','pending','processing') or (a.payment_status='paid' and a.fulfilled_at is null)))
   then greatest(e.next_attempt_at,now()+interval '2 minutes')
   when exists(select 1 from public.purchase_receipt_completions c where c.source=e.source and c.order_id=e.order_id)
   then now() else e.next_attempt_at end
 where e.is_combined_receipt and e.status='queued' and e.first_attempt_at is null;
 return n;
end $$;


-- Astro-specific receipt/consent/queue integration must be installed before activation.
create function public.superprofile_astro_schema_version() returns integer language sql stable as $$ select 1; $$;
revoke all on function public.superprofile_astro_schema_version() from public,anon,authenticated;
grant execute on function public.superprofile_astro_schema_version() to service_role;
