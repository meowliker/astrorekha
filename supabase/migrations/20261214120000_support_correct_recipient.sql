begin;
-- Only the support server can invoke this. Read immutable checkout fields again under lock.
create or replace function public.support_correct_recipient(
  p_action uuid, p_market text, p_order_birth jsonb, p_user_at timestamptz, p_profile_at timestamptz,
  p_signs jsonb, p_natal jsonb, p_birth_changed boolean
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare
 a support_actions%rowtype; u users%rowtype; pf user_profiles%rowtype; b jsonb; prev jsonb; outcome jsonb;
 requested_name text; rel text; gender_value text; changed_birth boolean; changed_person boolean;
 affected text[] := '{}'; has_profile boolean;
begin
 select * into strict a from support_actions where id=p_action for update;
 if a.kind <> 'correct_recipient' or a.status <> 'running' or
    (a.payload->>'verifiedRecipient') is distinct from 'true' or
    not exists(select 1 from support_staff where id=a.actor_id and active and role='owner') or
    not exists(select 1 from support_cases where id=a.case_id and customer_id=a.customer_id and thread_id is not null)
 then raise exception 'Invalid recipient action'; end if;
 select * into strict u from users where id=a.customer_id for update;
 select * into pf from user_profiles where id=u.id for update;
 has_profile:=found;
 if u.updated_at is distinct from p_user_at or pf.updated_at is distinct from p_profile_at
    or (pf.email is not null and lower(pf.email)<>lower(u.email))
    or p_market is distinct from coalesce((select market from customer_markets where user_id=u.id),'IN')
 then raise exception 'Account changed'; end if;
 if p_market='US' then
   select birth_details into strict b from us_main_orders where id=a.payload->>'paymentId'
     and user_id=u.id and lower(customer_email)=lower(u.email) and payment_mode='live'
     and payment_status='paid' and fulfilled_at is not null and funnel='us_main' for share;
 else
   select birth_details_snapshot into strict b from payments where id=a.payload->>'paymentId'
     and user_id=u.id and lower(customer_email)=lower(u.email) and payment_mode='live'
     and payment_status in ('paid','success','captured') and fulfilled_at is not null
     and not coalesce(is_test,false) and not coalesce(is_internal_order,false) for share;
 end if;
 if b is null or b is distinct from p_order_birth or nullif(p_signs->>'sun','') is null
    or (p_market='IN' and p_natal->'chart' is null) then raise exception 'Order changed'; end if;
 requested_name:=coalesce(nullif(trim(a.payload->>'name'),''),u.name);
 gender_value:=nullif(trim(b->>'gender'),'');
 rel:=nullif(trim(b->>'relationshipStatus'),'');
 if gender_value is null then raise exception 'Missing recipient gender'; end if;
 -- Compare normalized dates at the application layer as well. Preserve original account data for audit.
 prev:=jsonb_build_object('user',jsonb_build_object('name',u.name,'gender',u.gender,'relationship_status',u.relationship_status,
   'birth_month',u.birth_month,'birth_day',u.birth_day,'birth_year',u.birth_year,'birth_hour',u.birth_hour,'birth_minute',u.birth_minute,
   'birth_period',u.birth_period,'birth_place',u.birth_place,'sun_sign',u.sun_sign,'moon_sign',u.moon_sign,'ascendant_sign',u.ascendant_sign),
   'profile',jsonb_build_object('gender',pf.gender,'relationship_status',pf.relationship_status,'birth_month',pf.birth_month,
   'birth_day',pf.birth_day,'birth_year',pf.birth_year,'birth_hour',pf.birth_hour,'birth_minute',pf.birth_minute,'birth_period',pf.birth_period,
   'birth_place',pf.birth_place,'knows_birth_time',pf.knows_birth_time));
 changed_person:=u.gender is distinct from gender_value or pf.gender is distinct from gender_value or u.name is distinct from requested_name;
 changed_birth:=not has_profile or p_birth_changed is not false;
 if changed_birth or changed_person then
   affected:=array['palmReading','birthChart','futurePartnerReport'];
 elsif rel is not null and (u.relationship_status is distinct from rel or pf.relationship_status is distinct from rel) then
   affected:=array['futurePartnerReport'];
 end if;
 if changed_birth then affected:=affected||array['pastLifeReport','astrocartographyReport']; end if;
 affected:=array(select k from unnest(affected) k where u.unlocked_features->>k='true');
 update users set name=requested_name,gender=gender_value,relationship_status=coalesce(rel,relationship_status),
   birth_month=b->>'birthMonth',birth_day=b->>'birthDay',birth_year=b->>'birthYear',
   birth_hour=b->>'birthHour',birth_minute=b->>'birthMinute',birth_period=upper(b->>'birthPeriod'),birth_place=b->>'birthPlace',
   sun_sign=p_signs->>'sun',moon_sign=p_signs->>'moon',ascendant_sign=p_signs->>'ascendant',updated_at=now()
   where id=u.id returning * into u;
 insert into user_profiles(id,email,gender,relationship_status,birth_month,birth_day,birth_year,birth_hour,birth_minute,birth_period,
   birth_place,knows_birth_time,sun_sign,moon_sign,ascendant_sign,updated_at)
 values(u.id,u.email,gender_value,rel,u.birth_month,u.birth_day,u.birth_year,u.birth_hour,u.birth_minute,u.birth_period,u.birth_place,
   coalesce((b->>'knowsBirthTime')::boolean,true),p_signs->'sun',p_signs->'moon',p_signs->'ascendant',now())
 on conflict(id) do update set gender=excluded.gender,relationship_status=coalesce(excluded.relationship_status,user_profiles.relationship_status),
   birth_month=excluded.birth_month,birth_day=excluded.birth_day,birth_year=excluded.birth_year,birth_hour=excluded.birth_hour,
   birth_minute=excluded.birth_minute,birth_period=excluded.birth_period,birth_place=excluded.birth_place,
   knows_birth_time=excluded.knows_birth_time,sun_sign=excluded.sun_sign,moon_sign=excluded.moon_sign,
   ascendant_sign=excluded.ascendant_sign,updated_at=now();
 if p_market='IN' then
   insert into natal_charts(id,chart,dasha,signs,birth_data,calculated_at) values(u.id,p_natal->'chart',p_natal->'dasha',p_signs,p_natal->'birth_data',now())
   on conflict(id) do update set chart=excluded.chart,dasha=excluded.dasha,signs=excluded.signs,birth_data=excluded.birth_data,calculated_at=now();
 end if;
 if changed_birth then delete from birth_chart_user_links where user_id=u.id; end if;
 if 'birthChart'=any(affected) then update birth_chart_reports set status='pending' where user_id=u.id; end if;
 if 'futurePartnerReport'=any(affected) then update future_partner_reports set status='pending' where user_id=u.id; end if;
 if 'pastLifeReport'=any(affected) then update past_life_reports set status='failed' where user_id=u.id; end if;
 if 'astrocartographyReport'=any(affected) then update astrocartography_reports set status='failed' where user_id=u.id; end if;
 if 'palmReading'=any(affected) then
   update palm_readings set deleted_at=now() where id=u.id;
   update user_profiles set palm_reading_result=null where id=u.id;
 end if;
 outcome:=jsonb_build_object('recipientUpdated',true,'market',p_market,'recoverReports',affected,'verifyAllPurchased',true);
 update support_actions set before_data=prev,status='complete',finished_at=now(),result=outcome where id=p_action;
 insert into support_audit(actor_id,event,target,detail) values(a.actor_id,'report_recipient_corrected',u.id,outcome||jsonb_build_object('actionId',a.id,'caseId',a.case_id));
 return outcome;
end $$;
revoke all on function public.support_correct_recipient(uuid,text,jsonb,timestamptz,timestamptz,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.support_correct_recipient(uuid,text,jsonb,timestamptz,timestamptz,jsonb,jsonb,boolean) to service_role;
notify pgrst,'reload schema';
commit;
