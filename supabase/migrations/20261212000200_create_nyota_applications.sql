CREATE TABLE IF NOT EXISTS public.nyota_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  email TEXT,
  county TEXT NOT NULL,
  business_name TEXT,
  business_details TEXT,
  application_status TEXT NOT NULL DEFAULT 'submitted' CHECK (application_status IN ('submitted', 'under_review', 'approved', 'declined', 'disbursement_scheduled', 'disbursed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nyota_applications_user ON public.nyota_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_nyota_applications_status ON public.nyota_applications(application_status);
CREATE INDEX IF NOT EXISTS idx_nyota_applications_created ON public.nyota_applications(created_at DESC);
ALTER TABLE public.nyota_applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Applicants can view their own applications" ON public.nyota_applications;
CREATE POLICY "Applicants can view their own applications" ON public.nyota_applications FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Applicants can submit their own applications" ON public.nyota_applications;
CREATE POLICY "Applicants can submit their own applications" ON public.nyota_applications FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON public.nyota_applications FROM anon, authenticated;
GRANT SELECT, INSERT ON public.nyota_applications TO authenticated;
