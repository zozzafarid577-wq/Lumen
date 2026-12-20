// Zoom, for teachers who teach on Zoom instead of Lumen's own live classes.
//
// A teacher connects their Zoom account once (OAuth). A class scheduled
// "on Zoom" is made as a Zoom meeting with registration on, and each
// student is registered with their Lumen email the first time they press
// Join, so they get their own join link. Zoom tells us who joined and left
// (the webhook below), matched back to the student by that registration,
// and it lands in the same attendance table as Lumen's own classes.
//
// Secrets (wrangler secret put): ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET,
// ZOOM_WEBHOOK_SECRET. Until they are set, Zoom stays hidden.
//
//   GET  /zoom/status        staff: { configured, connected, email }
//   POST /zoom/connect       staff: { url } — Zoom's sign-in page
//   GET  /zoom/callback      Zoom sends the teacher back here
//   POST /zoom/disconnect    staff
//   POST /zoom/webhook       Zoom: meeting.started / ended, participant joined / left, app_deauthorized

export function zoom({ HttpError, json, whoIs, supa, isStaff, bearer }) {
  const API = 'https://api.zoom.us/v2';
  const OAUTH = 'https://zoom.us/oauth';
  const now = () => new Date().toISOString();
  const configured = (env) => !!(env.ZOOM_CLIENT_ID && env.ZOOM_CLIENT_SECRET);
  const enc = (s) => new TextEncoder().encode(s);
  const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  async function hmacHex(secret, msg) {
    const k = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', k, enc(msg)));
  }
  const site = (env) => String(env.SITE_ORIGINS || '').split(',')[0].trim() || 'https://lumenlearn.site';
  const zoomTime = (iso) => new Date(iso).toISOString().replace(/\.\d+Z$/, 'Z');

  // ── Tokens ──────────────────────────────────────────────────────
  async function tokenCall(env, params) {
    const r = await fetch(`${OAUTH}/token`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.access_token) {
      console.warn('zoom token', r.status, out.reason || out.error || '');
      throw new HttpError(502, 'Zoom did not accept the connection. Connect Zoom again on Live classes.');
    }
    return out;
  }
  const expiry = (t) => new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString();
  async function accessToken(env, teacherId) {
    const a = await env.DB.prepare('SELECT * FROM zoom_accounts WHERE teacher_id = ?').bind(teacherId).first();
    if (!a) throw new HttpError(400, 'Connect Zoom first, on Live classes.');
    if (Date.parse(a.expires_at) - 60_000 > Date.now()) return a.access_token;
    const t = await tokenCall(env, { grant_type: 'refresh_token', refresh_token: a.refresh_token });
    await env.DB.prepare('UPDATE zoom_accounts SET access_token = ?, refresh_token = ?, expires_at = ? WHERE teacher_id = ?')
      .bind(t.access_token, t.refresh_token || a.refresh_token, expiry(t), teacherId).run();
    return t.access_token;
  }
  async function api(env, teacherId, method, path, body) {
    const r = await fetch(API + path, {
      method,
      headers: { Authorization: 'Bearer ' + await accessToken(env, teacherId), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 204) return {};
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.warn('zoom api', method, path.replace(/\d{6,}/g, '…'), r.status, out.message || '');
      throw new HttpError(502, `Zoom said: ${out.message || 'something went wrong'}.`);
    }
    return out;
  }

  // ── Meetings ────────────────────────────────────────────────────
  async function createFor(env, m) {
    const z = await api(env, m.teacher_id, 'POST', '/users/me/meetings', {
      topic: m.title, type: 2, start_time: zoomTime(m.starts_at), duration: m.duration_min,
      settings: {
        approval_type: 0,               // registration on, approved straight away
        registration_type: 1,
        registrants_email_notification: false,
        registrants_confirmation_email: false,
        join_before_host: false,
      },
    });
    await env.DB.prepare('UPDATE meetings SET zoom_id = ? WHERE id = ?').bind(String(z.id), m.id).run();
    return String(z.id);
  }
  async function updateFor(env, m) {
    if (!m.zoom_id || m.zoom_id.startsWith('u:')) return;
    await api(env, m.teacher_id, 'PATCH', `/meetings/${m.zoom_id}`, { topic: m.title, start_time: zoomTime(m.starts_at), duration: m.duration_min });
  }
  async function removeFor(env, m) {
    if (!m.zoom_id) return;
    if (m.zoom_id.startsWith('u:')) return;   // the teacher's own Zoom meeting: Lumen only forgets it
    try { await api(env, m.teacher_id, 'DELETE', `/meetings/${m.zoom_id}`); } catch (_) {}
    await env.DB.prepare('DELETE FROM zoom_registrants WHERE meeting_id = ?').bind(m.id).run();
  }
  // The teacher gets Zoom's start link; a student their own join link,
  // registering them the first time.
  async function joinFor(env, token, me, m) {
    if (!m.zoom_id) throw new HttpError(400, 'This class is not on Zoom.');
    if (m.zoom_id.startsWith('u:')) throw new HttpError(400, 'This meeting was started in Zoom. Open it in your Zoom app.');
    if (isStaff(me)) {
      const z = await api(env, m.teacher_id, 'GET', `/meetings/${m.zoom_id}`);
      return json({ url: z.start_url });
    }
    const have = await env.DB.prepare('SELECT join_url FROM zoom_registrants WHERE meeting_id = ? AND user_id = ?').bind(m.id, me.id).first();
    if (have) return json({ url: have.join_url });
    const user = await supa(env, token, '/auth/v1/user');
    if (!user?.email) throw new HttpError(400, 'Your account has no email, so Zoom cannot let you in. Ask your teacher.');
    const [first, ...rest] = String(me.name || 'Student').split(' ');
    const r = await api(env, m.teacher_id, 'POST', `/meetings/${m.zoom_id}/registrants`,
      { email: user.email, first_name: first || 'Student', last_name: rest.join(' ') || '-' });
    await env.DB.prepare(`INSERT OR REPLACE INTO zoom_registrants (meeting_id, user_id, name, email, registrant_id, join_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(m.id, me.id, me.name, user.email.toLowerCase(), r.registrant_id || r.id || '', r.join_url, now()).run();
    return json({ url: r.join_url });
  }

  // ── Connecting ──────────────────────────────────────────────────
  async function callback(env, url) {
    const [t, u, exp, page, sig] = String(url.searchParams.get('state') || '').split('.');
    const back = (q) => Response.redirect(`${site(env)}/teacher/${page === 'i' ? 'settings.html?zoom=' + q + '#integrations' : 'meetings.html?zoom=' + q}`, 302);
    if (!configured(env)) return back('off');
    if (!sig || !(Number(exp) > Date.now()) || sig !== await hmacHex(env.ZOOM_CLIENT_SECRET, `${t}.${u}.${exp}.${page}`)) return back('expired');
    const code = url.searchParams.get('code');
    if (!code) return back('cancelled');
    try {
      const tok = await tokenCall(env, { grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/zoom/callback` });
      const zr = await fetch(API + '/users/me', { headers: { Authorization: 'Bearer ' + tok.access_token } });
      const zu = await zr.json().catch(() => ({}));
      await env.DB.prepare(`INSERT INTO zoom_accounts (teacher_id, zoom_user_id, zoom_email, access_token, refresh_token, expires_at, connected_by, connected_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(teacher_id) DO UPDATE SET zoom_user_id = excluded.zoom_user_id, zoom_email = excluded.zoom_email,
          access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at,
          connected_by = excluded.connected_by, connected_at = excluded.connected_at`)
        .bind(t, String(zu.id || ''), String(zu.email || ''), tok.access_token, tok.refresh_token || '', expiry(tok), u, now()).run();
      return back('connected');
    } catch (err) {
      console.warn('zoom connect', err.message);
      return back('failed');
    }
  }

  // ── Who came, from Zoom ─────────────────────────────────────────
  async function whoFor(env, m, p) {
    let r = null;
    if (p.registrant_id) r = await env.DB.prepare('SELECT * FROM zoom_registrants WHERE meeting_id = ? AND registrant_id = ?').bind(m.id, p.registrant_id).first();
    if (!r && p.email) r = await env.DB.prepare('SELECT * FROM zoom_registrants WHERE meeting_id = ? AND email = ?').bind(m.id, String(p.email).toLowerCase()).first();
    if (r) return { id: r.user_id, name: r.name, role: 'student' };
    const name = String(p.user_name || 'Someone on Zoom').slice(0, 60);
    return { id: 'zoom:' + String(p.email || p.user_name || p.id || 'someone').toLowerCase().slice(0, 80), name, role: 'guest' };
  }
  // Which Lumen meeting a Zoom event is about. A class scheduled in Lumen
  // has the Zoom meeting's id. Any other meeting a connected teacher holds
  // (their own room, one made in Zoom) is tracked too: it is added to
  // Lumen the first time Zoom tells us about it, keyed by that sitting's
  // uuid (a personal room keeps its id for ever, a sitting does not), with
  // no course until the teacher says which group it was.
  async function meetingFor(env, o, event) {
    const zid = String(o.id || '');
    if (zid) {
      const m = await env.DB.prepare("SELECT * FROM meetings WHERE zoom_id = ? AND created_by <> 'zoom'").bind(zid).first();
      if (m) return m;
    }
    if (!o.uuid) return null;
    const key = 'u:' + String(o.uuid);
    const seen = await env.DB.prepare('SELECT * FROM meetings WHERE zoom_id = ?').bind(key).first();
    if (seen || event === 'meeting.ended' || event === 'meeting.participant_left') return seen || null;
    const acct = o.host_id && await env.DB.prepare('SELECT teacher_id FROM zoom_accounts WHERE zoom_user_id = ?').bind(String(o.host_id)).first();
    if (!acct) return null;
    const row = { id: crypto.randomUUID(), teacher_id: acct.teacher_id, course_id: '', group_id: null,
      title: String(o.topic || 'Zoom meeting').slice(0, 120), starts_at: o.start_time || now(),
      duration_min: Math.min(300, Math.max(10, Number(o.duration) || 60)), created_by: 'zoom', created_at: now(), zoom_id: key };
    await env.DB.prepare(`INSERT INTO meetings (id, teacher_id, course_id, group_id, title, starts_at, duration_min, created_by, created_at, zoom_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(row.id, row.teacher_id, row.course_id, row.group_id, row.title, row.starts_at,
      row.duration_min, row.created_by, row.created_at, row.zoom_id).run();
    return row;
  }

  async function webhook(req, env) {
    const secret = env.ZOOM_WEBHOOK_SECRET;
    if (!secret) throw new HttpError(404, 'Not found.');
    const raw = await req.text();
    let body;
    try { body = JSON.parse(raw); } catch (_) { throw new HttpError(400, 'Bad request.'); }
    // Zoom checks the address once when the app is set up.
    if (body.event === 'endpoint.url_validation') {
      const plain = String(body.payload?.plainToken || '');
      return json({ plainToken: plain, encryptedToken: await hmacHex(secret, plain) });
    }
    const ts = req.headers.get('x-zm-request-timestamp') || '';
    const sig = req.headers.get('x-zm-signature') || '';
    if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || sig !== 'v0=' + await hmacHex(secret, `v0:${ts}:${raw}`)) {
      throw new HttpError(401, 'Bad signature.');
    }
    // The teacher removed Lumen from their Zoom account: forget the
    // connection at once (Zoom's rule, and the privacy page's promise).
    if (body.event === 'app_deauthorized') {
      const zu = String(body.payload?.user_id || '');
      if (zu) await env.DB.prepare('DELETE FROM zoom_accounts WHERE zoom_user_id = ?').bind(zu).run();
      return json({ ok: true });
    }
    const o = body.payload?.object || {};
    const m = await meetingFor(env, o, body.event);
    if (!m) return json({ ok: true });
    const p = o.participant || {};
    if (body.event === 'meeting.started') {
      await env.DB.prepare('UPDATE meetings SET started_at = COALESCE(started_at, ?) WHERE id = ?').bind(o.start_time || now(), m.id).run();
    } else if (body.event === 'meeting.ended') {
      await env.DB.prepare('UPDATE meetings SET started_at = COALESCE(started_at, ?), ended_at = ? WHERE id = ?').bind(o.start_time || now(), o.end_time || now(), m.id).run();
      await env.DB.prepare('UPDATE attendance SET left_at = ? WHERE meeting_id = ? AND left_at IS NULL').bind(o.end_time || now(), m.id).run();
    } else if (body.event === 'meeting.participant_joined') {
      if (p.id && o.host_id && p.id === o.host_id) return json({ ok: true });     // the teacher
      const who = await whoFor(env, m, p);
      const at = p.join_time || now();
      // Zoom sends an event again when it is not sure it arrived.
      const dup = await env.DB.prepare('SELECT 1 FROM attendance WHERE meeting_id = ? AND user_id = ? AND joined_at = ?').bind(m.id, who.id, at).first();
      if (!dup) {
        await env.DB.prepare('INSERT INTO attendance (meeting_id, user_id, name, role, joined_at) VALUES (?, ?, ?, ?, ?)')
          .bind(m.id, who.id, who.name, who.role, at).run();
      }
      await env.DB.prepare('UPDATE meetings SET started_at = COALESCE(started_at, ?) WHERE id = ?').bind(at, m.id).run();
    } else if (body.event === 'meeting.participant_left') {
      if (p.id && o.host_id && p.id === o.host_id) return json({ ok: true });
      const who = await whoFor(env, m, p);
      await env.DB.prepare('UPDATE attendance SET left_at = ? WHERE meeting_id = ? AND user_id = ? AND left_at IS NULL')
        .bind(p.leave_time || now(), m.id, who.id).run();
    }
    return json({ ok: true });
  }

  async function zoomRoute(req, env, url, parts) {
    const what = parts[1];
    if (what === 'webhook' && req.method === 'POST') return webhook(req, env);
    if (what === 'callback' && req.method === 'GET') return callback(env, url);
    const me = await whoIs(env, bearer(req));
    if (!isStaff(me)) throw new HttpError(403, 'Only the teacher can do that.');
    if (what === 'status' && req.method === 'GET') {
      const a = configured(env) && await env.DB.prepare('SELECT zoom_email FROM zoom_accounts WHERE teacher_id = ?').bind(me.teacherId).first();
      return json({ configured: configured(env), connected: !!a, email: a ? a.zoom_email || null : null });
    }
    if (what === 'connect' && req.method === 'POST') {
      if (!configured(env)) throw new HttpError(400, 'Zoom is not switched on for Lumen yet.');
      const exp = Date.now() + 15 * 60_000;
      const body = await req.json().catch(() => ({}));
      const data = `${me.teacherId}.${me.id}.${exp}.${body.back === 'integrations' ? 'i' : 'm'}`;
      const state = `${data}.${await hmacHex(env.ZOOM_CLIENT_SECRET, data)}`;
      return json({ url: `${OAUTH}/authorize?response_type=code&client_id=${encodeURIComponent(env.ZOOM_CLIENT_ID)}`
        + `&redirect_uri=${encodeURIComponent(url.origin + '/zoom/callback')}&state=${encodeURIComponent(state)}` });
    }
    if (what === 'disconnect' && req.method === 'POST') {
      await env.DB.prepare('DELETE FROM zoom_accounts WHERE teacher_id = ?').bind(me.teacherId).run();
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }

  return { zoomRoute, createFor, updateFor, removeFor, joinFor, configured };
}
