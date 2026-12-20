// Summary notes and parents on Telegram, on Cloudflare (D1 "lumen-meetings").
//
// /notes      a card a teacher posts to a group after a session. Claude
//             writes it on the site (api/_lib/summary.js, where the AI key
//             lives); the card itself is kept here.
//               GET    /notes            staff: all of the space's; student: their own group's
//               POST   /notes            staff: { title, card, targets: [{ course_id, group_id, course_title, group_name }] }
//               PATCH  /notes/:id        staff: { is_active }
//               DELETE /notes/:id        staff
//
// /telegram   a free Telegram bot (made with @BotFather; its token is the
//             secret TELEGRAM_BOT_TOKEN). Each student has a link,
//             t.me/<bot>?start=<code>, the code being the student's id
//             signed with a key made from the token. The parent presses
//             Start, Telegram tells /telegram/webhook, and the chat is kept
//             in parent_telegram. "/stop" unlinks it.
//               GET  /telegram/setup     points Telegram at the webhook (safe any time)
//               GET  /telegram/status    staff: { ready, bot, linked } for the Integrations page
//               POST /telegram/webhook   Telegram, with its secret header
//               POST /telegram/link      signed in: staff { student_id }, a student their own
//               POST /telegram/linked    the site's server: { teacher_id } → students with a parent linked
//               POST /telegram/notify    the site's server: { messages: [{ student_id, html, key }] }
//             The server calls are signed in with Lumen's Supabase service
//             key, which this worker checks with Supabase and never keeps.

import { dailyText, weeklyText } from '../../../api/_lib/telegram.js';

