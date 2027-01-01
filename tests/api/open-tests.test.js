import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => import('../helpers/supabase-mock.js'));

import { resetSupabaseMock, configureSupabaseMock, getSupabaseCalls } from '../helpers/supabase-mock.js';
import { makeReq, makeRes } from '../helpers/http.js';
import handler from '../../api/join.js';

// The tests anyone may take from a link. Nobody is signed in, so what
// matters is what never goes out, and what cannot be asked for.

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const Q = [
  { id: 'q1', test_id: T1, question_text: 'One?', options: [{ text: 'a' }, { text: 'b', correct: true }], explanation: 'Because b.', points: 1 },
  { id: 'q2', test_id: T1, question_text: 'Two?', options: [{ text: 'a', correct: true }, { text: 'b', correct: true }, { text: 'c' }], explanation: null, points: 2 },
  { id: 'q3', test_id: T1, question_text: 'Write.', options: [], points: 5 },
];
const test = (o = {}) => ({ id: T1, title: 'Lecture 1', is_active: true, time_limit_min: null, ...o });

function world(over = {}) {
  configureSupabaseMock({ results: {
    'teachers.select': { data: { id: 'vet', display_name: 'Vet Med', is_active: true }, error: null },
    'courses.select': { data: [{ id: 'c1', title: 'Internal Medicine' }], error: null },
    'practice_tests.select': { data: [test()], error: null },
    'test_questions.select': { data: Q, error: null },
    ...over,
  } });
}
const get = async (query) => { const res = makeRes(); await handler(makeReq({ method: 'GET', token: null, query }), res); return res; };
const post = async (body) => { const res = makeRes(); await handler(makeReq({ token: null, body: { flow: 'open-tests', ...body } }), res); return res; };

beforeEach(() => { resetSupabaseMock(); world(); });

describe('tests open to anyone', () => {
  it('lists the tests with no one signed in', async () => {
    const res = await get({ open: 'internal-medicine' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ course: 'Internal Medicine', tests: [{ id: T1, title: 'Lecture 1', minutes: null, questions: 2 }] });
  });

  it('never sends which option is right, or the explanation, with the questions', async () => {
    const res = await get({ open: 'internal-medicine', test: T1 });
    expect(res.body.questions.map(q => q.id)).toEqual(['q1', 'q2']);
    expect(res.body.questions[1].answers).toBe(2);
    expect(JSON.stringify(res.body)).not.toMatch(/correct|explanation|Because/);
  });

  it('opens nothing that is not written down', async () => {
    for (const open of ['psychology', 'vet-med', 'constructor', '__proto__', ['internal-medicine']]) {
      expect((await get({ open })).statusCode, String(open)).toBe(404);
    }
    expect(getSupabaseCalls()).toEqual([]);
  });

  it('asks only for the one space and course', async () => {
    await get({ open: 'internal-medicine', test: T1 });
    const filters = JSON.stringify(getSupabaseCalls().map(c => [c.table, c.filters]));
    for (const v of ['vet-med', 'Internal Medicine', '"vet"', '"c1"']) expect(filters).toContain(v);
  });

  it('refuses a test that is not one of the course’s', async () => {
    expect((await get({ open: 'internal-medicine', test: T2 })).statusCode).toBe(404);
    expect((await post({ open: 'internal-medicine', test: T2, answers: {} })).statusCode).toBe(404);
    expect(getSupabaseCalls('test_questions.select')).toEqual([]);
  });

  it('keeps a test shut outside its dates, or done in class', async () => {
    for (const t of [test({ open_at: '2999-01-01' }), test({ close_at: '2001-01-01' }), test({ is_offline: true }), test({ is_active: false })]) {
      world({ 'practice_tests.select': { data: [t], error: null } });
      expect((await get({ open: 'internal-medicine' })).body.tests).toEqual([]);
      expect((await get({ open: 'internal-medicine', test: T1 })).statusCode).toBe(404);
    }
  });

  it('opens neither of two courses with the same name', async () => {
    world({ 'courses.select': { data: [{ id: 'c1' }, { id: 'c2' }], error: null } });
    expect((await get({ open: 'internal-medicine' })).statusCode).toBe(404);
  });

  it('marks all the right options and no others, and saves nothing', async () => {
    const res = await post({ open: 'internal-medicine', test: T1, answers: { q1: [1], q2: [0] } });
    expect(res.body).toMatchObject({ score: 1, max: 3 });
    expect(res.body.questions[0]).toEqual({ id: 'q1', correct: true, right: [1], explanation: 'Because b.' });
    expect((await post({ open: 'internal-medicine', test: T1, answers: { q1: [1], q2: [1, 0] } })).body.score).toBe(3);
    expect(getSupabaseCalls().every(c => c.op === 'select')).toBe(true);
  });

  it('survives nonsense for answers', async () => {
    for (const answers of [null, 'x', [], { q1: 'b' }, { q1: [99, -1, 'z', null] }]) {
      expect((await post({ open: 'internal-medicine', test: T1, answers })).body.score).toBe(0);
    }
  });
});
