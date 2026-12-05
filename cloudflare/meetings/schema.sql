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
  guest_key    TEXT                    -- set while a guest link is on (added 2026-12-05:
                                       -- ALTER TABLE meetings ADD COLUMN guest_key TEXT)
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
