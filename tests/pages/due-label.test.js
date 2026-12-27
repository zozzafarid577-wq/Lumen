import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// js/ui.js is a browser script, so the one function is lifted out of it.
const src = readFileSync(new URL('../../js/ui.js', import.meta.url), 'utf8');
const dueLabel = vm.runInNewContext(`(${src.match(/function dueLabel[\s\S]*?\n}/)[0]})`);
const now = new Date(2026, 11, 27, 18, 0);
const at = (...d) => new Date(...d).toISOString();

it('says when work is due in plain words', () => {
  expect(dueLabel(at(2026, 11, 27, 23, 59), now)).toBe('Due today, 23:59');
  expect(dueLabel(at(2026, 11, 28, 8, 5), now)).toBe('Due tomorrow, 08:05');
  expect(dueLabel(at(2027, 0, 1, 23, 59), now)).toBe('Due Fri 1 Jan, 23:59');
  expect(dueLabel(at(2026, 11, 27, 9, 0), now)).toBe('Was due today, 09:00');
  expect(dueLabel(at(2026, 11, 26, 23, 59), now)).toBe('Was due yesterday');
  expect(dueLabel(at(2026, 11, 24, 23, 59), now)).toBe('Was due Thu 24 Dec');
  expect(dueLabel(null, now)).toBe('');
});

it('knows a written paper is still waiting for its mark', () => {
  const waiting = vm.runInNewContext(`(${src.match(/function notMarkedYet.*}/)[0]})`);
  expect(waiting({ percentage: 0, marking: 'awaiting_teacher' })).toBe(true);
  expect(waiting({ percentage: 0, marking: 'pending' })).toBe(true);
  expect(waiting({ percentage: 0, marking: 'graded' })).toBe(false);
  expect(waiting({ percentage: 84, marking: null })).toBe(false);
});
