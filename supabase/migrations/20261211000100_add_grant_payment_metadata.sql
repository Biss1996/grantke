-- Safe additive migration for the existing payments table.
-- Run in Supabase SQL Editor after the original payments table migration.
alter table public.payments
  add column if not exists grant_id text,
  add column if not exists payment_type text;

update public.payments
set payment_type = fee_type
where payment_type is null;

create index if not exists payments_grant_id_created_at_idx
  on public.payments (grant_id, created_at desc);
