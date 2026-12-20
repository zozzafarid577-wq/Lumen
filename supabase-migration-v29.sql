-- ================================================================
-- Lumen migration v29 — one student account in several subjects
--
-- Safe to run twice. It writes no rows.
--
-- A student who takes two of a teacher's subjects (or registers with a
-- second teacher) keeps ONE sign-in. The account still sits in one space
-- at a time (profiles.teacher_id and the token's teacher_id), so every
-- student page keeps reading one space; student_spaces lists all the
-- spaces it belongs to. They pick one after signing in and switch from
-- the sidebar (api/_lib/spaces.js).
--
-- Enrolments, marks, homework and lesson ticks already carry each
-- space's own teacher_id, so nothing about them moves on a switch.
-- What this adds:
--   * student_spaces, written only by the server (api/);
--   * a read/update policy on profiles so a space's staff still see a
--     student of theirs while the account sits in another space;
--   * move_student_between_spaces(), the one way past the profile guard
--     for a student, and only into a space student_spaces lists.
-- ================================================================

CREATE TABLE IF NOT EXISTS public.student_spaces (
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, teacher_id)
);

CREATE INDEX IF NOT EXISTS student_spaces_teacher_idx ON public.student_spaces (teacher_id);

ALTER TABLE public.student_spaces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_spaces_own_read" ON public.student_spaces;
CREATE POLICY "student_spaces_own_read" ON public.student_spaces
  FOR SELECT USING (auth.uid() = student_id);

DROP POLICY IF EXISTS "student_spaces_staff_read" ON public.student_spaces;
CREATE POLICY "student_spaces_staff_read" ON public.student_spaces
  FOR SELECT USING (public.is_staff_of(teacher_id));

DROP POLICY IF EXISTS "student_spaces_owner_all" ON public.student_spaces;
CREATE POLICY "student_spaces_owner_all" ON public.student_spaces
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- Staff of any space the student belongs to. The trigger
-- profiles_guard_identity still stops role and teacher_id changing.
DROP POLICY IF EXISTS "profiles_space_staff_read" ON public.profiles;
CREATE POLICY "profiles_space_staff_read" ON public.profiles
  FOR SELECT USING (
    role = 'student' AND EXISTS (
      SELECT 1 FROM public.student_spaces s
      WHERE s.student_id = profiles.id AND public.is_staff_of(s.teacher_id)
    )
  );

DROP POLICY IF EXISTS "profiles_space_staff_update" ON public.profiles;
CREATE POLICY "profiles_space_staff_update" ON public.profiles
  FOR UPDATE USING (
    role = 'student' AND EXISTS (
      SELECT 1 FROM public.student_spaces s
      WHERE s.student_id = profiles.id AND public.is_staff_of(s.teacher_id)
    )
  ) WITH CHECK (
    role = 'student' AND EXISTS (
      SELECT 1 FROM public.student_spaces s
      WHERE s.student_id = profiles.id AND public.is_staff_of(s.teacher_id)
    )
  );

CREATE OR REPLACE FUNCTION public.move_student_between_spaces(p_user UUID, p_target UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND role = 'student') THEN
    RAISE EXCEPTION 'not a student account';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.student_spaces WHERE student_id = p_user AND teacher_id = p_target) THEN
    RAISE EXCEPTION 'that space is not one of this student''s';
  END IF;
  PERFORM set_config('lumen.admin_write', 'on', true);
  UPDATE public.profiles SET teacher_id = p_target WHERE id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.move_student_between_spaces(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_student_between_spaces(UUID, UUID) TO service_role;
