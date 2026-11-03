-- Additive Athlete Houze production enrollment for preview pairing.
-- RLS: authenticated users may only read/write their own rows.
-- Does not enable non-canary reporting or premium entitlement.

CREATE TABLE IF NOT EXISTS public.athlete_houze_enrollments (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  houze_athlete_id uuid NOT NULL,
  consent_scope text NOT NULL DEFAULT 'restricted',
  status text NOT NULL DEFAULT 'linked',
  connected_at timestamptz NOT NULL DEFAULT now(),
  disconnected_at timestamptz NULL,
  last_sync_at timestamptz NULL,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT athlete_houze_enrollments_status_check
    CHECK (status IN ('linked', 'disconnected')),
  CONSTRAINT athlete_houze_enrollments_scope_check
    CHECK (consent_scope IN ('restricted'))
);

COMMENT ON TABLE public.athlete_houze_enrollments IS
  'Consented Athlete Houze production enrollment for the signed-in owned Vanta account. Separate from synthetic canary reporting.';

CREATE INDEX IF NOT EXISTS idx_athlete_houze_enrollments_status
  ON public.athlete_houze_enrollments (status);

DROP TRIGGER IF EXISTS set_athlete_houze_enrollments_updated_at
  ON public.athlete_houze_enrollments;
CREATE TRIGGER set_athlete_houze_enrollments_updated_at
  BEFORE UPDATE ON public.athlete_houze_enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.athlete_houze_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "athlete_houze_enrollments_select_own"
  ON public.athlete_houze_enrollments;
CREATE POLICY "athlete_houze_enrollments_select_own"
  ON public.athlete_houze_enrollments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "athlete_houze_enrollments_insert_own"
  ON public.athlete_houze_enrollments;
CREATE POLICY "athlete_houze_enrollments_insert_own"
  ON public.athlete_houze_enrollments
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "athlete_houze_enrollments_update_own"
  ON public.athlete_houze_enrollments;
CREATE POLICY "athlete_houze_enrollments_update_own"
  ON public.athlete_houze_enrollments
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON public.athlete_houze_enrollments TO authenticated;
