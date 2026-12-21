-- ================================================================
-- Lumen — Educate with Excellence
-- Multi-tenant educational dashboard platform.
--
-- Run this entire file once in your Supabase SQL Editor, then each
-- supabase-migration-vN.sql in order.
--
-- THE TENANT MODEL
-- ----------------
-- Every teacher who subscribes to Lumen is one row in `teachers`, and
-- every piece of content — courses, lessons, tests, students — carries
-- that teacher's id. Nothing is shared between teachers.
--
-- Isolation is enforced by row-level security reading two claims out of
-- the JWT: `role` and `teacher_id`. Both are written into the user's
-- app_metadata by the server-side API (which holds the service-role key)
-- when the account is created, so a signed-in user cannot change their
-- own tenant or promote themselves. Reading them from the token instead
-- of from `profiles` also keeps the policies free of the recursive
-- profile lookup that makes RLS on a profiles table so easy to get wrong.
-- ================================================================

-- ────────────────────────────────────────
-- CLAIM HELPERS
-- ────────────────────────────────────────
-- 'owner' (Lumen staff) | 'teacher' | 'assistant' | 'student'
CREATE OR REPLACE FUNCTION public.jwt_role() RETURNS TEXT
  LANGUAGE SQL STABLE AS $$
  SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '')
$$;

CREATE OR REPLACE FUNCTION public.jwt_teacher_id() RETURNS UUID
  LANGUAGE SQL STABLE AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'teacher_id', '')::UUID
$$;

-- Lumen's own staff. Sees across every tenant; there are very few of them.
CREATE OR REPLACE FUNCTION public.is_platform_owner() RETURNS BOOLEAN
  LANGUAGE SQL STABLE AS $$
  SELECT public.jwt_role() = 'owner'
$$;

-- The teacher who owns this tenant, or an assistant they hired. These two
-- share the management portal; assistants are narrowed by `staff_perms`
-- in the UI and by the API, not by separate policies.
CREATE OR REPLACE FUNCTION public.is_staff_of(t UUID) RETURNS BOOLEAN
  LANGUAGE SQL STABLE AS $$
  SELECT t IS NOT NULL
     AND public.jwt_teacher_id() = t
     AND public.jwt_role() IN ('teacher', 'assistant')
$$;

-- Anyone signed in who belongs to this tenant, students included.
CREATE OR REPLACE FUNCTION public.is_member_of(t UUID) RETURNS BOOLEAN
  LANGUAGE SQL STABLE AS $$
  SELECT t IS NOT NULL AND public.jwt_teacher_id() = t
$$;

-- One more helper, public.student_outside_course(), narrows the content
-- policies by enrolment. It reads the `enrollments` table, and a
-- SQL-language function has its body checked when it is created — so it
-- is defined further down, right after that table exists, rather than
-- here with the rest.

-- ────────────────────────────────────────
-- TEACHERS (the tenant)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teachers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Used in URLs and in the student's sign-in hint. No separate domain is
  -- sold, so this is how a teacher's space is named inside Lumen.
  slug           TEXT NOT NULL UNIQUE,
  display_name   TEXT NOT NULL,
  subject        TEXT,
  tagline        TEXT,
  bio            TEXT,
  logo_url       TEXT,
  brand_color    TEXT NOT NULL DEFAULT '#A2509F',
  contact_email  TEXT,
  contact_phone  TEXT,
  whatsapp       TEXT,
  -- A "how to use this" video the teacher records once. The panel on the
  -- student's courses page only appears when this is filled in.
  intro_video_url TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "teachers_owner_all" ON public.teachers
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- Everyone in the tenant can read it (the student portal shows the
-- teacher's name and brand); only the teacher can change it.
CREATE POLICY "teachers_member_read" ON public.teachers
  FOR SELECT USING (public.is_member_of(id));

CREATE POLICY "teachers_self_update" ON public.teachers
  FOR UPDATE USING (public.jwt_teacher_id() = id AND public.jwt_role() = 'teacher')
  WITH CHECK (public.jwt_teacher_id() = id AND public.jwt_role() = 'teacher');

-- ────────────────────────────────────────
-- PLANS (the price list on the marketing site)
-- ────────────────────────────────────────
-- The service sheet quotes two things that both live here: the two
-- headline packages (what we do for you) and the student tiers (what it
-- costs at each class size). `listing` is which of the two a row belongs
-- to, so the site can lay them out as the sheet does; both kinds can be
-- put on a subscription.
CREATE TABLE IF NOT EXISTS public.plans (
  code            TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  listing         TEXT NOT NULL DEFAULT 'package' CHECK (listing IN ('package', 'tier')),
  -- 'basic' = platform management, 'full' = platform + student support
  package         TEXT NOT NULL CHECK (package IN ('basic', 'full')),
  monthly_fee_egp INTEGER NOT NULL,
  setup_fee_egp   INTEGER NOT NULL DEFAULT 0,
  student_limit   INTEGER NOT NULL,
  blurb           TEXT,
  features        JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  is_active       BOOLEAN NOT NULL DEFAULT true
);

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

-- The price list is public: the marketing site reads it with the anon key
-- so a price change never means editing HTML.
CREATE POLICY "plans_public_read" ON public.plans
  FOR SELECT USING (is_active = true);

CREATE POLICY "plans_owner_all" ON public.plans
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

INSERT INTO public.plans (code, name, listing, package, monthly_fee_egp, setup_fee_egp, student_limit, blurb, features, sort_order)
VALUES
  ('basic-60', 'Platform Management', 'package', 'basic', 5000, 10000, 60,
   'Best for teachers who mainly need the platform managed.',
   '["Dashboard management","Student enrollment & database","Content uploading & organization","Progress tracking","Reports","Technical support","Up to 60 students"]'::jsonb, 10),
  ('full-60', 'Platform + Student Support', 'package', 'full', 8000, 10000, 60,
   'Best for teachers who want ongoing student support and full management.',
   '["Everything in Platform Management","Student support","Answering subject questions","Monitoring student progress","Session support","More active involvement in the educational process"]'::jsonb, 20),
  -- Student tiers: the same full service, priced by class size.
  ('tier-60',  'Up to 60 students',   'tier', 'full',  6000, 10000,  60, NULL, '[]'::jsonb, 110),
  ('tier-100', 'Up to 100 students',  'tier', 'full',  8000, 10000, 100, NULL, '[]'::jsonb, 120),
  ('tier-150', 'Up to 150 students',  'tier', 'full', 10000, 10000, 150, NULL, '[]'::jsonb, 130)
ON CONFLICT (code) DO NOTHING;

-- ────────────────────────────────────────
-- SUBSCRIPTIONS
-- ────────────────────────────────────────
-- The plan's limit and fee are copied onto the subscription rather than
-- read through `plans`, so re-pricing the catalogue never silently changes
-- what an existing teacher agreed to — or how many students they may keep.
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id           UUID NOT NULL UNIQUE REFERENCES public.teachers(id) ON DELETE CASCADE,
  plan_code            TEXT REFERENCES public.plans(code),
  status               TEXT NOT NULL DEFAULT 'trial'
                         CHECK (status IN ('trial', 'active', 'past_due', 'paused', 'cancelled')),
  student_limit        INTEGER NOT NULL DEFAULT 20,
  monthly_fee_egp      INTEGER NOT NULL DEFAULT 0,
  setup_fee_egp        INTEGER NOT NULL DEFAULT 0,
  setup_fee_paid       BOOLEAN NOT NULL DEFAULT false,
  trial_ends_at        TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ,
  current_period_end   TIMESTAMPTZ,
  cancelled_at         TIMESTAMPTZ,
  notes                TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "subs_owner_all" ON public.subscriptions
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- A teacher may read their own subscription but never write it — the plan
-- and the student limit are the commercial agreement, changed by Lumen.
CREATE POLICY "subs_staff_read" ON public.subscriptions
  FOR SELECT USING (public.is_staff_of(teacher_id));

-- ────────────────────────────────────────
-- INVOICES
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.invoices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('setup', 'monthly', 'adjustment')),
  amount_egp   INTEGER NOT NULL,
  description  TEXT,
  period_start DATE,
  period_end   DATE,
  status       TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'paid', 'void')),
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at      TIMESTAMPTZ,
  reference    TEXT
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoices_owner_all" ON public.invoices
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

