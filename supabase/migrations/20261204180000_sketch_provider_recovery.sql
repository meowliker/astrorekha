-- Keep unavailable provider tasks out of an endless polling loop. No entitlement/payment changes.
alter table public.soulmate_sketches
  add column if not exists provider_missing_since timestamptz,
  add column if not exists provider_missing_count integer not null default 0,
  add column if not exists next_poll_at timestamptz,
  add column if not exists last_provider_error text;
notify pgrst, 'reload schema';
