-- Private review queue, separate from the versioned fleet snapshot.
-- Only privileged ingestion may insert. An authenticated active owner can read
-- and change review state, never the received metadata.
create table public.booking_inbox (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('getaround','turo')),
  external_reference text not null check (external_reference ~ '^[0-9]{3,20}$'),
  event_status text not null check (event_status in ('confirmed','cancelled')),
  vehicle_plate text check (vehicle_plate ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$'),
  vehicle_model text check (char_length(vehicle_model) between 1 and 100 and vehicle_model !~ '[[:cntrl:]<>@]'),
  start_local timestamp without time zone check (start_local >= timestamp '2020-01-01' and start_local < timestamp '2100-01-01' and extract(second from start_local)=0),
  end_local timestamp without time zone check (end_local >= timestamp '2020-01-01' and end_local < timestamp '2100-01-01' and extract(second from end_local)=0),
  received_at timestamptz not null default now(),
  reviewed boolean not null default false,
  constraint booking_inbox_order check (start_local is null or end_local is null or start_local < end_local),
  constraint booking_inbox_unique_event unique nulls not distinct (owner_id, platform, external_reference, event_status, start_local, end_local)
);
create index booking_inbox_owner_queue on public.booking_inbox (owner_id, reviewed, received_at desc);
alter table public.booking_inbox enable row level security;
revoke all on public.booking_inbox from public, anon, authenticated;
grant select on public.booking_inbox to authenticated;
grant update (reviewed) on public.booking_inbox to authenticated;
create policy booking_inbox_read_own on public.booking_inbox
  for select to authenticated using (owner_id = (select auth.uid()) and (select app_private.is_active()));
create policy booking_inbox_review_own on public.booking_inbox
  for update to authenticated using (owner_id = (select auth.uid()) and (select app_private.is_active()))
  with check (owner_id = (select auth.uid()) and (select app_private.is_active()));