CREATE POLICY "invoices_staff_read" ON public.invoices
  FOR SELECT USING (public.is_staff_of(teacher_id));

-- ────────────────────────────────────────
-- PROFILES (extends auth.users)
-- ────────────────────────────────────────
-- teacher_id is NULL only for Lumen's own staff.
CREATE TABLE IF NOT EXISTS public.profiles (
  id             UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  teacher_id     UUID REFERENCES public.teachers(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('owner', 'teacher', 'assistant', 'student')),
  full_name      TEXT NOT NULL,
  email          TEXT,
  phone          TEXT,
  parent_phone   TEXT,
  parent_email   TEXT,
  -- Which management pages an assistant may open. NULL on a teacher's own
  -- row, which always has every permission.
  staff_perms    TEXT[],
  is_active      BOOLEAN NOT NULL DEFAULT true,
  must_change_pw BOOLEAN NOT NULL DEFAULT true,
  session_token  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_tenant_required
    CHECK (role = 'owner' OR teacher_id IS NOT NULL)
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_self_select" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

-- A student may edit their own name and phone. Role, tenant and the active
-- flag are guarded by the trigger below, not by this policy, because
-- WITH CHECK cannot see the row as it was.
CREATE POLICY "profiles_self_update" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "profiles_staff_all" ON public.profiles
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "profiles_owner_all" ON public.profiles
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- Nobody edits their own way into another tenant, or into another role.
--
-- The service-role key used by api/ bypasses RLS but not triggers, so this
-- covers that route too. No handler in api/ changes either column on an
-- existing profile: a role or a tenant is decided when the account is
-- created and does not move afterwards. Should that ever need to change,
-- `SET LOCAL lumen.admin_write = 'on'` inside the transaction is the
-- deliberate, greppable way past it.
CREATE OR REPLACE FUNCTION public.guard_profile_identity()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('lumen.admin_write', true) = 'on' THEN RETURN NEW; END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
    RAISE EXCEPTION 'role and teacher_id may only be changed by Lumen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS profiles_guard_identity ON public.profiles;
CREATE TRIGGER profiles_guard_identity
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_identity();

-- ────────────────────────────────────────
-- COURSES
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.courses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  subject       TEXT,
  description   TEXT,
  thumbnail_url TEXT,
  exam_date     DATE,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  -- The order the teacher dragged them into. Ties fall back to
  -- newest-first, so a space that never reorders looks unchanged.
  order_index   INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "courses_staff_all" ON public.courses
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- courses_student_read needs student_outside_course(), which needs the
-- enrollments table — both are just below.

-- ────────────────────────────────────────
-- ENROLLMENTS
-- ────────────────────────────────────────
-- Out of alphabetical order on purpose: every content policy from here
-- down is narrowed by enrolment, so this table and the function that
-- reads it have to exist before any of them are written.
CREATE TABLE IF NOT EXISTS public.enrollments (
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  -- Which sitting of this course they attend. The foreign key is on the
  -- pair (group_id, course_id), so an enrolment cannot name a group that
  -- belongs to a different course — see the groups table below.
  group_id    UUID,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at  TIMESTAMPTZ,
  PRIMARY KEY (student_id, course_id)
);

ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "enrollments_staff_all" ON public.enrollments
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "enrollments_own_read" ON public.enrollments
  FOR SELECT USING (auth.uid() = student_id);

-- Is the caller a student who is NOT on this course? Used to narrow the
-- content policies: staff see everything in their space, a student sees
-- only the courses they are enrolled on. Phrased as the exclusion so the
-- policies below read as "…AND NOT locked out of this course".
--
-- It reads `enrollments`, whose own policy lets a student see their own
-- rows, so no elevated privilege is needed here.
CREATE OR REPLACE FUNCTION public.student_outside_course(c UUID) RETURNS BOOLEAN
  LANGUAGE SQL STABLE AS $$
  SELECT public.jwt_role() = 'student'
     AND NOT EXISTS (
       SELECT 1 FROM public.enrollments e
       WHERE e.course_id = c AND e.student_id = auth.uid()
     )
$$;

CREATE POLICY "courses_student_read" ON public.courses
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true
    AND NOT public.student_outside_course(id)
  );

-- ────────────────────────────────────────
-- GROUPS (the sittings of a course)
-- ────────────────────────────────────────
-- A teacher does not teach one class of forty; they teach the same
-- course three times a week to three different sets of students. A group
-- belongs to a COURSE rather than to a teacher, which is what makes
-- "Sara is in the Sunday group for Biology and the Tuesday group for
-- Chemistry" expressible: the group is the class that meets, so it
-- teaches exactly one course at a set time.
--
-- Below enrollments because the student policy is narrowed by enrolment,
-- and after courses because it points at one.
CREATE TABLE IF NOT EXISTS public.groups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id  UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  -- 0 = Sunday … 6 = Saturday, matching JavaScript's getDay() so the
  -- browser needs no lookup table. Empty is allowed: the name alone is
  -- already useful before a timetable is settled.
  days       SMALLINT[] NOT NULL DEFAULT '{}',
  start_time TIME,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT groups_id_course_key UNIQUE (id, course_id)
);

-- ON DELETE SET NULL: a group vanishing must not quietly unenrol anybody.
-- They lose a timetable, not their course.
--
-- The Students page deletes the enrolments itself before deleting a
-- group, because there it is what the teacher asked for and they are
-- shown whose enrolments they are. This is the floor under that, for
-- every other way a group can disappear.
--
-- The column list is load-bearing, not decoration (Postgres 15+). Plain
-- SET NULL nulls every column of the key, course_id included, and
-- course_id is NOT NULL — so deleting a group with anyone in it would
-- fail with "null value in column course_id". Name the column and only
-- the group is forgotten.
ALTER TABLE public.enrollments DROP CONSTRAINT IF EXISTS enrollments_group_fk;
ALTER TABLE public.enrollments ADD CONSTRAINT enrollments_group_fk
  FOREIGN KEY (group_id, course_id) REFERENCES public.groups(id, course_id)
  ON DELETE SET NULL (group_id);

ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "groups_staff_all" ON public.groups
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- A student reads the groups of a course they are on, so their portal can
-- tell them when their class meets. Nothing here says who else is in it —
-- that is `enrollments`, which a student only sees their own rows of.
CREATE POLICY "groups_student_read" ON public.groups
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND NOT public.student_outside_course(course_id)
  );

