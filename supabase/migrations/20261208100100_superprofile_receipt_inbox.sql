-- Staged receipt capture only. Does not touch customers, purchases, entitlements,
-- gateway selection, invoices, analytics or generation jobs.
create table public.superprofile_receipts (
  id bigint generated always as identity primary key,
  app_id text not null check (app_id = 'astrorekha'),
  funnel_id text not null check (funnel_id = 'main'),
  account_id text not null check (length(account_id) between 1 and 160),
  mode text not null check (mode in ('test', 'live')),
  payment_id text not null check (length(payment_id) between 1 and 160),
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  receipt jsonb not null check (jsonb_typeof(receipt) = 'object'),
  state text not null default 'awaiting_verification' check (state = 'awaiting_verification'),
  received_at timestamptz not null default now(),
  unique (account_id, mode, payment_id)
);
alter table public.superprofile_receipts enable row level security;
revoke all on public.superprofile_receipts from public, anon, authenticated, service_role;
revoke all on sequence public.superprofile_receipts_id_seq from public, anon, authenticated, service_role;
grant select, insert on public.superprofile_receipts to service_role;
grant usage on sequence public.superprofile_receipts_id_seq to service_role;
-- Explicit policy also permits locally configured service roles without BYPASSRLS.
create policy superprofile_receipt_service_insert on public.superprofile_receipts
  for insert to service_role with check (app_id = 'astrorekha' and funnel_id = 'main');
create policy superprofile_receipt_service_select on public.superprofile_receipts
  for select to service_role using (app_id = 'astrorekha' and funnel_id = 'main');
