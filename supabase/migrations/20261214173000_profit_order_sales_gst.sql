begin;
-- Snapshot sales tax separately so changes to ad credits never re-tax gross receipts.
-- A null snapshot denotes a legacy reporting day, while zero is an actual value.
alter table public.profit_sheet add column if not exists sales_gst_paise bigint;
alter table public.profit_sheet_calendar add column if not exists sales_gst_paise bigint;
notify pgrst, 'reload schema';
commit;