-- ────────────────────────────────────────
-- BATCH INVITE LINKS
-- ────────────────────────────────────────
-- One link per class. A teacher sends it once to a batch's group chat
-- and each student fills their own details in, rather than the teacher
-- typing thirty names and thirty phone numbers they do not have.
--
-- Nothing here is readable by an anonymous visitor: the public
-- registration page never touches these tables, it goes through
-- api/join.js, which holds the service-role key and checks the token.
-- So there is deliberately no anon policy on either of them.
CREATE TABLE IF NOT EXISTS public.invite_links (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id  UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  -- Nullable, and SET NULL below: deleting a group must not delete the
  -- link students may already be holding.
  group_id   UUID,
  -- What goes in the URL. Unique across every tenant, because the public
  -- page has nothing but this to say which space it is registering into.
  token      TEXT NOT NULL UNIQUE,
  -- The teacher's own name for it, shown only to them.
  label      TEXT,
  is_open    BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  max_uses   INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- A group named here has to belong to the course named here, or the
  -- link would enrol its students into a class that meets for something
  -- else. Same pairing the enrolments table uses — including the column
  -- list on SET NULL, without which deleting a group would fail on this
  -- table's NOT NULL course_id instead of forgetting the group.
  CONSTRAINT invite_links_group_fk FOREIGN KEY (group_id, course_id)
    REFERENCES public.groups(id, course_id) ON DELETE SET NULL (group_id)
);

CREATE INDEX IF NOT EXISTS invite_links_teacher_idx
  ON public.invite_links (teacher_id, created_at DESC);

ALTER TABLE public.invite_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invite_links_staff_all" ON public.invite_links
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "invite_links_owner_all" ON public.invite_links
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- A submission is not an account. Nobody can sign in from a row here:
-- the auth user is created when the teacher approves, by the same code
-- that creates a student typed in by hand. Until then this is a form
-- somebody filled in, and a place on the plan is not used up.
CREATE TABLE IF NOT EXISTS public.student_registrations (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  -- All SET NULL rather than CASCADE: closing an intake or retiring a
  -- course must not quietly erase the students who were waiting on it.
  invite_id    UUID REFERENCES public.invite_links(id) ON DELETE SET NULL,
  course_id    UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  group_id     UUID REFERENCES public.groups(id) ON DELETE SET NULL,

  full_name    TEXT NOT NULL,
  email        TEXT NOT NULL,
  phone        TEXT,
  parent_phone TEXT,
  parent_email TEXT,

  -- The two "this is the same person" keys, generated here so a handler
  -- that forgets to normalise cannot slip a duplicate past the indexes.
  -- The phone key is the last 9 digits, which is what makes
  -- +201012345678 and 01012345678 the same number; anything shorter than
  -- 7 digits is not a number worth matching on and keys as NULL.
  email_key    TEXT GENERATED ALWAYS AS (LOWER(BTRIM(email))) STORED,
  phone_key    TEXT GENERATED ALWAYS AS (
    NULLIF(
      CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g')) >= 7
           THEN RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9)
           ELSE '' END,
      '')
  ) STORED,

  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected')),
  -- Someone already here has this name. Not a block: two real students
  -- share a name often enough that refusing the second one would turn a
  -- common name into a locked door. The teacher decides.
  name_flag    BOOLEAN NOT NULL DEFAULT false,

  student_id   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ,
  review_note  TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS student_registrations_teacher_idx
  ON public.student_registrations (teacher_id, status, submitted_at DESC);

-- Registering once, enforced rather than checked. Two taps on a slow
-- connection are two requests that both get past any "have we seen this
-- email" lookup before either has written a row; only a unique index
-- settles that. Partial, so a rejected row releases the email and the
-- number again — which is the repair for a mistyped address.
CREATE UNIQUE INDEX IF NOT EXISTS student_registrations_email_once
  ON public.student_registrations (teacher_id, email_key)
  WHERE status <> 'rejected';

CREATE UNIQUE INDEX IF NOT EXISTS student_registrations_phone_once
  ON public.student_registrations (teacher_id, phone_key)
  WHERE phone_key IS NOT NULL AND status <> 'rejected';

ALTER TABLE public.student_registrations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "student_registrations_staff_all" ON public.student_registrations
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "student_registrations_owner_all" ON public.student_registrations
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- ────────────────────────────────────────
-- PASSWORD INVITES (choosing your own, once)
-- ────────────────────────────────────────
-- A student is never given a password. They are given a link, and this
-- table is what the link is made of: one single-use row, dated, thrown
-- away once spent or replaced.
--
-- Nobody can read it. Row-level security is on and there are no
-- policies, so anon and authenticated see an empty table and only the
-- API's service-role key touches it. That is what makes the token a
-- credential rather than a lookup key.
CREATE TABLE IF NOT EXISTS public.password_invites (
  -- The token IS the row: it goes in the URL and nothing else
  -- identifies the link.
  token      TEXT PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  -- A used link is kept rather than deleted, so a student who taps the
  -- same WhatsApp message twice is told "already used" rather than
  -- "never existed".
  used_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS password_invites_student_idx
  ON public.password_invites (student_id, created_at DESC);

ALTER TABLE public.password_invites ENABLE ROW LEVEL SECURITY;
-- Deliberately no policies.

-- ────────────────────────────────────────
-- MODULES (units inside a course)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.modules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  -- A unit is visible to students only once it is marked done AND its
  -- release time has passed. Both halves matter: "done" is the teacher
  -- saying it is ready, `open_at` is the schedule saying it is time.
  is_done     BOOLEAN NOT NULL DEFAULT false,
  open_at     TIMESTAMPTZ,
  order_index INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "modules_staff_all" ON public.modules
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- A draft unit is not just locked, it is invisible: a student should not
-- learn next term's chapter titles from a unit their teacher has not
-- finished writing. Once it is marked done or given a release time, its
-- title shows (as a locked card) while its contents stay shut.
CREATE POLICY "modules_student_read" ON public.modules
  FOR SELECT USING (
    public.is_member_of(teacher_id)
    AND NOT public.student_outside_course(course_id)
    AND (public.jwt_role() <> 'student' OR is_done = true OR open_at IS NOT NULL)
  );

-- ────────────────────────────────────────
-- LESSONS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lessons (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  module_id    UUID NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT,
  video_url    TEXT,
  duration_min INTEGER,
  order_index  INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "lessons_staff_all" ON public.lessons
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- The release schedule is enforced here, not only in the page that draws
-- the lock icon: a student who opens the network tab still cannot fetch a
-- lesson that has not been released.
-- A lesson is readable through its unit, so the unit's own policy
-- (enrolment, draft, release time) applies here as well as the release
-- check spelled out below.
CREATE POLICY "lessons_student_read" ON public.lessons
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND (
      public.jwt_role() <> 'student' OR EXISTS (
        SELECT 1 FROM public.modules m
        WHERE m.id = lessons.module_id
          AND m.is_done = true
          AND (m.open_at IS NULL OR m.open_at <= NOW())
          AND NOT public.student_outside_course(m.course_id)
      )
    )
  );

-- ────────────────────────────────────────
-- LESSON MATERIALS (PDFs, sheets, links)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lesson_materials (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  lesson_id  UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'pdf' CHECK (kind IN ('pdf', 'link', 'sheet', 'recording')),
  file_url   TEXT NOT NULL,
  file_size  BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.lesson_materials ENABLE ROW LEVEL SECURITY;

CREATE POLICY "materials_staff_all" ON public.lesson_materials
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "materials_student_read" ON public.lesson_materials
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND (
      public.jwt_role() <> 'student' OR EXISTS (
        SELECT 1 FROM public.lessons l JOIN public.modules m ON m.id = l.module_id
        WHERE l.id = lesson_materials.lesson_id
          AND m.is_done = true
          AND (m.open_at IS NULL OR m.open_at <= NOW())
          AND NOT public.student_outside_course(m.course_id)
      )
    )
  );

-- ────────────────────────────────────────
-- LESSON COMPLETIONS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lesson_completions (
  teacher_id   UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id    UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, lesson_id)
);

