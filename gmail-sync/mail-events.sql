create table public.mail_sync_events (
  owner_id uuid not null references auth.users(id) on delete cascade,
  message_key text not null check (message_key ~ '^[0-9a-f]{64}$'),
  platform text not null check (platform in ('getaround','turo')),
  kind text not null check (kind in ('confirmed','cancelled','changed','completed','adjustment','payout')),
  reference text check (reference ~ '^[0-9]{3,20}$'),
  plate text check (plate ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$'),
  model text check (char_length(model) between 1 and 100 and model !~ '[[:cntrl:]<>@]'),
  start_local timestamp without time zone,
  end_local timestamp without time zone,
  amount_cents integer check (amount_cents between -100000000 and 100000000),
  received_at timestamptz not null,
  inserted_at timestamptz not null default now(),
  primary key (owner_id,message_key),
  check (start_local is null or end_local is null or start_local < end_local)
);
create index mail_sync_events_owner_received on public.mail_sync_events(owner_id,received_at desc);
alter table public.mail_sync_events enable row level security;
revoke all on public.mail_sync_events from public,anon,authenticated;
grant select on public.mail_sync_events to authenticated;
grant select,insert on public.mail_sync_events to service_role;
create policy mail_sync_events_own on public.mail_sync_events for select to authenticated
using (owner_id=(select auth.uid()) and (select app_private.is_active()));
create table public.mail_sync_health (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  last_success_at timestamptz not null
);
alter table public.mail_sync_health enable row level security;
revoke all on public.mail_sync_health from public,anon,authenticated;
grant select on public.mail_sync_health to authenticated;
grant select,insert,update on public.mail_sync_health to service_role;
create policy mail_sync_health_own on public.mail_sync_health for select to authenticated
using (owner_id=(select auth.uid()) and (select app_private.is_active()));
