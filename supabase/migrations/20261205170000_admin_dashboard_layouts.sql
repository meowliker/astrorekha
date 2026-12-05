-- Personal presentation preferences; no changes to permissions, routes, or reporting.
create table public.admin_dashboard_layouts (
  admin_id text primary key references public.admin_workspace_members(admin_id) on delete cascade,
  layout jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.admin_dashboard_layouts enable row level security;
revoke all on public.admin_dashboard_layouts from anon, authenticated;
grant select, insert, update on public.admin_dashboard_layouts to service_role;
