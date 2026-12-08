-- Private immutable correlation records. This does NOT enable a gateway or grant access.
-- Notification evidence remains in superprofile_receipts, including unmatched payments.
create table public.superprofile_checkout_bindings (
  reference_hash text primary key check (reference_hash ~ '^[a-f0-9]{64}$'),
  order_id text not null unique references public.payments(id),
  account_id text not null check (length(account_id) between 1 and 160),
  mode text not null check (mode in ('test', 'live')),
  page_id text not null check (length(page_id) between 1 and 160),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000),
  currency text not null check (currency = 'INR'),
  product_title text not null check (length(product_title) between 1 and 200),
  selected_product_titles jsonb not null check (jsonb_typeof(selected_product_titles) = 'array'
    and jsonb_array_length(selected_product_titles) between 1 and 20),
  created_at timestamptz not null default now()
);
alter table public.superprofile_checkout_bindings enable row level security;
revoke all on public.superprofile_checkout_bindings from public, anon, authenticated, service_role;
grant select, insert on public.superprofile_checkout_bindings to service_role;
create policy superprofile_binding_service_insert on public.superprofile_checkout_bindings
  for insert to service_role with check (true);
create policy superprofile_binding_service_select on public.superprofile_checkout_bindings
  for select to service_role using (true);
