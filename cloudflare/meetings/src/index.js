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

import { extras } from './extras.js';
import { zoom } from './zoom.js';
import { studyNotes } from './study-notes.js';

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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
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
// ── Guests ────────────────────────────────────────────────────────
// A teacher can turn on a guest link for one meeting. Whoever opens it
// types a name and gets a guest pass: signed by this worker, good for
// that meeting only, and only while the link's key is still the one the
// teacher has on (turning the link off, or making a new one, ends them).
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (str) => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function hmacKey(env) {
  if (!env.GUEST_SECRET) throw new HttpError(500, 'Guest links are not set up.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.GUEST_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function guestPass(env, data) {
  const body = b64u(new TextEncoder().encode(JSON.stringify(data)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(body));
  return `g.${body}.${b64u(sig)}`;
}
async function readGuestPass(env, token) {
  const [, body, sig] = token.split('.');
  if (!body || !sig) return null;
  let ok = false;
  try { ok = await crypto.subtle.verify('HMAC', await hmacKey(env), unb64u(sig), new TextEncoder().encode(body)); } catch (_) {}
  if (!ok) return null;
  const data = JSON.parse(new TextDecoder().decode(unb64u(body)));
  return data.exp > Date.now() ? data : null;
}
function cleanName(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (n.length < 2) throw new HttpError(400, 'Type your name first.');
  return n;
}
const newKey = () => b64u(crypto.getRandomValues(new Uint8Array(18)));

async function whoIs(env, token) {
  if (!token) throw new HttpError(401, 'Please sign in again.');
  if (token.startsWith('g.')) {
    const g = await readGuestPass(env, token);
    if (!g) throw new HttpError(401, 'Your place in this class has expired. Open the link again.');
    return { id: 'guest:' + g.g, name: g.n, role: 'guest', teacherId: null, enrolments: [], guestMeeting: g.m, guestKey: g.k };
  }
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
  if (me.role === 'guest') return m.id === me.guestMeeting && !!m.guest_key && m.guest_key === me.guestKey;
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
// The guest key is the teacher's to share; nobody else is sent it.
function view(m, me) {
  const out = { ...m, open: isOpen(m), live: !!m.started_at && !m.ended_at && isOpen(m), on_zoom: !!m.zoom_id,
    from_zoom: String(m.zoom_id || '').startsWith('u:') };
  if (!me || !isStaff(me)) { delete out.guest_key; delete out.zoom_id; }
  return out;
}

// A Zoom name or email to one of the teacher's students: the email if Zoom
// has it, else the whole name, else a name that is the first two words of
// exactly one student's. "iPhone" matches nobody and stays as it is.
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function matchStudent(roster, key, name) {
  if (key.includes('@')) {
    const byMail = roster.filter(r => String(r.email || '').toLowerCase() === key);
    if (byMail.length === 1) return byMail[0];
  }
  const n = norm(name);
  if (n.split(' ').length < 2) return null;
  const whole = roster.filter(r => norm(r.full_name) === n);
  if (whole.length === 1) return whole[0];
  if (whole.length > 1) return null;
  const start = roster.filter(r => norm(r.full_name).startsWith(n + ' ') || n.startsWith(norm(r.full_name) + ' '));
  return start.length === 1 ? start[0] : null;
}

// ── Attendance ────────────────────────────────────────────────────
// Who came (from Lumen's own call or from Zoom), and who of the course
// or group did not: the enrolments are asked of Supabase as the teacher.
async function attendanceOf(env, token, m) {
  const { results } = await env.DB.prepare('SELECT * FROM attendance WHERE meeting_id = ? ORDER BY joined_at').bind(m.id).all();
  const people = new Map();
  for (const r of results) {
    const p = people.get(r.user_id) || { user_id: r.user_id, name: r.name, role: r.role, first: r.joined_at, minutes: 0 };
    const end = r.left_at ? new Date(r.left_at) : (m.ended_at ? new Date(m.ended_at) : new Date());
    p.minutes += Math.max(0, (end - new Date(r.joined_at)) / 60000);
    people.set(r.user_id, p);
  }
  // People Zoom could not tie to a student (a meeting started in Zoom, or
  // someone who joined without their own link): matched now, as the
  // teacher, by email or by name, and the match kept.
  const loose = [...people.values()].filter(p => p.user_id.startsWith('zoom:'));
  if (loose.length) {
    const roster = (await supa(env, token, `/rest/v1/profiles?teacher_id=eq.${m.teacher_id}&role=eq.student&is_active=eq.true&select=id,full_name,email`)) || [];
    // Students of this space whose account sits in another subject right
    // now (student_spaces, Lumen's supabase-migration-v29.sql).
    const away = ((await supa(env, token, `/rest/v1/student_spaces?teacher_id=eq.${m.teacher_id}&select=student_id`).catch(() => [])) || [])
      .map(r => r.student_id).filter(id => /^[0-9a-f-]{36}$/i.test(id) && !roster.some(x => x.id === id));
    if (away.length) roster.push(...((await supa(env, token, `/rest/v1/profiles?id=in.(${away.join(',')})&role=eq.student&is_active=eq.true&select=id,full_name,email`)) || []));
    for (const p of loose) {
      const hit = matchStudent(roster, p.user_id.slice(5), p.name);
      if (!hit) continue;
      await env.DB.prepare("UPDATE attendance SET user_id = ?, name = ?, role = 'student' WHERE meeting_id = ? AND user_id = ?")
        .bind(hit.id, hit.full_name, m.id, p.user_id).run();
      people.delete(p.user_id);
      const had = people.get(hit.id);
      if (had) { had.minutes += p.minutes; if (p.first < had.first) had.first = p.first; }
      else people.set(hit.id, { ...p, user_id: hit.id, name: hit.full_name, role: 'student' });
    }
  }
  if (!m.course_id) {
    const list = [...people.values()].map(p => ({ ...p, minutes: Math.round(p.minutes) }));
    return { people: list, absent: [], expected: 0, came: list.filter(p => p.role === 'student').length };
  }
  const q = `/rest/v1/enrollments?course_id=eq.${m.course_id}${m.group_id ? `&group_id=eq.${m.group_id}` : ''}&select=student_id,profiles(full_name,is_active)`;
  const enrolled = ((await supa(env, token, q)) || []).filter(e => e.profiles && e.profiles.is_active !== false);
  const ids = new Set(), absent = [];
  for (const e of enrolled) {
    if (ids.has(e.student_id)) continue;
    ids.add(e.student_id);
    if (!people.has(e.student_id)) absent.push({ user_id: e.student_id, name: e.profiles.full_name || 'Student' });
  }
  absent.sort((a, b) => a.name.localeCompare(b.name));
  const list = [...people.values()].map(p => ({ ...p, minutes: Math.round(p.minutes) }));
  const came = list.filter(p => ids.has(p.user_id)).length;
  return { people: list, absent, expected: ids.size, came };
}

// ── Meetings ──────────────────────────────────────────────────────
async function listMeetings(env, me, from) {
  // Staff may ask further back (?from=YYYY-MM-DD, the calendar's month),
  // up to a year and a half; everyone else gets the last 30 days.
  let since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const asked = from && isStaff(me) ? new Date(from) : null;
  if (asked && !isNaN(asked) && asked.toISOString() < since)
    since = new Date(Math.max(asked.getTime(), Date.now() - 550 * 86400_000)).toISOString();
  const { results } = await env.DB.prepare(
    'SELECT * FROM meetings WHERE teacher_id = ? AND starts_at >= ? ORDER BY starts_at').bind(me.teacherId, since).all();
  const mine = results.filter(m => invited(me, m));
  if (isStaff(me)) return mine.map(m => view(m, me));
  // Students see what is coming and what is on now, not old ones.
  return mine.filter(m => !m.ended_at && Date.now() <= window_(m).closes).map(m => view(m, me));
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
  // Cloudflare's own words ("Session appears to be disconnected…") stay
  // in the log; people are told what to do, in ours.
  if (!r.ok) {
    console.warn('SFU', method, path.replace(/\/sessions\/[^/]+/, '/sessions/…'), r.status, data.errorDescription || '');
    throw new HttpError(502, /disconnected/i.test(data.errorDescription || '')
      ? 'The class connection dropped. Reconnecting…'
      : 'The class video service did not answer. Check your internet and try again.');
  }
  return data;
}
async function iceServers(env) {
  const stun = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return stun;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 6 * 3600 }),
    });
    const out = await r.json();
    if (!r.ok || !out.iceServers) throw new Error(JSON.stringify(out).slice(0, 200));
    return [].concat(out.iceServers);
  } catch (err) { console.error('TURN credentials:', err); return stun; }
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

