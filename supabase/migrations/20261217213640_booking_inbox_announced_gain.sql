-- Add only the host's announced gain in EUR cents; unknown is NULL.
alter table public.booking_inbox
  add column gain_cents integer check (gain_cents between 0 and 100000000);
-- A revised announced gain for the same dates must be reviewable, not silently discarded.
alter table public.booking_inbox drop constraint booking_inbox_unique_event,
  add constraint booking_inbox_unique_event unique nulls not distinct
    (owner_id, platform, external_reference, event_status, start_local, end_local, gain_cents);
