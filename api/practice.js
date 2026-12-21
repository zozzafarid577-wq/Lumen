import { randomInt } from 'node:crypto';
import { admin } from './_lib/supabase.js';
import { handler, HttpError, authenticate, requireRoles } from './_lib/auth.js';

// Practice from the question bank, for students.
//
// The bank itself is closed to students and stays that way: every row in
// it carries which option is correct, and tests are built by copying rows
// out of it, so a student who could read the table would hold the answers
// to every paper their teacher has set or is about to set. There is
// deliberately no row-level-security policy letting them near it.
//
// This endpoint is the only way in, and it never hands over a bank row.
// It sends question text and option text with `correct` stripped off, and
// marks one answer at a time on the server. Nothing it returns is written
// to test_attempts — practice is not a mark, and a student can do as much
// of it as they like without it counting for or against them. What is
// kept is which questions they have answered (practice_seen, migration
// v20), so the next round brings new ones instead of the same again.
//
// What a student may practise is exactly what they may already see: a
// question filed under a unit of a course they are enrolled on, where the
// unit has been released. A question on a unit still being written, or on
// a course they are not on, is not served — not filtered in the browser,
// but never sent.

// "All of them" is allowed, up to this many in one round.
const MAX_QUESTIONS = 300;
// Questions in one ready-made Practise more set.
const SET_SIZE = 25;

export default handler(async (req, res) => {
  const { profile } = await authenticate(req);
  // Students, and their teacher's staff looking through "View as student".
  // Staff see their own space only — every query below is scoped to
  // profile.teacher_id — and skip the enrolment checks, having none.
  requireRoles(profile, ['student', 'teacher', 'assistant']);
  if (!profile.teacher_id) throw new HttpError(403, 'This account is not attached to a teacher.');

  const body = req.body || {};
  if (body.action === 'check') return check(req, res, profile, body);
  if (body.action === 'available') return available(req, res, profile, body);
  if (body.action === 'menu') return menu(req, res, profile, body);
  if (body.action === 'left') return left(req, res, profile, body);
  return serve(req, res, profile, body);
});

// ── Where there is anything to practise ───────────────────────────
// The course page cannot count bank questions itself — the bank is closed
// to students — so it asks here, and offers Practice only on the units
// that have something in them. Counts only; no question text leaves.

async function available(req, res, profile, body) {
  const courseId = body.course_id;
  if (!courseId) throw new HttpError(400, 'Choose a course.');

  if (profile.role === 'student') {
    const { data: enrolment } = await admin.from('enrollments')
      .select('course_id').eq('student_id', profile.id).eq('course_id', courseId).maybeSingle();
    if (!enrolment) throw new HttpError(403, 'You are not enrolled on that course.');
  }

  const { data: units } = await admin.from('modules')
    .select('id, is_done, open_at').eq('teacher_id', profile.teacher_id).eq('course_id', courseId);

  const now = new Date();
  const openIds = (units || []).filter(u => u.is_done && (!u.open_at || new Date(u.open_at) <= now)).map(u => u.id);
  if (!openIds.length) return res.status(200).json({ units: {} });

  const rows = await loadPool(profile.teacher_id, openIds);

  const counts = {};
  // `extra`: the bank's questions alone, which "Practise more" draws on.
  // A test's own questions are its homework, so they are not extra.
  const extra = {};
  (rows || []).forEach(r => {
    counts[r.module_id] = (counts[r.module_id] || 0) + 1;
    if (!String(r.id).startsWith('t:')) extra[r.module_id] = (extra[r.module_id] || 0) + 1;
  });
  return res.status(200).json({ units: counts, extra });
}

// ── The practice menu ─────────────────────────────────────────────
// What the practice screen offers a student, step by step: their open
// units, the lessons in each, and Vocabulary / Grammar — each with how
// many questions are behind it, so nothing on the menu leads to an empty
// page. Counts only, like `available`; no question text leaves.

