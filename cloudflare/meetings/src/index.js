// Lumen Meetings: live classes on Cloudflare.
//
// Three pieces, none of them on Supabase:
//   D1 "lumen-meetings"  the timetable of meetings and who attended each
//   Room (Durable Object) one per meeting: who is in the call right now,
//                        hands up, the teacher's mute-all and end — over a
//                        WebSocket, so nobody polls
//   Realtime SFU         carries the audio and video. Its token never
//                        leaves this worker; the browser asks us, we ask it.
//
// Who someone is still comes from their Lumen sign-in (Supabase Auth): the
// browser sends its access token and we ask Supabase whose it is. That is
// one small request per sign-in, cached, and goes away when logins move.

const SFU = 'https://rtc.live.cloudflare.com/v1/apps';
const EARLY_MIN = 15;     // students can come in this long before the start
const LATE_MIN = 60;      // and the room stays open this long after the end

// ── Small helpers ─────────────────────────────────────────────────
function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = String(env.SITE_ORIGINS || '').split(',').map(s => s.trim());
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok ? {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  } : {};
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const now = () => new Date().toISOString();
const isStaff = (me) => me.role === 'teacher' || me.role === 'assistant';

// ── Who is asking ─────────────────────────────────────────────────
// Cached per token for a minute: a call makes several requests in a row.
const seen = new Map();
async function supa(env, token, path) {
  const r = await fetch(`${env.SUPABASE_URL}${path}`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return null;
  return r.json();
}
async function whoIs(env, token) {
  if (!token) throw new HttpError(401, 'Please sign in again.');
  const hit = seen.get(token);
  if (hit && hit.until > Date.now()) return hit.me;
  const user = await supa(env, token, '/auth/v1/user');
  if (!user?.id) throw new HttpError(401, 'Please sign in again.');
  const [profile] = (await supa(env, token,
    `/rest/v1/profiles?id=eq.${user.id}&select=id,full_name,role,teacher_id,is_active`)) || [];
  if (!profile || profile.is_active === false) throw new HttpError(403, 'This account is paused.');
  const me = { id: profile.id, name: profile.full_name || 'Someone', role: profile.role, teacherId: profile.teacher_id, enrolments: [] };
  if (me.role === 'student') {
    me.enrolments = (await supa(env, token,
      `/rest/v1/enrollments?student_id=eq.${user.id}&select=course_id,group_id,teacher_id`)) || [];
  }
  if (seen.size > 500) seen.clear();
  seen.set(token, { me, until: Date.now() + 60_000 });
  return me;
}
const bearer = (req) => (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');

// ── Who may see a meeting ─────────────────────────────────────────
function invited(me, m) {
  if (m.teacher_id !== me.teacherId) return false;
  if (isStaff(me)) return true;
  return me.enrolments.some(e => e.course_id === m.course_id && (!m.group_id || e.group_id === m.group_id));
}
function window_(m) {
  const start = new Date(m.starts_at).getTime();
  return { opens: start - EARLY_MIN * 60_000, closes: start + (m.duration_min + LATE_MIN) * 60_000 };
}
function isOpen(m, t = Date.now()) {
  if (m.ended_at) return false;
  const w = window_(m);
  return t >= w.opens && t <= w.closes;
}
async function meetingFor(env, me, id) {
  const m = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(id).first();
  if (!m || !invited(me, m)) throw new HttpError(404, 'That meeting was not found.');
  return m;
}
function view(m) {
  return { ...m, open: isOpen(m), live: !!m.started_at && !m.ended_at && isOpen(m) };
}

// ── Meetings ──────────────────────────────────────────────────────
async function listMeetings(env, me) {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { results } = await env.DB.prepare(
    'SELECT * FROM meetings WHERE teacher_id = ? AND starts_at >= ? ORDER BY starts_at').bind(me.teacherId, since).all();
  const mine = results.filter(m => invited(me, m));
  if (isStaff(me)) return mine.map(view);
  // Students see what is coming and what is on now, not old ones.
  return mine.filter(m => !m.ended_at && Date.now() <= window_(m).closes).map(view);
}

function cleanMeeting(body) {
  const title = String(body.title || '').trim().slice(0, 120);
  const start = new Date(body.starts_at);
  const duration = Math.round(Number(body.duration_min) || 60);
  if (!title) throw new HttpError(400, 'Give the meeting a title.');
  if (!body.course_id) throw new HttpError(400, 'Choose a course.');
  if (isNaN(start)) throw new HttpError(400, 'Choose a date and time.');
  if (duration < 10 || duration > 300) throw new HttpError(400, 'A meeting can be 10 minutes to 5 hours long.');
  return { title, starts_at: start.toISOString(), duration_min: duration, course_id: String(body.course_id), group_id: body.group_id ? String(body.group_id) : null };
}
// The course (and group) must be this teacher's: asked of Supabase as the
// teacher, so its own rules decide.
async function checkPlace(env, token, me, m) {
  const [c] = (await supa(env, token, `/rest/v1/courses?id=eq.${m.course_id}&teacher_id=eq.${me.teacherId}&select=id`)) || [];
  if (!c) throw new HttpError(400, 'That course is not in this space.');
  if (m.group_id) {
    const [g] = (await supa(env, token, `/rest/v1/groups?id=eq.${m.group_id}&course_id=eq.${m.course_id}&select=id`)) || [];
    if (!g) throw new HttpError(400, 'That group is not on this course.');
  }
}

// ── The video connection ──────────────────────────────────────────
async function sfu(env, method, path, body) {
  const r = await fetch(`${SFU}/${env.SFU_APP_ID}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.SFU_APP_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, data.errorDescription || `Video service error (${r.status}).`);
  return data;
}
async function ownSession(env, me, meetingId, sessionId) {
  const row = await env.DB.prepare('SELECT * FROM sfu_sessions WHERE session_id = ?').bind(sessionId).first();
  if (!row || row.user_id !== me.id || row.meeting_id !== meetingId) throw new HttpError(403, 'Not your connection.');
}
// Anyone in the meeting may watch anyone else in it, and no one outside.
async function sameMeeting(env, meetingId, sessionIds) {
  for (const sid of new Set(sessionIds)) {
    const row = await env.DB.prepare('SELECT meeting_id FROM sfu_sessions WHERE session_id = ?').bind(sid).first();
    if (!row || row.meeting_id !== meetingId) throw new HttpError(403, 'That person is not in this meeting.');
  }
}

// ── Routes ────────────────────────────────────────────────────────
async function route(req, env) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');   // meetings/:id/...
  if (parts[0] !== 'meetings') throw new HttpError(404, 'Not found.');
  const id = parts[1];

  // The live room: a WebSocket. The sign-in token comes as the second
  // subprotocol, because a browser WebSocket cannot set headers.
  if (id && parts[2] === 'room') {
    const protos = (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(s => s.trim());
    const me = await whoIs(env, protos[1]);
    const m = await meetingFor(env, me, id);
    if (!isStaff(me) && !isOpen(m)) throw new HttpError(403, 'This meeting is not open.');
    if (isStaff(me) && m.ended_at) throw new HttpError(403, 'This meeting has ended.');
    if (isStaff(me) && !m.started_at) await env.DB.prepare('UPDATE meetings SET started_at = ? WHERE id = ?').bind(now(), id).run();
    const room = env.ROOM.get(env.ROOM.idFromName(id));
    const headers = new Headers(req.headers);
    headers.set('X-Lumen-User', JSON.stringify({ id: me.id, name: me.name, role: me.role, meetingId: id }));
    return room.fetch(new Request(req.url, { headers }));
  }

  const token = bearer(req);
  const me = await whoIs(env, token);
  const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await req.json().catch(() => ({})) : {};

  if (!id && req.method === 'GET') return json({ me: { name: me.name, role: me.role }, meetings: await listMeetings(env, me) });

  if (!id && req.method === 'POST') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    const m = cleanMeeting(body);
    await checkPlace(env, token, me, m);
    const row = { id: crypto.randomUUID(), teacher_id: me.teacherId, ...m, created_by: me.id, created_at: now() };
    await env.DB.prepare(`INSERT INTO meetings (id, teacher_id, course_id, group_id, title, starts_at, duration_min, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(row.id, row.teacher_id, row.course_id, row.group_id, row.title, row.starts_at, row.duration_min, row.created_by, row.created_at).run();
    return json(view(row), 201);
  }

  const m = await meetingFor(env, me, id);

  if (!parts[2]) {
    if (req.method === 'GET') return json({ me: { id: me.id, name: me.name, role: me.role }, meeting: view(m) });
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    if (req.method === 'PATCH') {
      const next = cleanMeeting({ ...m, ...body });
      await checkPlace(env, token, me, next);
      await env.DB.prepare('UPDATE meetings SET title = ?, starts_at = ?, duration_min = ?, course_id = ?, group_id = ? WHERE id = ?')
        .bind(next.title, next.starts_at, next.duration_min, next.course_id, next.group_id, id).run();
      return json(view({ ...m, ...next }));
    }
    if (req.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM attendance WHERE meeting_id = ?').bind(id),
        env.DB.prepare('DELETE FROM sfu_sessions WHERE meeting_id = ?').bind(id),
        env.DB.prepare('DELETE FROM meetings WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }
  }

  if (parts[2] === 'end' && req.method === 'POST') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    await env.DB.prepare('UPDATE meetings SET ended_at = ? WHERE id = ?').bind(now(), id).run();
    await env.ROOM.get(env.ROOM.idFromName(id)).fetch('https://room/end', { method: 'POST' });
    return json({ ok: true });
  }

  if (parts[2] === 'attendance' && req.method === 'GET') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    const { results } = await env.DB.prepare('SELECT * FROM attendance WHERE meeting_id = ? ORDER BY joined_at').bind(id).all();
    const people = new Map();
    for (const r of results) {
      const p = people.get(r.user_id) || { user_id: r.user_id, name: r.name, role: r.role, first: r.joined_at, minutes: 0 };
      const end = r.left_at ? new Date(r.left_at) : new Date();
      p.minutes += Math.max(0, (end - new Date(r.joined_at)) / 60000);
      people.set(r.user_id, p);
    }
    return json({ people: [...people.values()].map(p => ({ ...p, minutes: Math.round(p.minutes) })) });
  }

  // The video connection, always for the person asking.
  if (parts[2] === 'sfu') {
    if (!isOpen(m) && !(isStaff(me) && !m.ended_at)) throw new HttpError(403, 'This meeting is not open.');
    if (parts[3] === 'new' && req.method === 'POST') {
      const out = await sfu(env, 'POST', '/sessions/new');
      await env.DB.prepare('INSERT INTO sfu_sessions (session_id, meeting_id, user_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(out.sessionId, id, me.id, now()).run();
      return json({ sessionId: out.sessionId });
    }
    const sid = parts[3];
    await ownSession(env, me, id, sid);
    if (parts[4] === 'tracks' && parts[5] === 'new' && req.method === 'POST') {
      const remote = (body.tracks || []).filter(t => t.location === 'remote').map(t => t.sessionId);
      if (remote.length) await sameMeeting(env, id, remote);
      return json(await sfu(env, 'POST', `/sessions/${sid}/tracks/new`, body));
    }
    if (parts[4] === 'renegotiate' && req.method === 'PUT') return json(await sfu(env, 'PUT', `/sessions/${sid}/renegotiate`, body));
    if (parts[4] === 'tracks' && parts[5] === 'close' && req.method === 'PUT') return json(await sfu(env, 'PUT', `/sessions/${sid}/tracks/close`, body));
  }

  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(req, env) {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try {
      const res = await route(req, env);
      if (res.status === 101) return res;          // WebSocket upgrade: no CORS headers
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
      return out;
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      return json({ error: status === 500 ? 'Something went wrong. Try again in a moment.' : err.message }, status, h);
    }
  },
};

// ── The live room ─────────────────────────────────────────────────
// One per meeting. Holds the WebSockets of everyone in the call (with
// hibernation, so a quiet room costs nothing) and tells everyone who is
// there and what they are sharing. Each person's record:
//   { cid, userId, name, role, sessionId, tracks:{mic,cam,screen}, mic, cam, hand }
export class Room {
  constructor(state, env) { this.state = state; this.env = env; }

  people() {
    return this.state.getWebSockets().map(ws => ws.deserializeAttachment()).filter(p => p && p.sessionId);
  }
  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) { try { ws.send(text); } catch (_) {} }
  }
  roster() { this.broadcast({ type: 'roster', people: this.people() }); }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/end') {
      this.broadcast({ type: 'ended' });
      for (const ws of this.state.getWebSockets()) { try { ws.close(4000, 'ended'); } catch (_) {} }
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const user = JSON.parse(req.headers.get('X-Lumen-User'));
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    const at = now();
    const row = await this.env.DB.prepare('INSERT INTO attendance (meeting_id, user_id, name, role, joined_at) VALUES (?, ?, ?, ?, ?) RETURNING rowid')
      .bind(user.meetingId, user.id, user.name, user.role, at).first();
    server.serializeAttachment({ cid: crypto.randomUUID(), userId: user.id, name: user.name, role: user.role,
      meetingId: user.meetingId, rowid: row?.rowid, sessionId: null, tracks: {}, mic: false, cam: false, hand: false });
    server.send(JSON.stringify({ type: 'welcome', you: server.deserializeAttachment(), people: this.people() }));
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'lumen' } });
  }

  async webSocketMessage(ws, raw) {
    let msg; try { msg = JSON.parse(raw); } catch (_) { return; }
    const me = ws.deserializeAttachment();
    const staff = me.role === 'teacher' || me.role === 'assistant';
    if (msg.type === 'state') {
      // What this person is sharing now. Track names are theirs to choose;
      // the session id was checked as theirs when they made it.
      if (typeof msg.sessionId === 'string') me.sessionId = msg.sessionId;
      if (msg.tracks && typeof msg.tracks === 'object') me.tracks = {
        mic: msg.tracks.mic || null, cam: msg.tracks.cam || null, screen: msg.tracks.screen || null };
      for (const k of ['mic', 'cam', 'hand']) if (k in msg) me[k] = !!msg[k];
      ws.serializeAttachment(me);
      this.roster();
    } else if (msg.type === 'chat' && typeof msg.text === 'string' && msg.text.trim()) {
      this.broadcast({ type: 'chat', from: me.name, role: me.role, text: msg.text.trim().slice(0, 500), at: now() });
    } else if (msg.type === 'mute-all' && staff) {
      this.broadcast({ type: 'mute', by: me.name });
    } else if (msg.type === 'lower-hand' && staff && msg.cid) {
      this.broadcast({ type: 'lower-hand', cid: msg.cid });
    } else if (msg.type === 'ping') {
      ws.send('{"type":"pong"}');
    }
  }

  async gone(ws) {
    const me = ws.deserializeAttachment();
    if (me?.rowid) await this.env.DB.prepare('UPDATE attendance SET left_at = ? WHERE rowid = ? AND left_at IS NULL').bind(now(), me.rowid).run();
    try { ws.serializeAttachment({ ...me, sessionId: null }); } catch (_) {}
    this.roster();
  }
  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }
}
