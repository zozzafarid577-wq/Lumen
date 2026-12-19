// Parents on Telegram, from this site's side.
//
// The bot, the linked chats and the sending all live on Cloudflare
// (cloudflare/meetings/src/extras.js). This file writes the messages and
// hands them over: the worker checks it is talking to Lumen's server by
// the Supabase service key, and sends each message's key only once.

const WORKER = 'https://lumen-meetings.gigiimofarid.workers.dev';

async function worker(path, body) {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key || process.env.LUMEN_NO_TELEGRAM) return null;
  try {
    const r = await fetch(WORKER + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) { console.warn('telegram worker', path, r.status); return null; }
    return await r.json();
  } catch (err) {
    console.warn('telegram worker', path, err.message);
    return null;
  }
}

// The students of a space with a parent linked on Telegram (a Set; empty
// while the bot is not set up).
export async function linkedStudents(teacherId) {
  const out = await worker('/telegram/linked', { teacher_id: teacherId });
  return new Set(out?.students || []);
}

// [{ student_id, html, key }] → how many went.
export async function telegramSend(messages) {
  if (!messages.length) return 0;
  const out = await worker('/telegram/notify', { messages });
  return (out?.results || []).reduce((t, r) => t + (r.sent || 0), 0);
}

export const escTg = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function resultText({ student, test, shown, passed, passMark, space }) {
  return `${passed ? '✅' : '📝'} <b>${escTg(student)}</b> finished <b>${escTg(test)}</b>\n`
    + `Mark: <b>${escTg(shown)}</b> — ${passed ? 'passed' : 'did not pass'}${passMark != null ? ` (pass mark ${escTg(passMark)}%)` : ''}\n\n`
    + `<i>${escTg(space)} · Lumen</i>`;
}

const markOf = (t) => t.score != null && t.maxScore != null ? `${t.score}/${t.maxScore}` : t.pct != null ? `${t.pct}%` : '—';

export function dailyText({ studentName, spaceName, dayLabel, tests, lessons, homeworkDue, homeworkDone, missed }) {
  const lines = [`📅 <b>${escTg(studentName)}</b> — ${escTg(dayLabel)}`, ''];
  if (tests.length) { lines.push('<b>Tests</b>'); tests.forEach(t => lines.push(`${t.passed ? '✅' : '❌'} ${escTg(t.title)}: ${escTg(markOf(t))}`)); lines.push(''); }
  if (lessons) lines.push(`📖 Lessons finished: ${lessons}`);
  if (homeworkDue) lines.push(`📝 Homework handed in: ${homeworkDone} of ${homeworkDue}`);
  if (missed?.length) lines.push(`⚠️ Not handed in: ${missed.map(escTg).join(', ')}`);
  lines.push('', `<i>${escTg(spaceName || 'Lumen')}</i>`);
  return lines.join('\n');
}

export function weeklyText({ studentName, spaceName, weekLabel, week, units }) {
  const lines = [`📊 <b>${escTg(studentName)}</b> — week of ${escTg(weekLabel)}`, ''];
  lines.push(`Tests: ${week.tests}${week.average != null ? ` · average ${week.average}%` : ''}`);
  if (week.lessons) lines.push(`Lessons finished: ${week.lessons}`);
  if (week.homeworkDue) lines.push(`Homework handed in: ${week.homeworkDone} of ${week.homeworkDue}`);
  if (week.missed?.length) lines.push(`⚠️ Not handed in: ${week.missed.map(escTg).join(', ')}`);
  if (units?.length) {
    const icon = { strong: '🟢', getting: '🟡', weak: '🔴' };
    lines.push('', '<b>By unit</b>');
    units.forEach(u => lines.push(`${icon[u.level] || '•'} ${escTg(u.title)}: ${u.pct}%`));
    const weakest = [...units].sort((a, b) => a.pct - b.pct)[0];
    if (weakest && weakest.pct < 75) lines.push('', `Focus next week: <b>${escTg(weakest.title)}</b>`);
  }
  lines.push('', `<i>${escTg(spaceName || 'Lumen')}</i>`);
  return lines.join('\n');
}

// A student's own Telegram link for their parent, asked with the student's
// sign-in (the results email carries it). Null while the bot is not set up.
export async function ownLink(userToken) {
  if (!userToken || process.env.LUMEN_NO_TELEGRAM) return null;
  try {
    const r = await fetch(WORKER + '/telegram/link', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: '{}', signal: AbortSignal.timeout(8_000),
    });
    const out = await r.json().catch(() => ({}));
    return r.ok && out.ready ? out.link : null;
  } catch (_) { return null; }
}
