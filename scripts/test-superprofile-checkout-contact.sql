do $test$
declare guest text:='anon_sp_'||replace(gen_random_uuid()::text,'-',''); oid text:='ARSP'||replace(gen_random_uuid()::text,'-','');
 ref text:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 pid text:='order_'||left(ref,12); creator text:=right(ref,24); page text:=left(ref,24);
 email1 text:=guest||'@example.invalid'; phone1 text:='+919999991234'; rid bigint; ev jsonb;
begin
 insert into public.users(id,payment_status,coins,unlocked_features) values(guest,'pending',0,'{}');
 insert into public.payments(id,user_id,gateway,app_id,funnel_id,payment_mode,gateway_merchant_id,amount,currency,type,bundle_id,fulfillment_features,fulfillment_coins,payment_status,is_internal_order,is_test,consent_snapshot,birth_details_snapshot)
 values(oid,guest,'superprofile','astrorekha','main','live','fixture',65962,'INR','bundle','palm-reading','["palmReading"]',1,'pending',false,false,'{"hostedContact":true,"whatsapp":true}','{"birthYear":"1991","birthDay":"12","birthMonth":"March","sunSign":{"name":"Pisces"}}');
 insert into public.superprofile_checkout_bindings(reference_hash,order_id,account_id,mode,page_id,amount_minor,currency,product_title,selected_product_titles,creator_id,reference_transport)
 values(ref,oid,'fixture','live',page,65962,'INR','Bundle','["Palm"]',creator,'utm_content');
 insert into public.superprofile_receipts(app_id,funnel_id,account_id,mode,payment_id,payload_hash,receipt)
 values('astrorekha','main','fixture','live',pid,ref,jsonb_build_object('version',3,'status','Payment Completed','amount_minor',65962,'page_id',page,'product_title','Bundle','selected_product_titles',jsonb_build_array('Palm'),'checkout_reference_hash',ref,'provider_date','2026-12-01T00:00:00.000Z')) returning id into rid;
 ev:=jsonb_build_object('creatorId',creator,'orderId',pid,'pageId',page,'saleId',creator,'currency','INR','amountMinor',65962,'refundMinor',0,'providerCreatedAt','2026-12-01T00:00:00.000Z','checkoutReferenceHash',ref);
 if public.fulfill_superprofile_payment(rid,ev) then raise exception 'Missing relay granted early'; end if;
 perform public.stage_superprofile_contact('fixture',pid,ref,email1,phone1);
 perform public.stage_superprofile_contact('fixture',pid,ref,email1,phone1);
 if exists(select from public.users where id=guest and email is not null) then raise exception 'Contact linked early'; end if;
 if not public.fulfill_superprofile_payment(rid,ev) then raise exception 'Expected grant'; end if;
 if public.fulfill_superprofile_payment(rid,ev) then raise exception 'Duplicate'; end if;
 if not exists(select from public.payments where id=oid and customer_email=email1 and customer_phone=phone1 and payment_status='paid') or
 not exists(select from public.users where id=guest and email=email1 and whatsapp_number=phone1 and whatsapp_opt_in and coins=1) or
 not exists(select from public.leads where id='lead_'||guest and email=email1 and whatsapp_number=phone1) or
 not exists(select from public.whatsapp_subscribers where user_id=guest and email=email1 and whatsapp_e164=phone1 and whatsapp_opt_in) then raise exception 'Contact mismatch'; end if;
end $test$;