// ── Recordings ────────────────────────────────────────────────────
// Made in the teacher's browser and sent here in 8 MB parts while the
// class runs (an R2 multipart upload), so closing the tab loses only the
// last few seconds. Watched through a signed link, because a <video>
// cannot send a sign-in header; the link lasts six hours.
const PART = 8 * 1024 * 1024;
async function recSig(env, rid, exp) {
  return b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(`rec.${rid}.${exp}`)));
}
async function getRec(env, rid) {
  const r = await env.DB.prepare('SELECT * FROM recordings WHERE id = ?').bind(rid).first();
  if (!r) throw new HttpError(404, 'That recording was not found.');
  return r;
}
async function finishRec(env, rec, durationS) {
  const { results: done } = await env.DB.prepare('SELECT n, etag, size FROM rec_parts WHERE recording_id = ? ORDER BY n').bind(rec.id).all();
  const mpu = env.REC.resumeMultipartUpload(rec.r2_key, rec.upload_id);
  if (!done.length) {
    try { await mpu.abort(); } catch (_) {}
    await env.DB.prepare('DELETE FROM recordings WHERE id = ?').bind(rec.id).run();
    return null;
  }
  await mpu.complete(done.map(p => ({ partNumber: p.n, etag: p.etag })));
  const ended = now();
  const secs = durationS > 0 ? Math.round(durationS) : Math.round((Date.parse(ended) - Date.parse(rec.started_at)) / 1000);
  const size = done.reduce((a, p) => a + p.size, 0);
  await env.DB.batch([
    env.DB.prepare("UPDATE recordings SET status = 'ready', ended_at = ?, duration_s = ?, size = ? WHERE id = ?").bind(ended, secs, size, rec.id),
    env.DB.prepare('DELETE FROM rec_parts WHERE recording_id = ?').bind(rec.id),
  ]);
  return { ...rec, status: 'ready', ended_at: ended, duration_s: secs, size };
}
async function watch(req, env, rid, url) {
  const exp = Number(url.searchParams.get('exp'));
  if (!(exp > Date.now()) || url.searchParams.get('sig') !== await recSig(env, rid, exp)) throw new HttpError(403, 'This link has expired. Open the recording again from Lumen.');
  const rec = await getRec(env, rid);
  if (rec.status !== 'ready') throw new HttpError(404, 'This recording is not ready yet.');
  const obj = await env.REC.get(rec.r2_key, { range: req.headers });
  if (!obj) throw new HttpError(404, 'That recording was not found.');
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'private, max-age=3600');
  // ?dl=1: saved as a file rather than played (the calendar's Download).
  if (url.searchParams.get('dl')) {
    const m = await env.DB.prepare('SELECT title FROM meetings WHERE id = ?').bind(rec.meeting_id).first();
    const ext = /mp4/.test(rec.mime || '') ? 'mp4' : 'webm';
    const name = `${String(m?.title || 'Lumen class').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 80) || 'Lumen class'} ${String(rec.started_at || '').slice(0, 10)}.${ext}`;
    headers.set('content-disposition', `attachment; filename="recording.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  if (req.headers.has('range') && obj.range) {
    const off = 'suffix' in obj.range ? obj.size - obj.range.suffix : (obj.range.offset || 0);
    const len = obj.range.length ?? obj.size - off;
    headers.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`);
    headers.set('content-length', String(len));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('content-length', String(obj.size));
  return new Response(obj.body, { headers });
}
async function recordingsRoute(req, env, url, parts) {
  const rid = parts[1];
  if (rid && parts[2] === 'watch' && ['GET', 'HEAD'].includes(req.method)) return watch(req, env, rid, url);
  const me = await whoIs(env, bearer(req));
  if (me.role === 'guest') throw new HttpError(403, 'Sign in to Lumen to see recordings.');
  // A recording kept somewhere else (Google Drive, Zoom, YouTube): the
  // teacher puts its link on a day in the calendar for a course or group.
  // It is stored as a finished class with a link in place of a video in R2.
  if (!rid && req.method === 'POST') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can add recordings.');
    const body = await req.json().catch(() => ({}));
    const m = cleanMeeting({ ...body, duration_min: body.duration_min || 60 });
    let link;
    try { link = new URL(String(body.link || '').trim()); } catch (_) { throw new HttpError(400, 'Paste the link to the recording.'); }
    if (link.protocol !== 'https:') throw new HttpError(400, 'The link should start with https://');
    await checkPlace(env, bearer(req), me, m);
    const mid = crypto.randomUUID(), rid2 = crypto.randomUUID(), now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO meetings (id, teacher_id, course_id, group_id, title, starts_at, duration_min, created_by, created_at, started_at, ended_at, kind)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'link')`)
        .bind(mid, me.teacherId, m.course_id, m.group_id, m.title, m.starts_at, m.duration_min, me.id, now, m.starts_at, m.starts_at),
      env.DB.prepare(`INSERT INTO recordings (id, meeting_id, teacher_id, r2_key, upload_id, mime, status, started_at, ended_at, duration_s, created_by, link)
                      VALUES (?, ?, ?, '', '', 'link', 'ready', ?, ?, NULL, ?, ?)`)
        .bind(rid2, mid, me.teacherId, m.starts_at, m.starts_at, me.id, link.href),
    ]);
    return json({ recording: { id: rid2, meeting_id: mid, link: link.href } });
  }
  if (!rid && req.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT r.id, r.meeting_id, r.status, r.started_at, r.ended_at, r.duration_s, r.size, r.link,
              m.title, m.course_id, m.group_id, m.teacher_id
         FROM recordings r JOIN meetings m ON m.id = r.meeting_id
        WHERE r.teacher_id = ? ORDER BY r.started_at DESC LIMIT 300`).bind(me.teacherId).all();
    const mine = isStaff(me) ? results : results.filter(r => r.status === 'ready' && invited(me, r));
    return json({ recordings: mine });
  }
  const rec = await getRec(env, rid);
  const m = await meetingFor(env, me, rec.meeting_id);
  if (!isStaff(me) && rec.status !== 'ready') throw new HttpError(404, 'That recording was not found.');
  if (parts[2] === 'url' && req.method === 'GET') {
    if (rec.link) return json({ url: rec.link, link: true, title: m.title });
    const exp = Date.now() + 6 * 3600_000;
    return json({ url: `${url.origin}/recordings/${rid}/watch?exp=${exp}&sig=${await recSig(env, rid, exp)}`, title: m.title, mime: rec.mime });
  }
  if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
  if (parts[2] === 'finish' && req.method === 'POST') {
    if (rec.status !== 'recording') return json({ recording: rec });
    return json({ recording: await finishRec(env, rec, 0) });
  }
  if (!parts[2] && req.method === 'DELETE') {
    if (rec.link) { /* nothing in R2 */ }
    else if (rec.status === 'recording') { try { await env.REC.resumeMultipartUpload(rec.r2_key, rec.upload_id).abort(); } catch (_) {} }
    else await env.REC.delete(rec.r2_key);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rec_parts WHERE recording_id = ?').bind(rid),
      env.DB.prepare('DELETE FROM recordings WHERE id = ?').bind(rid),
      // A link has no class of its own behind it: it goes too.
      ...(rec.link ? [env.DB.prepare("DELETE FROM meetings WHERE id = ? AND kind = 'link'").bind(rec.meeting_id)] : []),
    ]);
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found.');
}

