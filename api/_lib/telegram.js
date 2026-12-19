import { createHmac, timingSafeEqual } from 'node:crypto';
import { admin } from './supabase.js';

// Parents on Telegram: the same news Lumen emails them, as a chat message.
//
// Telegram's Bot API is free. The bot is made once with @BotFather and
// its token saved on Vercel as TELEGRAM_BOT_TOKEN; nothing else to set.
//
// Linking: every student has a link, t.me/<bot>?start=<code>, where the
// code is the student's id signed with a key made from the bot token, so
// nobody can make a link for another child. The parent opens it and
// presses Start; Telegram sends "/start <code>" to the webhook
// (api/health.js?task=telegram), which checks the signature and keeps the
// chat in parent_telegram (v27). "/stop" unlinks that chat. A parent can
// link more than one child, and a child more than one parent.
//
// Sending: telegramParents(studentId, text) — to every linked chat. A
// parent who blocked the bot is unlinked on the first refused message.

const token = () => (process.env.TELEGRAM_BOT_TOKEN || '').trim();
export const telegramReady = () => !!token();

const key = (what) => createHmac('sha256', 'lumen-telegram').update(`${what}:${token()}`).digest();

// The secret Telegram repeats in a header on every webhook call.
export const webhookSecret = () => key('webhook').toString('hex').slice(0, 48);

// 32 hex characters of the id, then 16 of signature: 48, inside
// Telegram's 64-character limit for a start code.
export function linkCode(studentId) {
  const hex = String(studentId).replace(/-/g, '').toLowerCase();
  const sig = createHmac('sha256', key('link')).update(hex).digest('base64url').slice(0, 16);
  return hex + sig;
}
export function readCode(code) {
  const m = /^([0-9a-f]{32})([A-Za-z0-9_-]{16})$/.exec(String(code || ''));
  if (!m) return null;
  const want = Buffer.from(linkCode(m[1]).slice(32));
  if (!timingSafeEqual(want, Buffer.from(m[2]))) return null;
  const h = m[1];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function tg(method, params = {}) {
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) { const e = new Error(data.description || `Telegram ${method} failed`); e.code = data.error_code; throw e; }
  return data.result;
}

let botName = null;
async function botUsername() {
  if (!botName) botName = (await tg('getMe')).username;
  return botName;
}

export async function parentLink(studentId) {
  if (!telegramReady()) return null;
  return `https://t.me/${await botUsername()}?start=${linkCode(studentId)}`;
}

const site = () => (process.env.PUBLIC_URL || 'https://lumenlearn.site').replace(/\/$/, '');

// Points Telegram at this site. Safe to call any number of times.
export async function setupWebhook() {
  if (!telegramReady()) return { ready: false };
  const url = `${site()}/api/health?task=telegram`;
  await tg('setWebhook', { url, secret_token: webhookSecret(), allowed_updates: ['message'], drop_pending_updates: false });
  return { ready: true, bot: await botUsername(), url };
}

export const escTg = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function say(chatId, html) {
  return tg('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true });
}

// One update from Telegram. Always answers 200 so Telegram does not retry.
export async function handleUpdate(req) {
  const given = String(req.headers?.['x-telegram-bot-api-secret-token'] || '');
  const want = webhookSecret();
  if (!telegramReady() || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) return { ignored: true };

  const msg = req.body?.message;
  const chatId = msg?.chat?.id;
  const text = String(msg?.text || '').trim();
  if (!chatId || msg.chat.type !== 'private') return { ignored: true };

  if (/^\/stop\b/i.test(text)) {
    await admin.from('parent_telegram').delete().eq('chat_id', chatId);
    await say(chatId, 'You will not get messages from Lumen here any more. Open your child’s link again to start again.');
    return { stopped: true };
  }

  const m = /^\/start(?:\s+(\S+))?/i.exec(text);
  const studentId = m?.[1] ? readCode(m[1]) : null;
  if (!studentId) {
    await say(chatId, 'Hello! To get your child’s results here, open the Telegram link from Lumen (in their results email, or from their teacher).');
    return { help: true };
  }
  const { data: student } = await admin.from('profiles')
    .select('id, full_name, teacher_id, role, teachers(display_name)').eq('id', studentId).maybeSingle();
  if (!student || student.role !== 'student') {
    await say(chatId, 'That link is not working any more. Ask the teacher for a new one.');
    return { bad: true };
  }
  const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').slice(0, 120) || null;
  const { error } = await admin.from('parent_telegram')
    .upsert({ chat_id: chatId, student_id: student.id, teacher_id: student.teacher_id, name }, { onConflict: 'chat_id,student_id' });
  if (error) { console.error('telegram link failed:', error.message); await say(chatId, 'Something went wrong. Please try the link again in a minute.'); return { error: error.message }; }
  await say(chatId, `✅ Connected. You will get <b>${escTg(student.full_name)}</b>’s results and reports from ${escTg(student.teachers?.display_name || 'Lumen')} here.\n\nSend /stop at any time to stop.`);
  return { linked: true };
}

// The chats linked to each student of a space: Map(studentId → [chatId]).
export async function chatsOf(teacherId) {
  const out = new Map();
  if (!telegramReady()) return out;
  const { data, error } = await admin.from('parent_telegram').select('chat_id, student_id').eq('teacher_id', teacherId);
  if (error) return out;              // v27 not run yet: nobody is linked
  for (const r of data || []) { if (!out.has(r.student_id)) out.set(r.student_id, []); out.get(r.student_id).push(r.chat_id); }
  return out;
}

async function sendChats(chats, html) {
  let sent = 0;
  for (const chatId of chats) {
    try { await say(chatId, html); sent++; }
    catch (err) {
      // Blocked the bot, or deleted their account: stop trying.
      if (err.code === 403) await admin.from('parent_telegram').delete().eq('chat_id', chatId);
      else console.warn('telegram send failed:', err.message);
    }
  }
  return sent;
}

export async function telegramParents(studentId, html, chats = null) {
  if (!telegramReady()) return 0;
  let list = chats;
  if (!list) {
    const { data, error } = await admin.from('parent_telegram').select('chat_id').eq('student_id', studentId);
    if (error) return 0;
    list = (data || []).map(r => r.chat_id);
  }
  return list.length ? sendChats(list, html) : 0;
}

// The messages themselves, as Telegram HTML.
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
