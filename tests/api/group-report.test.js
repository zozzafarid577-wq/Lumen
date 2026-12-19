import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => import('../helpers/supabase-mock.js'));

import ExcelJS from 'exceljs';
import { resetSupabaseMock, configureSupabaseMock, getSupabaseCalls } from '../helpers/supabase-mock.js';
import { buildReport, cairoDay, daysSinceLastSession, runGroupReports, reportEmail, testLabel } from '../../api/_lib/group-report.js';

beforeEach(() => resetSupabaseMock());

const GROUP = { id: 'g-1', name: 'Sunday 4pm', days: [0, 3], start_time: '16:00:00', course_id: 'c-1', teacher_id: 'teacher-1', courses: { title: 'Senior 2' } };

describe('when a group last met', () => {
  it('looks back to the group’s previous day, not always a week', () => {
    // Meets Sunday (0) and Wednesday (3): the Wednesday class reaches back to Sunday.
    expect(daysSinceLastSession([0, 3], 3)).toBe(3);
    // and the Sunday class back to Wednesday.
    expect(daysSinceLastSession([0, 3], 0)).toBe(4);
    // A once-a-week group gets the whole week.
    expect(daysSinceLastSession([5], 5)).toBe(7);
  });

  it('reads the day in Egypt, not in UTC', () => {
    // 23:30 UTC on a Saturday is already Sunday morning in Cairo.
    expect(cairoDay(new Date('2026-10-10T23:30:00Z'))).toEqual({ iso: '2026-10-11', dow: 0 });
  });
});

function world({ attempts, assignments = [] }) {
  configureSupabaseMock({
    results: {
      'test_assignments.select': { data: assignments, error: null },
      'enrollments.select': { data: [
        { student_id: 's-1', profiles: { full_name: 'Amira', is_active: true } },
        { student_id: 's-2', profiles: { full_name: 'Belal', is_active: true } },
      ], error: null },
      'test_attempts.select': { data: attempts, error: null },
    },
  });
}

describe('the marks sheet', () => {
  it('has a row per student, a column per test, and each student’s best mark', async () => {
    world({ attempts: [
      { student_id: 's-1', test_id: 't-1', score: 12, max_score: 20, percentage: 60, passed: true, completed_at: '2026-10-05T10:00:00Z', practice_tests: { title: 'Unit 1 - Lesson 1', course_id: 'c-1', test_sections: { name: 'Vocabulary' } } },
      { student_id: 's-1', test_id: 't-1', score: 18, max_score: 20, percentage: 90, passed: true, completed_at: '2026-10-06T10:00:00Z', practice_tests: { title: 'Unit 1 - Lesson 1', course_id: 'c-1', test_sections: { name: 'Vocabulary' } } },
      { student_id: 's-1', test_id: 't-2', score: 7, max_score: 10, percentage: 70, passed: true, completed_at: '2026-10-06T11:00:00Z', practice_tests: { title: 'Paper quiz', course_id: 'c-1', is_offline: true } },
      // Another course's test: not this group's business.
      { student_id: 's-2', test_id: 't-9', score: 1, max_score: 1, percentage: 100, passed: true, completed_at: '2026-10-06T11:00:00Z', practice_tests: { title: 'Elsewhere', course_id: 'c-9' } },
    ] });

    const r = await buildReport(GROUP, new Date('2026-10-04T00:00:00Z'), new Date('2026-10-07T00:00:00Z'));
    expect(r).toMatchObject({ students: 2, tests: 2, attempts: 3, nobody: ['Belal'] });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.base64, 'base64'));
    const rows = wb.getWorksheet('Marks').getSheetValues().filter(Boolean).map(v => v.slice(1));
    expect(rows[0]).toEqual(['Student', 'Unit 1 - Lesson 1 (Vocabulary)', 'Paper quiz — in class', 'Tests done']);
    expect(rows[1]).toEqual(['Amira', '18/20', '7/10', 2]);
    expect(rows[2]).toEqual(['Belal', '—', '—', 0]);
  });
});

