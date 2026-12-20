ALTER TABLE public.nyota_applications
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scheduled_disbursement_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS grant_amount_kes INTEGER CHECK (grant_amount_kes IS NULL OR grant_amount_kes >= 0),
  ADD COLUMN IF NOT EXISTS admin_notes TEXT,
  ADD COLUMN IF NOT EXISTS payout_reference TEXT,
  ADD COLUMN IF NOT EXISTS disbursed_at TIMESTAMPTZ;
ALTER TABLE public.nyota_payment_transactions
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES public.nyota_applications(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_nyota_applications_disbursement ON public.nyota_applications(scheduled_disbursement_at);
CREATE INDEX IF NOT EXISTS idx_nyota_transactions_application ON public.nyota_payment_transactions(application_id);
