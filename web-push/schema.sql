-- TEST only. Browser roles never access endpoints, keys or delivery history directly.
create table public.push_test_config (
  id integer primary key check (id=1),
  vapid_public text, vapid_private text,
  cron_token text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  last_tick timestamptz,
  last_cron_slot bigint not null default -1,
  check ((vapid_public is null)=(vapid_private is null))
);
insert into public.push_test_config(id) values (1);
create table public.push_test_devices (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null check(length(endpoint)<=2048),
  p256dh text not null, auth_key text not null,
  label text not null check(length(label)<=60),
  created_at timestamptz not null default now(),
  automatic_since timestamptz,
  last_test_at timestamptz,
  last_status text not null default 'registered'
);
create index push_test_devices_owner_idx on public.push_test_devices(owner_id);
create table public.push_test_deliveries (
  device_id text not null references public.push_test_devices(id) on delete cascade,
  event_key text not null check(length(event_key)<=128),
  created_at timestamptz not null default now(),
  status text not null default 'reserved',
  primary key(device_id,event_key)
);
create index push_test_deliveries_created_idx on public.push_test_deliveries(created_at);
alter table public.push_test_config enable row level security;
alter table public.push_test_devices enable row level security;
alter table public.push_test_deliveries enable row level security;
revoke all on public.push_test_config, public.push_test_devices, public.push_test_deliveries from public, anon, authenticated;
grant select,insert,update,delete on public.push_test_config,public.push_test_devices,public.push_test_deliveries to service_role;
