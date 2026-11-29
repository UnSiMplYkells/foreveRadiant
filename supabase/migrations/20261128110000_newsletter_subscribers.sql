-- =============================================================
-- Migration: Newsletter subscribers table
-- =============================================================

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "newsletter_insert_anon" ON public.newsletter_subscribers;
DROP POLICY IF EXISTS "newsletter_select_admin" ON public.newsletter_subscribers;

-- Anyone (including guests) can subscribe
CREATE POLICY "newsletter_insert_anon" ON public.newsletter_subscribers
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- Only admins can read the subscriber list
CREATE POLICY "newsletter_select_admin" ON public.newsletter_subscribers
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

GRANT INSERT ON public.newsletter_subscribers TO anon, authenticated;
GRANT SELECT ON public.newsletter_subscribers TO authenticated;