ALTER TABLE public.lesson_completions ENABLE ROW LEVEL SECURITY;

-- The tenant on the row has to be the writer's own. Without that half, a
-- student could stamp another teacher's id onto their own work and turn
-- up in that teacher's reports.
CREATE POLICY "completions_own_all" ON public.lesson_completions
  FOR ALL USING (auth.uid() = student_id)
  WITH CHECK (auth.uid() = student_id AND public.is_member_of(teacher_id));

CREATE POLICY "completions_staff_read" ON public.lesson_completions
  FOR SELECT USING (public.is_staff_of(teacher_id));

-- ────────────────────────────────────────
-- TEST SECTIONS (what kind of test this is)
-- ────────────────────────────────────────
-- A unit and a lesson say *where* in the course a test sits. They do not
-- say what it asks. A language teacher sets one paper on vocabulary and
-- another on grammar for the very same lesson, and needs to tell them
-- apart in a list of forty tests.
--
-- Each teacher writes their own list rather than choosing from ours.
-- Lumen is sold to whoever teaches: "Vocabulary" and "Grammar" are the
-- right two for an English teacher and meaningless to a chemistry one,
-- and a fixed set would be a migration every time a teacher wanted a
-- section we had not thought of.
CREATE TABLE IF NOT EXISTS public.test_sections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  -- Drawn into a style attribute, so it is checked here: anything that
  -- is not a plain hex colour has no business being there. Four papers
  -- on one unit are told apart by these labels, and labels that are all
  -- the same purple tell nothing apart.
  color       TEXT NOT NULL DEFAULT '#A2509F' CHECK (color ~* '^#[0-9a-f]{6}$'),
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.test_sections ENABLE ROW LEVEL SECURITY;

-- Two sections called "Grammar" in one space make the filter useless and
-- the picker baffling. On lower() rather than the column, so "grammar"
-- typed in a hurry is caught as the name that already exists.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sections_unique_name
  ON public.test_sections (teacher_id, lower(name));

CREATE POLICY "sections_staff_all" ON public.test_sections
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- Students read them: a test's section is part of how it is labelled in
-- their portal, the same way its title is.
CREATE POLICY "sections_member_read" ON public.test_sections
  FOR SELECT USING (public.is_member_of(teacher_id));

-- ────────────────────────────────────────
-- QUESTION BANK
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.question_bank (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id     UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  -- Where in the course this question belongs. Both are optional and
  -- both survive their target being deleted, because a question outlives
  -- the unit it was first written for — it is still a good question when
  -- next year's units are rebuilt.
  module_id     UUID REFERENCES public.modules(id) ON DELETE SET NULL,
  lesson_id     UUID REFERENCES public.lessons(id) ON DELETE SET NULL,
  -- What the question asks, as opposed to where it sits: vocabulary,
  -- grammar, whatever this teacher's list holds.
  section_id    UUID REFERENCES public.test_sections(id) ON DELETE SET NULL,
  topic         TEXT,
  question_text TEXT NOT NULL,
  -- [{ "text": "...", "correct": true }, …]
  options       JSONB NOT NULL,
  explanation   TEXT,
  difficulty    TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  image_url     TEXT,
  is_published  BOOLEAN NOT NULL DEFAULT true,
  -- May a student meet this question in practice? Practice shows the
  -- answer once they have had their go, and tests are built by copying
  -- bank rows — so a question being saved for the paper is held back
  -- here, or it is rehearsed before the exam it was written for.
  -- Default true: holding one back is the deliberate act, not the norm.
  practice_ok   BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- The bank is filled from the bank page, by hand or by its batch
  -- importer, and an importer run twice must not double the bank.
  -- Comparing 2000-character texts over the wire is what this avoids.
  -- The UNIQUE index on (teacher_id, text_key) is what actually decides:
  -- the bank page writes straight from the browser, so any read-and-
  -- compare done first is an optimisation, not the guarantee.
  --
  -- Deliberately exact rather than lower(btrim(...)): the hash has to be
  -- reproducible character-for-character in JavaScript, and case folding
  -- is the one operation the two languages do not agree on.
  text_key      TEXT GENERATED ALWAYS AS (md5(question_text)) STORED
);

ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bank_staff_all" ON public.question_bank
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- Deliberately no student policy. Every bank row carries which option is
-- correct, and a test is built by copying rows out of the bank — so a
-- student who could read it would have the answers to every test their
-- teacher has set or is about to set. Students only ever see the copies
-- inside `test_questions`, and only once the test has opened.
--
-- Practice is the one exception and it does not change that: it goes
-- through api/practice.js, which holds the service-role key, strips
-- `correct` off every option before sending, and marks each answer
-- server-side. This table stays closed to the browser either way.

-- One spelling of a question, whatever it was pasted out of.
--
-- A bank row is identified by md5 of its text, so a single invisible
-- character files a second copy of a question a teacher reads as
-- identical — and these are pasted out of Word, which is full of
-- non-breaking spaces. This must match normalizeQuestionText() in
-- api/_lib/questions.js character for character.
--
-- chr(160) is the non-breaking space, spelled this way so it survives
-- being opened in any editor: Postgres's [[:space:]] does not include
-- it, JavaScript's \s does, which is why both sides say it out loud.
--
-- Case is left alone. Upper/lower-casing is the one operation the two
-- languages disagree about across locales, and a dedup that is wrong is
-- worse than one that is narrow.
CREATE OR REPLACE FUNCTION public.normalize_question_text(t TEXT)
RETURNS TEXT
LANGUAGE SQL IMMUTABLE AS $$
  SELECT btrim(regexp_replace(replace(t, chr(160), ' '), '[[:space:]]+', ' ', 'g'))
$$;

