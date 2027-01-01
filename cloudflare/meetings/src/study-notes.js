// The Notes tab: a shared shelf of study notes, on Cloudflare (D1
// "lumen-meetings", files in R2).
//
// A teacher posts notes for the groups they choose. A student adds their
// own (words, pictures, a PDF of up to 120 MB, a link), and it goes to
// everyone on their courses. SHOW_STUDENT_NOTES says when: 'approved'
// waits for the teacher to say yes, 'now' shows it straight away. The
// pages read the rule from here, so this one word is all there is to change.
//
//   GET    /studynotes                    student: { rule, shared, mine }
//                                         staff:   { rule, notes } they posted
//   GET    /studynotes?from=students      staff: { notes, more, waiting }; &q= name or title, &before= older,
//                                         &about=l:<lesson> or c:<course> (no one lesson)
//   POST   /studynotes                    { title, author, body, link, targets?, lesson?, course? } → { id }
//                                         targets, author: staff. course: a student's, for one of several
//   PUT    /studynotes/:id                the same, by whoever may change it
//   PATCH  /studynotes/:id                staff, a student's note: { status: 'shared' | 'hidden', seen: updated_at }
//   DELETE /studynotes/:id                with its files
//   PUT    /studynotes/:id/reaction       { emoji } or { emoji: null } to take it back → { reactions, reacted }
//   GET, POST /studynotes/:id/comments    { comments } or { body } → the comment; not on a note that is not shared
//   DELETE /studynotes/:id/comments/:cid  your own; staff, any in their space
//   PUT, DELETE /studynotes/:id/cover     the picture on the front, the bytes themselves
//   GET    /studynotes/cover/:id?exp&sig  that picture
//   POST   /studynotes/:id/files          { name, size } → { id, partSize }; then
//   PUT    /studynotes/:id/files/:fid/:n    each part → { n, etag }; then
//   POST   /studynotes/:id/files/:fid       { parts } to finish
//   DELETE /studynotes/:id/files/:fid
//   GET    /studynotes/file/:fid          who may see it: { title, name, mime, url, download }
//   GET    /studynotes/raw/:fid?exp&sig   the file itself, in pieces if asked (Range)

export const SHOW_STUDENT_NOTES = 'approved';   // or 'now'
export const MAX_FILE = 120 * 1024 * 1024;
export const MAX_FILES = 10;
export const PART = 8 * 1024 * 1024;
const STUDENT_NOTES = 300;                    // per student
const STUDENT_BYTES = 300 * 1024 * 1024;      // per student, all their files
export const EMOJI = ['love', 'fire', 'clap', 'idea', 'wow'];
const COVER_BYTES = 1024 * 1024;              // the page sends about 80 KB
const COMMENTS_EACH = 50;                     // per person, per note
const LINK_MS = 6 * 3600_000;
const PAGE = 50;

