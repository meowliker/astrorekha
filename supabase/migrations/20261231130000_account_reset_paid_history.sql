-- Retire orders from automatic account recovery while preserving billing history.
alter table public.payments add column if not exists account_reset_at timestamptz;

create or replace function public.guard_payment_account_reset()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Only a database administrator can set the account reset marker';
  end if;
  return new;
end;
$$;

drop trigger if exists payment_account_reset_insert_guard on public.payments;
create trigger payment_account_reset_insert_guard
before insert on public.payments for each row
when (new.account_reset_at is not null)
execute function public.guard_payment_account_reset();

drop trigger if exists payment_account_reset_update_guard on public.payments;
create trigger payment_account_reset_update_guard
before update of account_reset_at on public.payments for each row
when (new.account_reset_at is distinct from old.account_reset_at)
execute function public.guard_payment_account_reset();

notify pgrst, 'reload schema';
