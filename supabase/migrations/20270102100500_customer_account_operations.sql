begin;
create or replace function public.charge_chat_question(p_user text) returns integer
language sql set search_path = public, pg_temp as $$
  update public.users set coins=coins-3, updated_at=now()
  where id=p_user and coins>=3
  returning coins
$$;

create or replace function public.delete_customer_account(p_user text, p_password_hash text)
returns boolean language plpgsql set search_path = public, pg_temp as $$
begin
  perform 1 from public.users where id=p_user and password_hash=p_password_hash for update;
  if not found then return false; end if;
  delete from public.palm_readings where id=p_user;
  delete from public.users where id=p_user;
  return true;
end;
$$;
revoke all on function public.charge_chat_question(text), public.delete_customer_account(text,text) from public, anon, authenticated;
grant execute on function public.charge_chat_question(text), public.delete_customer_account(text,text) to service_role;
commit;
