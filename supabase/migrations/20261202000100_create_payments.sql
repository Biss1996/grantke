-- Run once in Supabase Dashboard > SQL Editor.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  checkout_id text unique,
  phone_number text not null,
  amount_kes bigint not null check (amount_kes > 0),
  loan_amount_kes bigint not null default 0,
  applicant_name text not null,
  national_id text,
  fee_type text not null,
  status text not null default 'initiating'
    check (status in ('initiating', 'pending', 'completed', 'failed', 'initiation_failed')),
  provider_response jsonb,
  provider_status_response jsonb,
  failure_reason text,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists payments_checkout_id_idx
  on public.payments (checkout_id);
create index if not exists payments_status_created_at_idx
  on public.payments (status, created_at desc);

alter table public.payments enable row level security;

-- No direct client access. Edge Functions use the service-role key server-side.
revoke all on table public.payments from anon, authenticated;