async function menu(req, res, profile, body) {
  const { data: enrolments } = profile.role === 'student'
    ? await admin.from('enrollments')
      .select('course_id, courses(id, title, order_index)').eq('student_id', profile.id)
    : await admin.from('courses').select('id, title, order_index')
      .eq('teacher_id', profile.teacher_id).eq('is_active', true)
      .then(r => ({ data: (r.data || []).map(c => ({ course_id: c.id, courses: c })) }));
  let courses = (enrolments || []).map(e => e.courses).filter(Boolean)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.title.localeCompare(b.title));
  if (body.course_id) courses = courses.filter(c => c.id === body.course_id);
  if (!courses.length) return res.status(200).json({ courses: [] });

  const now = new Date();
  const { data: units } = await admin.from('modules')
    .select('id, title, course_id, order_index, is_done, open_at, lessons(id, title, order_index)')
    .eq('teacher_id', profile.teacher_id).in('course_id', courses.map(c => c.id));
  const open = (units || []).filter(u => u.is_done && (!u.open_at || new Date(u.open_at) <= now));
  if (!open.length) return res.status(200).json({ courses: courses.map(c => ({ ...c, units: [] })) });

  const rows = await loadPool(profile.teacher_id, open.map(u => u.id));
  const { data: sections } = await admin.from('test_sections')
    .select('id, name, color, order_index').eq('teacher_id', profile.teacher_id);
  const sectionById = new Map((sections || []).map(s => [s.id, s]));

  const count = (list, key) => list.reduce((m, r) => { const k = key(r) || ''; m[k] = (m[k] || 0) + 1; return m; }, {});
  const byUnit = new Map();
  (rows || []).forEach(r => { if (!byUnit.has(r.module_id)) byUnit.set(r.module_id, []); byUnit.get(r.module_id).push(r); });

  const shapeUnit = (u) => {
    const mine = byUnit.get(u.id) || [];
    const lessons = (u.lessons || []).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
      .map(l => {
        const here = mine.filter(r => r.lesson_id === l.id);
        return { id: l.id, title: l.title, count: here.length, sections: count(here, r => r.section_id) };
      });
    const loose = mine.filter(r => !r.lesson_id || !(u.lessons || []).some(l => l.id === r.lesson_id));
    return {
      id: u.id, title: u.title, count: mine.length,
      lessons: lessons.filter(l => l.count),
      // Questions filed on the unit but no lesson: offered as their own
      // choice rather than lost.
      unfiled: loose.length ? { count: loose.length, sections: count(loose, r => r.section_id) } : null,
    };
  };

  return res.status(200).json({
    courses: courses.map(c => ({
      id: c.id, title: c.title,
      units: open.filter(u => u.course_id === c.id)
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map(shapeUnit).filter(u => u.count),
    })),
    sections: [...new Set((rows || []).map(r => r.section_id).filter(Boolean))]
      .map(id => sectionById.get(id)).filter(Boolean)
      .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
      .map(s => ({ id: s.id, name: s.name, color: s.color })),
  });
}

// ── Handing out questions ─────────────────────────────────────────

// The questions one choice of unit, lessons and sections draws from.
async function poolFor(profile, body) {
  const unit = await openUnitFor(profile, body.module_id);

  // Lessons narrow it further — one, or several picked together — for
  // practising one evening's work rather than the whole unit. 'unfiled'
  // stands for the unit's questions that sit on no lesson.
  const lessonIds = Array.isArray(body.lesson_ids) ? body.lesson_ids : (body.lesson_id ? [body.lesson_id] : []);
  const real = lessonIds.filter(id => id !== 'unfiled');
  const wantLoose = lessonIds.includes('unfiled');
  for (const id of real) await lessonInUnit(id, unit, profile.teacher_id);

  // Vocabulary, Grammar, or both: by the section each question is filed
  // under. No sections named means everything.
  const sectionIds = (Array.isArray(body.section_ids) ? body.section_ids : [])
    .filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));

  // "Practise more" (extras): the unit's bank questions only, never the
  // questions on its tests, whose answers practice would give away
  // before the homework is done.
  const pool = (await loadPool(profile.teacher_id, [unit.id],
    { full: true, lessons: real, loose: wantLoose, sections: sectionIds, extras: body.extras === true })).filter(r =>
    (!lessonIds.length || (r.lesson_id ? real.includes(r.lesson_id) : wantLoose))
    && (!sectionIds.length || sectionIds.includes(r.section_id)));
  return { unit, pool };
}

