-- New gateway only. Does not select it, modify old purchases, or widen access.
create table public.superprofile_api_credentials (
 creator_id text primary key check (creator_id ~ '^[a-f0-9]{24}$'),
 client_id text not null, encrypted_tokens text not null,
 revision integer not null default 0, needs_reconnect boolean not null default false,
 lease_owner text, lease_until timestamptz
);
alter table public.superprofile_api_credentials enable row level security;
revoke all on public.superprofile_api_credentials from public,anon,authenticated;
grant select,insert,update on public.superprofile_api_credentials to service_role;
create policy superprofile_credentials_service on public.superprofile_api_credentials for all to service_role using (true) with check (true);

alter table public.superprofile_checkout_bindings add column creator_id text;
alter table public.payments add column if not exists payment_verified_at timestamptz;
create unique index payments_superprofile_attempt on public.payments(app_id,user_id,payment_mode,checkout_attempt_id)
 where gateway='superprofile' and checkout_attempt_id is not null;
create policy payments_superprofile_private on public.payments as restrictive for all
 to anon,authenticated using (gateway is distinct from 'superprofile') with check (gateway is distinct from 'superprofile');

create table public.superprofile_grants (
 order_id text primary key references public.payments(id), receipt_id bigint not null unique references public.superprofile_receipts(id),
 creator_id text not null, provider_order_id text not null, sale_id text not null,
 evidence jsonb not null, verified_at timestamptz not null default now(),
 unique(creator_id,provider_order_id), unique(creator_id,sale_id)
);
alter table public.superprofile_grants enable row level security;
revoke all on public.superprofile_grants from public,anon,authenticated,service_role;
grant select on public.superprofile_grants to service_role;
create policy superprofile_grants_service_read on public.superprofile_grants for select to service_role using (true);

create function public.guard_superprofile_order() returns trigger language plpgsql set search_path=public as $$
begin
 if new.gateway='superprofile' or (TG_OP='UPDATE' and old.gateway='superprofile') then
  if current_user not in ('postgres','service_role','supabase_admin') then raise exception 'Server-only payment'; end if;
  if new.gateway is distinct from 'superprofile' or new.app_id is distinct from 'astrorekha' or new.funnel_id is distinct from 'main'
   or new.id !~ '^ARSP[a-f0-9]{32}$' or new.currency is distinct from 'INR' or new.amount is null or new.amount<=0
   or new.payment_mode is distinct from 'live' or nullif(new.gateway_merchant_id,'') is null
   or new.type is null or new.type not in ('bundle','report','upsell') then raise exception 'Unowned SuperProfile order'; end if;
  if TG_OP='UPDATE' then
   if row(new.user_id,new.customer_email,new.amount,new.currency,new.app_id,new.funnel_id,new.gateway_merchant_id,new.payment_mode,
      new.fulfillment_features,new.fulfillment_coins,new.bundle_id,new.feature,new.type,new.checkout_attempt_id,new.report_inputs,new.consent_snapshot,new.is_internal_order,new.coupon_code)
     is distinct from row(old.user_id,old.customer_email,old.amount,old.currency,old.app_id,old.funnel_id,old.gateway_merchant_id,old.payment_mode,
      old.fulfillment_features,old.fulfillment_coins,old.bundle_id,old.feature,old.type,old.checkout_attempt_id,old.report_inputs,old.consent_snapshot,old.is_internal_order,old.coupon_code)
    then raise exception 'Purchase snapshot is immutable'; end if;
   if old.fulfilled_at is not null and row(new.fulfilled_at,new.payment_status,new.gateway_transaction_id,new.payment_verified_at,new.invoice_issued_at,new.paid_at)
    is distinct from row(old.fulfilled_at,old.payment_status,old.gateway_transaction_id,old.payment_verified_at,old.invoice_issued_at,old.paid_at)
    then raise exception 'Verified payment evidence is immutable'; end if;
  end if;
 end if;
 return new;
end; $$;
create trigger payments_superprofile_guard before insert or update on public.payments for each row execute function public.guard_superprofile_order();

create function public.fulfill_superprofile_payment(p_receipt bigint,p_evidence jsonb)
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
create function public.superprofile_checkout_schema_version() returns integer language sql stable as $$ select 1; $$;
revoke all on function public.superprofile_checkout_schema_version() from public,anon,authenticated;
grant execute on function public.superprofile_checkout_schema_version() to service_role;