describe('homework', () => {
  const HW = { title: 'Unit 4 - Lesson 1', course_id: 'c-1', test_sections: { name: 'Grammar' }, lessons: { title: 'Lesson 1' } };
  it('lists every student as done or not done, with the mark, and names the lesson', async () => {
    world({
      assignments: [
        { test_id: 't-5', group_id: 'g-1', due_at: '2026-10-06T21:59:00Z', created_at: '2026-10-04T08:00:00Z', practice_tests: HW },
        // Set to another group: not this group's homework.
        { test_id: 't-6', group_id: 'g-2', due_at: '2026-10-06T21:59:00Z', created_at: '2026-10-04T08:00:00Z', practice_tests: { title: 'Other' } },
      ],
      attempts: [
        { student_id: 's-1', test_id: 't-5', score: 9, max_score: 10, percentage: 90, passed: true, completed_at: '2026-10-05T10:00:00Z', practice_tests: { ...HW } },
      ],
    });
    const r = await buildReport(GROUP, new Date('2026-10-04T00:00:00Z'), new Date('2026-10-07T00:00:00Z'));
    expect(r.homework).toHaveLength(1);
    expect(r.homework[0].title).toBe('Unit 4 - Lesson 1 (Grammar)');
    expect(r.homework[0].students).toEqual([
      { name: 'Amira', done: true, mark: '9/10', passed: true },
      { name: 'Belal', done: false, mark: null, passed: false },
    ]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.base64, 'base64'));
    const rows = wb.getWorksheet('Homework').getSheetValues().filter(Boolean).map(v => v.slice(1));
    expect(rows).toEqual([['Student', 'Unit 4 - Lesson 1 (Grammar)'], ['Amira', 'Done 9/10'], ['Belal', 'Not done']]);

    const html = reportEmail({ group: GROUP, when: 'Wednesday at 16:00', from: new Date('2026-10-04T00:00:00Z'), report: r });
    expect(html).toContain('Not done');
    expect(html).toContain('Unit 4 - Lesson 1 (Grammar)');   // the mark is named, not just a number
  });

  it('adds the lesson to a test title that does not say it', () => {
    expect(testLabel({ title: 'Quiz 3', lessons: { title: 'Lesson 3 & 4' }, test_sections: { name: 'Vocabulary' } })).toBe('Quiz 3 — Lesson 3 & 4 (Vocabulary)');
  });
});

describe('the evening run (9 pm Cairo, the night before class)', () => {
  // Friday 9 pm in Cairo; a Saturday group's class is tomorrow.
  const FRIDAY_9PM = new Date('2026-10-09T19:00:00Z');
  it('uses a key of its own for the day of the class', async () => {
    configureSupabaseMock({
      results: {
        'groups.select': { data: [{ ...GROUP, days: [6] }], error: null },
        'notify_log.insert': { data: null, error: { message: 'duplicate key' } },
      },
    });
    await runGroupReports(FRIDAY_9PM);
    expect(getSupabaseCalls('notify_log.insert')[0]).toMatchObject({ payload: { key: `group-report-day:${GROUP.id}:2026-10-10` } });
  });

  it('sends nothing twice for the same group and class', async () => {
    configureSupabaseMock({
      results: {
        'groups.select': { data: [{ ...GROUP, days: [6] }], error: null },
        // The key is already there: this class's report went out.
        'notify_log.insert': { data: null, error: { message: 'duplicate key' } },
      },
    });
    const out = await runGroupReports(FRIDAY_9PM);
    expect(out).toEqual({ groups: 1, sent: 0 });
    expect(getSupabaseCalls('enrollments.select')).toHaveLength(0);
  });

  it('only looks at groups that meet tomorrow', async () => {
    configureSupabaseMock({
      results: {
        // Friday's own class has been and gone; Sunday's is two days off.
        'groups.select': { data: [{ ...GROUP, days: [5, 0] }], error: null },
      },
    });
    const out = await runGroupReports(FRIDAY_9PM);
    expect(out).toEqual({ groups: 0, sent: 0 });
  });
});

