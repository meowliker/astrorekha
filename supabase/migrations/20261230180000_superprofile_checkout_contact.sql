-- Forward-only. No edits to historical purchases or gateway selection.
begin;
create table public.superprofile_contacts(
 order_id text not null references public.payments(id), payment_id text not null,
 receipt_id bigint not null unique references public.superprofile_receipts(id),
 email text check(length(email)<=254 and email=lower(trim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
 phone text check(phone ~ '^[+]91[6-9][0-9]{9}$'),
 verified_at timestamptz, evidence jsonb, approved_user text, bound_user text,
 primary key(order_id,payment_id), check ((email is null)=(phone is null))
);
create unique index superprofile_one_verified_contact on public.superprofile_contacts(order_id) where verified_at is not null;
alter table public.superprofile_contacts enable row level security;
revoke all on public.superprofile_contacts from public,anon,authenticated,service_role;
grant select on public.superprofile_contacts to service_role;

create function public.stage_superprofile_contact(p_account text,p_payment text,p_hash text,p_email text,p_phone text)
returns void language plpgsql security definer set search_path=public as $$
declare oid text; rid bigint;
begin
 select p.id,r.id into oid,rid from public.superprofile_receipts r
 join public.superprofile_checkout_bindings b on b.account_id=r.account_id and b.mode=r.mode and b.reference_hash=p_hash
 join public.payments p on p.id=b.order_id
 where r.account_id=p_account and r.payment_id=p_payment and r.mode='live' and b.reference_transport='utm_content'
 and coalesce(r.receipt->>'checkout_reference_hash',r.receipt->>'recovery_reference_hash')=p_hash
 and b.page_id=r.receipt->>'page_id' and b.amount_minor=(r.receipt->>'amount_minor')::bigint
 and p.gateway='superprofile' and p.type='bundle' and p.payment_status='pending'
 and p.app_id='astrorekha' and p.funnel_id='main' and p.consent_snapshot @> '{"hostedContact":true}' for update of p;
 if oid is null then return; end if;
 insert into public.superprofile_contacts(order_id,payment_id,receipt_id,email,phone) values(oid,p_payment,rid,p_email,p_phone)
 on conflict(order_id,payment_id) do update set email=excluded.email,phone=excluded.phone
  where superprofile_contacts.email is null and superprofile_contacts.receipt_id=excluded.receipt_id;
 if not found and not exists(select 1 from public.superprofile_contacts where order_id=oid and payment_id=p_payment
   and email=p_email and phone=p_phone) then raise exception 'Conflicting contact'; end if;
end; $$;
revoke all on function public.stage_superprofile_contact(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.stage_superprofile_contact(text,text,text,text,text) to service_role;

create or replace function public.guard_superprofile_order() returns trigger language plpgsql set search_path=public as $$
begin
 if new.gateway='superprofile' or (TG_OP='UPDATE' and old.gateway='superprofile') then
  if current_user not in ('postgres','service_role','supabase_admin') then raise exception 'Server-only payment'; end if;
  if new.gateway is distinct from 'superprofile' or new.app_id is distinct from 'astrorekha' or new.funnel_id is distinct from 'main'
   or new.id !~ '^ARSP[a-f0-9]{32}$' or new.currency is distinct from 'INR' or new.amount is null or new.amount<=0
   or new.payment_mode is distinct from 'live' or nullif(new.gateway_merchant_id,'') is null
   or new.type is null or new.type not in ('bundle','report','upsell','coins','chat_pass') then raise exception 'Unowned SuperProfile order'; end if;
  if new.type='coins' and (coalesce(new.fulfillment_coins,0)<=0 or new.fulfillment_features is distinct from '[]'::jsonb)
   then raise exception 'Invalid question pack snapshot'; end if;
  if new.type='chat_pass' and (new.bundle_id is distinct from 'elysia-unlimited-20m' or new.fulfillment_coins is distinct from 0
   or new.fulfillment_features is distinct from '[]'::jsonb)
   then raise exception 'Invalid chat pass snapshot'; end if;
  if TG_OP='UPDATE' then
   if row(new.user_id,new.customer_email,new.customer_phone) is distinct from row(old.user_id,old.customer_email,old.customer_phone)
     and (old.user_id ~ '^anon_sp_[a-f0-9]{32}$' and old.customer_email is null and old.customer_phone is null
       and old.type='bundle' and old.payment_status='pending' and old.fulfilled_at is null
       and old.consent_snapshot @> '{"hostedContact":true}' and exists (
          select 1 from public.superprofile_contacts c where c.order_id=old.id and c.verified_at is not null
           and c.email=new.customer_email and c.phone=new.customer_phone and c.bound_user=new.user_id)) is not true
    then raise exception 'Purchase identity is immutable'; end if;
   if row(new.amount,new.currency,new.app_id,new.funnel_id,new.gateway_merchant_id,new.payment_mode,
      new.fulfillment_features,new.fulfillment_coins,new.bundle_id,new.feature,new.type,new.checkout_attempt_id,new.report_inputs,new.is_internal_order,new.coupon_code)
     is distinct from row(old.amount,old.currency,old.app_id,old.funnel_id,old.gateway_merchant_id,old.payment_mode,
      old.fulfillment_features,old.fulfillment_coins,old.bundle_id,old.feature,old.type,old.checkout_attempt_id,old.report_inputs,old.is_internal_order,old.coupon_code)
    then raise exception 'Purchase snapshot is immutable'; end if;
   if row(new.consent_snapshot,new.superprofile_consent_finalized) is distinct from row(old.consent_snapshot,old.superprofile_consent_finalized)
     and (old.superprofile_consent_finalized or old.fulfilled_at is not null or old.payment_status<>'pending'
       or not new.superprofile_consent_finalized)
    then raise exception 'Analytics preference is already finalized'; end if;
   if old.fulfilled_at is not null and row(new.fulfilled_at,new.payment_status,new.gateway_transaction_id,new.payment_verified_at,new.invoice_issued_at,new.paid_at)
    is distinct from row(old.fulfilled_at,old.payment_status,old.gateway_transaction_id,old.payment_verified_at,old.invoice_issued_at,old.paid_at)
    then raise exception 'Verified payment evidence is immutable'; end if;
  end if;
 end if;
 return new;
end; $$;
create or replace function public.fulfill_superprofile_payment(p_receipt bigint,p_evidence jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.superprofile_receipts%rowtype; b public.superprofile_checkout_bindings%rowtype;
 p public.payments%rowtype; u public.users%rowtype; features jsonb; item text;
 c public.superprofile_contacts%rowtype; existing_id text; opted boolean; snap jsonb;
 recovering boolean := p_evidence ? 'recoveryMethod'; started timestamptz;
begin
 select * into r from public.superprofile_receipts where id=p_receipt;
 if recovering then
  -- No downgrade of a tagged receipt. Only the server may present evidence
  -- after checking the authenticated buyer's ID against the provider sale.
  if p_evidence->>'recoveryMethod' is distinct from 'buyer_payment_id'
   or p_evidence ? 'checkoutReferenceHash'
   or r.receipt->>'version' is distinct from '2'
   or r.receipt->>'event' is distinct from 'purchase.notification'
   or r.receipt->'checkout_reference_hash' is distinct from 'null'::jsonb
   or r.receipt->>'payment_id' is distinct from r.payment_id or r.payment_id !~ '^order_[a-z0-9]{12}$'
   or r.receipt->>'account_id' is distinct from r.account_id or r.receipt->>'mode' is distinct from 'live'
   or nullif(r.receipt->>'provider_date','') is null
   then raise exception 'Invalid purchase recovery'; end if;
  select * into b from public.superprofile_checkout_bindings
   where order_id=p_evidence->>'appOrderId' and reference_hash=p_evidence->>'savedReferenceHash';
  if b.reference_transport is distinct from 'utm_content' then raise exception 'Missing automatic binding'; end if;
 else
  select * into b from public.superprofile_checkout_bindings where reference_hash=r.receipt->>'checkout_reference_hash';
 end if;
 select * into p from public.payments where id=b.order_id for update;
 if r.app_id is distinct from 'astrorekha' or r.funnel_id is distinct from 'main'
  or r.id is null or b.order_id is null or p.id is null or p.gateway is distinct from 'superprofile'
  or p.app_id is distinct from 'astrorekha' or p.funnel_id is distinct from 'main' or p.payment_mode is distinct from 'live'
  or r.account_id is distinct from b.account_id or r.mode is distinct from b.mode or b.mode is distinct from p.payment_mode
  or p.gateway_merchant_id is distinct from b.account_id or b.amount_minor is distinct from p.amount or b.currency is distinct from p.currency
  or (not recovering and b.reference_transport='utm_content' and ((r.receipt->>'version')::int is distinct from 3 or p_evidence->>'checkoutReferenceHash' is distinct from b.reference_hash))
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
 if p.payment_status is null or p.payment_status not in ('created','pending') or jsonb_typeof(p.fulfillment_features) is distinct from 'array'
  or p.fulfillment_coins is null or p.fulfillment_coins<0 then raise exception 'Invalid saved purchase'; end if;
 if recovering then
  started:=(r.receipt->>'provider_date')::timestamptz;
  if (r.receipt ? 'recovery_reference_hash' or p_evidence ? 'paymentIdSource')
       and r.receipt->>'recovery_reference_hash' is distinct from b.reference_hash
    or p.type is null or p.type not in ('bundle','upsell','report','coins','chat_pass')
    or (p.type not in ('bundle','upsell') and r.receipt->>'recovery_reference_hash' is distinct from b.reference_hash)
    or p.is_test is not false or p.is_internal_order is not false
    or p.payment_status is distinct from 'pending' or p.gateway_transaction_id is not null
    or p.created_at is null or p.created_at < now()-interval '24 hours'
    or b.created_at is null or b.created_at < p.created_at or b.created_at > started
    or started < p.created_at or started > p.created_at+interval '2 hours' or started > now()
    or exists (select 1 from public.superprofile_receipts other
      where other.account_id=b.account_id and other.mode=b.mode and other.id<>r.id
       and (other.receipt->>'checkout_reference_hash'=b.reference_hash
         or other.receipt->>'recovery_reference_hash'=b.reference_hash))
    or exists (select 1 from public.superprofile_checkout_bindings candidate
      join public.payments other on other.id=candidate.order_id
      where candidate.account_id=b.account_id and candidate.page_id=b.page_id and candidate.mode=b.mode
       and candidate.order_id<>p.id and other.fulfilled_at is null and other.payment_status in ('pending','created')
       and other.created_at between started-interval '2 hours' and started)
    or exists (select 1 from public.payments other where other.gateway='superprofile'
      and other.gateway_merchant_id=b.account_id and other.gateway_transaction_id=r.payment_id)
    then raise exception 'Cannot establish a unique checkout'; end if;
 end if;
 -- Only a verified guest bundle may acquire its checkout identity. The
 -- grant, user, contact, receipt jobs and payment change commit together.
 if p.consent_snapshot @> '{"hostedContact":true}' then
  if (recovering and r.receipt->>'recovery_reference_hash' is distinct from b.reference_hash)
   or p.type is distinct from 'bundle' or p.customer_email is not null or p.customer_phone is not null
   or p.user_id !~ '^anon_sp_[a-f0-9]{32}$' or p.is_test is not false or p.is_internal_order is not false
   or p.payment_status is distinct from 'pending' or b.reference_transport is distinct from 'utm_content'
   then raise exception 'Invalid guest order'; end if;
  insert into public.superprofile_contacts(order_id,payment_id,receipt_id,verified_at,evidence)
   values(p.id,r.payment_id,r.id,now(),p_evidence)
   on conflict(order_id,payment_id) do update set verified_at=coalesce(superprofile_contacts.verified_at,now()),
     evidence=excluded.evidence where superprofile_contacts.receipt_id=excluded.receipt_id
   returning * into c;
  if c.order_id is null then raise exception 'Checkout contact mismatch'; end if;
  -- A provider lookup can beat Zapier. A later authenticated relay or owner
  -- recovery resumes the same verified transaction, without another charge.
  if c.email is null or c.phone is null then return false; end if;
  select id into existing_id from public.users where email=c.email for update;
  if existing_id is not null and existing_id<>p.user_id and c.approved_user is distinct from existing_id then return false; end if;
  if c.approved_user is not null and c.approved_user is distinct from existing_id then raise exception 'Customer changed'; end if;
  opted:=coalesce(p.consent_snapshot @> '{"whatsapp":true}',false);
  snap:=p.birth_details_snapshot;
  if existing_id is null then
    update public.users set email=c.email,whatsapp_number=c.phone,whatsapp_opt_in=opted,
      whatsapp_opt_in_source='cosmofeed_checkout',whatsapp_opt_in_at=case when opted then now() end,
      gender=snap->>'gender',relationship_status=snap->>'relationshipStatus',birth_day=snap->>'birthDay',
      birth_month=snap->>'birthMonth',birth_year=snap->>'birthYear',sun_sign=snap->>'sunSign',
      moon_sign=snap->>'moonSign',ascendant_sign=snap->>'ascendantSign',timezone=snap->>'timezone',
      onboarding_flow='flow-a',ab_variant='A'
     where id=p.user_id and email is null and password_hash is null and payment_status='pending';
    if not found then raise exception 'Guest identity changed'; end if;
    insert into public.leads(id,email,gender,birth_month,birth_day,birth_year,zodiac_sign,subscription_status,
      onboarding_flow,ab_variant,whatsapp_number,whatsapp_opt_in,whatsapp_opt_in_at,whatsapp_opt_in_source)
     values('lead_'||p.user_id,c.email,snap->>'gender',snap->>'birthMonth',snap->>'birthDay',snap->>'birthYear',
       coalesce(snap#>>'{sunSign,name}',snap->>'sunSign'),'yes','flow-a','A',c.phone,opted,case when opted then now() end,'cosmofeed_checkout');
  end if;
  -- Never replace a returning customer's profile, phone, or marketing preferences.
  update public.superprofile_contacts set bound_user=coalesce(existing_id,p.user_id),evidence=null
    where order_id=p.id and payment_id=r.payment_id;
  update public.payments set user_id=coalesce(existing_id,p.user_id),customer_email=c.email,customer_phone=c.phone
    where id=p.id returning * into p;
 end if;
 select * into u from public.users where id=p.user_id for update;
 if u.id is null then raise exception 'Customer missing'; end if;
 insert into public.superprofile_grants(order_id,receipt_id,creator_id,provider_order_id,sale_id,evidence)
 values(p.id,r.id,b.creator_id,r.payment_id,p_evidence->>'saleId',p_evidence);
 features:=coalesce(u.unlocked_features,'{}'::jsonb);
 for item in select jsonb_array_elements_text(p.fulfillment_features) loop features:=features||jsonb_build_object(item,true); end loop;
 update public.users set unlocked_features=features,coins=coalesce(coins,0)+p.fulfillment_coins,payment_status='paid',
  purchase_type=case when p.type='chat_pass' then coalesce(purchase_type,'one-time') when p.type='bundle' then 'one-time' else p.type end,
  bundle_purchased=case when p.type='bundle' then p.bundle_id else bundle_purchased end,updated_at=now() where id=p.user_id;
 if opted then
   insert into public.whatsapp_subscribers(user_id,email,whatsapp_number,whatsapp_e164,whatsapp_opt_in,
     whatsapp_opt_in_at,whatsapp_opt_in_source,unlocked_features,status,updated_at,
     sun_sign,birth_day,birth_month,birth_year,timezone)
   values(p.user_id,c.email,c.phone,c.phone,true,now(),'cosmofeed_checkout',features,'active',now(),
     coalesce(snap#>>'{sunSign,name}',snap->>'sunSign'),snap->>'birthDay',snap->>'birthMonth',snap->>'birthYear',snap->>'timezone')
   on conflict(whatsapp_e164) do update set unlocked_features=excluded.unlocked_features,updated_at=now()
     where whatsapp_subscribers.user_id=excluded.user_id and whatsapp_subscribers.status='active'
      and whatsapp_subscribers.whatsapp_opt_in;
 end if;
 -- Unknown paid_at stays null. Verified/issued/fulfilled times describe our actual actions.
 update public.payments set payment_status='paid',gateway_order_id=r.payment_id,gateway_transaction_id=r.payment_id,
  payment_verified_at=now(),invoice_issued_at=now(),fulfilled_at=now() where id=p.id;
 -- Astro receipt delivery uses its existing combined ledger; reports have a separate lane.
 insert into public.superprofile_outbox(order_id,kind) select p.id,k from unnest(array['ga4','meta']) k;
 insert into public.superprofile_outbox(order_id,kind) select p.id,'report:'||value from jsonb_array_elements_text(p.fulfillment_features) on conflict do nothing;
 return true;
end; $$;
revoke all on function public.fulfill_superprofile_payment(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.fulfill_superprofile_payment(bigint,jsonb) to service_role;

-- Only after the existing email challenge validates the exact checkout email.
create function public.confirm_superprofile_contact(p_order text,p_email text,p_phone text default null)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.superprofile_contacts%rowtype; uid text;
begin
 perform 1 from public.payments where id=p_order and gateway='superprofile' and payment_status='pending' for update;
 if not found then return false; end if;
 select * into c from public.superprofile_contacts where order_id=p_order and verified_at is not null for update;
 if c.evidence is null or c.bound_user is not null then return false; end if;
 if c.email is null then
   if p_phone is null or p_email is null or c.verified_at>now()-interval '30 seconds' then return false; end if;
   update public.superprofile_contacts set email=p_email,phone=p_phone where receipt_id=c.receipt_id;
 elsif c.email is distinct from p_email then return false; end if;
 select id into uid from public.users where email=p_email;
 update public.superprofile_contacts set approved_user=uid where receipt_id=c.receipt_id;
 return public.fulfill_superprofile_payment(c.receipt_id,c.evidence);
end; $$;
revoke all on function public.confirm_superprofile_contact(text,text,text) from public,anon,authenticated;
grant execute on function public.confirm_superprofile_contact(text,text,text) to service_role;
commit;
