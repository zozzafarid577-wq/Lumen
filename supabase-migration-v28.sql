-- ────────────────────────────────────────
-- SIGNING IN WITH A PHONE NUMBER (v28)
-- ────────────────────────────────────────
-- A student may type their phone number instead of their email on the
-- sign-in page. Supabase signs in by email, so this finds the account:
-- it gives back the email ONLY when the password is right for an active
-- student with that number (the last ten digits, so 010…, +2010… and
-- 2010… all match). A number alone tells nobody anything.
--
-- Only the server may call it (the Cloudflare worker, which also limits
-- how often one number or one address can try: cloudflare/meetings/src/extras.js).
CREATE OR REPLACE FUNCTION public.login_email_for_phone(p_phone text, p_password text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
DECLARE
  k text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  r record;
BEGIN
  IF length(k) < 9 OR coalesce(p_password, '') = '' THEN RETURN NULL; END IF;
  FOR r IN
    SELECT u.email, u.encrypted_password
    FROM public.profiles p JOIN auth.users u ON u.id = p.id
    WHERE p.is_active AND p.role = 'student'
      AND right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10) = k
    LIMIT 5
  LOOP
    IF r.encrypted_password IS NOT NULL AND r.encrypted_password <> ''
       AND r.encrypted_password = extensions.crypt(p_password, r.encrypted_password) THEN
      RETURN r.email;
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.login_email_for_phone(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_email_for_phone(text, text) TO service_role;
