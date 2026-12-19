import { describe, it, expect, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => import('../helpers/supabase-mock.js'));
import { resultText, weeklyText, dailyText, telegramSend, linkedStudents } from '../../api/_lib/telegram.js';
import { cleanCard } from '../../api/_lib/summary.js';

describe('the Telegram messages', () => {
  it('escapes names so they cannot break the message', () => {
    expect(resultText({ student: 'A <b>', test: 'Q&A', shown: '9/10', passed: true, space: 'S' })).toContain('A &lt;b&gt;');
  });
  it('names the weakest unit as the focus', () => {
    const t = weeklyText({ studentName: 'Sara', weekLabel: 'x', week: { tests: 2, average: 70 }, units: [
      { title: 'Cells', pct: 90, level: 'strong' }, { title: 'Genetics', pct: 55, level: 'weak' }] });
    expect(t).toContain('يحتاج تركيز الأسبوع القادم: <b>Genetics</b>');
  });
  it('lists the missed homework on the daily one', () => {
    expect(dailyText({ studentName: 'S', dayLabel: 'Monday', tests: [], lessons: 0, homeworkDue: 1, homeworkDone: 0, missed: ['Sheet 3'] })).toContain('لم يتم تسليم: Sheet 3');
  });
  it('sends nothing and fails nothing when the bot cannot be reached', async () => {
    expect(await telegramSend([{ student_id: 'x', html: 'hi', key: 'k' }])).toBe(0);
    expect((await linkedStudents('t')).size).toBe(0);
  });
});

describe('a summary card', () => {
  it('keeps every field, trimmed, whatever comes back', () => {
    const c = cleanCard({ summary: '  Hi ', key_points: ['a', '', 7], key_terms: [{ term: 'x', meaning: 'y' }, { meaning: 'no term' }] });
    expect(c).toEqual({ summary: 'Hi', key_points: ['a', '7'], key_terms: [{ term: 'x', meaning: 'y' }], examples: [], homework: '', remember: '' });
  });
});
