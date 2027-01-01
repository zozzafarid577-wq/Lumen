import { admin } from './supabase.js';
import { HttpError } from './auth.js';

// Tests anyone may take from a link: /open/<name>, no account.
//
// A course is open only when it is written down here. Nothing in a
// request can name a space or a course, so nothing else can be opened by
// guessing at addresses, and no teacher's course opens by accident.
//
// What a visitor gets is the questions with the right answers taken off.
// Marking happens here, and the answers go back only with a handed-in
// test. Nothing is saved: there is no student to save it for, so no mark
// reaches the teacher's reports.
const OPEN_COURSES = {
  'internal-medicine': { space: 'vet-med', course: 'Internal Medicine' },
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// The pages ask the same of testWindow() in js/auth.js.
const inWindow = (t, now = new Date()) =>
  !(t.open_at && new Date(t.open_at) > now) && !(t.close_at && new Date(t.close_at) < now);
const notFound = () => new HttpError(404, 'These tests are not open.');

async function openCourse(name) {
  const entry = typeof name === 'string' && Object.hasOwn(OPEN_COURSES, name) ? OPEN_COURSES[name] : null;
  if (!entry) throw notFound();
  const down = () => new HttpError(500, 'We could not load the tests. Please try again.');
  const { data: space, error } = await admin.from('teachers')
    .select('id, display_name, is_active').eq('slug', entry.space).maybeSingle();
  if (error) throw down();
  if (!space || space.is_active === false) throw notFound();
  const { data: courses, error: cErr } = await admin.from('courses').select('id, title')
    .eq('teacher_id', space.id).eq('title', entry.course).eq('is_active', true);
  if (cErr) throw down();
  // Two courses of one name: open neither rather than guess.
  if (courses?.length !== 1) throw notFound();
  return { teacherId: space.id, ...courses[0] };
}

// The same tests an enrolled student could start now.
async function openTests(course) {
  const { data, error } = await admin.from('practice_tests').select('*')
    .eq('teacher_id', course.teacherId).eq('course_id', course.id).eq('is_active', true)
    .order('order_index').order('created_at');
  if (error) throw new HttpError(500, 'We could not load the tests. Please try again.');
  return (data || []).filter(t => t.is_active !== false && !t.is_offline && inWindow(t));
}

// Written answers are marked by a teacher, so only questions with
// options to pick from are served here.
async function questionsOf(testIds, cols) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('test_questions').select(cols)
      .in('test_id', testIds).order('order_index').order('id').range(from, from + 999);
    if (error) throw new HttpError(500, 'We could not load the questions. Please try again.');
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out.filter(q => Array.isArray(q.options) && q.options.length);
}

const rightOf = (q) => q.options.map((o, i) => (o?.correct ? i : -1)).filter(i => i >= 0);

async function oneTest(course, testId) {
  if (typeof testId !== 'string' || !UUID.test(testId)) throw notFound();
  const test = (await openTests(course)).find(t => t.id === testId);
  if (!test) throw new HttpError(404, 'That test is not open.');
  const questions = await questionsOf([test.id], 'id, test_id, question_text, options, explanation, image_url, points, order_index');
  return { test, questions };
}

// GET: the list of tests, or one test's questions.
export async function serveOpenTests(req, res) {
  const course = await openCourse(req.query.open);
  let out;
  if (req.query.test) {
    const { test, questions } = await oneTest(course, req.query.test);
    out = {
      course: course.title,
      test: { id: test.id, title: test.title, minutes: test.time_limit_min || null },
      questions: questions.map(q => ({
        id: q.id, text: q.question_text, image_url: q.image_url || null,
        options: q.options.map(o => ({ text: o?.text ?? '' })),
        // How many to tick, without saying which.
        answers: rightOf(q).length || 1,
      })),
    };
  } else {
    const tests = await openTests(course);
    const count = {};
    if (tests.length) for (const q of await questionsOf(tests.map(t => t.id), 'id, test_id, options')) count[q.test_id] = (count[q.test_id] || 0) + 1;
    out = {
      course: course.title,
      tests: tests.filter(t => count[t.id]).map(t => ({ id: t.id, title: t.title, minutes: t.time_limit_min || null, questions: count[t.id] })),
    };
  }
  // One link sent to a whole class is many people at once: the edge
  // answers them from one copy, a minute old at most.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  return res.status(200).json(out);
}

// POST: mark a handed-in test. All the right options and no others, as in
// the signed-in tests.
export async function markOpenTest(res, body) {
  const course = await openCourse(body.open);
  const { questions } = await oneTest(course, body.test);
  const given = body.answers && typeof body.answers === 'object' ? body.answers : {};
  let score = 0, max = 0;
  const marked = questions.map(q => {
    const right = rightOf(q);
    const raw = Object.hasOwn(given, q.id) && Array.isArray(given[q.id]) ? given[q.id].slice(0, 50) : [];
    const chosen = [...new Set(raw.filter(i => Number.isInteger(i) && i >= 0 && i < q.options.length))];
    const correct = right.length > 0 && chosen.length === right.length && right.every(i => chosen.includes(i));
    const points = q.points ?? 1;
    max += points;
    if (correct) score += points;
    return { id: q.id, correct, right, explanation: q.explanation || null };
  });
  return res.status(200).json({ score, max, questions: marked });
}