export function studyNotes({ HttpError, json, whoIs, supa, isStaff, bearer, hmacKey, b64u, rule = SHOW_STUDENT_NOTES }) {
  const now = () => new Date().toISOString();
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const parse = (v) => { try { return JSON.parse(v || '[]'); } catch (_) { return []; } };

  // What the file really is, from its first bytes. The browser's word is
  // not taken for it: this is served back from our own address.
  function kindOf(b) {
    const at = (i, ...x) => x.every((v, k) => b[i + k] === v);
    if (at(0, 0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
    if (at(0, 0xFF, 0xD8, 0xFF)) return 'image/jpeg';
    if (at(0, 0x89, 0x50, 0x4E, 0x47)) return 'image/png';
    if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
    if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
    return null;
  }

  const sign = async (env, fid, exp) =>
    b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(`studynote.${fid}.${exp}`)));

  function cleanNote(body) {
    const title = str(body.title, 160);
    if (!title) throw new HttpError(400, 'Give the note a title.');
    let link = str(body.link, 1000);
    if (link) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) link = 'https://' + link;
      let u = null;
      try { u = new URL(link); } catch (_) {}
      if (!u || !['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'That link does not look right. It should start with https://');
      link = u.href;
    }
    return { title, author: str(body.author, 80), body: str(body.body, 20000), link };
  }

  // The groups a teacher ticked, checked against their own courses. Two
  // questions to Supabase however many are ticked.
  async function cleanTargets(env, token, me, targets) {
    const list = (Array.isArray(targets) ? targets : []).slice(0, 60);
    if (!list.length) throw new HttpError(400, 'Choose at least one group.');
    const [courses, groups] = await Promise.all([
      supa(env, token, `/rest/v1/courses?teacher_id=eq.${me.teacherId}&select=id,title`),
      supa(env, token, `/rest/v1/groups?teacher_id=eq.${me.teacherId}&select=id,name,course_id`),
    ]);
    return list.map(t => {
      const c = (courses || []).find(x => x.id === t?.course_id);
      if (!c) throw new HttpError(400, 'That course is not in this space.');
      if (!t.group_id) return { course_id: c.id, group_id: null, course_title: c.title || '', group_name: '' };
      const g = (groups || []).find(x => x.id === t.group_id && x.course_id === c.id);
      if (!g) throw new HttpError(400, 'That group is not on this course.');
      return { course_id: c.id, group_id: g.id, course_title: c.title || '', group_name: g.name || '' };
    });
  }

  // The lesson a note is about, if the person can open that lesson. It is
  // kept on the course it belongs to: { course_id, group_id, lesson_id }.
  async function onLesson(env, token, me, lesson, targets) {
    const id = String(lesson);
    const [l] = /^[\w-]{1,40}$/.test(id) ? (await supa(env, token, `/rest/v1/lessons?id=eq.${id}&teacher_id=eq.${me.teacherId}&select=id,modules(course_id)`)) || [] : [];
    if (!l?.modules) throw new HttpError(400, 'That lesson was not found.');
    if (!targets.some(t => t.course_id === l.modules.course_id)) throw new HttpError(400, 'That lesson is on another course. Choose who sees it on that course too.');
    return targets.map(t => t.course_id === l.modules.course_id ? { ...t, lesson_id: l.id } : t);
  }
  // A student's note goes to everyone on their courses in this space, or on
  // the one course they chose, or the one its lesson is on.
  async function studentTargets(env, token, me, body) {
    const all = [...new Set(me.enrolments.filter(e => !e.teacher_id || e.teacher_id === me.teacherId).map(e => e.course_id))].map(c => ({ course_id: c, group_id: null }));
    if (body.lesson) return (await onLesson(env, token, me, body.lesson, all)).filter(t => t.lesson_id);
    if (!body.course) return all;
    const one = all.filter(t => t.course_id === body.course);
    if (!one.length) throw new HttpError(400, 'You are not on that course.');
    return one;
  }
  const lessonOf = (targets) => targets.find(t => t.lesson_id)?.lesson_id || null;

  const reaches = (me, n) => parse(n.targets).some(t =>
    me.enrolments.some(e => e.course_id === t.course_id && (!t.group_id || e.group_id === t.group_id)));

  // A student sees what is shared with their groups, and all their own.
  const maySee = (me, n) => n.teacher_id === me.teacherId
    && (isStaff(me) || n.owner_id === me.id || (n.status === 'shared' && reaches(me, n)));

  // Notes as the page wants them, each with its files, cover, reactions and
  // how many comments it has.
  async function shape(env, rows, staff, me, origin) {
    const by = [new Map(), new Map(), new Map(), new Map()];
    const [files, reacts, talk, covers] = by;
    for (let i = 0; i < rows.length; i += 90) {            // D1 takes 100 values at most
      const ids = rows.slice(i, i + 90).map(r => r.id), list = `(${ids.map(() => '?').join(',')})`;
      const got = await env.DB.batch([
        env.DB.prepare(`SELECT id, note_id, name, mime, size FROM study_note_files WHERE upload_id IS NULL AND note_id IN ${list} ORDER BY created_at, id`).bind(...ids),
        env.DB.prepare(`SELECT note_id, emoji, COUNT(*) AS n, SUM(user_id = ?) AS me FROM study_note_reactions WHERE note_id IN ${list} GROUP BY note_id, emoji`).bind(me.id, ...ids),
        env.DB.prepare(`SELECT note_id, COUNT(*) AS n FROM study_note_comments WHERE note_id IN ${list} GROUP BY note_id`).bind(...ids),
        env.DB.prepare(`SELECT note_id, r2_key FROM study_note_covers WHERE note_id IN ${list}`).bind(...ids),
      ]);
      got.forEach((g, k) => { for (const { note_id, ...x } of g.results) by[k].set(note_id, [...(by[k].get(note_id) || []), x]); });
    }
    // The same address for hours, so a phone keeps the picture it has.
    const exp = (Math.floor(Date.now() / LINK_MS) + 2) * LINK_MS;
    return Promise.all(rows.map(async r => ({
      id: r.id, title: r.title, body: r.body, link: r.link || '', by: r.by_staff ? r.author : r.owner_name, by_staff: !!r.by_staff, own: r.owner_id === me.id,
      status: r.status, created_at: r.created_at, updated_at: r.updated_at, files: files.get(r.id) || [],
      cover: covers.has(r.id) ? `${origin}/studynotes/cover/${r.id}?exp=${exp}&sig=${await sign(env, 'cover.' + r.id, exp)}&v=${covers.get(r.id)[0].r2_key.slice(-8)}` : '',
      ...tally(reacts.get(r.id)), comments: talk.get(r.id)?.[0].n || 0,
      lesson: lessonOf(parse(r.targets)), course: parse(r.targets).length === 1 ? parse(r.targets)[0].course_id : null,
      ...(staff ? { targets: parse(r.targets) } : {}),
    })));
  }
  const tally = (rows = []) => ({ reactions: Object.fromEntries(rows.map(x => [x.emoji, x.n])), reacted: rows.find(x => x.me)?.emoji || null });

  async function serveCover(req, env, id, url) {
    const exp = Number(url.searchParams.get('exp'));
    if (!(exp > Date.now()) || url.searchParams.get('sig') !== await sign(env, 'cover.' + id, exp)) throw new HttpError(403, 'This link has expired.');
    const c = await env.DB.prepare('SELECT * FROM study_note_covers WHERE note_id = ?').bind(id).first();
    const obj = c && await env.REC.get(c.r2_key);
    if (!obj) throw new HttpError(404, 'That picture was not found.');
    return new Response(req.method === 'HEAD' ? null : obj.body, { headers: {
      'Content-Type': c.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=21600' } });
  }

  async function serve(req, env, fid, url) {
    const exp = Number(url.searchParams.get('exp'));
    if (!(exp > Date.now()) || url.searchParams.get('sig') !== await sign(env, fid, exp))
      throw new HttpError(403, 'This link has expired. Open the note again from Lumen.');
    const f = await env.DB.prepare('SELECT * FROM study_note_files WHERE id = ? AND upload_id IS NULL').bind(fid).first();
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('Range') || '');
    const from = m ? Number(m[1]) : 0;
    if (f && m && from >= f.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${f.size}` } });
    const to = f && m ? Math.min(m[2] ? Number(m[2]) : f.size - 1, f.size - 1) : (f?.size || 0) - 1;
    const obj = f && await env.REC.get(f.r2_key, m ? { range: { offset: from, length: to - from + 1 } } : undefined);
    if (!obj) throw new HttpError(404, 'That file was not found.');
    return new Response(req.method === 'HEAD' ? null : obj.body, { status: m ? 206 : 200, headers: {
      'Content-Type': f.mime,
      'Content-Length': String(to - from + 1),
      ...(m ? { 'Content-Range': `bytes ${from}-${to}/${f.size}` } : {}),
      'Accept-Ranges': 'bytes',
      // PDF.js, on the site's own address, may only read these if told so.
      'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Encoding',
      'Content-Disposition': `${url.searchParams.get('dl') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600, no-transform',
    } });
  }

  // A student who changes a note after it was approved is asked for a yes
  // again, or approval would mean nothing.
  const touch = (env, note) => env.DB.prepare('UPDATE study_notes SET updated_at = ?, status = ? WHERE id = ?')
    .bind(now(), note.by_staff || rule === 'now' ? note.status : 'pending', note.id).run();

  async function studyNotesRoute(req, env, url, parts) {
    if (parts[1] === 'raw' && parts[2] && ['GET', 'HEAD'].includes(req.method)) return serve(req, env, parts[2], url);
    if (parts[1] === 'cover' && parts[2] && ['GET', 'HEAD'].includes(req.method)) return serveCover(req, env, parts[2], url);

    const token = bearer(req);
    const me = await whoIs(env, token);
    if (!me.teacherId || !(isStaff(me) || me.role === 'student')) throw new HttpError(403, 'Sign in to Lumen to see that.');
    const staff = isStaff(me);
    // What students add is theirs, so an assistant needs the same
    // permission here as the page asks for (js/auth.js).
    if (me.role === 'assistant') {
      const [p] = (await supa(env, token, `/rest/v1/profiles?id=eq.${me.id}&select=staff_perms`)) || [];
      if (!p || (p.staff_perms != null && !(Array.isArray(p.staff_perms) && p.staff_perms.includes('announcements'))))
        throw new HttpError(403, 'Your teacher has not given you this page.');
    }
    if (parts[1] === 'file' && parts[2] && req.method === 'GET') {
      const f = await env.DB.prepare(`SELECT f.id AS fid, f.name, f.mime, s.* FROM study_note_files f
        JOIN study_notes s ON s.id = f.note_id WHERE f.id = ? AND f.upload_id IS NULL`).bind(parts[2]).first();
      if (!f || !maySee(me, f)) throw new HttpError(404, 'That file was not found.');
      const exp = Date.now() + LINK_MS;
      const link = `${url.origin}/studynotes/raw/${f.fid}?exp=${exp}&sig=${await sign(env, f.fid, exp)}`;
      return json({ title: f.title, name: f.name, mime: f.mime, url: link, download: link + '&dl=1' });
    }
    const id = parts[1];

    if (!id && req.method === 'GET') {
      if (staff && url.searchParams.get('from') === 'students') {
        const q = str(url.searchParams.get('q'), 80).replace(/[\\%_]/g, '\\$&');
        const before = str(url.searchParams.get('before'), 40) || '9999';
        const [, kind, what] = /^([lc]):([\w-]{1,40})$/.exec(url.searchParams.get('about') || '') || [];
        const about = kind === 'l' ? 'AND instr(targets, ?) > 0' : kind ? `AND instr(targets, ?) > 0 AND instr(targets, '"lesson_id"') = 0` : '';
        const { results } = await env.DB.prepare(`SELECT * FROM study_notes WHERE teacher_id = ? AND by_staff = 0 AND updated_at < ? ${about}
          AND (owner_name LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT ${PAGE + 1}`)
          .bind(me.teacherId, before, ...(kind ? [`"${kind === 'l' ? 'lesson' : 'course'}_id":"${what}"`] : []), `%${q}%`, `%${q}%`).all();
        const w = await env.DB.prepare("SELECT COUNT(*) AS n FROM study_notes WHERE teacher_id = ? AND by_staff = 0 AND status = 'pending'").bind(me.teacherId).first();
        return json({ rule, notes: await shape(env, results.slice(0, PAGE), true, me, url.origin), more: results.length > PAGE, waiting: w.n });
      }
      if (staff) {
        const { results } = await env.DB.prepare('SELECT * FROM study_notes WHERE teacher_id = ? AND by_staff = 1 ORDER BY created_at DESC LIMIT 300').bind(me.teacherId).all();
        return json({ rule, notes: await shape(env, results, true, me, url.origin) });
      }
      const [all, mine] = await Promise.all([
        env.DB.prepare("SELECT * FROM study_notes WHERE teacher_id = ? AND owner_id <> ? AND status = 'shared' ORDER BY by_staff DESC, created_at DESC LIMIT 1000").bind(me.teacherId, me.id).all(),
        env.DB.prepare('SELECT * FROM study_notes WHERE teacher_id = ? AND owner_id = ? AND by_staff = 0 ORDER BY updated_at DESC LIMIT ?').bind(me.teacherId, me.id, STUDENT_NOTES).all(),
      ]);
      return json({ rule,
        shared: await shape(env, all.results.filter(n => reaches(me, n)).slice(0, 300), false, me, url.origin),
        mine: await shape(env, mine.results, false, me, url.origin) });
    }

    if (!id && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const n = cleanNote(body);
      let targets = staff ? await cleanTargets(env, token, me, body.targets) : await studentTargets(env, token, me, body);
      if (staff && body.lesson) targets = await onLesson(env, token, me, body.lesson, targets);
      if (!staff) {
        const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM study_notes WHERE owner_id = ? AND by_staff = 0').bind(me.id).first();
        if (c.n >= STUDENT_NOTES) throw new HttpError(400, `You have ${STUDENT_NOTES} notes already. Delete one first.`);
      }
      const nid = crypto.randomUUID(), at = now();
      await env.DB.prepare(`INSERT INTO study_notes (id, teacher_id, owner_id, owner_name, by_staff, author, status, title, body, link, targets, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(nid, me.teacherId, me.id, me.name, staff ? 1 : 0, staff ? n.author : '', staff || rule === 'now' ? 'shared' : 'pending', n.title, n.body, n.link, JSON.stringify(targets), at, at).run();
      return json({ id: nid }, 201);
    }

    // The teacher's yes or no to a student's note. `seen` is the version
    // they looked at: one changed since then needs looking at again.
    if (id && !parts[2] && req.method === 'PATCH') {
      if (!staff) throw new HttpError(403, 'Only the teacher can do that.');
      const body = await req.json().catch(() => ({}));
      if (!['shared', 'hidden'].includes(body.status)) throw new HttpError(400, 'Choose to share it or not.');
      const n = await env.DB.prepare('SELECT updated_at FROM study_notes WHERE id = ? AND teacher_id = ? AND by_staff = 0').bind(id, me.teacherId).first();
      if (!n) throw new HttpError(404, 'That note was not found.');
      const done = await env.DB.prepare('UPDATE study_notes SET status = ? WHERE id = ? AND updated_at = ?').bind(body.status, id, String(body.seen || '')).run();
      if (!done.meta.changes) throw new HttpError(409, 'The student has just changed this note. Look at it again first.');
      return json({ ok: true });
    }

    // Reactions and comments: anyone who can see a note that is shared.
    if (id && (parts[2] === 'reaction' || parts[2] === 'comments')) {
      const n = await env.DB.prepare('SELECT * FROM study_notes WHERE id = ?').bind(id).first();
      if (!n || !maySee(me, n)) throw new HttpError(404, 'That note was not found.');
      const open = () => { if (n.status !== 'shared') throw new HttpError(409, 'This note is not shared with the class.'); };

      if (parts[2] === 'reaction' && !parts[3] && req.method === 'PUT') {
        open();
        if (n.owner_id === me.id) throw new HttpError(400, 'This one is yours. Reactions come from everyone else.');
        const { emoji = null } = await req.json().catch(() => ({}));
        if (emoji !== null && !EMOJI.includes(emoji)) throw new HttpError(400, 'Choose one of the reactions.');
        await (emoji ? env.DB.prepare('INSERT OR REPLACE INTO study_note_reactions (note_id, user_id, emoji) VALUES (?, ?, ?)').bind(id, me.id, emoji)
          : env.DB.prepare('DELETE FROM study_note_reactions WHERE note_id = ? AND user_id = ?').bind(id, me.id)).run();
        const { results } = await env.DB.prepare('SELECT emoji, COUNT(*) AS n, SUM(user_id = ?) AS me FROM study_note_reactions WHERE note_id = ? GROUP BY emoji').bind(me.id, id).all();
        return json(tally(results));
      }
      const say = (c) => ({ id: c.id, name: c.name, role: c.role, body: c.body, created_at: c.created_at, mine: c.user_id === me.id });
      if (parts[2] === 'comments' && !parts[3] && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM (SELECT * FROM study_note_comments WHERE note_id = ? ORDER BY created_at DESC LIMIT 500) ORDER BY created_at').bind(id).all();
        return json({ comments: results.map(say) });
      }
      if (parts[2] === 'comments' && !parts[3] && req.method === 'POST') {
        open();
        const body = str((await req.json().catch(() => ({}))).body, 1000);
        if (!body) throw new HttpError(400, 'Write something first.');
        const had = await env.DB.prepare('SELECT COUNT(*) AS n FROM study_note_comments WHERE note_id = ? AND user_id = ?').bind(id, me.id).first();
        if (had.n >= COMMENTS_EACH) throw new HttpError(400, 'You have said a lot on this note already.');
        const c = { id: crypto.randomUUID(), user_id: me.id, name: me.name || '', role: me.role, body, created_at: now() };
        await env.DB.prepare('INSERT INTO study_note_comments (id, note_id, user_id, name, role, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(c.id, id, c.user_id, c.name, c.role, c.body, c.created_at).run();
        return json(say(c), 201);
      }
      if (parts[2] === 'comments' && parts[3] && req.method === 'DELETE') {
        const done = await env.DB.prepare('DELETE FROM study_note_comments WHERE id = ? AND note_id = ? AND (user_id = ? OR ?)').bind(parts[3], id, me.id, staff ? 1 : 0).run();
        if (!done.meta.changes) throw new HttpError(404, 'That comment was not found.');
        return json({ ok: true });
      }
      throw new HttpError(404, 'Not found.');
    }

    // Changing one: a student only their own; staff only what staff posted.
    // A teacher reads a student's note but does not rewrite it.
    const note = id && await env.DB.prepare(staff
      ? 'SELECT * FROM study_notes WHERE id = ? AND teacher_id = ? AND by_staff = 1'
      : 'SELECT * FROM study_notes WHERE id = ? AND owner_id = ? AND by_staff = 0').bind(id, staff ? me.teacherId : me.id).first();
    if (!note) throw new HttpError(404, 'That note was not found.');

    if (!parts[2] && req.method === 'PUT') {
      const body = await req.json().catch(() => ({}));
      const n = cleanNote(body);
      // No word about the lesson leaves it as it was.
      let targets = parse(note.targets);
      if (staff) {
        const was = targets.find(t => t.lesson_id);
        targets = await cleanTargets(env, token, me, body.targets);
        if (body.lesson) targets = await onLesson(env, token, me, body.lesson, targets);
        else if (body.lesson === undefined && was) targets = targets.map(t => t.course_id === was.course_id ? { ...t, lesson_id: was.lesson_id } : t);
      } else if (body.lesson !== undefined) targets = await studentTargets(env, token, me, body);
      await env.DB.prepare('UPDATE study_notes SET title = ?, author = ?, body = ?, link = ?, targets = ? WHERE id = ?')
        .bind(n.title, staff ? n.author : '', n.body, n.link, JSON.stringify(targets), id).run();
      await touch(env, note);
      return json({ ok: true });
    }
    if (!parts[2] && req.method === 'DELETE') {
      const { results } = await env.DB.prepare('SELECT r2_key FROM study_note_files WHERE note_id = ?').bind(id).all();
      const cover = await env.DB.prepare('SELECT r2_key FROM study_note_covers WHERE note_id = ?').bind(id).first();
      const keys = [...results, cover].filter(Boolean).map(f => f.r2_key);
      if (keys.length) await env.REC.delete(keys);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM study_note_files WHERE note_id = ?').bind(id),
        ...['reactions', 'comments', 'covers'].map(t => env.DB.prepare(`DELETE FROM study_note_${t} WHERE note_id = ?`).bind(id)),
        env.DB.prepare('DELETE FROM study_notes WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }

    // A new key each time, so an old picture is never shown from a cache.
    if (parts[2] === 'cover' && ['PUT', 'DELETE'].includes(req.method)) {
      const old = await env.DB.prepare('SELECT r2_key FROM study_note_covers WHERE note_id = ?').bind(id).first();
      if (req.method === 'PUT') {
        if (Number(req.headers.get('Content-Length')) > COVER_BYTES) throw new HttpError(413, 'That picture is too big.');
        const data = await req.arrayBuffer();
        if (data.byteLength > COVER_BYTES) throw new HttpError(413, 'That picture is too big.');
        const mime = kindOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)));
        if (!mime || mime === 'application/pdf') throw new HttpError(400, 'The cover has to be a picture.');
        const key = `study-notes/${note.teacher_id}/${id}/cover-${crypto.randomUUID()}`;
        await env.REC.put(key, data);
        await env.DB.prepare('INSERT OR REPLACE INTO study_note_covers (note_id, r2_key, mime) VALUES (?, ?, ?)').bind(id, key, mime).run();
      } else await env.DB.prepare('DELETE FROM study_note_covers WHERE note_id = ?').bind(id).run();
      if (old) await env.REC.delete(old.r2_key);
      await touch(env, note);
      return json({ ok: true });
    }

    if (parts[2] !== 'files') throw new HttpError(404, 'Not found.');
    const tooBig = () => new HttpError(413, 'That file is too big. The limit is 120 MB.');
    const room = async (size) => {
      if (size > MAX_FILE) throw tooBig();
      if (staff) return;
      const used = await env.DB.prepare(`SELECT COALESCE(SUM(f.size), 0) AS n FROM study_note_files f
        JOIN study_notes s ON s.id = f.note_id WHERE s.owner_id = ? AND s.by_staff = 0 AND f.upload_id IS NULL`).bind(me.id).first();
      if (used.n + size > STUDENT_BYTES) throw new HttpError(400, 'Your notes are full (300 MB). Delete some files first.');
    };

    if (!parts[3] && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      if (!(Number(body.size) > 0)) throw new HttpError(400, 'That file is empty.');
      await room(Number(body.size));
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM study_note_files WHERE note_id = ? AND upload_id IS NULL').bind(id).first();
      if (c.n >= MAX_FILES) throw new HttpError(400, `A note can have ${MAX_FILES} files.`);
      const fid = crypto.randomUUID(), key = `study-notes/${note.teacher_id}/${id}/${fid}`;
      const mpu = await env.REC.createMultipartUpload(key);
      await env.DB.prepare('INSERT INTO study_note_files (id, note_id, r2_key, upload_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
        .bind(fid, id, key, mpu.uploadId, str(body.name, 160) || 'file', '', now()).run();
      return json({ id: fid, partSize: PART }, 201);
    }
    const f = parts[3] && await env.DB.prepare('SELECT * FROM study_note_files WHERE id = ? AND note_id = ?').bind(parts[3], id).first();
    if (!f) throw new HttpError(404, 'That file was not found.');

    if (parts[4] && req.method === 'PUT') {
      const n = Number(parts[4]);
      if (!f.upload_id) throw new HttpError(409, 'This file is already finished.');
      if (!Number.isInteger(n) || n < 1 || n > Math.ceil(MAX_FILE / PART)) throw tooBig();
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > PART) throw new HttpError(400, 'Bad part size.');
      if (n === 1) {
        const mime = kindOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)));
        if (!mime) throw new HttpError(400, 'Only pictures and PDFs can be added.');
        await env.DB.prepare('UPDATE study_note_files SET mime = ? WHERE id = ?').bind(mime, f.id).run();
      }
      const up = await env.REC.resumeMultipartUpload(f.r2_key, f.upload_id).uploadPart(n, data);
      return json({ n, etag: up.etag });
    }
    if (!parts[4] && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      if (!f.upload_id) return json({ ok: true });
      if (!f.mime) throw new HttpError(400, 'The file did not arrive. Try again.');
      const done = (Array.isArray(body.parts) ? body.parts : []).map(p => ({ partNumber: Number(p?.n), etag: String(p?.etag || '') }));
      let obj;
      try { obj = await env.REC.resumeMultipartUpload(f.r2_key, f.upload_id).complete(done); }
      catch (_) { throw new HttpError(400, 'The file did not arrive in one piece. Try again.'); }
      try { await room(obj.size); } catch (e) {            // what was declared is not what came
        await env.REC.delete(f.r2_key);
        await env.DB.prepare('DELETE FROM study_note_files WHERE id = ?').bind(f.id).run();
        throw e;
      }
      await env.DB.prepare('UPDATE study_note_files SET upload_id = NULL, size = ? WHERE id = ?').bind(obj.size, f.id).run();
      await touch(env, note);
      return json({ ok: true });
    }
    if (!parts[4] && req.method === 'DELETE') {
      if (f.upload_id) { try { await env.REC.resumeMultipartUpload(f.r2_key, f.upload_id).abort(); } catch (_) {} }
      else await env.REC.delete(f.r2_key);
      await env.DB.prepare('DELETE FROM study_note_files WHERE id = ?').bind(f.id).run();
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }

  return { studyNotesRoute, cleanNote, kindOf };
}