CREATE OR REPLACE FUNCTION public.question_bank_normalize()
RETURNS TRIGGER AS $$
BEGIN
  NEW.question_text := public.normalize_question_text(NEW.question_text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- On the table rather than in api/, because the bank page inserts and
-- updates question_bank straight from the browser through row-level
-- security. A rule only api/ obeyed would be half a rule.
DROP TRIGGER IF EXISTS question_bank_normalize_text ON public.question_bank;
CREATE TRIGGER question_bank_normalize_text
  BEFORE INSERT OR UPDATE OF question_text ON public.question_bank
  FOR EACH ROW EXECUTE FUNCTION public.question_bank_normalize();

-- ────────────────────────────────────────
-- PRACTICE TESTS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.practice_tests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id        UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id         UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  module_id         UUID REFERENCES public.modules(id) ON DELETE SET NULL,
  -- Narrower than the unit: "the quiz that goes with lesson 3" rather
  -- than "a Unit 2 quiz". Set only alongside a module_id — the API
  -- refuses a lesson that is not in the unit chosen with it.
  lesson_id         UUID REFERENCES public.lessons(id) ON DELETE SET NULL,
  -- Which of the teacher's sections this paper is: two tests on the same
  -- lesson are told apart by this and nothing else.
  section_id        UUID REFERENCES public.test_sections(id) ON DELETE SET NULL,
  title             TEXT NOT NULL,
  description       TEXT,
  time_limit_min    INTEGER,
  passing_score_pct INTEGER NOT NULL DEFAULT 60,
  max_attempts      INTEGER,
  open_at           TIMESTAMPTZ,
  close_at          TIMESTAMPTZ,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  -- The order the teacher dragged them into. Ties fall back to the
  -- order they were built in.
  order_index       INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.practice_tests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tests_staff_all" ON public.practice_tests
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "tests_student_read" ON public.practice_tests
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true
    AND NOT public.student_outside_course(course_id)
  );

-- ────────────────────────────────────────
-- TEST QUESTIONS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.test_questions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  test_id       UUID NOT NULL REFERENCES public.practice_tests(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  options       JSONB NOT NULL,
  explanation   TEXT,
  image_url     TEXT,
  order_index   INTEGER NOT NULL DEFAULT 0,
  points        INTEGER NOT NULL DEFAULT 1
);

ALTER TABLE public.test_questions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "test_questions_staff_all" ON public.test_questions
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- A scheduled test's questions are unreadable until it opens. Without this
-- the open/close window is only a label on a button.
CREATE POLICY "test_questions_student_read" ON public.test_questions
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND (
      public.jwt_role() <> 'student' OR EXISTS (
        SELECT 1 FROM public.practice_tests t
        WHERE t.id = test_questions.test_id
          AND t.is_active = true
          AND (t.open_at IS NULL OR t.open_at <= NOW())
          AND NOT public.student_outside_course(t.course_id)
      )
    )
  );

-- ────────────────────────────────────────
-- TEST ATTEMPTS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.test_attempts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id     UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  test_id        UUID NOT NULL REFERENCES public.practice_tests(id) ON DELETE CASCADE,
  answers        JSONB,
  score          INTEGER,
  max_score      INTEGER,
  percentage     DECIMAL(5,2),
  passed         BOOLEAN,
  time_taken_sec INTEGER,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at   TIMESTAMPTZ,
  -- When the parent was told this mark, and what stops them being told
  -- twice. The attempt is written by the browser, so the email is asked
  -- for by the browser too — and a refreshed results page, or a retry
  -- after a dropped connection, would otherwise send again. Only the
  -- server writes this stamp.
  parent_emailed_at TIMESTAMPTZ
);

ALTER TABLE public.test_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "attempts_own_all" ON public.test_attempts
  FOR ALL USING (auth.uid() = student_id)
  WITH CHECK (auth.uid() = student_id AND public.is_member_of(teacher_id));

CREATE POLICY "attempts_staff_all" ON public.test_attempts
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- ────────────────────────────────────────
-- TEST ASSIGNMENTS (a test set to a group, with a deadline)
-- ────────────────────────────────────────
-- A test's own open_at / close_at apply to everybody at once. A teacher
-- running the same course on Sunday and on Tuesday cannot give the two
-- groups different deadlines without building the paper twice. Setting a
-- test is its own row: this test, to this group (or to the whole
-- course), due then.
--
-- It ADDS a deadline; it does not gate the test. Whether a student can
-- open the questions is still the test's own window.
CREATE TABLE IF NOT EXISTS public.test_assignments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  test_id    UUID NOT NULL REFERENCES public.practice_tests(id) ON DELETE CASCADE,
  -- Carried rather than read through the test, so the group it is paired
  -- with can be checked against the same course by a foreign key.
  course_id  UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  -- NULL means the whole course.
  group_id   UUID,
  due_at     TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT test_assignments_group_fk
    FOREIGN KEY (group_id, course_id) REFERENCES public.groups(id, course_id) ON DELETE CASCADE
);

ALTER TABLE public.test_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "test_assignments_staff_all" ON public.test_assignments
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- Set to their whole course, or to the group they attend on it — not to
-- the other group, or they would see a deadline that is not theirs.
CREATE POLICY "test_assignments_student_read" ON public.test_assignments
  FOR SELECT USING (
    public.is_member_of(teacher_id)
    AND NOT public.student_outside_course(course_id)
    AND (
      group_id IS NULL
      OR public.jwt_role() <> 'student'
      OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.student_id = auth.uid()
          AND e.course_id = test_assignments.course_id
          AND e.group_id = test_assignments.group_id
      )
    )
  );

-- ────────────────────────────────────────
-- ASSIGNMENTS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.assignments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  module_id   UUID REFERENCES public.modules(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  description TEXT,
  file_url    TEXT,
  due_at      TIMESTAMPTZ,
  max_score   INTEGER NOT NULL DEFAULT 100,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "assignments_staff_all" ON public.assignments
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

CREATE POLICY "assignments_student_read" ON public.assignments
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true
    AND NOT public.student_outside_course(course_id)
  );

-- ────────────────────────────────────────
-- ASSIGNMENT SUBMISSIONS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_url      TEXT,
  text_answer   TEXT,
  score         INTEGER,
  feedback      TEXT,
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  graded_at     TIMESTAMPTZ,
  UNIQUE (assignment_id, student_id)
);

ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "submissions_own_all" ON public.assignment_submissions
  FOR ALL USING (auth.uid() = student_id)
  WITH CHECK (auth.uid() = student_id AND public.is_member_of(teacher_id));

CREATE POLICY "submissions_staff_all" ON public.assignment_submissions
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- ────────────────────────────────────────
-- ANNOUNCEMENTS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcements (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  course_id  UUID REFERENCES public.courses(id) ON DELETE CASCADE,
  priority   TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent')),
  is_active  BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "announcements_staff_all" ON public.announcements
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- An announcement aimed at one course reaches that course's students
-- only; one with no course reaches the whole space.
CREATE POLICY "announcements_student_read" ON public.announcements
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true AND (
      course_id IS NULL
      OR public.jwt_role() <> 'student'
      OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.course_id = announcements.course_id AND e.student_id = auth.uid()
      )
    )
  );

