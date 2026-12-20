CREATE TABLE IF NOT EXISTS public.nyota_payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('activation_fee', 'pochi_savings')),
  grant_id TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  client_reference TEXT NOT NULL UNIQUE,
  checkout_id TEXT UNIQUE,
  merchant_request_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'initiated', 'unknown', 'completed', 'failed')),
  provider_response JSONB,
  provider_status_response JSONB,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nyota_transactions_user ON public.nyota_payment_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_nyota_transactions_checkout ON public.nyota_payment_transactions(checkout_id);
CREATE INDEX IF NOT EXISTS idx_nyota_transactions_status ON public.nyota_payment_transactions(status);
CREATE INDEX IF NOT EXISTS idx_nyota_transactions_user_created ON public.nyota_payment_transactions(user_id, created_at DESC);
ALTER TABLE public.nyota_payment_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Applicants can view their own transactions" ON public.nyota_payment_transactions;
CREATE POLICY "Applicants can view their own transactions" ON public.nyota_payment_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.nyota_payment_transactions FROM anon, authenticated;
GRANT SELECT ON public.nyota_payment_transactions TO authenticated;
