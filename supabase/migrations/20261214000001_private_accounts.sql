ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_progress ENABLE ROW LEVEL SECURITY;

-- Only the trusted application backend accesses these tables.
REVOKE ALL ON public.app_users, public.lab_progress FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.app_users, public.lab_progress FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.app_users, public.lab_progress FROM authenticated;
  END IF;
END $$;