export function extras({ HttpError, json, whoIs, supa, isStaff, bearer, checkPlace }) {
  const now = () => new Date().toISOString();
  const enc = (s) => new TextEncoder().encode(s);
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  // ── Summary notes ───────────────────────────────────────────────
  const str = (v, n) => String(v || '').trim().slice(0, n);
  const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => str(x, len)).filter(Boolean).slice(0, n);
  function cleanCard(c = {}) {
    // A class report: what was done, the homework, the next exam, who was away.
    if (c.kind === 'report') {
      const at = new Date(c.class_at);
      return {
        kind: 'report',
        class_at: isNaN(at) ? now() : at.toISOString(),
        classwork: list(c.classwork, 20, 300),
        homework_list: list(c.homework_list, 20, 300),
        exam: list(c.exam, 10, 300),
        absent: list(c.absent, 100, 80),
        notes: str(c.notes, 800),
      };
    }
    return {
      summary: str(c.summary, 2000),
      key_points: list(c.key_points, 20, 400),
      key_terms: (Array.isArray(c.key_terms) ? c.key_terms : [])
        .map(t => ({ term: str(t?.term, 120), meaning: str(t?.meaning, 400) })).filter(t => t.term).slice(0, 20),
      examples: list(c.examples, 10, 800),
      homework: str(c.homework, 800),
      remember: str(c.remember, 300),
    };
  }
  const shape = (r) => ({
    id: r.id, title: r.title, card: JSON.parse(r.card || '{}'), is_active: !!r.is_active, created_at: r.created_at,
    course_id: r.course_id, group_id: r.group_id,
    courses: { title: r.course_title || '' }, groups: r.group_id ? { name: r.group_name || '' } : null,
  });

  async function notesRoute(req, env, parts) {
    const token = bearer(req);
    const me = await whoIs(env, token);
    if (me.role === 'guest') throw new HttpError(403, 'Sign in to Lumen to see that.');
    const id = parts[1];

    if (!id && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM summary_notes WHERE teacher_id = ? ORDER BY created_at DESC LIMIT 200')
        .bind(me.teacherId).all();
      const rows = isStaff(me) ? results : results.filter(n => n.is_active
        && me.enrolments.some(e => e.course_id === n.course_id && (!n.group_id || e.group_id === n.group_id)));
      return json({ notes: rows.slice(0, 100).map(shape) });
    }
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    const body = ['POST', 'PATCH'].includes(req.method) ? await req.json().catch(() => ({})) : {};

    if (!id && req.method === 'POST') {
      const title = str(body.title, 160) || (body.card?.kind === 'report' ? 'Class report' : 'Lesson summary');
      const card = JSON.stringify(cleanCard(body.card));
      const targets = (Array.isArray(body.targets) ? body.targets : []).slice(0, 30);
      if (!targets.length) throw new HttpError(400, 'Choose at least one group.');
      const rows = [];
      for (const t of targets) {
        const place = { course_id: String(t.course_id || ''), group_id: t.group_id ? String(t.group_id) : null };
        if (!place.course_id) throw new HttpError(400, 'Choose a course.');
        await checkPlace(env, token, me, place);
        rows.push({ id: crypto.randomUUID(), ...place, course_title: str(t.course_title, 160), group_name: str(t.group_name, 160) });
      }
      const at = now();
      await env.DB.batch(rows.map(r => env.DB.prepare(`INSERT INTO summary_notes
        (id, teacher_id, course_id, group_id, course_title, group_name, title, card, is_active, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
        .bind(r.id, me.teacherId, r.course_id, r.group_id, r.course_title, r.group_name, title, card, me.id, at)));
      return json({ posted: rows.length }, 201);
    }

    const n = id && await env.DB.prepare('SELECT id FROM summary_notes WHERE id = ? AND teacher_id = ?').bind(id, me.teacherId).first();
    if (!n) throw new HttpError(404, 'That summary was not found.');
    if (req.method === 'PATCH') {
      await env.DB.prepare('UPDATE summary_notes SET is_active = ? WHERE id = ?').bind(body.is_active ? 1 : 0, id).run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM summary_notes WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }

  // ── Telegram ────────────────────────────────────────────────────
  const tgToken = (env) => String(env.TELEGRAM_BOT_TOKEN || '').trim();
  async function hmac(env, what, data) {
    const k = await crypto.subtle.importKey('raw', enc(`lumen-telegram:${what}:${tgToken(env)}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc(data)));
  }
  const webhookSecret = async (env) => [...await hmac(env, 'webhook', 'secret')].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
  const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

  // 32 hex of the student id + 16 of signature: inside Telegram's 64.
  async function linkCode(env, studentId) {
    const hex = String(studentId).replace(/-/g, '').toLowerCase();
    return hex + b64u(await hmac(env, 'link', hex)).slice(0, 16);
  }
  async function readCode(env, code) {
    const m = /^([0-9a-f]{32})([A-Za-z0-9_-]{16})$/.exec(String(code || ''));
    if (!m || !same((await linkCode(env, m[1])).slice(32), m[2])) return null;
    const h = m[1];
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  async function tg(env, method, params = {}) {
    const r = await fetch(`https://api.telegram.org/bot${tgToken(env)}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
    });
    const data = await r.json().catch(() => ({}));
    if (!data.ok) { const e = new Error(data.description || `Telegram ${method} failed`); e.code = data.error_code; throw e; }
    return data.result;
  }
  let botName = null;
  const botUsername = async (env) => (botName ||= (await tg(env, 'getMe')).username);
  const escTg = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const say = (env, chatId, html) => tg(env, 'sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true });

  // The site's own server, proven by Lumen's service key: Supabase only
  // lets that key list users. Checked once per key per worker.
  const servers = new Set();
  async function fromServer(req, env) {
    const key = bearer(req);
    if (!key) return false;
    const digest = b64u(await crypto.subtle.digest('SHA-256', enc(key)));
    if (servers.has(digest)) return true;
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) return false;
    servers.add(digest);
    return true;
  }

  async function sendChats(env, chats, html) {
    let sent = 0;
    for (const chatId of chats) {
      try { await say(env, chatId, html); sent++; }
      catch (err) {
        if (err.code === 403) await env.DB.prepare('DELETE FROM parent_telegram WHERE chat_id = ?').bind(chatId).run();
        else console.warn('telegram send failed:', err.message);
      }
    }
    return sent;
  }


  // ── The bot's conversation ──────────────────────────────────────
  // A parent proves who they are with Telegram's "share my phone number"
  // button: Telegram vouches the number is the sender's own. Lumen links
  // every student whose parent phone is that number. After that the parent
  // can ask for marks any time, by a child's name or just "marks". A
  // number typed by hand is never trusted, and a stranger who types a
  // child's name gets nothing.
  const arabic = (t) => /[\u0600-\u06FF]/.test(t || '');
  const T = {
    hello: ['Hello! I am Lumen’s results bot. Tap “📱 Share my phone number” below, and I will find your child using the parent phone number your teacher has. Then ask me for their marks any time.',
      'أهلاً! أنا بوت نتائج Lumen. اضغط على «📱 مشاركة رقم هاتفي» بالأسفل، وسأجد ابنك/ابنتك من رقم ولي الأمر المسجّل عند المدرس. بعدها اسألني عن الدرجات في أي وقت.'],
    share: ['📱 Share my phone number', '📱 مشاركة رقم هاتفي'],
    marks: ['📊 Marks', '📊 الدرجات'],
    notOwn: ['Please share your own number with the button below.', 'من فضلك شارك رقمك أنت باستخدام الزر بالأسفل.'],
    noMatch: ['I could not find a student with this number as the parent phone. Ask the teacher to put this number on your child’s Lumen account, then tap the button again.',
      'لم أجد طالبًا مسجلاً برقم ولي الأمر هذا. اطلب من المدرس إضافة هذا الرقم في حساب ابنك/ابنتك على Lumen، ثم اضغط الزر مرة أخرى.'],
    found: ['✅ Found: ', '✅ تم الربط: '],
    after: ['You will get results and reports here. Send a name or tap “📊 Marks” any time. Send /stop to stop.',
      'ستصلك النتائج والتقارير هنا. أرسل الاسم أو اضغط «📊 الدرجات» في أي وقت. أرسل /stop للإيقاف.'],
    typedNumber: ['For your child’s privacy I can only use the number Telegram confirms is yours. Tap “📱 Share my phone number”.',
      'حفاظًا على خصوصية الطالب، أستخدم فقط الرقم الذي يؤكد تيليجرام أنه رقمك. اضغط «📱 مشاركة رقم هاتفي».'],
    notYou: ['I can only show marks for your own children. Tap “📱 Share my phone number” first.',
      'يمكنني عرض درجات أبنائك فقط. اضغط «📱 مشاركة رقم هاتفي» أولاً.'],
    noMarks: ['No marks yet.', 'لا توجد درجات بعد.'],
    stopped: ['You will not get messages from Lumen here any more. Tap /start to begin again.', 'لن تصلك رسائل من Lumen هنا بعد الآن. اضغط /start للبدء من جديد.'],
    off: ['Looking children up by phone number is not switched on yet. Use the link from the teacher for now.', 'البحث برقم الهاتف غير مفعّل بعد. استخدم الرابط من المدرس الآن.'],
    last: ['Latest marks', 'آخر الدرجات'], avg: ['Average', 'المتوسط'],
  };
  const tr = (key, ar) => T[key][ar ? 1 : 0];
  const keyboard = (ar) => ({ keyboard: [[{ text: tr('share', ar), request_contact: true }], [{ text: tr('marks', ar) }]], resize_keyboard: true, is_persistent: true });
  const reply = (env, chatId, html, ar) => tg(env, 'sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: keyboard(ar) });

  // Lumen's own database, as the server: only with the service key the
  // worker holds as a secret (wrangler secret put SUPABASE_SERVICE_ROLE_KEY).
  async function db(env, path) {
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!key) return null;
    // New-style keys (sb_secret_…) go in apikey only; old ones are JWTs.
    const headers = key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!r.ok) { console.warn('supabase', r.status, path.split('?')[0]); return null; }
    return r.json();
  }
  // Egyptian numbers are kept every which way (010…, +2010…, 2010…):
  // compare the last ten digits.
  const core = (p) => String(p || '').replace(/\D/g, '').replace(/^0+/, '').slice(-10);
  const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();

  async function linkChild(env, chatId, s, who) {
    await env.DB.prepare(`INSERT INTO telegram_students (student_id, teacher_id, student_name, space_name) VALUES (?, ?, ?, ?)
      ON CONFLICT (student_id) DO UPDATE SET teacher_id = excluded.teacher_id, student_name = excluded.student_name, space_name = COALESCE(excluded.space_name, space_name)`)
      .bind(s.student_id, s.teacher_id, s.student_name, s.space_name || null).run();
    await env.DB.prepare(`INSERT INTO parent_telegram (chat_id, student_id, teacher_id, name, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (chat_id, student_id) DO UPDATE SET name = excluded.name`).bind(chatId, s.student_id, s.teacher_id, who, now()).run();
  }
  async function childrenOf(env, chatId) {
    const { results } = await env.DB.prepare(`SELECT s.student_id, s.student_name, s.space_name FROM parent_telegram p
      JOIN telegram_students s ON s.student_id = p.student_id WHERE p.chat_id = ?`).bind(chatId).all();
    return results;
  }
  async function marksText(env, child, ar) {
    const rows = await db(env, `test_attempts?student_id=eq.${child.student_id}&completed_at=not.is.null`
      + `&select=score,max_score,percentage,passed,completed_at,practice_tests(title)&order=completed_at.desc&limit=8`);
    const head = `📊 <b>${escTg(child.student_name)}</b>${child.space_name ? ` · ${escTg(child.space_name)}` : ''}`;
    if (!rows) return `${head}\n${tr('off', ar)}`;
    if (!rows.length) return `${head}\n${tr('noMarks', ar)}`;
    const pctOf = (r) => r.max_score ? Math.round(100 * r.score / r.max_score) : Math.round(parseFloat(r.percentage) || 0);
    const lines = rows.map(r => {
      const mark = r.score != null && r.max_score != null ? `${r.score}/${r.max_score}` : `${pctOf(r)}%`;
      const day = new Date(r.completed_at).toLocaleDateString(ar ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
      return `${r.passed ? '✅' : '❌'} ${escTg(r.practice_tests?.title || 'Test')} — <b>${mark}</b> <i>(${day})</i>`;
    });
    const avg = Math.round(rows.reduce((t, r) => t + pctOf(r), 0) / rows.length);
    return `${head}\n\n<b>${tr('last', ar)}</b>\n${lines.join('\n')}\n\n${tr('avg', ar)}: <b>${avg}%</b>`;
  }

  async function onMessage(env, msg) {
    const chatId = msg.chat.id;
    const text = String(msg.text || '').trim();
    const who = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').slice(0, 120) || null;
    // Arabic always, unless the parent writes to it in English.
    const ar = !(/[a-z]{3}/i.test(text) && !arabic(text) && !text.startsWith('/'));

    if (/^\/stop\b/i.test(text)) {
      await env.DB.prepare('DELETE FROM parent_telegram WHERE chat_id = ?').bind(chatId).run();
      await tg(env, 'sendMessage', { chat_id: chatId, text: tr('stopped', ar), reply_markup: { remove_keyboard: true } });
      return { stopped: true };
    }

    // /sample: what the morning reports look like, with made-up marks,
    // sent only to this chat (shown to teachers and parents who ask).
    if (/^\/sample\b/i.test(text)) {
      const kids = await childrenOf(env, chatId);
      const name = kids[0]?.student_name || 'سارة أحمد', space = kids[0]?.space_name || 'Lumen';
      const day = (d) => new Date(Date.now() - d * 864e5).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
      await reply(env, chatId, '🧪 <b>نموذج</b> — درجات تجريبية لتوضيح شكل التقرير', true);
      await reply(env, chatId, dailyText({ studentName: name, spaceName: space, dayLabel: day(1),
        tests: [{ title: 'Unit 3 Quiz', score: 17, maxScore: 20, passed: true }, { title: 'Homework check', score: 6, maxScore: 10, passed: false }],
        lessons: 2, homeworkDue: 2, homeworkDone: 1, missed: ['Sheet 4'] }), true);
      await reply(env, chatId, weeklyText({ studentName: name, spaceName: space, weekLabel: `${day(7)} – ${day(1)}`,
        week: { tests: 4, average: 78, lessons: 6, homeworkDue: 4, homeworkDone: 3, missed: ['Sheet 4'] },
        units: [{ title: 'Unit 1', pct: 92, level: 'strong' }, { title: 'Unit 2', pct: 74, level: 'getting' }, { title: 'Unit 3', pct: 58, level: 'weak' }] }), true);
      return { sample: true };
    }

    // The link from the teacher: /start <code>.
    const start = /^\/start(?:\s+(\S+))?/i.exec(text);
    if (start?.[1]) {
      const studentId = await readCode(env, start[1]);
      const s = studentId && await env.DB.prepare('SELECT * FROM telegram_students WHERE student_id = ?').bind(studentId).first();
      if (!s) { await reply(env, chatId, ar ? 'هذا الرابط لم يعد يعمل. اطلب رابطًا جديدًا من المدرس.' : 'That link is not working any more. Ask the teacher for a new one.', ar); return { bad: true }; }
      await linkChild(env, chatId, s, who);
      await reply(env, chatId, `${tr('found', ar)}<b>${escTg(s.student_name)}</b>${s.space_name ? ` · ${escTg(s.space_name)}` : ''}\n\n${tr('after', ar)}`, ar);
      return { linked: true };
    }
    if (start) { await reply(env, chatId, tr('hello', ar), ar); return { help: true }; }

    // "Share my phone number": Telegram's own word that it is theirs.
    if (msg.contact) {
      if (msg.contact.user_id !== msg.from?.id) { await reply(env, chatId, tr('notOwn', ar), ar); return { notOwn: true }; }
      const mine = core(msg.contact.phone_number);
      if (mine.length < 9) { await reply(env, chatId, tr('noMatch', ar), ar); return { none: true }; }
      const found = await db(env, `profiles?role=eq.student&is_active=eq.true&parent_phone=like.*${mine}&select=id,full_name,teacher_id,parent_phone,teachers(display_name)`);
      if (!found) { await reply(env, chatId, tr('off', ar), ar); return { off: true }; }
      const kids = found.filter(p => core(p.parent_phone) === mine);
      if (!kids.length) { await reply(env, chatId, tr('noMatch', ar), ar); return { none: true }; }
      for (const k of kids) await linkChild(env, chatId, { student_id: k.id, teacher_id: k.teacher_id, student_name: k.full_name || 'Student', space_name: k.teachers?.display_name || null }, who);
      await reply(env, chatId, `${tr('found', ar)}${kids.map(k => `<b>${escTg(k.full_name)}</b>`).join('، ')}\n\n${tr('after', ar)}`, ar);
      for (const k of kids) await reply(env, chatId, await marksText(env, { student_id: k.id, student_name: k.full_name, space_name: k.teachers?.display_name }, ar), ar);
      return { linked: kids.length };
    }

    // Anything else is a question about marks — answered only for the
    // children this chat is linked to.
    const kids = await childrenOf(env, chatId);
    if (!kids.length) {
      await reply(env, chatId, /\d{7,}/.test(text.replace(/\D/g, '')) ? tr('typedNumber', ar) : tr('notYou', ar), ar);
      return { unknown: true };
    }
    const q = norm(text);
    const named = kids.filter(k => {
      const n = norm(k.student_name);
      return q && (n.includes(q) || q.includes(n.split(' ')[0]));
    });
    const which = named.length ? named : kids;
    for (const k of which) await reply(env, chatId, await marksText(env, k, ar), ar);
    return { answered: which.length };
  }

  async function telegramRoute(req, env, parts) {
    const ready = !!tgToken(env);
    const what = parts[1];

    if (what === 'setup' && req.method === 'GET') {
      if (!ready) return json({ ready: false });
      // ?check: Telegram's own view of delivery (no change made).
      if (new URL(req.url).searchParams.has('check')) {
        const i = await tg(env, 'getWebhookInfo');
        return json({ url: i.url, waiting: i.pending_update_count, last_error: i.last_error_message || null,
          last_error_at: i.last_error_date ? new Date(i.last_error_date * 1000).toISOString() : null });
      }
      const url = `${new URL(req.url).origin}/telegram/webhook`;
      await tg(env, 'setWebhook', { url, secret_token: await webhookSecret(env), allowed_updates: ['message'] });
      return json({ ready: true, bot: await botUsername(env), url });
    }

    // The Integrations page: is the bot on, and how many students have a
    // parent following on Telegram.
    if (what === 'status' && req.method === 'GET') {
      const me = await whoIs(env, bearer(req));
      if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
      if (!ready) return json({ ready: false, linked: 0 });
      const row = await env.DB.prepare('SELECT COUNT(DISTINCT student_id) n FROM parent_telegram WHERE teacher_id = ?').bind(me.teacherId).first();
      let bot = null; try { bot = await botUsername(env); } catch (_) {}
      return json({ ready: true, bot, linked: row?.n || 0 });
    }

    if (what === 'webhook' && req.method === 'POST') {
      // Always 200: Telegram retries anything else.
      if (!ready || !same(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env))) return json({ ignored: true });
      const msg = (await req.json().catch(() => ({}))).message;
      const chatId = msg?.chat?.id;
      if (!chatId || msg.chat.type !== 'private') return json({ ignored: true });
      try { return json(await onMessage(env, msg)); }
      catch (err) {
        console.error('telegram webhook:', err);
        try { await say(env, chatId, 'حدث خطأ، حاول مرة أخرى بعد دقيقة.'); } catch (_) {}
        return json({ error: true });
      }
    }

    if (what === 'link' && req.method === 'POST') {
      const token = bearer(req);
      const me = await whoIs(env, token);
      if (!ready) return json({ ready: false });
      const body = await req.json().catch(() => ({}));
      let student = null;
      if (me.role === 'student') student = { id: me.id, full_name: me.name };
      else if (isStaff(me)) {
        // Asked of Supabase as the teacher, so its own rules decide: their
        // own space's students, and students of theirs sitting in another
        // subject (student_spaces).
        [student] = (await supa(env, token, `/rest/v1/profiles?id=eq.${encodeURIComponent(String(body.student_id || ''))}&role=eq.student&select=id,full_name`)) || [];
        if (!student) throw new HttpError(404, 'That student is not in your space.');
      } else throw new HttpError(403, 'Sign in to Lumen to see that.');
      const [space] = (await supa(env, token, `/rest/v1/teachers?id=eq.${me.teacherId}&select=display_name`)) || [];
      await env.DB.prepare(`INSERT INTO telegram_students (student_id, teacher_id, student_name, space_name) VALUES (?, ?, ?, ?)
        ON CONFLICT (student_id) DO UPDATE SET teacher_id = excluded.teacher_id, student_name = excluded.student_name, space_name = excluded.space_name`)
        .bind(student.id, me.teacherId, student.full_name || 'your child', space?.display_name || null).run();
      const linked = await env.DB.prepare('SELECT COUNT(*) AS n FROM parent_telegram WHERE student_id = ?').bind(student.id).first();
      return json({ ready: true, link: `https://t.me/${await botUsername(env)}?start=${await linkCode(env, student.id)}`, linked: linked?.n || 0 });
    }

    if ((what === 'linked' || what === 'notify') && req.method === 'POST') {
      if (!(await fromServer(req, env))) throw new HttpError(401, 'Not allowed.');
      const body = await req.json().catch(() => ({}));
      if (what === 'linked') {
        if (!ready) return json({ ready: false, students: [] });
        const { results } = await env.DB.prepare('SELECT DISTINCT student_id FROM parent_telegram WHERE teacher_id = ?').bind(String(body.teacher_id || '')).all();
        return json({ ready: true, students: results.map(r => r.student_id) });
      }
      if (!ready) return json({ ready: false, sent: 0 });
      const out = [];
      for (const m of (Array.isArray(body.messages) ? body.messages : []).slice(0, 200)) {
        const key = m.key ? String(m.key).slice(0, 200) : null;
        // Each key goes once: a refreshed page or a rerun sends nothing twice.
        if (key) {
          const r = await env.DB.prepare('INSERT OR IGNORE INTO telegram_sent (key, at) VALUES (?, ?)').bind(key, now()).run();
          if (!r.meta.changes) { out.push({ key, already: true }); continue; }
        }
        const { results } = await env.DB.prepare('SELECT chat_id FROM parent_telegram WHERE student_id = ?').bind(String(m.student_id || '')).all();
        const sent = results.length ? await sendChats(env, results.map(r => r.chat_id), String(m.html || '').slice(0, 4000)) : 0;
        if (key && !sent) await env.DB.prepare('DELETE FROM telegram_sent WHERE key = ?').bind(key).run();
        out.push({ key, sent });
      }
      return json({ ready: true, results: out });
    }

    throw new HttpError(404, 'Not found.');
  }

  // ── Signing in with a phone number ──────────────────────────────
  // POST /login/phone { phone, password } → { email } when both are right
  // for an active student (the database checks the password:
  // supabase-migration-v28.sql), so the page can sign in by email as it
  // always has. Wrong number and wrong password get the same answer, and
  // each number and each address may try only so often.
  const TRIES = { phone: 8, ip: 30, minutes: 15 };
  async function loginRoute(req, env, parts) {
    if (parts[1] !== 'phone' || req.method !== 'POST') throw new HttpError(404, 'Not found.');
    const body = await req.json().catch(() => ({}));
    const k = String(body.phone || '').replace(/\D/g, '').slice(-10);
    const password = String(body.password || '');
    if (k.length < 9 || !password || password.length > 200) throw new HttpError(400, 'Type your phone number and password.');
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const since = Date.now() - TRIES.minutes * 60_000;
    await env.DB.prepare('DELETE FROM login_tries WHERE at < ?').bind(since).run();
    const count = async (key) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM login_tries WHERE key = ? AND at >= ?').bind(key, since).first())?.n || 0;
    if (await count('phone:' + k) >= TRIES.phone || await count('ip:' + ip) >= TRIES.ip) {
      throw new HttpError(429, 'Too many tries. Wait 15 minutes, or sign in with your email.');
    }
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!key) throw new HttpError(503, 'Signing in with a phone number is not switched on yet. Use your email.');
    const headers = { 'Content-Type': 'application/json', apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) };
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/login_email_for_phone`, {
      method: 'POST', headers, body: JSON.stringify({ p_phone: k, p_password: password }),
    });
    if (!r.ok) {
      console.warn('phone login', r.status);
      throw new HttpError(503, 'Signing in with a phone number is not switched on yet. Use your email.');
    }
    const email = await r.json();
    if (typeof email === 'string' && email) return json({ email });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO login_tries (key, at) VALUES (?, ?)').bind('phone:' + k, Date.now()),
      env.DB.prepare('INSERT INTO login_tries (key, at) VALUES (?, ?)').bind('ip:' + ip, Date.now()),
    ]);
    throw new HttpError(401, 'That phone number and password do not match. Check them, or use your email.');
  }

  // ── A student's own flashcards ──────────────────────────────────
  //   GET    /mydecks            → { decks: [{ id, title, cards, … }] }
  //   POST   /mydecks            { title, cards: [{ front, back }] }
  //   PUT    /mydecks/:id        { title, cards }
  //   DELETE /mydecks/:id
  // Only the student who made a deck can see or change it.
  function cleanCards(v) {
    return (Array.isArray(v) ? v : []).map(c => ({ front: str(c?.front, 500), back: str(c?.back, 1000) }))
      .filter(c => c.front && c.back).slice(0, 300);
  }
  const deckShape = (r) => ({ id: r.id, title: r.title, cards: JSON.parse(r.cards || '[]'), created_at: r.created_at, updated_at: r.updated_at });
  async function decksRoute(req, env, parts) {
    const me = await whoIs(env, bearer(req));
    if (me.role === 'guest') throw new HttpError(403, 'Sign in to Lumen to see that.');
    const id = parts[1];
    if (!id && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM student_decks WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 200').bind(me.id).all();
      return json({ decks: results.map(deckShape) });
    }
    const body = ['POST', 'PUT'].includes(req.method) ? await req.json().catch(() => ({})) : {};
    if (!id && req.method === 'POST') {
      const title = str(body.title, 120), cards = cleanCards(body.cards);
      if (!title) throw new HttpError(400, 'Give the deck a name.');
      if (!cards.length) throw new HttpError(400, 'Add at least one card with a front and a back.');
      const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM student_decks WHERE owner_id = ?').bind(me.id).first();
      if (n >= 200) throw new HttpError(400, 'You have 200 decks already. Delete one first.');
      const row = { id: crypto.randomUUID(), at: now() };
      await env.DB.prepare('INSERT INTO student_decks (id, owner_id, title, cards, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(row.id, me.id, title, JSON.stringify(cards), row.at, row.at).run();
      return json({ id: row.id }, 201);
    }
    const d = id && await env.DB.prepare('SELECT id FROM student_decks WHERE id = ? AND owner_id = ?').bind(id, me.id).first();
    if (!d) throw new HttpError(404, 'That deck was not found.');
    if (req.method === 'GET') {
      return json({ deck: deckShape(await env.DB.prepare('SELECT * FROM student_decks WHERE id = ?').bind(id).first()) });
    }
    if (req.method === 'PUT') {
      const title = str(body.title, 120), cards = cleanCards(body.cards);
      if (!title) throw new HttpError(400, 'Give the deck a name.');
      if (!cards.length) throw new HttpError(400, 'Add at least one card with a front and a back.');
      await env.DB.prepare('UPDATE student_decks SET title = ?, cards = ?, updated_at = ? WHERE id = ?').bind(title, JSON.stringify(cards), now(), id).run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM student_decks WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }

  return { notesRoute, telegramRoute, loginRoute, decksRoute, linkCode, readCode };
}
