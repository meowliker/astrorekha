-- Preserve experiment history and allow a final chosen winner.
alter table public.bundle_price_test_config add column if not exists winner text check (winner in ('A','B'));
alter table public.bundle_price_test_config add column if not exists original_prices jsonb;
alter table public.bundle_price_test_config add column if not exists completed_at timestamptz;
alter table public.bundle_price_test_config drop constraint if exists bundle_price_test_config_status_check;
alter table public.bundle_price_test_config add constraint bundle_price_test_config_status_check check (status in ('active','paused','completed'));