// ── Routes ────────────────────────────────────────────────────────
// Summary notes and parents on Telegram (extras.js).
let extrasMade = null;
const more = () => (extrasMade ||= extras({ HttpError, json, whoIs, supa, isStaff, bearer, checkPlace }));
let zoomMade = null;
const zm = () => (zoomMade ||= zoom({ HttpError, json, whoIs, supa, isStaff, bearer }));
let studyMade = null;
const sn = () => (studyMade ||= studyNotes({ HttpError, json, whoIs, supa, isStaff, bearer, hmacKey, b64u }));

async function route(req, env) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');   // meetings/:id/...
  if (parts[0] === 'recordings') return recordingsRoute(req, env, url, parts);
  if (parts[0] === 'notes') return more().notesRoute(req, env, parts);
  if (parts[0] === 'studynotes') return sn().studyNotesRoute(req, env, url, parts);
  if (parts[0] === 'telegram') return more().telegramRoute(req, env, parts);
  if (parts[0] === 'login') return more().loginRoute(req, env, parts);
  if (parts[0] === 'mydecks') return more().decksRoute(req, env, parts);
  if (parts[0] === 'zoom') return zm().zoomRoute(req, env, url, parts);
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
    const device = String(url.searchParams.get('d') || '').replace(/[^\w-]/g, '').slice(0, 40) || null;
    headers.set('X-Lumen-User', JSON.stringify({ id: me.id, name: me.name, role: me.role, meetingId: id, device }));
    return room.fetch(new Request(req.url, { headers }));
  }

  // A guest link, before anyone is signed in: what the meeting is, and
  // (with a name) a guest pass for it.
  if (id && parts[2] === 'guest') {
    const m = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(id).first();
    const key = url.searchParams.get('k') || '';
    if (!m || !m.guest_key || m.guest_key !== key) throw new HttpError(404, 'This link is not working. Ask your teacher for a new one.');
    const info = { id: m.id, title: m.title, starts_at: m.starts_at, duration_min: m.duration_min, ended_at: m.ended_at, open: isOpen(m), live: !!m.started_at && !m.ended_at && isOpen(m) };
    if (req.method === 'GET') return json({ meeting: info });
    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const name = cleanName(body.name);
      if (!isOpen(m)) throw new HttpError(403, m.ended_at ? 'This class has ended.' : 'This class is not open yet. You can come in from 15 minutes before the start.');
      const gid = b64u(crypto.getRandomValues(new Uint8Array(9)));
      const token = await guestPass(env, { m: m.id, k: key, n: name, g: gid, exp: new Date(window_(m).closes).getTime() + 3600_000 });
      return json({ token, me: { id: 'guest:' + gid, name, role: 'guest' }, meeting: info });
    }
  }

  const token = bearer(req);
  const me = await whoIs(env, token);
  if (me.role === 'guest' && parts[2] !== 'sfu') throw new HttpError(403, 'Sign in to Lumen to see that.');
  const rawPart = parts[2] === 'recordings' && parts[4] === 'parts';      // a piece of video, not JSON
  const body = !rawPart && ['POST', 'PUT', 'PATCH'].includes(req.method) ? await req.json().catch(() => ({})) : {};

  if (!id && req.method === 'GET') return json({ me: { name: me.name, role: me.role }, meetings: await listMeetings(env, me, url.searchParams.get('from')) });

  // The dashboard: the last few classes that have happened, with who came.
  if (id === 'recent-attendance' && req.method === 'GET') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    const since = new Date(Date.now() - 14 * 86400_000).toISOString();
    const { results } = await env.DB.prepare(
      'SELECT * FROM meetings WHERE teacher_id = ? AND started_at IS NOT NULL AND starts_at >= ? ORDER BY starts_at DESC LIMIT 6').bind(me.teacherId, since).all();
    const out = [];
    for (const m of results) {
      const a = await attendanceOf(env, token, m);
      out.push({ id: m.id, title: m.title, starts_at: m.starts_at, course_id: m.course_id, group_id: m.group_id, on_zoom: !!m.zoom_id,
        live: !!m.started_at && !m.ended_at && isOpen(m), came: a.came, expected: a.expected, absent: a.absent.map(x => x.name) });
    }
    return json({ classes: out });
  }

  if (!id && req.method === 'POST') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    // Start now: no length. It stays open until the teacher ends it (at
    // most the 5-hour limit), instead of closing after an hour.
    const instant = !!body.instant && !body.on_zoom;
    const m = cleanMeeting(instant ? { ...body, duration_min: 300 } : body);
    await checkPlace(env, token, me, m);
    const row = { id: crypto.randomUUID(), teacher_id: me.teacherId, ...m, created_by: me.id, created_at: now(), kind: instant ? 'instant' : null };
    await env.DB.prepare(`INSERT INTO meetings (id, teacher_id, course_id, group_id, title, starts_at, duration_min, created_by, created_at, kind)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(row.id, row.teacher_id, row.course_id, row.group_id, row.title, row.starts_at, row.duration_min, row.created_by, row.created_at, row.kind).run();
    if (body.on_zoom) {
      try { row.zoom_id = await zm().createFor(env, row); }
      catch (err) { await env.DB.prepare('DELETE FROM meetings WHERE id = ?').bind(row.id).run(); throw err; }
    }
    return json(view(row, me), 201);
  }

  const m = await meetingFor(env, me, id);

  if (!parts[2]) {
    if (req.method === 'GET') return json({ me: { id: me.id, name: me.name, role: me.role }, meeting: view(m, me) });
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    if (req.method === 'PATCH') {
      const next = cleanMeeting({ ...m, ...body });
      await checkPlace(env, token, me, next);
      await env.DB.prepare('UPDATE meetings SET title = ?, starts_at = ?, duration_min = ?, course_id = ?, group_id = ? WHERE id = ?')
        .bind(next.title, next.starts_at, next.duration_min, next.course_id, next.group_id, id).run();
      if (next.title !== m.title || next.starts_at !== m.starts_at || next.duration_min !== m.duration_min) await zm().updateFor(env, { ...m, ...next });
      return json(view({ ...m, ...next }, me));
    }
    if (req.method === 'DELETE') {
      await zm().removeFor(env, m);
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
    return json(await attendanceOf(env, token, m));
  }

  // A class on Zoom: the teacher's start link, or the student's own join link.
  if (parts[2] === 'zoom' && req.method === 'GET') {
    if (!isStaff(me) && !isOpen(m)) throw new HttpError(403, m.ended_at ? 'This class has ended.' : 'This class is not open yet. You can join from 15 minutes before the start.');
    return zm().joinFor(env, token, me, m);
  }

  // Recording, from the teacher's browser: start, send parts, finish.
  if (parts[2] === 'recordings') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can record.');
    if (!parts[3] && req.method === 'POST') {
      const mime = String(body.mime || '');
      if (!/^video\/(webm|mp4)(;[\w.,=\s"-]*)?$/.test(mime)) throw new HttpError(400, 'This browser cannot record in a format Lumen can play.');
      const rid = crypto.randomUUID();
      const key = `${m.teacher_id}/${m.id}/${rid}.${mime.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
      const mpu = await env.REC.createMultipartUpload(key, { httpMetadata: { contentType: mime.split(';')[0] } });
      await env.DB.prepare(`INSERT INTO recordings (id, meeting_id, teacher_id, r2_key, upload_id, mime, status, started_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, 'recording', ?, ?)`).bind(rid, id, m.teacher_id, key, mpu.uploadId, mime, now(), me.id).run();
      return json({ id: rid, partSize: PART }, 201);
    }
    const rec = await getRec(env, parts[3]);
    if (rec.meeting_id !== id) throw new HttpError(404, 'That recording was not found.');
    if (parts[4] === 'parts' && req.method === 'PUT') {
      if (rec.status !== 'recording') throw new HttpError(409, 'This recording is already finished.');
      const n = Number(parts[5]);
      if (!Number.isInteger(n) || n < 1 || n > 10000) throw new HttpError(400, 'Bad part number.');
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > PART) throw new HttpError(400, 'Bad part size.');
      const up = await env.REC.resumeMultipartUpload(rec.r2_key, rec.upload_id).uploadPart(n, data);
      await env.DB.prepare('INSERT OR REPLACE INTO rec_parts (recording_id, n, etag, size) VALUES (?, ?, ?, ?)').bind(rec.id, n, up.etag, data.byteLength).run();
      return json({ ok: true });
    }
    if (parts[4] === 'complete' && req.method === 'POST') {
      if (rec.status !== 'recording') return json({ recording: rec });
      return json({ recording: await finishRec(env, rec, Number(body.duration_s) || 0) });
    }
  }

  // Turn the guest link on (keeping the one already out) or off.
  if (parts[2] === 'guest-link' && req.method === 'POST') {
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    const key = body.on ? (m.guest_key || newKey()) : null;
    await env.DB.prepare('UPDATE meetings SET guest_key = ? WHERE id = ?').bind(key, id).run();
    return json({ guest_key: key });
  }

  // The video connection, always for the person asking.
  if (parts[2] === 'sfu') {
    if (!isOpen(m) && !(isStaff(me) && !m.ended_at)) throw new HttpError(403, 'This meeting is not open.');
    // Relay servers (Cloudflare TURN) for phones whose network blocks a
    // direct connection, e.g. mobile data that refuses UDP. Short-lived
    // credentials, made per person. Without the TURN secrets set, STUN
    // only, as before.
    if (parts[3] === 'ice' && req.method === 'GET') return json({ iceServers: await iceServers(env) });
    // What one person's call is sending and receiving, every few seconds:
    // for finding out which side of a call is failing (no sound, no
    // picture). Into the worker's log, and kept in D1 (call_diag) for two
    // weeks, one line per person per 30 seconds, so a class can be looked
    // at after it is over.
    if (parts[3] === 'diag' && req.method === 'POST') {
      const line = JSON.stringify({ role: me.role, name: me.name, ...body }).slice(0, 3000);
      console.log('DIAG ' + JSON.stringify({ m: id.slice(0, 8), who: String(me.id).slice(0, 14) }) + ' ' + line);
      const at = new Date();
      try {
        await env.DB.prepare('INSERT OR IGNORE INTO call_diag (meeting_id, user_id, bucket, at, data) VALUES (?, ?, ?, ?, ?)')
          .bind(id, String(me.id), Math.floor(at.getTime() / 30000), at.toISOString(), line).run();
        if (Math.random() < 0.01)
          await env.DB.prepare('DELETE FROM call_diag WHERE at < ?').bind(new Date(Date.now() - 14 * 86400_000).toISOString()).run();
      } catch (_) { /* never let this break a call */ }
      return json({ ok: true });
    }
    if (parts[3] === 'new' && req.method === 'POST') {
      const out = await sfu(env, 'POST', '/sessions/new');
      await env.DB.prepare('INSERT INTO sfu_sessions (session_id, meeting_id, user_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(out.sessionId, id, me.id, now()).run();
      return json({ sessionId: out.sessionId });
    }
    const sid = parts[3];
    await ownSession(env, me, id, sid);
    if (parts[4] === 'tracks' && parts[5] === 'new' && req.method === 'POST') {
      // Students (and people who joined by name) send a microphone and,
      // if they turn it on, a camera. Screens are the teacher's.
      const local = (body.tracks || []).filter(t => t.location === 'local');
      if (!isStaff(me) && local.some(t => t.trackName !== 'mic' && t.trackName !== 'cam')
          && !(await env.DB.prepare('SELECT 1 FROM cohosts WHERE meeting_id = ? AND user_id = ?').bind(id, me.id).first()))
        throw new HttpError(403, 'Only the teacher or a co-host can share a screen.');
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
const REACTIONS = new Set(['👍', '👏', '❤️', '😂', '😮', '🎉', '✅', '❌']);
const DEFAULT_RULES = { locked: false, chat: true, unmute: true };

export class Room {
  constructor(state, env) { this.state = state; this.env = env; this.ready = null; }

  // Co-hosts, people removed from the class, the students the teacher
  // has given the pencil to (by user, so a refresh keeps it), and the class's rules
  // (locked, students may chat, students may unmute themselves). Kept in
  // the room's storage; read once each time the room wakes up.
  load() {
    if (!this.ready) this.ready = (async () => {
      const [co, out, rules, pens] = await Promise.all([
        this.state.storage.get('cohosts'), this.state.storage.get('removed'), this.state.storage.get('rules'), this.state.storage.get('pens')]);
      this.co = new Set(co || []); this.out = new Set(out || []); this.pens = new Set(pens || []); this.rules = { ...DEFAULT_RULES, ...(rules || {}) };
    })();
    return this.ready;
  }
  // Leads the class: a teacher or assistant, or a co-host.
  leads(p) { return p.role === 'teacher' || p.role === 'assistant' || this.co.has(p.userId); }
  // Who may draw: whoever leads, everyone while that is on, and the
  // students holding a pencil.
  async mayDraw(p) { return this.leads(p) || this.pens.has(p.userId) || !!(await this.state.storage.get('wb:allow')); }
  // Give one person the pencil or take it back, on every device they are in on.
  tellPen(userId, on, by) {
    for (const w of this.state.getWebSockets()) {
      const p = w.deserializeAttachment();
      if (p?.userId !== userId) continue;
      try { w.send(JSON.stringify({ type: 'pen', on, by })); } catch (_) {}
      if (p.sessionId) this.update(p);
    }
  }
  socketFor(cid) { return this.state.getWebSockets().find(ws => ws.deserializeAttachment()?.cid === cid); }

  // What everyone else is told about a person: only what they need.
  view(p) {
    return { cid: p.cid, userId: p.userId, name: p.name, role: p.role, sessionId: p.sessionId,
      tracks: p.tracks, mic: !!p.mic, cam: !!p.cam, hand: !!p.hand, cohost: this.co.has(p.userId), pen: this.pens.has(p.userId) };
  }
  people() {
    return this.state.getWebSockets().map(ws => ws.deserializeAttachment()).filter(p => p && p.sessionId).map(p => this.view(p));
  }
  broadcast(msg, except) {
    const text = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) { if (ws !== except) { try { ws.send(text); } catch (_) {} } }
  }

  // The whiteboard: on or off, whether students may draw, and every
  // finished line, kept in this room's own storage under s:<id> (ids start
  // with the time, so they list in the order they were drawn).
  async board() {
    const [on, allow, page, pages, lines] = await Promise.all([
      this.state.storage.get('wb:on'), this.state.storage.get('wb:allow'),
      this.state.storage.get('wb:page'), this.state.storage.get('wb:pages'), this.state.storage.list({ prefix: 's:' })]);
    return { on: !!on, allow: !!allow, page: page || 0, pages: pages || 1, strokes: [...lines.values()] };
  }
  // One person changed: tell everyone just that, never the whole list
  // again (with 150 in a class, the whole list each time is ~1 GB an hour).
  update(p) { this.broadcast(p.sessionId ? { type: 'person', p: this.view(p) } : { type: 'leave', cid: p.cid }); }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/end') {
      this.broadcast({ type: 'ended' });
      await this.state.storage.deleteAll();
      for (const ws of this.state.getWebSockets()) { try { ws.close(4000, 'ended'); } catch (_) {} }
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const user = JSON.parse(req.headers.get('X-Lumen-User'));
    await this.load();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const teacher = user.role === 'teacher' || user.role === 'assistant';
    // Removed, or the class is locked and they were not in it before: say
    // why and close, without counting them as attending.
    let refuse = null;
    if (!teacher && this.out.has(user.id)) refuse = { type: 'removed', code: 4001 };
    else if (!teacher && this.rules.locked && !this.co.has(user.id)) {
      const before = await this.env.DB.prepare('SELECT 1 FROM attendance WHERE meeting_id = ? AND user_id = ? LIMIT 1').bind(user.meetingId, user.id).first();
      if (!before) refuse = { type: 'locked', code: 4003 };
    }
    if (refuse) {
      server.accept();
      server.send(JSON.stringify({ type: refuse.type }));
      server.close(refuse.code, refuse.type);
      return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'lumen' } });
    }
    // The same person on the same browser coming back (a refresh, or a
    // phone that lost its connection without saying goodbye): the old
    // copy goes, so nobody is in the class twice.
    if (user.device) {
      for (const old of this.state.getWebSockets()) {
        const o = old.deserializeAttachment();
        if (o && o.userId === user.id && o.device === user.device) {
          try { old.send('{"type":"replaced"}'); old.close(4002, 'replaced'); } catch (_) {}
          await this.gone(old);
        }
      }
    }
    this.state.acceptWebSocket(server);
    const at = now();
    const row = await this.env.DB.prepare('INSERT INTO attendance (meeting_id, user_id, name, role, joined_at) VALUES (?, ?, ?, ?, ?) RETURNING rowid')
      .bind(user.meetingId, user.id, user.name, user.role, at).first();
    server.serializeAttachment({ cid: crypto.randomUUID(), userId: user.id, name: user.name, role: user.role,
      meetingId: user.meetingId, device: user.device || null, rowid: row?.rowid, sessionId: null, tracks: {}, mic: false, cam: false, hand: false });
    server.send(JSON.stringify({ type: 'welcome', you: this.view(server.deserializeAttachment()),
      people: this.people(), wb: await this.board(), rec: !!(await this.state.storage.get('rec')), rules: this.rules }));
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'lumen' } });
  }

  async webSocketMessage(ws, raw) {
    let msg; try { msg = JSON.parse(raw); } catch (_) { return; }
    const me = ws.deserializeAttachment();
    await this.load();
    const teacher = me.role === 'teacher' || me.role === 'assistant';
    const staff = this.leads(me);          // teacher, assistant or co-host
    if (msg.type === 'state') {
      // What this person is sharing now. Track names are theirs to choose;
      // the session id was checked as theirs when they made it.
      const hadScreen = me.tracks?.screen;
      if (typeof msg.sessionId === 'string') me.sessionId = msg.sessionId;
      if (msg.tracks && typeof msg.tracks === 'object') me.tracks = {
        mic: msg.tracks.mic || null, cam: msg.tracks.cam || null, screen: staff && msg.tracks.screen || null };
      for (const k of ['mic', 'cam', 'hand']) if (k in msg) me[k] = !!msg[k];
      // Students may not unmute themselves while that is switched off,
      // unless the teacher asked them to.
      if (!staff && me.mic && !this.rules.unmute && !me.canTalk) {
        me.mic = false;
        ws.send(JSON.stringify({ type: 'mute', by: 'The teacher', why: 'rule' }));
      }
      ws.serializeAttachment(me);
      this.update(me);
      if (hadScreen && me.tracks.screen !== hadScreen) await this.clearLines('screen');
    } else if (msg.type === 'chat' && typeof msg.text === 'string' && msg.text.trim()) {
      if (!staff && !this.rules.chat) { ws.send('{"type":"chat-off"}'); return; }
      const t = Date.now();
      if (me.chatAt && t - me.chatAt < 700) return;          // no flooding the class
      me.chatAt = t; ws.serializeAttachment(me);
      this.broadcast({ type: 'chat', from: me.name, role: me.role, cohost: this.co.has(me.userId), text: msg.text.trim().slice(0, 500), at: now() });
    } else if (msg.type === 'mute-all' && staff) {
      for (const w of this.state.getWebSockets()) {
        const p = w.deserializeAttachment();
        if (p && !this.leads(p) && p.canTalk) { p.canTalk = false; w.serializeAttachment(p); }
      }
      this.broadcast({ type: 'mute', by: me.name });
    } else if ((msg.type === 'mute-one' || msg.type === 'ask-unmute' || msg.type === 'remove') && staff && typeof msg.cid === 'string') {
      const w = this.socketFor(msg.cid);
      const p = w?.deserializeAttachment();
      if (!p || p.cid === me.cid) return;
      const theyLead = this.leads(p);
      if (p.role === 'teacher' || p.role === 'assistant' || (theyLead && !teacher)) return;   // a co-host cannot act on a teacher or another co-host
      if (msg.type === 'mute-one') {
        p.canTalk = false; w.serializeAttachment(p);
        w.send(JSON.stringify({ type: 'mute', by: me.name, one: true }));
      } else if (msg.type === 'ask-unmute') {
        p.canTalk = true; w.serializeAttachment(p);
        w.send(JSON.stringify({ type: 'ask-unmute', by: me.name }));
      } else {
        this.out.add(p.userId); this.co.delete(p.userId); this.pens.delete(p.userId);
        await this.state.storage.put({ removed: [...this.out], cohosts: [...this.co], pens: [...this.pens] });
        await this.env.DB.prepare('DELETE FROM cohosts WHERE meeting_id = ? AND user_id = ?').bind(p.meetingId, p.userId).run();
        w.send(JSON.stringify({ type: 'removed', by: me.name }));
        try { w.close(4001, 'removed'); } catch (_) {}
        await this.gone(w);
      }
    } else if (msg.type === 'lower-hand' && staff && msg.cid) {
      this.broadcast({ type: 'lower-hand', cid: msg.cid });
    } else if (msg.type === 'lower-all' && staff) {
      for (const w of this.state.getWebSockets()) {
        const p = w.deserializeAttachment();
        if (p?.hand) { p.hand = false; w.serializeAttachment(p); }
      }
      this.broadcast({ type: 'lower-all', by: me.name });
    } else if (msg.type === 'cohost' && teacher && typeof msg.userId === 'string') {
      // Only a teacher makes or unmakes a co-host.
      const w = this.state.getWebSockets().find(x => x.deserializeAttachment()?.userId === msg.userId);
      const p = w?.deserializeAttachment();
      if (!p || p.role === 'teacher' || p.role === 'assistant') return;
      if (msg.on) {
        this.co.add(p.userId);
        await this.env.DB.prepare('INSERT OR IGNORE INTO cohosts (meeting_id, user_id) VALUES (?, ?)').bind(p.meetingId, p.userId).run();
      } else {
        this.co.delete(p.userId);
        await this.env.DB.prepare('DELETE FROM cohosts WHERE meeting_id = ? AND user_id = ?').bind(p.meetingId, p.userId).run();
        // No longer allowed to share a screen (a camera any student may have).
        for (const x of this.state.getWebSockets()) {
          const q = x.deserializeAttachment();
          if (q?.userId === p.userId) { q.tracks = { ...q.tracks, screen: null }; x.serializeAttachment(q); }
        }
      }
      await this.state.storage.put('cohosts', [...this.co]);
      for (const x of this.state.getWebSockets()) {
        const q = x.deserializeAttachment();
        if (q?.userId === p.userId) { x.send(JSON.stringify({ type: 'cohost', on: !!msg.on, by: me.name })); this.update(q); }
      }
    } else if (msg.type === 'rules' && staff) {
      for (const k of ['locked', 'chat', 'unmute']) if (k in msg) this.rules[k] = !!msg[k];
      await this.state.storage.put('rules', this.rules);
      this.broadcast({ type: 'rules', rules: this.rules, by: me.name });
    } else if (msg.type === 'react' && REACTIONS.has(msg.emoji)) {
      const t = Date.now();
      if (me.reactedAt && t - me.reactedAt < 800) return;
      me.reactedAt = t; ws.serializeAttachment(me);
      this.broadcast({ type: 'react', emoji: msg.emoji, from: me.name });
    } else if (msg.type === 'rec' && teacher) {
      // Everyone is told when the class is being recorded.
      me.rec = !!msg.on; ws.serializeAttachment(me);
      await this.state.storage.put('rec', !!msg.on);
      this.broadcast({ type: 'rec', on: !!msg.on });
    } else if (msg.type === 'wb-on' && staff) {
      await this.state.storage.put('wb:on', !!msg.on);
      this.broadcast({ type: 'wb-on', on: !!msg.on });
    } else if (msg.type === 'wb-allow' && staff) {
      await this.state.storage.put('wb:allow', !!msg.allow);
      this.broadcast({ type: 'wb-allow', allow: !!msg.allow });
    } else if (msg.type === 'pen' && staff && typeof msg.cid === 'string') {
      // The pencil: one student who may draw while the rest may not.
      const p = this.socketFor(msg.cid)?.deserializeAttachment();
      if (!p || this.leads(p) || this.pens.has(p.userId) === !!msg.on) return;
      if (msg.on) this.pens.add(p.userId); else this.pens.delete(p.userId);
      await this.state.storage.put('pens', [...this.pens]);
      this.tellPen(p.userId, !!msg.on, me.name);
    } else if (msg.type === 'pens-clear' && staff) {
      const had = [...this.pens];
      this.pens.clear();
      await this.state.storage.put('pens', []);
      for (const id of had) this.tellPen(id, false, me.name);
    } else if (msg.type === 'wb-page' && staff) {
      // Pages of the board: the teacher turns them and everyone follows.
      const pages = Math.min(WB_MAX_PAGES, Math.max(1, Math.round(Number(msg.pages) || 1), (await this.state.storage.get('wb:pages')) || 1));
      const page = Math.min(pages - 1, Math.max(0, Math.round(Number(msg.page) || 0)));
      await this.state.storage.put({ 'wb:page': page, 'wb:pages': pages });
      this.broadcast({ type: 'wb-page', page, pages });
    } else if (msg.type === 'wb-erase' && Array.isArray(msg.ids)) {
      // The eraser takes away whole lines it touches: anyone's for the
      // teacher, a student's own otherwise.
      if (!(await this.mayDraw(me))) return;
      const ids = msg.ids.filter(id => typeof id === 'string' && /^[\w-]{1,40}$/.test(id)).slice(0, 100);
      const found = await this.state.storage.get(ids.map(id => 's:' + id));
      const gone = ids.filter(id => { const l = found.get('s:' + id); return l && (staff || l.by === me.userId); });
      if (gone.length) {
        await this.state.storage.delete(gone.map(id => 's:' + id));
        this.broadcast({ type: 'wb-erase', ids: gone });
      }
    } else if (msg.type === 'wb-draw' || msg.type === 'wb-stroke') {
      const line = cleanStroke(msg.type === 'wb-draw' ? msg : msg.stroke);
      if (!line) return;
      const may = await this.mayDraw(me);
      if (msg.type === 'wb-stroke' && !staff) {
        // A student's line never replaces one that somebody else drew.
        const was = await this.state.storage.get('s:' + line.id);
        if (was && was.by !== me.userId) return;
        // The pencil was taken back half way through a line: the piece
        // everyone has already seen goes away again.
        if (!may) { if (!was) this.broadcast({ type: 'wb-undo', id: line.id }); return; }
      }
      if (!may) return;
      if (msg.type === 'wb-draw') {
        // Live: pass the new points on to everyone else as they are drawn.
        this.broadcast({ type: 'wb-draw', ...line }, ws);
      } else {
        // Finished: keep it, and send the whole line so nobody is missing a piece.
        await this.state.storage.put('s:' + line.id, { ...line, by: me.userId });
        this.broadcast({ type: 'wb-stroke', stroke: line }, ws);
      }
    } else if (msg.type === 'wb-undo' && typeof msg.id === 'string') {
      const line = await this.state.storage.get('s:' + msg.id);
      if (line && (staff || line.by === me.userId)) {
        await this.state.storage.delete('s:' + msg.id);
        this.broadcast({ type: 'wb-undo', id: msg.id });
      }
    } else if (msg.type === 'wb-clear' && staff) {
      await this.clearLines(msg.layer === 'screen' ? 'screen' : 'board', msg.layer === 'screen' ? null : Math.max(0, Math.round(Number(msg.page) || 0)));
    } else if (msg.type === 'sync') {
      // The page checks itself every so often: the whole list again, so a
      // missed message can't leave anyone stale for the rest of the class.
      ws.send(JSON.stringify({ type: 'roster', people: this.people(), rules: this.rules, rec: !!(await this.state.storage.get('rec')) }));
    } else if (msg.type === 'ping') {
      ws.send('{"type":"pong"}');
    }
  }

  // Wipe one drawing layer ('board' or 'screen'), 128 keys at a time.
  // A page number clears just that page of the board.
  async clearLines(layer, page = null) {
    const lines = await this.state.storage.list({ prefix: 's:' });
    const keys = [...lines].filter(([, v]) => (v.layer || 'board') === layer && (page === null || (v.page || 0) === page)).map(([k]) => k);
    for (let i = 0; i < keys.length; i += 128) await this.state.storage.delete(keys.slice(i, i + 128));
    this.broadcast({ type: 'wb-clear', layer, ...(page === null ? {} : { page }) });
  }

  async gone(ws) {
    const me = ws.deserializeAttachment();
    if (me?.tracks?.screen) { try { await this.clearLines('screen'); } catch (_) {} }
    if (me?.rec) { await this.state.storage.put('rec', false); this.broadcast({ type: 'rec', on: false }); }
    if (!me) return;
    if (me.rowid) await this.env.DB.prepare('UPDATE attendance SET left_at = ? WHERE rowid = ? AND left_at IS NULL').bind(now(), me.rowid).run();
    try { ws.serializeAttachment({ ...me, sessionId: null }); } catch (_) {}
    this.broadcast({ type: 'leave', cid: me.cid }, ws);
  }
  async webSocketClose(ws) {
    // Answer the goodbye, so the leaver's browser is not left waiting for it.
    try { ws.close(1000, 'bye'); } catch (_) {}
    await this.gone(ws);
  }
  async webSocketError(ws) { await this.gone(ws); }
}

// A whiteboard line as a client sent it, or null if it is not one.
const WB_COLORS = new Set(['#1B1240', '#7B3FE4', '#E5484D', '#2F6FED', '#2E9E5B', '#FFFFFF']);
const WB_MAX_PAGES = 30;
function cleanStroke(x) {
  if (!x || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id)) return null;
  if (!WB_COLORS.has(x.color)) return null;
  const size = Number(x.size);
  if (!(size >= 0.001 && size <= 0.05)) return null;
  if (!Array.isArray(x.pts) || !x.pts.length || x.pts.length > 3000) return null;
  const pts = [];
  for (const p of x.pts) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [a, b] = p.map(Number);
    if (!(a >= 0 && a <= 1 && b >= 0 && b <= 1)) return null;
    pts.push([a, b]);
  }
  const layer = x.layer === 'screen' ? 'screen' : 'board';
  const page = layer === 'board' ? Math.min(WB_MAX_PAGES - 1, Math.max(0, Math.round(Number(x.page) || 0))) : 0;
  return { id: x.id, layer, page, color: x.color, size, pts };
}
