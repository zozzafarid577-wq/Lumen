-- ================================================================
-- Lumen migration v27 — summary notes, and parents on Telegram
--
-- Safe to run twice. It writes no rows.
--
-- summary_notes: a card a teacher posts to a group after a session —
-- made by Claude from photos of the board or the lesson's files
-- (api/_lib/summary.js), checked and edited by the teacher, then posted.
-- Students see the cards of their own group (or of the whole course
-- when group_id is empty) on the Summary notes page.
--
-- parent_telegram: a parent's Telegram chat, linked to one student.
-- Made by the Lumen bot when the parent presses Start on the link
-- (api/_lib/telegram.js); only the server reads or writes it.
-- ================================================================

CREATE TABLE IF NOT EXISTS public.summary_notes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  course_id  UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  group_id   UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  -- { summary, key_points[], key_terms[{term, meaning}], examples[], homework, remember }
  card       JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS summary_notes_teacher_idx ON public.summary_notes (teacher_id, created_at DESC);

ALTER TABLE public.summary_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "summary_notes_staff_all" ON public.summary_notes;
CREATE POLICY "summary_notes_staff_all" ON public.summary_notes
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- A student reads the cards of the course they are enrolled in: all of
-- the course's cards meant for everyone, and those of their own group.
DROP POLICY IF EXISTS "summary_notes_student_read" ON public.summary_notes;
CREATE POLICY "summary_notes_student_read" ON public.summary_notes
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true AND (
      public.jwt_role() <> 'student'
      OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.student_id = auth.uid() AND e.course_id = summary_notes.course_id
          AND (summary_notes.group_id IS NULL OR e.group_id = summary_notes.group_id)
      )
    )
  );

CREATE TABLE IF NOT EXISTS public.parent_telegram (
  chat_id    BIGINT NOT NULL,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  name       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (chat_id, student_id)
);

CREATE INDEX IF NOT EXISTS parent_telegram_student_idx ON public.parent_telegram (student_id);

-- No policies: only the service role (api/) touches it.
ALTER TABLE public.parent_telegram ENABLE ROW LEVEL SECURITY;