describe('the trial send', () => {
  it('goes only to the inbox it is given, and records nothing', async () => {
    const { runGroupReportTest } = await import('../../api/_lib/group-report.js');
    configureSupabaseMock({
      results: {
        'groups.select': { data: [{ ...GROUP, days: [0] }], error: null },
        'enrollments.select': { data: [], error: null },
      },
    });
    const out = await runGroupReportTest('teacher-1', 'lumen@example.com', new Date('2026-10-10T05:00:00Z'));
    expect(out.to).toBe('lumen@example.com');
    expect(out.groups).toHaveLength(1);
    expect(getSupabaseCalls('notify_log.insert')).toHaveLength(0);
  });
});

describe('sending a group’s marks now', () => {
  it('refuses a group that belongs to another teacher', async () => {
    const { sendGroupReportNow } = await import('../../api/_lib/group-report.js');
    configureSupabaseMock({ results: { 'groups.select': { data: { ...GROUP, teacher_id: 'teacher-2' }, error: null } } });
    const out = await sendGroupReportNow('g-1', 'teacher-1');
    expect(out.error).toMatch(/not found/);
    expect(getSupabaseCalls('enrollments.select')).toHaveLength(0);
  });
});

describe('who gets a group’s report', () => {
  it('goes to the teacher named on the group, not the space’s login', async () => {
    const { sendGroupReportNow } = await import('../../api/_lib/group-report.js');
    process.env.BREVO_API_KEY = ''; // no mail provider in tests: the attempt is reported, not made
    configureSupabaseMock({
      results: {
        // The group itself (by id), then every group row for the address list.
        'groups.select': (call) => {
          const row = { ...GROUP, teacher_name: 'Ms. Abeer', teacher_email: 'abeer@example.com' };
          return { data: call.filters?.id ? row : [row], error: null };
        },
        'enrollments.select': { data: [], error: null },
      },
    });
    const out = await sendGroupReportNow('g-1', 'teacher-1');
    expect(out.sent.map(x => x.to)).toEqual(['abeer@example.com']);
    // Assistants ticked for emails are looked up; the login account is not.
    expect(getSupabaseCalls('profiles.select').every(c => c.filters.role === 'assistant')).toBe(true);
  });
});

describe('teacher and assistants', () => {
  it('sends the group report to the teacher and every assistant listed', async () => {
    const { sendGroupReportNow } = await import('../../api/_lib/group-report.js');
    process.env.BREVO_API_KEY = '';
    configureSupabaseMock({
      results: {
        // The group itself (by id), then every group row for the address list.
        'groups.select': (call) => {
          const row = { ...GROUP, teacher_name: 'Ms. Abeer', teacher_email: 'abeer@example.com, helper@example.com' };
          return { data: call.filters?.id ? row : [row], error: null };
        },
        'enrollments.select': { data: [], error: null },
      },
    });
    const out = await sendGroupReportNow('g-1', 'teacher-1');
    expect(out.sent.map(x => x.to)).toEqual(['abeer@example.com', 'helper@example.com']);
  });
});

describe('one email, however it is sent', () => {
  it('the button sends what the morning of class will send', async () => {
    const { groupEmail } = await import('../../api/_lib/group-report.js');
    configureSupabaseMock({ results: { 'enrollments.select': { data: [], error: null } } });
    // Saturday in Cairo; the group meets Sunday and Wednesday.
    const before = await groupEmail(GROUP, new Date('2026-10-10T15:00:00Z'));
    const onTheDay = await groupEmail(GROUP, new Date('2026-10-11T05:00:00Z'));
    expect(before.email.subject).toBe('Sunday 4pm (Senior 2) — marks for tomorrow, Sunday at 16:00');
    expect(onTheDay.email.subject).toBe('Sunday 4pm (Senior 2) — marks for today, Sunday at 16:00');
    // Both cover everything since Wednesday's class.
    expect(before.from.toISOString()).toBe(onTheDay.from.toISOString());
    expect(cairoDay(before.from).iso).toBe('2026-10-07');
  });
});