// How many of that choice the student has not answered yet.
async function left(req, res, profile, body) {
  const { unit, pool } = await poolFor(profile, body);
  const seen = await seenKeys(profile);
  return res.status(200).json({
    unit: { id: unit.id, title: unit.title },
    total: pool.length,
    left: seen ? pool.filter(r => !seen.has(r.id)).length : pool.length,
    // Practise more is offered as ready-made sets as well as a round of
    // the student's own making: how many sets the extras make.
    sets: body.extras === true ? Math.ceil(pool.length / SET_SIZE) : 0,
  });
}

async function serve(req, res, profile, body) {
  const { unit, pool } = await poolFor(profile, body);

  // "Start them again": forget this choice's questions, and only these.
  if (body.reset && profile.role === 'student') await forget(profile, pool.map(r => r.id));

  // Questions they have answered before are left out. Without migration
  // v20 nothing is remembered and every round draws from everything.
  const seen = await seenKeys(profile);
  const fresh = seen ? pool.filter(r => !seen.has(r.id)) : pool;
  // A ready-made set of the extras: always the same questions in the same
  // order (by id, which does not change), answered before or not, so
  // "Set 2" is a fixed thing a teacher can point to.
  const set = body.extras === true && Number.isInteger(body.set) && body.set >= 1 ? body.set : 0;
  const rows = set
    ? [...pool].sort((a, b) => String(a.id).localeCompare(String(b.id))).slice((set - 1) * SET_SIZE, set * SET_SIZE)
    : shuffle(fresh).slice(0, clampCount(body.count));

  return res.status(200).json({
    unit: { id: unit.id, title: unit.title },
    total: pool.length,
    left: fresh.length,
    questions: rows.map(r => ({
      id: r.id,
      question_text: r.question_text,
      // The graph, table or diagram a question refers to ("Figure 1").
      image_url: r.image_url || null,
      difficulty: r.difficulty,
      topic: r.topic,
      // `correct` is dropped here and nowhere else. The whole point of
      // this endpoint is that the browser never receives it.
      options: (r.options || []).map(o => ({ text: o?.text ?? '' })),
      // How many to tick. Saying so gives away nothing — a student can
      // count the boxes either way — and not saying so makes a
      // two-answer question unanswerable.
      answers: (r.options || []).filter(o => o?.correct).length || 1,
    })),
  });
}

// ── What a student has already answered ───────────────────────────
// Students only: a teacher looking through "View as student" leaves no
// trace. null means the table is not there yet (migration v20).
async function seenKeys(profile) {
  if (profile.role !== 'student') return new Set();
  const out = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from('practice_seen').select('question_key')
      .eq('student_id', profile.id).order('question_key').range(from, from + PAGE - 1);
    if (error) return null;
    (data || []).forEach(r => out.add(r.question_key));
    if (!data || data.length < PAGE) return out;
  }
}

async function remember(profile, key) {
  if (profile.role !== 'student') return;
  const { error } = await admin.from('practice_seen')
    .upsert({ student_id: profile.id, teacher_id: profile.teacher_id, question_key: key },
      { onConflict: 'student_id,question_key', ignoreDuplicates: true });
  if (error) console.warn('practice_seen not written:', error.message);
}

