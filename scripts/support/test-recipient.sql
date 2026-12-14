begin;
-- Run inside BEGIN ... ROLLBACK only. Dedicated fixture, no calls to payment providers.
do $$
declare uid text := 'ec553e74-80a2-4be6-aa8d-d02537dfc0fe'; u users%rowtype; staff uuid; c uuid; a uuid;
 stamp timestamptz; resp jsonb; v_market text; ord text; b jsonb:='{"gender":"female","relationshipStatus":"looking-for-soulmate","birthYear":"2005","birthMonth":"August","birthDay":"5","birthHour":"1","birthMinute":"55","birthPeriod":"AM","birthPlace":"Ahmedabad"}';
begin
 select * into strict u from users where id=uid and email='astrorekha@gmail.com' for update;
 insert into support_staff(name,email,role,api_owner_access) values('Fixture','recipient-fixture@example.invalid','owner',true) returning id into staff;
 insert into support_cases(thread_id,customer_id,subject,issue,created_by) values('recipient-rollback',uid,'Test','Fixture',staff) returning id into c;
 foreach v_market in array array['IN','US'] loop
 if v_market='IN' then
   ord:='support-fixture-recipient';
   insert into payments(id,user_id,type,bundle_id,amount,currency,payment_status,customer_email,payu_txn_id,payment_mode,fulfilled_at,birth_details_snapshot)
    values(ord,uid,'bundle','palm-birth-sketch',188682,'INR','paid',u.email,'test-recipient-txn','live',now(),b);
 else
   ord:='us_ar_1234567890abcdef12345678';
   insert into us_main_orders(id,owner_hash,request_key,user_id,customer_email,customer_name,type,bundle_id,amount_cents,payment_mode,payment_status,fulfilled_at,line_items,fulfillment_features,birth_details)
    values(ord,'fixture','recipient-fixture-key',uid,u.email,'Fixture','bundle','palm-birth-sketch',2013,'live','paid',now(),'[]','["palmReading","birthChart","futurePartnerReport"]',b);
   insert into customer_markets(user_id,market) values(uid,'US') on conflict(user_id) do update set market='US';
 end if;
 select * into u from users where id=uid;
 select updated_at into stamp from user_profiles where id=uid;
 insert into support_actions(actor_id,case_id,request_key,customer_id,kind,reason,status,payload)
 values(staff,c,gen_random_uuid(),uid,'correct_recipient','Fixture','running',jsonb_build_object('paymentId',ord,'name','Test Recipient','verifiedRecipient',true)) returning id into a;
 begin perform public.support_correct_recipient(a,v_market,b,now()-interval '1 year',stamp,'{}',null,true);raise exception 'Stale action accepted';
 exception when others then if sqlerrm<>'Account changed' then raise;end if;end;
 resp:=public.support_correct_recipient(a,v_market,b,u.updated_at,stamp,'{"sun":"Cancer","moon":"Cancer","ascendant":"Taurus"}',
   case when v_market='IN' then '{"chart":{},"dasha":{},"birth_data":{}}'::jsonb else null end,true);
 if not exists(select 1 from users where id=uid and email=u.email and coins=u.coins and unlocked_features=u.unlocked_features and name='Test Recipient' and gender='female')
 or not exists(select 1 from user_profiles where id=uid and gender='female' and birth_year='2005')
 or not exists(select 1 from support_actions where id=a and status='complete' and before_data is not null)
 or not (resp->'recoverReports' ? 'birthChart') or resp->'recoverReports' ? 'soulmateSketch' then raise exception 'Bad repair result %',resp;end if;
 end loop;
end $$;

rollback;