-- ────────────────────────────────────────
-- SUPPORT REQUESTS
-- ────────────────────────────────────────
-- What a student writes to the Lumen character in the corner of their
-- portal. A row rather than an email: a request that depends on a mail
-- provider having a good afternoon is a request that can vanish, and a
-- button that silently drops what a child typed is worse than no button.
CREATE TABLE IF NOT EXISTS public.support_requests (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  -- SET NULL rather than CASCADE: a student who leaves the space should
  -- not take an unanswered question with them.
  student_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  email      TEXT,
  kind       TEXT NOT NULL DEFAULT 'other'
             CHECK (kind IN ('technical', 'course', 'other')),
  message    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "support_staff_all" ON public.support_requests
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

-- Both halves matter: without the student_id check one student could
-- file a request as another, and without is_member_of they could file
-- into another teacher's inbox.
CREATE POLICY "support_student_write" ON public.support_requests
  FOR INSERT WITH CHECK (public.is_member_of(teacher_id) AND student_id = auth.uid());

CREATE POLICY "support_student_read" ON public.support_requests
  FOR SELECT USING (student_id = auth.uid());

-- Deliberately no student UPDATE or DELETE policy: closing a request is
-- the teacher's word on it, and a student cannot withdraw a report of a
-- problem that may still be real for everyone else.

-- ────────────────────────────────────────
-- ACTIVITY LOG (per tenant)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.activity_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID REFERENCES public.teachers(id) ON DELETE CASCADE,
  actor_id    UUID,
  actor_name  TEXT,
  event_type  TEXT NOT NULL,
  detail      TEXT,
  page        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "activity_staff_read" ON public.activity_log
  FOR SELECT USING (public.is_staff_of(teacher_id));

-- Anyone in the tenant may add to it (the content guard logs copy attempts
-- from the student portal); nobody may edit or delete what is written.
CREATE POLICY "activity_member_insert" ON public.activity_log
  FOR INSERT WITH CHECK (public.is_member_of(teacher_id));

CREATE POLICY "activity_owner_all" ON public.activity_log
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- ────────────────────────────────────────
-- LEADS (the "request a setup" form on the marketing site)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.leads (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT,
  subject       TEXT,
  student_count INTEGER,
  plan_code     TEXT,
  message       TEXT,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'won', 'lost')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

-- The form is on a public page, so the anon role has to be able to write —
-- but only to write. Nothing anonymous can read back what others submitted.
CREATE POLICY "leads_public_insert" ON public.leads
  FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY "leads_owner_all" ON public.leads
  FOR ALL USING (public.is_platform_owner()) WITH CHECK (public.is_platform_owner());

-- ────────────────────────────────────────
-- HOW MANY STUDENTS A TEACHER MAY STILL ADD
-- ────────────────────────────────────────
-- SECURITY DEFINER so a teacher gets the count without being able to read
-- the subscription rows of anyone else.
CREATE OR REPLACE FUNCTION public.my_student_allowance()
RETURNS TABLE (used INTEGER, allowed INTEGER, status TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t UUID := public.jwt_teacher_id();
BEGIN
  IF t IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT (SELECT COUNT(*)::INTEGER FROM public.profiles p
              WHERE p.teacher_id = t AND p.role = 'student' AND p.is_active),
           COALESCE(s.student_limit, 0),
           COALESCE(s.status, 'none')
      FROM public.subscriptions s WHERE s.teacher_id = t;
END;
$$;

GRANT EXECUTE ON FUNCTION public.my_student_allowance() TO authenticated;

-- ────────────────────────────────────────
-- PERFORMANCE INDEXES
-- ────────────────────────────────────────
-- Every query in the portals is filtered by tenant first, so that is the
-- leading column on each of these.
CREATE INDEX IF NOT EXISTS idx_profiles_tenant       ON public.profiles(teacher_id, role);
CREATE INDEX IF NOT EXISTS idx_courses_tenant        ON public.courses(teacher_id, is_active);
CREATE INDEX IF NOT EXISTS idx_courses_order         ON public.courses(teacher_id, order_index);
CREATE INDEX IF NOT EXISTS idx_tests_order           ON public.practice_tests(course_id, order_index);
-- One deadline per test per group, and one for the whole course. Two
-- partial indexes because a NULL group_id does not collide with itself.
CREATE UNIQUE INDEX IF NOT EXISTS idx_test_assignment_group  ON public.test_assignments(test_id, group_id) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_test_assignment_course ON public.test_assignments(test_id) WHERE group_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_test_assignments_course       ON public.test_assignments(course_id, due_at);
CREATE INDEX IF NOT EXISTS idx_modules_course_order  ON public.modules(course_id, order_index);
CREATE INDEX IF NOT EXISTS idx_lessons_module_order  ON public.lessons(module_id, order_index);
CREATE INDEX IF NOT EXISTS idx_materials_lesson      ON public.lesson_materials(lesson_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student   ON public.enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_group     ON public.enrollments(group_id);
CREATE INDEX IF NOT EXISTS idx_groups_course         ON public.groups(teacher_id, course_id);
-- Two groups called "Sunday" on one course make the picker useless. On
-- lower() so "sunday" typed in a hurry is caught as the one that exists.
CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_unique_name ON public.groups (course_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_enrollments_course    ON public.enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_completions_student   ON public.lesson_completions(student_id);
CREATE INDEX IF NOT EXISTS idx_bank_tenant           ON public.question_bank(teacher_id, course_id);
CREATE INDEX IF NOT EXISTS idx_bank_unit             ON public.question_bank(teacher_id, module_id, lesson_id);
CREATE INDEX IF NOT EXISTS idx_bank_section          ON public.question_bank(teacher_id, section_id);
-- The one question api/practice.js asks of the bank.
CREATE INDEX IF NOT EXISTS idx_bank_practice         ON public.question_bank(teacher_id, module_id)
  WHERE is_published = true AND practice_ok = true;
-- What the teacher's dashboard asks for: the requests still waiting.
CREATE INDEX IF NOT EXISTS idx_support_open          ON public.support_requests(teacher_id, created_at DESC)
  WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_sections_tenant       ON public.test_sections(teacher_id, order_index);
-- The lookup that keeps saving a test from filing the same question twice.
-- UNIQUE, not merely fast. Until this existed the only thing stopping a
-- duplicate was api/save-test.js reading the bank and deciding what was
-- new — a check two saves in the same second both pass before either has
-- written. An index is the only thing that settles that, and it covers
-- the bank page too, which writes here straight from the browser.
CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_text_key_unique ON public.question_bank(teacher_id, text_key);
CREATE INDEX IF NOT EXISTS idx_tests_tenant          ON public.practice_tests(teacher_id, course_id);
CREATE INDEX IF NOT EXISTS idx_test_questions_test   ON public.test_questions(test_id, order_index);
CREATE INDEX IF NOT EXISTS idx_attempts_student      ON public.test_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_attempts_tenant_time  ON public.test_attempts(teacher_id, completed_at DESC);
-- The lookup api/result-email.js makes: this student's newest finished
-- attempt at this test that nobody has been told about yet.
CREATE INDEX IF NOT EXISTS idx_attempts_unsent
  ON public.test_attempts (student_id, test_id, completed_at DESC)
  WHERE parent_emailed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assignments_tenant    ON public.assignments(teacher_id, course_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student   ON public.assignment_submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_submissions_pending   ON public.assignment_submissions(teacher_id) WHERE score IS NULL;
CREATE INDEX IF NOT EXISTS idx_announcements_tenant  ON public.announcements(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_tenant_time  ON public.activity_log(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant       ON public.invoices(teacher_id, issued_at DESC);

-- ────────────────────────────────────────
-- AUTO-UPDATE updated_at
-- ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS profiles_updated_at ON public.profiles;
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS teachers_updated_at ON public.teachers;
CREATE TRIGGER teachers_updated_at BEFORE UPDATE ON public.teachers
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER subscriptions_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ────────────────────────────────────────
-- STORAGE BUCKETS
-- ────────────────────────────────────────
-- Files are namespaced by tenant: every object key starts with the
-- teacher's id, and the policies below are what make that a boundary
-- rather than a naming convention.
INSERT INTO storage.buckets (id, name, public)
VALUES ('lesson-media', 'lesson-media', false),
       ('submissions',  'submissions',  false),
       ('branding',     'branding',     true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "tenant_media_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'lesson-media'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT);

CREATE POLICY "tenant_media_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'lesson-media'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT
         AND public.jwt_role() IN ('teacher', 'assistant'))
  WITH CHECK (bucket_id = 'lesson-media'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT
         AND public.jwt_role() IN ('teacher', 'assistant'));

CREATE POLICY "tenant_submissions_write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'submissions'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT);

CREATE POLICY "tenant_submissions_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'submissions'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT
         AND (public.jwt_role() IN ('teacher', 'assistant') OR owner = auth.uid()));

-- ================================================================
-- v17 — messages and notifications (also supabase-migration-v17.sql)
-- ================================================================
-- MESSAGES
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  -- The conversation. Every message, from either side, names the student
  -- it belongs to.
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  from_staff BOOLEAN NOT NULL,
  body       TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS messages_thread_idx  ON public.messages (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_teacher_idx ON public.messages (teacher_id, created_at DESC);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_staff_read"   ON public.messages;
DROP POLICY IF EXISTS "messages_staff_send"   ON public.messages;
DROP POLICY IF EXISTS "messages_student_read" ON public.messages;
DROP POLICY IF EXISTS "messages_student_send" ON public.messages;

CREATE POLICY "messages_staff_read" ON public.messages
  FOR SELECT USING (public.is_staff_of(teacher_id));

-- Staff write as themselves, as staff, to a student of their own space.
CREATE POLICY "messages_staff_send" ON public.messages
  FOR INSERT WITH CHECK (
    public.is_staff_of(teacher_id)
    AND from_staff = true
    AND sender_id = auth.uid()
    AND read_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = messages.student_id AND p.teacher_id = messages.teacher_id AND p.role = 'student'
    )
  );

CREATE POLICY "messages_student_read" ON public.messages
  FOR SELECT USING (student_id = auth.uid() AND public.is_member_of(teacher_id));

-- A student writes only into their own conversation, only as themselves.
CREATE POLICY "messages_student_send" ON public.messages
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND sender_id = auth.uid()
    AND from_staff = false
    AND read_at IS NULL
    AND public.jwt_role() = 'student'
    AND public.is_member_of(teacher_id)
  );

-- Marking read. A student marks what staff wrote to them; staff mark
-- what one student wrote. Nothing else about a message can change.
CREATE OR REPLACE FUNCTION public.mark_messages_read(p_student UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.jwt_role() = 'student' THEN
    UPDATE public.messages SET read_at = NOW()
     WHERE student_id = auth.uid() AND from_staff AND read_at IS NULL;
  ELSIF public.jwt_role() IN ('teacher', 'assistant') THEN
    UPDATE public.messages SET read_at = NOW()
     WHERE student_id = p_student AND teacher_id = public.jwt_teacher_id()
       AND NOT from_staff AND read_at IS NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_messages_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_messages_read(UUID) TO authenticated;

-- New messages arrive on the open page without a reload. Realtime
-- applies the read policies above, so nobody hears another conversation.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- ────────────────────────────────────────
-- NOTIFICATION DATES
-- ────────────────────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notif_seen_at TIMESTAMPTZ;

-- LESSONS. Lessons that already exist are dated far in the past so the
-- first time a student opens the bell it is not forty "new lessons".
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'lessons' AND column_name = 'created_at') THEN
    ALTER TABLE public.lessons ADD COLUMN created_at TIMESTAMPTZ;
    UPDATE public.lessons SET created_at = '2020-01-01' WHERE created_at IS NULL;
    ALTER TABLE public.lessons ALTER COLUMN created_at SET DEFAULT NOW();
    ALTER TABLE public.lessons ALTER COLUMN created_at SET NOT NULL;
  END IF;
END $$;

-- When a unit was opened to students. Set the moment `is_done` turns on;
-- a unit that is already open keeps NULL and counts as old news.
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.stamp_module_release()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_done AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.is_done, false)) THEN
    NEW.released_at := NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS modules_stamp_release ON public.modules;
CREATE TRIGGER modules_stamp_release
  BEFORE INSERT OR UPDATE OF is_done ON public.modules
  FOR EACH ROW EXECUTE FUNCTION public.stamp_module_release();

-- ────────────────────────────────────────
-- PHONE POP-UPS
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES public.teachers(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_own" ON public.push_subscriptions;
CREATE POLICY "push_own" ON public.push_subscriptions
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- The server's push signing key, made by the API the first time it is
-- needed. Readable by the service-role key only.
CREATE TABLE IF NOT EXISTS public.app_secrets (
  name       TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;

-- One row per reminder sent, so the daily deadline reminder never sends
-- the same one twice.
CREATE TABLE IF NOT EXISTS public.notify_log (
  key        TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.notify_log ENABLE ROW LEVEL SECURITY;

-- ────────────────────────────────────────
-- MARKS FROM PAPERS DONE IN CLASS
-- ────────────────────────────────────────
-- A test taken on paper, outside Lumen. It is a practice_tests row with
-- no questions, and each student's mark is an ordinary test_attempts row
-- typed in by the teacher or an assistant — so the mark shows wherever
-- the others do: Progress, My scores, the parents' email and the morning
-- group report. Students are never offered it as something to sit.
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS is_offline BOOLEAN NOT NULL DEFAULT false;
-- The group it was done with, so the marks sheet reopens on the right
-- students.
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS offline_group_id UUID REFERENCES public.groups(id) ON DELETE SET NULL;

-- ────────────────────────────────────────
-- v18 — who teaches each group (also supabase-migration-v18.sql)
-- ────────────────────────────────────────
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS teacher_name  TEXT;
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS teacher_email TEXT;

-- ────────────────────────────────────────
-- v19 — each teacher's own look (also supabase-migration-v19.sql)
-- ────────────────────────────────────────
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS branding JSONB NOT NULL DEFAULT '{}'::jsonb;

DROP POLICY IF EXISTS "tenant_branding_write" ON storage.objects;
CREATE POLICY "tenant_branding_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'branding'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT
         AND public.jwt_role() = 'teacher')
  WITH CHECK (bucket_id = 'branding'
         AND (storage.foldername(name))[1] = public.jwt_teacher_id()::TEXT
         AND public.jwt_role() = 'teacher');

-- ────────────────────────────────────────
-- v20 — practice does not repeat itself (also supabase-migration-v20.sql)
-- ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.practice_seen (
  student_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  teacher_id   UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL,
  seen_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, question_key)
);
ALTER TABLE public.practice_seen ENABLE ROW LEVEL SECURITY;

-- ────────────────────────────────────────
-- v21 — free-response questions, marked per point (also supabase-migration-v21.sql)
-- ────────────────────────────────────────
ALTER TABLE public.test_questions ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'mcq';
ALTER TABLE public.test_questions ADD COLUMN IF NOT EXISTS frq JSONB;
DO $$ BEGIN
  ALTER TABLE public.test_questions ADD CONSTRAINT test_questions_kind_check CHECK (kind IN ('mcq', 'frq'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.frq_rubrics (
  question_id UUID PRIMARY KEY REFERENCES public.test_questions(id) ON DELETE CASCADE,
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  general     TEXT,
  points      JSONB NOT NULL
);
ALTER TABLE public.frq_rubrics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frq_rubrics_staff_all" ON public.frq_rubrics;
CREATE POLICY "frq_rubrics_staff_all" ON public.frq_rubrics
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));

ALTER TABLE public.test_attempts ADD COLUMN IF NOT EXISTS grading JSONB;

-- ────────────────────────────────────────
-- v22 — mock exams, FRQ papers and flashcards (also supabase-migration-v22.sql)
-- ────────────────────────────────────────
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'practice';
DO $$ BEGIN
  ALTER TABLE public.practice_tests ADD CONSTRAINT practice_tests_kind_check CHECK (kind IN ('practice', 'mock', 'frq'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.flashcard_decks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  module_id   UUID REFERENCES public.modules(id) ON DELETE SET NULL,
  lesson_id   UUID REFERENCES public.lessons(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  description TEXT,
  order_index INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.flashcard_decks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "decks_staff_all" ON public.flashcard_decks;
CREATE POLICY "decks_staff_all" ON public.flashcard_decks
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));
DROP POLICY IF EXISTS "decks_student_read" ON public.flashcard_decks;
CREATE POLICY "decks_student_read" ON public.flashcard_decks
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND is_active = true
    AND NOT public.student_outside_course(course_id)
  );

CREATE TABLE IF NOT EXISTS public.flashcards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  deck_id     UUID NOT NULL REFERENCES public.flashcard_decks(id) ON DELETE CASCADE,
  front       TEXT NOT NULL,
  back        TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cards_staff_all" ON public.flashcards;
CREATE POLICY "cards_staff_all" ON public.flashcards
  FOR ALL USING (public.is_staff_of(teacher_id)) WITH CHECK (public.is_staff_of(teacher_id));
DROP POLICY IF EXISTS "cards_student_read" ON public.flashcards;
CREATE POLICY "cards_student_read" ON public.flashcards
  FOR SELECT USING (
    public.is_member_of(teacher_id) AND EXISTS (
      SELECT 1 FROM public.flashcard_decks d
      WHERE d.id = flashcards.deck_id AND d.is_active = true
        AND NOT public.student_outside_course(d.course_id)
    )
  );
CREATE INDEX IF NOT EXISTS idx_flashcards_deck ON public.flashcards (deck_id, order_index);

-- ────────────────────────────────────────
-- v23 — mock exams sat in timed sections (also supabase-migration-v23.sql)
-- ────────────────────────────────────────
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS exam_sections JSONB;

-- ────────────────────────────────────────
-- v24 — reports that go to parents on their own (also supabase-migration-v24.sql)
-- ────────────────────────────────────────
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS parent_reports JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ────────────────────────────────────────
-- v25 — one teacher, several subjects; prices kept private (also supabase-migration-v25.sql)
-- ────────────────────────────────────────
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.teachers(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_teachers_group ON public.teachers (group_id) WHERE group_id IS NOT NULL;

DROP POLICY IF EXISTS "subs_staff_read" ON public.subscriptions;
DROP POLICY IF EXISTS "invoices_staff_read" ON public.invoices;
DROP POLICY IF EXISTS "plans_public_read" ON public.plans;

-- The places count is the group's: every subject shares the main space's plan.
CREATE OR REPLACE FUNCTION public.my_student_allowance()
RETURNS TABLE (used INTEGER, allowed INTEGER, status TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t UUID := public.jwt_teacher_id();
  m UUID;
BEGIN
  IF t IS NULL THEN RETURN; END IF;
  SELECT COALESCE(x.group_id, x.id) INTO m FROM public.teachers x WHERE x.id = t;
  IF m IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT (SELECT COUNT(*)::INTEGER FROM public.profiles p
              JOIN public.teachers sp ON sp.id = p.teacher_id
             WHERE (sp.id = m OR sp.group_id = m) AND p.role = 'student' AND p.is_active),
           COALESCE(s.student_limit, 0),
           COALESCE(s.status, 'none')
      FROM public.subscriptions s WHERE s.teacher_id = m;
END;
$$;

GRANT EXECUTE ON FUNCTION public.my_student_allowance() TO authenticated;
-- ================================================================
-- Lumen migration v26 — let a teacher's one sign-in move between subjects
--
-- Safe to run twice. It writes no rows.
--
-- profiles_guard_identity refuses any change to profiles.teacher_id, the
-- service role included, so switching subject (api/_lib/spaces.js) and
-- deleting a subject that the sign-in is sitting in always failed.
-- This is the one deliberate way past the guard: it moves a TEACHER's own
-- profile to another space of the SAME group (teachers.group_id, v25) and
-- nothing else. Only the service role (api/) may call it.
-- ================================================================

CREATE OR REPLACE FUNCTION public.move_teacher_within_group(p_user UUID, p_target UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cur UUID;
BEGIN
  SELECT teacher_id INTO cur FROM public.profiles WHERE id = p_user AND role = 'teacher';
  IF cur IS NULL THEN RAISE EXCEPTION 'not a teacher account'; END IF;
  IF (SELECT COALESCE(group_id, id) FROM public.teachers WHERE id = cur)
     IS DISTINCT FROM (SELECT COALESCE(group_id, id) FROM public.teachers WHERE id = p_target) THEN
    RAISE EXCEPTION 'that space is not in this teacher''s group';
  END IF;
  PERFORM set_config('lumen.admin_write', 'on', true);
  UPDATE public.profiles SET teacher_id = p_target WHERE id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.move_teacher_within_group(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_teacher_within_group(UUID, UUID) TO service_role;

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

-- ────────────────────────────────────────
-- ONE STUDENT ACCOUNT IN SEVERAL SUBJECTS (v29)
-- ────────────────────────────────────────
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

-- v30: the original PDF behind a test
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS source_files JSONB;
