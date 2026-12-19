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
//               POST /telegram/webhook   Telegram, with its secret header
//               POST /telegram/link      signed in: staff { student_id }, a student their own
//               POST /telegram/linked    the site's server: { teacher_id } → students with a parent linked
//               POST /telegram/notify    the site's server: { messages: [{ student_id, html, key }] }
//             The server calls are signed in with Lumen's Supabase service
//             key, which this worker checks with Supabase and never keeps.

export function extras({ HttpError, json, whoIs, supa, isStaff, bearer, checkPlace }) {
  const now = () => new Date().toISOString();
  const enc = (s) => new TextEncoder().encode(s);
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  // ── Summary notes ───────────────────────────────────────────────
  const str = (v, n) => String(v || '').trim().slice(0, n);
  const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => str(x, len)).filter(Boolean).slice(0, n);
  function cleanCard(c = {}) {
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
      const title = str(body.title, 160) || 'Lesson summary';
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

  async function telegramRoute(req, env, parts) {
    const ready = !!tgToken(env);
    const what = parts[1];

    if (what === 'setup' && req.method === 'GET') {
      if (!ready) return json({ ready: false });
      const url = `${new URL(req.url).origin}/telegram/webhook`;
      await tg(env, 'setWebhook', { url, secret_token: await webhookSecret(env), allowed_updates: ['message'] });
      return json({ ready: true, bot: await botUsername(env), url });
    }

    if (what === 'webhook' && req.method === 'POST') {
      // Always 200: Telegram retries anything else.
      if (!ready || !same(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env))) return json({ ignored: true });
      const msg = (await req.json().catch(() => ({}))).message;
      const chatId = msg?.chat?.id;
      if (!chatId || msg.chat.type !== 'private') return json({ ignored: true });
      const text = String(msg.text || '').trim();
      try {
        if (/^\/stop\b/i.test(text)) {
          await env.DB.prepare('DELETE FROM parent_telegram WHERE chat_id = ?').bind(chatId).run();
          await say(env, chatId, 'You will not get messages from Lumen here any more. Open your child’s link again to start again.');
          return json({ stopped: true });
        }
        const m = /^\/start(?:\s+(\S+))?/i.exec(text);
        const studentId = m?.[1] ? await readCode(env, m[1]) : null;
        if (!studentId) {
          await say(env, chatId, 'Hello! To get your child’s results here, open the Telegram link from Lumen (in their results email, or from their teacher).');
          return json({ help: true });
        }
        // The bot has no sign-in to ask Supabase with: the name was kept
        // when the link was made (telegram_students).
        const s = await env.DB.prepare('SELECT * FROM telegram_students WHERE student_id = ?').bind(studentId).first();
        if (!s) {
          await say(env, chatId, 'That link is not working any more. Ask the teacher for a new one.');
          return json({ bad: true });
        }
        const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').slice(0, 120) || null;
        await env.DB.prepare(`INSERT INTO parent_telegram (chat_id, student_id, teacher_id, name, created_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (chat_id, student_id) DO UPDATE SET name = excluded.name`).bind(chatId, s.student_id, s.teacher_id, name, now()).run();
        await say(env, chatId, `✅ Connected. You will get <b>${escTg(s.student_name)}</b>’s results and reports from ${escTg(s.space_name || 'Lumen')} here.\n\nSend /stop at any time to stop.`);
        return json({ linked: true });
      } catch (err) {
        console.error('telegram webhook:', err);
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
        // Asked of Supabase as the teacher, so its own rules decide.
        [student] = (await supa(env, token, `/rest/v1/profiles?id=eq.${encodeURIComponent(String(body.student_id || ''))}&teacher_id=eq.${me.teacherId}&role=eq.student&select=id,full_name`)) || [];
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

  return { notesRoute, telegramRoute, linkCode, readCode };
}