async function forget(profile, keys) {
  for (let i = 0; i < keys.length; i += 200) {
    await admin.from('practice_seen').delete()
      .eq('student_id', profile.id).in('question_key', keys.slice(i, i + 200));
  }
}

// ── Marking one answer ────────────────────────────────────────────

async function check(req, res, profile, body) {
  const row = await poolQuestion(profile, String(body.question_id || ''));
  const right = (row.options || []).map((o, i) => (o?.correct ? i : -1)).filter(i => i >= 0);
  const chosen = [...new Set(
    (Array.isArray(body.chosen) ? body.chosen : [body.chosen])
      .map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < (row.options || []).length)
  )];

  // All of them and nothing else — the same rule the marked tests use, so
  // practice does not teach a student a gentler one.
  const correct = chosen.length === right.length && right.every(i => chosen.includes(i));

  // Answered, right or wrong: not served to them again.
  await remember(profile, String(body.question_id));

  return res.status(200).json({ correct, right, explanation: row.explanation || null });
}

// ── What there is to practise ─────────────────────────────────────
// Two sources, merged: the question bank (published, and not held back
// for a paper), and the questions on the tests already open to students
// in that unit — so a course whose bank is empty still has everything on
// its tests to practise. A question that is in both is offered once.
//
// Test questions carry their test's unit, lesson and section. Their ids
// go out as "t:<id>" so `check` knows where to mark them.
async function loadPool(teacherId, moduleIds, { full = false, lessons = [], loose = false, sections = [], extras = false } = {}) {
  if (!moduleIds.length) return [];
  const cols = full ? 'id, question_text, options, explanation, difficulty, topic, image_url, ' : 'id, question_text, options, ';
  const bankQuery = () => {
  let bankQ = admin.from('question_bank').select(cols + 'module_id, lesson_id, section_id')
    .eq('teacher_id', teacherId);
  bankQ = moduleIds.length === 1 ? bankQ.eq('module_id', moduleIds[0]) : bankQ.in('module_id', moduleIds);
  bankQ = bankQ.eq('is_published', true)
    // Held back for the paper. See practice_ok in supabase-migration-v3.
    .eq('practice_ok', true);
  // Narrowed in the query where it can be; lessons together with the
  // unit's loose questions are narrowed in serve() once the rows are in.
  if (lessons.length === 1 && !loose) bankQ = bankQ.eq('lesson_id', lessons[0]);
  else if (lessons.length && !loose) bankQ = bankQ.in('lesson_id', lessons);
  else if (!lessons.length && loose) bankQ = bankQ.is('lesson_id', null);
  if (sections.length) bankQ = bankQ.in('section_id', sections);
  return bankQ;
  };
  const [bank, { data: tests }] = await Promise.all([
    everyRow(bankQuery),
    extras ? { data: [] } : admin.from('practice_tests').select('id, module_id, lesson_id, section_id')
      .eq('teacher_id', teacherId).eq('is_active', true).in('module_id', moduleIds),
  ]);
  const testById = new Map((tests || []).map(t => [t.id, t]));
  let fromTests = [];
  if (testById.size) {
    const data = await everyRow(() => admin.from('test_questions')
      .select((full ? 'id, question_text, options, explanation, image_url, ' : 'id, question_text, options, ') + 'test_id')
      .in('test_id', [...testById.keys()]));
    // Free-response questions have no options to pick from, so they are
    // not practice material (they are marked on the test itself).
    fromTests = data.filter(q => (q.options || []).length).map(q => {
      const t = testById.get(q.test_id);
      return { ...q, id: 't:' + q.id, module_id: t.module_id, lesson_id: t.lesson_id, section_id: t.section_id };
    });
  }
  // Every bank question; a test question only when the bank does not
  // already hold it (the bank is often filled from those same tests), and
  // only once when two tests share it.
  const out = [...(bank || [])];
  const seen = new Set(out.filter(r => r.question_text).map(sameQuestion));
  for (const r of fromTests) {
    const key = sameQuestion(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

// The database hands back at most 1,000 rows a request, whatever the
// query asks for, so a course's whole pool is read a page at a time. A
// single read used to stop counting at 1,000 without saying so.
const PAGE = 1000;
async function everyRow(makeQuery) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().order('id').range(from, from + PAGE - 1);
    if (error) throw new HttpError(500, 'Those questions could not be loaded. Please try again.');
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

function sameQuestion(r) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[\s.…_]+/g, ' ').trim();
  return norm(r.question_text) + '|' + (r.options || []).map(o => norm(o?.text)).join('|');
}

// One question to mark, from whichever source its id names, checked
// against the same rules it was served under.
async function poolQuestion(profile, id) {
  if (id.startsWith('t:')) {
    const { data: q } = await admin.from('test_questions')
      .select('id, options, explanation, test_id, practice_tests(teacher_id, module_id, is_active)')
      .eq('id', id.slice(2)).single();
    const t = q?.practice_tests;
    if (!q || !t) throw new HttpError(404, 'That question no longer exists.');
    if (t.teacher_id !== profile.teacher_id || !t.is_active) throw new HttpError(403, 'That question is not yours to practise.');
    await openUnitFor(profile, t.module_id);
    return q;
  }
  const { data: row, error } = await admin.from('question_bank')
    .select('id, teacher_id, module_id, options, explanation, is_published, practice_ok')
    .eq('id', id).single();
  if (error || !row) throw new HttpError(404, 'That question no longer exists.');
  // practice_ok is checked here as well as on the way out: a teacher who
  // holds a question back while a student has it on screen must not have
  // its answer handed over by the mark that follows.
  if (row.teacher_id !== profile.teacher_id || !row.is_published || row.practice_ok === false) {
    throw new HttpError(403, 'That question is not yours to practise.');
  }
  // Checked again on the way back: an id kept from an earlier session
  // must not outlive the student's access to the unit it came from.
  await openUnitFor(profile, row.module_id);
  return row;
}

// ── The two things that have to be true ───────────────────────────

// The unit exists, belongs to this student's teacher, sits on a course
// they are enrolled on, and has been released to them.
async function openUnitFor(profile, moduleId) {
  if (!moduleId) throw new HttpError(400, 'Choose a unit to practise.');

  const { data: unit, error } = await admin
    .from('modules').select('id, title, teacher_id, course_id, is_done, open_at')
    .eq('id', moduleId).single();

  if (error || !unit) throw new HttpError(404, 'That unit no longer exists.');
  if (unit.teacher_id !== profile.teacher_id) throw new HttpError(403, 'That unit belongs to another teacher.');

  if (profile.role === 'student') {
    const { data: enrolment } = await admin.from('enrollments')
      .select('course_id').eq('student_id', profile.id).eq('course_id', unit.course_id).maybeSingle();
    if (!enrolment) throw new HttpError(403, 'You are not enrolled on that course.');
  }

  if (!unit.is_done || (unit.open_at && new Date(unit.open_at) > new Date())) {
    throw new HttpError(403, 'That unit is not open yet.');
  }
  return unit;
}

async function lessonInUnit(lessonId, unit, teacherId) {
  const { data: lesson, error } = await admin
    .from('lessons').select('id, teacher_id, module_id').eq('id', lessonId).single();
  if (error || !lesson) throw new HttpError(404, 'That lesson no longer exists.');
  if (lesson.teacher_id !== teacherId || lesson.module_id !== unit.id) {
    throw new HttpError(403, 'That lesson is not in this unit.');
  }
  return lesson;
}

function clampCount(n) {
  const count = Number.isFinite(+n) ? Math.floor(+n) : 10;
  return Math.min(Math.max(count, 1), MAX_QUESTIONS);
}

// Fisher–Yates over randomInt: a student who practises the same unit
// twice should not get the same ten questions in the same order.
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
