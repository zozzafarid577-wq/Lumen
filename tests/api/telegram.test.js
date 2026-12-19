import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => import('../helpers/supabase-mock.js'));
import { linkCode, readCode, resultText, weeklyText } from '../../api/_lib/telegram.js';
import { cleanCard } from '../../api/_lib/summary.js';

const ID = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';

beforeEach(() => { process.env.TELEGRAM_BOT_TOKEN = '123:abc'; });

describe('a parent’s Telegram link', () => {
  it('fits Telegram’s start code and reads back as the student', () => {
    const code = linkCode(ID);
    expect(code).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(readCode(code)).toBe(ID);
  });
  it('refuses a code for another child or a changed signature', () => {
    const code = linkCode(ID);
    const other = 'aaaaaaaa' + code.slice(8);
    expect(readCode(other)).toBeNull();
    expect(readCode(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(readCode('nonsense')).toBeNull();
  });
  it('changes when the bot token changes', () => {
    const code = linkCode(ID);
    process.env.TELEGRAM_BOT_TOKEN = '999:other';
    expect(readCode(code)).toBeNull();
  });
});

describe('the messages', () => {
  it('escapes names so they cannot break the message', () => {
    expect(resultText({ student: 'A <b>', test: 'Q&A', shown: '9/10', passed: true, space: 'S' })).toContain('A &lt;b&gt;');
  });
  it('names the weakest unit as the focus', () => {
    const t = weeklyText({ studentName: 'Sara', weekLabel: 'x', week: { tests: 2, average: 70 }, units: [
      { title: 'Cells', pct: 90, level: 'strong' }, { title: 'Genetics', pct: 55, level: 'weak' }] });
    expect(t).toContain('Focus next week: <b>Genetics</b>');
  });
});

describe('a summary card', () => {
  it('keeps every field, trimmed, whatever comes back', () => {
    const c = cleanCard({ summary: '  Hi ', key_points: ['a', '', 7], key_terms: [{ term: 'x', meaning: 'y' }, { meaning: 'no term' }] });
    expect(c).toEqual({ summary: 'Hi', key_points: ['a', '7'], key_terms: [{ term: 'x', meaning: 'y' }], examples: [], homework: '', remember: '' });
  });
});
