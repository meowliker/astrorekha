-- Persist the message's access-code decision across retries without changing sent
-- messages, purchases, entitlements, existing codes, or delivery idempotency keys.
alter table public.purchase_access_emails
  add column if not exists include_access_code boolean;
