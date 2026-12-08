-- Candidate automatic reference transport. Does not enable a gateway or change existing grants.
begin;
alter table public.superprofile_checkout_bindings add column reference_transport text not null default 'manual' check (reference_transport in ('manual','utm_content'));
create or replace function public.fulfill_superprofile_payment(p_receipt bigint,p_evidence jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.superprofile_receipts%rowtype; b public.superprofile_checkout_bindings%rowtype;
 p public.payments%rowtype; u public.users%rowtype; features jsonb; item text;
begin
 select * into r from public.superprofile_receipts where id=p_receipt;
 select * into b from public.superprofile_checkout_bindings where reference_hash=r.receipt->>'checkout_reference_hash';
 select * into p from public.payments where id=b.order_id for update;
 if r.id is null or b.order_id is null or p.id is null or p.gateway is distinct from 'superprofile'
  or p.app_id is distinct from 'astrorekha' or p.funnel_id is distinct from 'main' or p.payment_mode is distinct from 'live'
  or r.account_id is distinct from b.account_id or r.mode is distinct from b.mode or b.mode is distinct from p.payment_mode
  or p.gateway_merchant_id is distinct from b.account_id or b.amount_minor is distinct from p.amount or b.currency is distinct from p.currency
  or (b.reference_transport='utm_content' and ((r.receipt->>'version')::int is distinct from 3 or p_evidence->>'checkoutReferenceHash' is distinct from b.reference_hash))
  or (b.reference_transport='manual' and (r.receipt->>'version')::int is distinct from 2)
  or (r.receipt->>'amount_minor')::bigint is distinct from p.amount or r.receipt->>'status' is distinct from 'Payment Completed'
  or r.receipt->>'page_id' is distinct from b.page_id or r.receipt->>'product_title' is distinct from b.product_title
  or r.receipt->'selected_product_titles' is distinct from b.selected_product_titles
  or p_evidence->>'creatorId' is distinct from b.creator_id or b.creator_id is null
  or p_evidence->>'pageId' is distinct from b.page_id or p_evidence->>'orderId' is distinct from r.payment_id
  or p_evidence->>'currency' is distinct from 'INR' or (p_evidence->>'amountMinor')::bigint is distinct from p.amount
  or p_evidence->>'providerCreatedAt' is distinct from r.receipt->>'provider_date'
  or (p_evidence->>'refundMinor')::bigint is distinct from 0 or p_evidence->>'paidAt' is not null
  or coalesce(p_evidence->>'saleId','') !~ '^[a-f0-9]{24}$'
  then raise exception 'Invalid verified SuperProfile purchase'; end if;
 if p.fulfilled_at is not null then
  if not exists(select 1 from public.superprofile_grants where order_id=p.id and receipt_id=r.id and evidence=p_evidence)
   then raise exception 'Payment evidence changed'; end if;
  return false;
 end if;
 if p.payment_status not in ('created','pending') or jsonb_typeof(p.fulfillment_features) is distinct from 'array'
  or p.fulfillment_coins is null or p.fulfillment_coins<0 then raise exception 'Invalid saved purchase'; end if;
 select * into u from public.users where id=p.user_id for update;
 if u.id is null then raise exception 'Customer missing'; end if;
 insert into public.superprofile_grants(order_id,receipt_id,creator_id,provider_order_id,sale_id,evidence)
 values(p.id,r.id,b.creator_id,r.payment_id,p_evidence->>'saleId',p_evidence);
 features:=coalesce(u.unlocked_features,'{}'::jsonb);
 for item in select jsonb_array_elements_text(p.fulfillment_features) loop features:=features||jsonb_build_object(item,true); end loop;
 update public.users set unlocked_features=features,coins=coalesce(coins,0)+p.fulfillment_coins,payment_status='paid',
  purchase_type=case when p.type='bundle' then 'one-time' else p.type end,
  bundle_purchased=case when p.type='bundle' then p.bundle_id else bundle_purchased end,updated_at=now() where id=p.user_id;
 -- Unknown paid_at stays null. Verified/issued/fulfilled times describe our actual actions.
 update public.payments set payment_status='paid',gateway_order_id=r.payment_id,gateway_transaction_id=r.payment_id,
  payment_verified_at=now(),invoice_issued_at=now(),fulfilled_at=now() where id=p.id;
 -- The durable queue already supports coupon and Pine jobs. Reports have their own lane.
 insert into public.superprofile_outbox(order_id,kind) select p.id,k from unnest(array['ga4','meta']) k;
 insert into public.superprofile_outbox(order_id,kind) select p.id,'report:'||value from jsonb_array_elements_text(p.fulfillment_features) on conflict do nothing;
 return true;
end; $$;
revoke all on function public.fulfill_superprofile_payment(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.fulfill_superprofile_payment(bigint,jsonb) to service_role;

create function public.superprofile_automatic_reference_schema_version() returns integer language sql stable as $$ select 1; $$;
revoke all on function public.superprofile_automatic_reference_schema_version() from public,anon,authenticated;
grant execute on function public.superprofile_automatic_reference_schema_version() to service_role;
commit;
