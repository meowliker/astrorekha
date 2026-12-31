-- Store the provider form contact independently of its order reference.
-- An unlinked receipt can only be paired by a database administrator after review.
create table public.superprofile_form_contacts (
  receipt_id bigint primary key references public.superprofile_receipts(id),
  email text not null check (length(email)<=254 and email=lower(trim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  phone text not null check (phone ~ '^[+]91[6-9][0-9]{9}$'),
  whatsapp_opt_in boolean not null default false,
  recorded_at timestamptz not null default now()
);
alter table public.superprofile_form_contacts enable row level security;
revoke all on public.superprofile_form_contacts from public,anon,authenticated,service_role;

create table public.superprofile_reviewed_links (
  order_id text primary key references public.payments(id),
  receipt_id bigint not null unique references public.superprofile_receipts(id),
  review_note text not null check (length(trim(review_note)) between 20 and 600),
  reviewed_at timestamptz not null default now()
);
alter table public.superprofile_reviewed_links enable row level security;
revoke all on public.superprofile_reviewed_links from public,anon,authenticated,service_role;
grant select on public.superprofile_reviewed_links to service_role;

alter table public.superprofile_contacts add column whatsapp_opt_in boolean not null default false;

create function public.record_superprofile_form_contact(p_account text,p_payment text,p_email text,p_phone text,p_whatsapp boolean)
returns void language plpgsql security definer set search_path=public as $$
declare rid bigint;
begin
  select r.id into rid from public.superprofile_receipts r
  where r.account_id=p_account and r.payment_id=p_payment and r.app_id='astrorekha'
    and r.funnel_id='main' and r.mode='live' and r.receipt->>'status'='Payment Completed'
    and r.receipt->>'page_id' in ('6b17dbc409e2bb0007857e10','6b17dbaa09e2bb000785787e','6b17db15b12f1e000903ce27');
  if rid is null then return; end if;
  insert into public.superprofile_form_contacts(receipt_id,email,phone,whatsapp_opt_in)
  values(rid,p_email,p_phone,p_whatsapp)
  on conflict(receipt_id) do nothing;
  if not found and not exists (
    select 1 from public.superprofile_form_contacts c where c.receipt_id=rid and c.email=p_email
      and c.phone=p_phone and c.whatsapp_opt_in=p_whatsapp
  ) then raise exception 'Conflicting checkout form contact'; end if;
end; $$;
revoke all on function public.record_superprofile_form_contact(text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.record_superprofile_form_contact(text,text,text,text,boolean) to service_role;

create or replace function public.fulfill_superprofile_payment(p_receipt bigint,p_evidence jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.superprofile_receipts%rowtype; b public.superprofile_checkout_bindings%rowtype;
 p public.payments%rowtype; u public.users%rowtype; features jsonb; item text;
 c public.superprofile_contacts%rowtype; existing_id text; opted boolean; snap jsonb;
 recovering boolean := p_evidence ? 'recoveryMethod'; started timestamptz;
 reviewed boolean := p_evidence->>'recoveryMethod' is not distinct from 'operator_review';
 form public.superprofile_form_contacts%rowtype;
begin
 select * into r from public.superprofile_receipts where id=p_receipt;
 if recovering then
  -- No downgrade of a tagged receipt. Only the server may present evidence
  -- after checking the authenticated buyer's ID against the provider sale.
  if (not reviewed and p_evidence->>'recoveryMethod' is distinct from 'buyer_payment_id')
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
    or (reviewed and (r.receipt ? 'recovery_reference_hash' or not exists (
      select 1 from public.superprofile_reviewed_links link where link.order_id=p.id and link.receipt_id=r.id)))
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
    or (not reviewed and exists (select 1 from public.superprofile_checkout_bindings candidate
      join public.payments other on other.id=candidate.order_id
      where candidate.account_id=b.account_id and candidate.page_id=b.page_id and candidate.mode=b.mode
       and candidate.order_id<>p.id and other.fulfilled_at is null and other.payment_status in ('pending','created')
       and other.created_at between started-interval '2 hours' and started))
    or exists (select 1 from public.payments other where other.gateway='superprofile'
      and other.gateway_merchant_id=b.account_id and other.gateway_transaction_id=r.payment_id)
    then raise exception 'Cannot establish a unique checkout'; end if;
 end if;
 -- Only a verified guest bundle may acquire its checkout identity. The
 -- grant, user, contact, receipt jobs and payment change commit together.
 if p.consent_snapshot @> '{"hostedContact":true}' then
  if (recovering and not reviewed and r.receipt->>'recovery_reference_hash' is distinct from b.reference_hash)
   or p.type is distinct from 'bundle' or p.customer_email is not null or p.customer_phone is not null
   or p.user_id !~ '^anon_sp_[a-f0-9]{32}$' or p.is_test is not false or p.is_internal_order is not false
   or p.payment_status is distinct from 'pending' or b.reference_transport is distinct from 'utm_content'
   then raise exception 'Invalid guest order'; end if;
  select * into form from public.superprofile_form_contacts where receipt_id=r.id;
  if reviewed and form.email is null then raise exception 'Reviewed receipt needs authenticated form contact'; end if;
  insert into public.superprofile_contacts(order_id,payment_id,receipt_id,email,phone,whatsapp_opt_in,verified_at,evidence)
   values(p.id,r.payment_id,r.id,form.email,form.phone,coalesce(form.whatsapp_opt_in,false),now(),p_evidence)
   on conflict(order_id,payment_id) do update set verified_at=coalesce(superprofile_contacts.verified_at,now()),
     email=coalesce(superprofile_contacts.email,excluded.email),phone=coalesce(superprofile_contacts.phone,excluded.phone),
     whatsapp_opt_in=superprofile_contacts.whatsapp_opt_in or excluded.whatsapp_opt_in,evidence=excluded.evidence
   where superprofile_contacts.receipt_id=excluded.receipt_id and
     (excluded.email is null or superprofile_contacts.email is null or
       (superprofile_contacts.email=excluded.email and superprofile_contacts.phone=excluded.phone))
   returning * into c;
  if c.order_id is null then raise exception 'Checkout contact mismatch'; end if;
  -- A provider lookup can beat Zapier. A later authenticated relay or owner
  -- recovery resumes the same verified transaction, without another charge.
  if c.email is null or c.phone is null then return false; end if;
  select id into existing_id from public.users where email=c.email for update;
  if existing_id is not null and existing_id<>p.user_id and c.approved_user is distinct from existing_id then return false; end if;
  if c.approved_user is not null and c.approved_user is distinct from existing_id then raise exception 'Customer changed'; end if;
  opted:=c.whatsapp_opt_in or coalesce(p.consent_snapshot @> '{"whatsapp":true}',false);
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
