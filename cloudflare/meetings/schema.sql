-- Lumen Meetings, on Cloudflare D1. Safe to run twice.

-- One scheduled live class. course_id / group_id / teacher_id are the ids
-- Lumen already uses; group_id empty means the whole course is invited.
CREATE TABLE IF NOT EXISTS meetings (
  id           TEXT PRIMARY KEY,
  teacher_id   TEXT NOT NULL,
  course_id    TEXT NOT NULL,
  group_id     TEXT,
  title        TEXT NOT NULL,
  starts_at    TEXT NOT NULL,          -- ISO time
  duration_min INTEGER NOT NULL DEFAULT 60,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  started_at   TEXT,                   -- when the teacher first came in
  ended_at     TEXT,                   -- when the teacher ended it for everyone
  guest_key    TEXT,                   -- set while a guest link is on (added 2026-12-05:
                                       -- ALTER TABLE meetings ADD COLUMN guest_key TEXT)
  kind         TEXT                    -- 'link': only holds a recording link (added 2026-12-20:
                                       -- ALTER TABLE meetings ADD COLUMN kind TEXT)
);
CREATE INDEX IF NOT EXISTS idx_meetings_teacher ON meetings (teacher_id, starts_at);

-- Who came, and for how long. One row per visit: leaving and coming back
-- is a second row, so the minutes add up.
CREATE TABLE IF NOT EXISTS attendance (
  meeting_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL,
  joined_at  TEXT NOT NULL,
  left_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendance_meeting ON attendance (meeting_id, user_id);

-- Which video connection belongs to whom, so nobody can drive another
-- person's connection by guessing its id.
CREATE TABLE IF NOT EXISTS sfu_sessions (
  session_id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Recordings made in the teacher's browser during a class. The file is in
-- R2 (lumen-recordings); it arrives in parts while the class runs, so a
-- closed tab still leaves everything up to that moment.
CREATE TABLE IF NOT EXISTS recordings (
  id          TEXT PRIMARY KEY,
  meeting_id  TEXT NOT NULL,
  teacher_id  TEXT NOT NULL,
  r2_key      TEXT NOT NULL,
  upload_id   TEXT NOT NULL,
  mime        TEXT NOT NULL,
  status      TEXT NOT NULL,          -- recording | ready
  started_at  TEXT NOT NULL,
  ended_at    TEXT,
  duration_s  INTEGER,
  size        INTEGER,
  created_by  TEXT NOT NULL,
  link        TEXT                    -- a recording kept elsewhere (Drive, Zoom); added 2026-12-20:
                                      -- ALTER TABLE recordings ADD COLUMN link TEXT
);
CREATE INDEX IF NOT EXISTS idx_recordings_meeting ON recordings (meeting_id);
CREATE INDEX IF NOT EXISTS idx_recordings_teacher ON recordings (teacher_id, started_at);
CREATE TABLE IF NOT EXISTS rec_parts (
  recording_id TEXT NOT NULL,
  n            INTEGER NOT NULL,
  etag         TEXT NOT NULL,
  size         INTEGER NOT NULL,
  PRIMARY KEY (recording_id, n)
);

-- Co-hosts the teacher has named during a class: they may send a camera
-- and a screen like a teacher. The live room keeps its own copy.
CREATE TABLE IF NOT EXISTS cohosts (
  meeting_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  PRIMARY KEY (meeting_id, user_id)
);

-- Summary notes (src/extras.js): a card a teacher posts to a group after a
-- session. group_id empty means everyone on the course. The course and
-- group names are kept with it, as they were when it was posted.
CREATE TABLE IF NOT EXISTS summary_notes (
  id           TEXT PRIMARY KEY,
  teacher_id   TEXT NOT NULL,
  course_id    TEXT NOT NULL,
  group_id     TEXT,
  course_title TEXT,
  group_name   TEXT,
  title        TEXT NOT NULL,
  card         TEXT NOT NULL,          -- JSON: summary, key_points, key_terms, examples, homework, remember
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_summary_notes_teacher ON summary_notes (teacher_id, created_at);

-- Parents on Telegram (src/extras.js). A chat linked to one student.
CREATE TABLE IF NOT EXISTS parent_telegram (
  chat_id    INTEGER NOT NULL,
  student_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  name       TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_parent_telegram_student ON parent_telegram (student_id);
CREATE INDEX IF NOT EXISTS idx_parent_telegram_teacher ON parent_telegram (teacher_id);

-- Whose link a code is: written when the link is made, read when a parent
-- presses Start (the bot has no sign-in to ask Supabase with).
CREATE TABLE IF NOT EXISTS telegram_students (
  student_id   TEXT PRIMARY KEY,
  teacher_id   TEXT NOT NULL,
  student_name TEXT NOT NULL,
  space_name   TEXT
);

-- Messages already sent, by key, so nothing goes twice.
CREATE TABLE IF NOT EXISTS telegram_sent (
  key TEXT PRIMARY KEY,
  at  TEXT NOT NULL
);

-- Phone sign-in attempts (extras.js /login/phone): wrong tries per number
-- and per address in the last 15 minutes. Old rows are cleared as it goes.
CREATE TABLE IF NOT EXISTS login_tries (
  key TEXT NOT NULL,
  at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_tries_key_at ON login_tries (key, at);

-- A student's own flashcard decks (extras.js /mydecks). cards is JSON:
-- [{ front, back }]. Only the student who made one can see it.
CREATE TABLE IF NOT EXISTS student_decks (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL,
  title      TEXT NOT NULL,
  cards      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS student_decks_owner ON student_decks (owner_id, updated_at);

-- Zoom (src/zoom.js). A class on Zoom has meetings.zoom_id (added
-- 2026-12-20: ALTER TABLE meetings ADD COLUMN zoom_id TEXT). One connected
-- Zoom account per teacher's space, and each student's own registration.
CREATE TABLE IF NOT EXISTS zoom_accounts (
  teacher_id    TEXT PRIMARY KEY,
  zoom_user_id  TEXT,
  zoom_email    TEXT,
  access_token  TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  connected_by  TEXT,
  connected_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS zoom_registrants (
  meeting_id    TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  registrant_id TEXT,
  join_url      TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (meeting_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_zoom_reg ON zoom_registrants (meeting_id, registrant_id);
CREATE INDEX IF NOT EXISTS idx_meetings_zoom ON meetings (zoom_id);

-- What each person's call reported (meet.html, every few seconds), one
-- line per person per 30 seconds, kept two weeks: for finding out after a
-- class why someone had no sound or picture. Added 2026-12-20.
CREATE TABLE IF NOT EXISTS call_diag (
  meeting_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  bucket     INTEGER NOT NULL,
  at         TEXT NOT NULL,
  data       TEXT NOT NULL,
  PRIMARY KEY (meeting_id, user_id, bucket)
);
CREATE INDEX IF NOT EXISTS idx_call_diag_at ON call_diag (at);

-- The Notes tab (src/study-notes.js), added 2026-12-27: study notes shared
-- with a class. by_staff = 1: posted by the teacher (author: whose notes
-- they are). by_staff = 0: added by a student. targets is JSON:
-- [{ course_id, group_id, course_title, group_name }], group_id empty for
-- the whole course. status: shared | pending (waits for the teacher) | hidden.
CREATE TABLE IF NOT EXISTS study_notes (
  id         TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL,
  owner_id   TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  by_staff   INTEGER NOT NULL DEFAULT 0,
  author     TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  link       TEXT NOT NULL DEFAULT '',
  targets    TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_notes_space ON study_notes (teacher_id, by_staff, updated_at);
CREATE INDEX IF NOT EXISTS idx_study_notes_owner ON study_notes (owner_id, updated_at);

-- Pictures and PDFs on a note. The file is in R2 (lumen-recordings, under
-- study-notes/). upload_id is set only while it is still arriving.
CREATE TABLE IF NOT EXISTS study_note_files (
  id         TEXT PRIMARY KEY,
  note_id    TEXT NOT NULL,
  r2_key     TEXT NOT NULL,
  upload_id  TEXT,
  name       TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_note_files_note ON study_note_files (note_id);

-- A reaction on a shared note: one each, changed or taken back at will.
CREATE TABLE IF NOT EXISTS study_note_reactions (
  note_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji   TEXT NOT NULL,
  PRIMARY KEY (note_id, user_id)
);

-- What people say under a shared note. The name and role are kept as they were.
CREATE TABLE IF NOT EXISTS study_note_comments (
  id         TEXT PRIMARY KEY,
  note_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_note_comments_note ON study_note_comments (note_id, created_at);

-- The picture on the front of a note: small, made in the browser, in R2.
CREATE TABLE IF NOT EXISTS study_note_covers (
  note_id TEXT PRIMARY KEY,
  r2_key  TEXT NOT NULL,
  mime    TEXT NOT NULL
);
