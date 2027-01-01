// The Student notes tab, on this computer only: the class server under
// `wrangler dev`, a stand-in for the sign-in, made-up people and a made-up
// 23 MB notebook. Nothing real is touched.
//
//   node qa/notes-qa.cjs          (Node 20, from cloudflare/meetings)
//   OUT=<folder>  where the pictures go        PORT=<n>  uses n, n+1 and n+2
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), zlib = require('zlib'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../../..'), HERE = path.join(__dirname, '..');
const puppeteer = require(path.join(ROOT, 'node_modules/puppeteer-core'));
globalThis.self = globalThis; require('vm').runInThisContext(fs.readFileSync(path.join(ROOT, 'assets/vendor/pdf-lib-1.17.1.min.js'), 'utf8'));
const { PDFDocument } = globalThis.PDFLib;
const OUT = process.env.OUT || os.tmpdir();
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = +(process.env.PORT || 8891), SITE = P, SUPA = P + 1, API = P + 2;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0, dev, b;
setTimeout(() => { console.log('FAIL (took too long)'); dev?.kill(); b?.process()?.kill(); process.exit(1); }, 170000).unref();
const check = (ok, what, extra) => { console.log(ok ? 'PASS' : 'FAIL', what, ok || extra === undefined ? '' : JSON.stringify(extra)); ok ? passed++ : failed++; };
async function until(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

// 0 teacher; 1 and 2 in group A; 3 in group B; 4 on another course;
// 5 another teacher; 6 an assistant without this page.
const WHO = [
  { full_name: 'Ms. Test', role: 'teacher' }, { full_name: 'Adam Sample', role: 'student', g: 'gA' }, { full_name: 'Bella Sample', role: 'student', g: 'gA' },
  { full_name: 'Carim Sample', role: 'student', g: 'gB' }, { full_name: 'Dina Sample', role: 'student', c: 'c2', g: null },
  { full_name: 'Mr. Other', role: 'teacher', teacher_id: 't2' }, { full_name: 'Helper Sample', role: 'assistant', staff_perms: ['tests'] }];
const COURSES = [{ id: 'c1', title: 'ACT Biology' }, { id: 'c2', title: 'Psychology' }];
const UNITS = [{ id: 'm1', title: 'Cells', course_id: 'c1', order_index: 0, lessons: [{ id: 'L1', title: 'Cell division', order_index: 0 }, { id: 'L2', title: 'Transport', order_index: 1 }] }];
const GROUPS = [{ id: 'gA', name: 'Group A', course_id: 'c1' }, { id: 'gB', name: 'Group B', course_id: 'c1' }];

const top = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-notes-qa-')), dir = path.join(top, 'cloudflare/meetings');
fs.cpSync(path.join(ROOT, 'api/_lib'), path.join(top, 'api/_lib'), { recursive: true });
fs.writeFileSync(path.join(top, 'package.json'), '{"type":"module"}');
fs.cpSync(path.join(HERE, 'src'), path.join(dir, 'src'), { recursive: true });
fs.writeFileSync(path.join(dir, 'schema.sql'), fs.readFileSync(path.join(HERE, 'schema.sql'), 'utf8').replace(/^(\s*)ended_at\s+TEXT,/m, '$1zoom_id TEXT,\n$&'));
fs.writeFileSync(path.join(dir, 'wrangler.json'), JSON.stringify({ name: 'lumen-notes-qa', main: 'src/index.js', compatibility_date: '2026-05-03',
  vars: { SUPABASE_URL: `http://127.0.0.1:${SUPA}`, SUPABASE_ANON_KEY: 'x', SITE_ORIGINS: '', SFU_APP_ID: 'none', GUEST_SECRET: 'local' },
  d1_databases: [{ binding: 'DB', database_name: 'qa', database_id: '00000000-0000-0000-0000-000000000000' }],
  r2_buckets: [{ binding: 'REC', bucket_name: 'qa-rec' }],
  durable_objects: { bindings: [{ name: 'ROOM', class_name: 'Room' }] }, migrations: [{ tag: 'v1', new_sqlite_classes: ['Room'] }] }));
const WR = process.env.WRANGLER || path.join(path.dirname(process.execPath), 'wrangler');
const wenv = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };

const supa = http.createServer((q, r) => {
  const i = +(/local-(\d+)/.exec(q.headers.authorization || '')?.[1] ?? 0), w = WHO[i], id = 'u' + i, t = w.teacher_id || 't1';
  const out = q.url.startsWith('/auth/') ? { id }
    : q.url.includes('/profiles') ? [{ id, is_active: true, teacher_id: t, ...w }]
    : q.url.includes('/enrollments') ? [{ course_id: w.c || 'c1', group_id: w.g, teacher_id: 't1' }]
    : t !== 't1' ? [] : q.url.includes('/courses') ? COURSES : q.url.includes('/groups') ? GROUPS
    : q.url.includes('/lessons') ? [['L1', 'c1'], ['L2', 'c1'], ['L9', 'c2']].filter(l => q.url.includes('id=eq.' + l[0] + '&')).map(l => ({ id: l[0], modules: { course_id: l[1] } })) : [];
  r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(out));
});
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const site = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname, f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
  let body = fs.readFileSync(f);
  if (p === '/js/auth.js') body = String(body).replace(/const MEETINGS_API = '[^']+'/, `const MEETINGS_API = 'http://127.0.0.1:${API}'`) + `
    const QA = ${JSON.stringify(WHO)}, QA_WHO = +sessionStorage.getItem('who');
    requireAuth = async () => ({ id: 'u' + QA_WHO, teacher_id: 't1', email: 'x@example.test', teacher: { display_name: 'Sample space' }, ...QA[QA_WHO] });
    ensureFreshSession = async () => ({ access_token: 'local-' + QA_WHO });
    sb = { from: (t) => { const x = new Proxy(() => x, { get: (_, k) => k === 'then' ? (ok, no) => Promise.resolve({ count: 0, error: null, data: { courses: ${JSON.stringify(COURSES)}, groups: ${JSON.stringify(GROUPS)}, modules: ${JSON.stringify(UNITS)} }[t] || [] }).then(ok, no) : () => x }); return x; } };`;
  if (p === '/js/config.js' || p === '/js/auth.js') body = String(body).replace(/^const sb\b/m, 'let sb');
  r.setHeader('content-type', TYPES[f.split('.').pop()] || 'application/octet-stream'); r.end(body);
});

function noisePng(n) {
  const crcT = [...Array(256)].map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (x) => { let c = ~0; for (const v of x) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const ch = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 2;
  const raw = Buffer.concat([...Array(n)].map(() => Buffer.concat([Buffer.from([0]), crypto.randomBytes(n * 3)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}

const api = (i, pathn, method = 'GET', body) => fetch(`http://127.0.0.1:${API}${pathn}`, { method, headers: { Authorization: 'Bearer local-' + i }, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body })
  .then(async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
async function open(i, url, view = { width: 1200, height: 850 }) {
  const ctx = await b.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport(view);
  p.on('pageerror', e => { failed++; console.log('FAIL', WHO[i].full_name, 'PAGE ERROR', e.message); });
  p.on('dialog', d => d.accept());
  await p.setRequestInterception(true);
  p.on('request', q => ['127.0.0.1', 'localhost'].includes(new URL(q.url()).hostname) || /^(blob|data):/.test(q.url()) ? q.continue() : q.abort());
  await p.evaluateOnNewDocument((w) => { try { sessionStorage.setItem('who', w); } catch (_) {} }, i);
  await p.goto(`http://localhost:${SITE}${url}`, { waitUntil: 'load' });
  return p;
}
const text = (p, sel) => p.evaluate(s => document.querySelector(s)?.innerText || '', sel);
const has = (p, sel, t, ms) => until(async () => (await text(p, sel)).includes(t), ms);
const press = (p, label, within = 'body') => p.evaluate((l, w) => { const x = [...document.querySelectorAll(w + ' button')].find(e => e.textContent.trim().startsWith(l)); if (!x) throw new Error('no button ' + l); x.click(); }, label, within);
const shot = (p, n) => p.screenshot({ path: path.join(OUT, `notes-${n}.png`) });

(async () => {
  try {
    execFileSync(process.execPath, [fs.realpathSync(WR), 'd1', 'execute', 'qa', '--local', '--file=schema.sql'], { cwd: dir, stdio: 'pipe', env: wenv });
    supa.listen(SUPA, '127.0.0.1'); site.listen(SITE, 'localhost');
    dev = spawn(process.execPath, [fs.realpathSync(WR), 'dev', '--local', '--port', String(API), '--ip', '127.0.0.1'], { cwd: dir, env: wenv });
    let log = ''; dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
    const up = await until(() => /Build failed/.test(log) || fetch(`http://127.0.0.1:${API}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false), 30000);
    if (!up || /Build failed/.test(log)) throw new Error('class server did not start: ' + log.slice(-4000));
    b = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });

    const pdf = await PDFDocument.create();
    for (let i = 0; i < 12; i++) { const im = await pdf.embedPng(noisePng(800)); const pg = pdf.addPage([600, 800]); pg.drawImage(im, { x: 50, y: 100, width: 500, height: 500 }); }
    const book = path.join(top, 'Sample notebook.pdf'); fs.writeFileSync(book, await pdf.save({ useObjectStreams: false }));
    const pic = path.join(top, 'page one.png'); fs.writeFileSync(pic, noisePng(300));
    const size = fs.statSync(book).size;

    // The teacher posts a notebook to Group A.
    const T = await open(0, '/teacher/notes.html');
    check(await has(T, '#posted', 'No notes yet'), 'teacher: an empty tab says so');
    await press(T, 'Add notes');
    await (await T.$('#form input[type=file]')).uploadFile(book);
    check(await until(() => T.evaluate(() => document.getElementById('nf-title').value === 'Sample notebook')), 'the title is taken from the file');
    await press(T, 'Post', '#form');
    check(await has(T, '#form', 'Choose who sees it.'), 'a group has to be chosen');
    check(await until(() => T.evaluate(() => !!document.querySelector('.nf-cover img')), 15000), 'the first page of the PDF becomes the cover');
    await T.type('#nf-author', 'Sample Author');
    await T.click('#form input[data-g="gA"]');
    await shot(T, 'teacher-form');
    await press(T, 'Post', '#form');
    check(await has(T, '#posted', 'Sample notebook', 40000), `teacher: a ${Math.round(size / 1e6)} MB PDF is sent`, await text(T, '#form'));
    check(await has(T, '#form', 'Posted!'), 'and it says so');
    await sleep(500); await shot(T, 'teacher-posted');

    // Who sees it.
    const A = await open(1, '/portal/notes.html');
    check(await has(A, '#shared', 'By Sample Author'), 'a student in the group sees it, with whose notes they are');
    check((await api(3, '/studynotes')).shared.length === 0, 'a student in another group does not');
    const fid = (await api(1, '/studynotes')).shared[0].files[0].id, nid = (await api(0, '/studynotes')).notes[0].id;
    for (const [i, who] of [[3, 'another group'], [4, 'another course'], [5, 'another teacher'], [6, 'an assistant without the page']])
      check([403, 404].includes((await api(i, '/studynotes/file/' + fid)).status), `the file is refused to ${who}`);
    check((await api(1, '/studynotes/' + nid, 'DELETE')).status === 404 && (await api(1, '/studynotes/' + nid, 'PATCH', { status: 'hidden' })).status === 403, 'a student cannot change the teacher’s note');
    const f = await api(1, '/studynotes/file/' + fid);
    check((await fetch(f.url.replace(/sig=.*/, 'sig=x'))).status === 403, 'a made-up link is refused');
    check(Buffer.from(await (await fetch(f.url)).arrayBuffer()).equals(fs.readFileSync(book)), 'the file comes back exactly as it was sent');

    // Reading it, on a phone-sized screen, without fetching it all.
    const R = await open(1, '/portal/file.html?n=' + fid, { width: 390, height: 780, isMobile: true, hasTouch: true });
    let got = 0; R.on('response', r => { if (r.url().includes('/raw/') && r.status() === 206) got += +r.headers()['content-length'] || 0; });
    check(await until(() => R.evaluate(() => document.querySelectorAll('.pdf-page').length === 12 && !!document.querySelector('.pdf-page canvas')), 20000), 'the notebook opens on Lumen’s own page');
    await sleep(2500);
    check(got < size * 0.7, 'only the pages being read are fetched', { got, size });
    await shot(R, 'reading');
    await R.evaluate(() => document.querySelector('.pdf-page:last-child').scrollIntoView()); 
    check(await until(() => R.evaluate(() => !!document.querySelector('.pdf-page:last-child canvas') && !document.querySelector('.pdf-page:first-child canvas')), 15000), 'the last page draws and the first is let go');
    await R.evaluate(() => document.querySelector('.pdf-page').scrollIntoView());
    check(await until(() => R.evaluate(() => !!document.querySelector('.pdf-page:first-child canvas')), 15000), 'going back draws it again');

    // A student adds theirs; the teacher says yes; classmates see it.
    await press(A, 'Add my notes');
    await (await A.$('#form input[type=file]')).uploadFile(pic);
    await until(() => A.evaluate(() => document.querySelectorAll('.nf-files .nt-file').length === 1));
    await A.type('#nf-body', '<b>Mitosis</b> has four phases');
    await press(A, 'Link', '#form');
    await A.type('#nf-link', 'example.com/video');
    await press(A, 'Common mistakes', '#form');
    check(await A.evaluate(() => document.getElementById('nf-title').value === 'page one'), 'an idea does not write over a title');
    await A.click('#nf-lesson > button'); await shot(A, 'lesson-list');
    await press(A, 'Cell division', '#nf-lesson');
    check((await text(A, '#nf-lesson > button span')) === 'Cell division' && await A.evaluate(() => document.querySelector('#nf-lesson > div').hidden), 'a lesson is chosen');
    await shot(A, 'student-form');
    await press(A, 'Post', '#form');
    check(await has(A, '#mine', 'Waiting for your teacher'), 'student: their note is saved and waiting', await text(A, '#form'));
    check((await text(A, '#form')).includes('Your teacher has a quick look'), 'and it says what happens next');
    await press(A, 'Done', '#form'); await A.click('#mine .nt-cover');
    check((await text(A, '.nt-body')).includes('<b>Mitosis</b>') && !(await A.$('.nt-talk')), 'what they typed is shown as typed, not run, with no comments until it is shared');
    check((await api(2, '/studynotes')).shared.length === 1, 'a classmate does not see it yet');
    await T.reload(); await has(T, '#t-students', '1 waiting');
    await T.click('#t-students');
    check(await has(T, '#list', 'Adam Sample'), 'teacher: it is under Added by students, 1 waiting', await text(T, '#t-students'));
    check(await T.evaluate(() => !document.getElementById('more').offsetParent), 'no Show more when that is all');
    await shot(T, 'teacher-waiting');
    await press(T, 'Share with the class', '#list');
    check(await has(T, '#list', 'Shared with the class') && await T.evaluate(() => !!document.querySelector('#list .nt-more') && ![...document.querySelectorAll('#list button')].some(b => b.textContent === 'Share with the class')), 'teacher: shares it');
    check((await api(2, '/studynotes')).shared.some(n => n.by === 'Adam Sample') && (await api(3, '/studynotes')).shared.length === 1, 'everyone on the course sees it, with the name');
    check((await api(4, '/studynotes')).shared.length === 0, 'another course does not');
    const mine = (await api(1, '/studynotes')).mine[0];
    check(mine.lesson === 'L1' && (await text(A, '#mine')).includes('Cell division'), 'the note carries its lesson', mine);
    const from = async (v) => (await api(0, '/studynotes?from=students&about=' + v)).notes.length;
    check(await from('l:L1') === 1 && await from('l:L2') === 0 && await from('c:c1') === 0, 'the teacher finds it by lesson');
    check((await api(1, '/studynotes', 'POST', { title: 'x', body: 'x', lesson: 'L9' })).status === 400 && (await api(1, '/studynotes', 'POST', { title: 'x', body: 'x', lesson: 'nope' })).status === 400
      && (await api(1, '/studynotes', 'POST', { title: 'x', body: 'x', course: 'c2' })).status === 400, 'not a lesson or a course they are not on');
    const say = (o) => ({ title: 'Plan', targets: [{ course_id: 'c1', group_id: 'gB' }], ...o }), plan = (await api(0, '/studynotes', 'POST', say({ lesson: 'L2' }))).id;
    const planOn = async () => (await api(0, '/studynotes')).notes.find(n => n.id === plan).lesson;
    await api(0, '/studynotes/' + plan, 'PUT', say()); const kept = await planOn();
    await api(0, '/studynotes/' + plan, 'PUT', say({ lesson: null }));
    check(kept === 'L2' && await planOn() === null, 'an edit keeps the lesson unless it is changed');
    await api(0, '/studynotes/' + plan, 'DELETE');
    const B = await open(2, '/portal/notes.html');
    await has(B, '#shared', 'By Adam Sample');
    const card = `.nt-social[data-social="${mine.id}"]`, get = async (i) => { const r = await api(i, '/studynotes'); return [...r.shared, ...r.mine].find(n => n.id === mine.id); };
    const pickB = async (t) => { await B.click('#lesson > button'); await press(B, t, '#lesson'); return text(B, '#shared'); };
    const l2 = await pickB('Transport'), l1 = await pickB('Cell division'), whole = await pickB('Whole course'), every = await pickB('All lessons');
    check(!l2.includes('Adam') && l2.includes('Add yours') && l1.includes('Adam') && !l1.includes('Sample notebook') && !whole.includes('Adam') && whole.includes('Sample notebook') && every.includes('Adam') && every.includes('Sample notebook'), 'a classmate filters by lesson');
    await pickB('Transport'); await press(B, 'Add yours', '#shared');
    check((await text(B, '#nf-lesson > button span')) === 'Transport', 'adding from a lesson starts on it');
    await B.keyboard.press('Escape'); await pickB('All lessons');
    await B.click(card + ' [data-faces]'); await B.click(card + ' [data-react=fire]');
    check(await until(async () => (await get(1)).reactions.fire === 1) && (await get(2)).reacted === 'fire', 'a classmate reacts');
    await B.click(card + ' [data-faces]'); await B.click(card + ' [data-react=love]');
    check(await until(async () => { const x = (await get(1)).reactions; return x.love === 1 && !x.fire; }), 'changing it counts once');
    check((await api(0, `/studynotes/${mine.id}/reaction`, 'PUT', { emoji: 'clap' })).reactions.clap === 1, 'the teacher can react');
    check((await api(0, `/studynotes/${mine.id}/reaction`, 'PUT', { emoji: null })).reacted === null, 'and take it back');
    check((await api(1, `/studynotes/${mine.id}/reaction`, 'PUT', { emoji: 'love' })).status === 400 && (await api(4, `/studynotes/${mine.id}/reaction`, 'PUT', { emoji: 'love' })).status === 404
      && (await api(2, `/studynotes/${mine.id}/reaction`, 'PUT', { emoji: 'x' })).status === 400, 'not the author, another course, or anything else');
    check((await fetch(mine.cover)).headers.get('content-type') === 'image/jpeg' && (await fetch(mine.cover.replace(/sig=[^&]*/, 'sig=x'))).status === 403, 'the photo is the cover, on a signed address');
    check(await until(() => B.evaluate(() => [...document.querySelectorAll('.nt-cover img')].some(i => i.naturalWidth > 100))), 'and classmates see it');
    await api(0, `/studynotes/${nid}/cover`, 'DELETE');
    await B.reload();
    check(await until(() => B.evaluate(() => [...document.querySelectorAll('#shared .nt-card')].some(c => /Sample notebook/.test(c.innerText) && c.querySelector('img')?.src.startsWith('blob:'))), 20000), 'a PDF with no cover shows its first page');
    check((await text(B, '#shared')).indexOf('Adam Sample') < (await text(B, '#shared')).indexOf('Sample notebook') && (await text(B, '#shared')).includes('Add yours'), 'students come first, with a place for theirs');
    await B.click(card + ' [data-talk]');
    await B.type('.nt-talk textarea', 'So clear, <i>thank you</i>'); await B.keyboard.press('Enter');
    check(await has(B, '.nt-talk', 'So clear, <i>thank you</i>'), 'a classmate comments, shown as typed');
    await api(1, `/studynotes/${mine.id}/comments`, 'POST', { body: 'Happy it helped' });
    const talk = (await api(0, `/studynotes/${mine.id}/comments`)).comments;
    check(talk.length === 2 && talk[0].name === 'Bella Sample' && (await get(3)).comments === 2, 'everyone on the course reads both');
    check((await api(4, `/studynotes/${mine.id}/comments`)).status === 404 && (await api(5, `/studynotes/${mine.id}/comments`, 'POST', { body: 'x' })).status === 404 && (await api(6, `/studynotes/${mine.id}/comments`)).status === 403, 'nobody else reads or writes there');
    check((await api(3, `/studynotes/${mine.id}/comments/${talk[0].id}`, 'DELETE')).status === 404, 'a student cannot delete another’s comment');
    await sleep(400); await shot(B, 'comments');
    await T.reload(); await has(T, '#t-students', 'Added by students'); await T.click('#t-students'); await has(T, '#list', 'Adam Sample');
    await T.click(card + ' [data-talk]'); await has(T, '.nt-talk', 'Bella Sample'); await press(T, 'Delete', '.nt-talk');
    check(await until(async () => (await get(1)).comments === 1), 'the teacher deletes one', { left: (await get(1)).comments, says: await text(T, '.nt-talk'), toast: await text(T, '#toasts') });
    check((await api(2, '/studynotes/' + mine.id, 'PUT', { title: 'x' })).status === 404 && (await api(2, `/studynotes/${mine.id}/files/${mine.files[0].id}`, 'DELETE')).status === 404, 'a classmate cannot change it');
    await A.reload(); await has(A, '#mine', 'Shared with the class');
    check((await text(A, '#invite')).includes('1 reaction so far'), 'the author is told', await text(A, '#invite'));
    await shot(A, 'student-page');
    await A.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true }); await sleep(400);
    check(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off a phone screen');
    await shot(A, 'student-phone');

    // Changing it after the yes asks again, and an old look does not count.
    await A.click('#mine .nt-more summary');
    check((await text(A, '#mine')).includes('Edit') && (await text(A, '#mine')).includes('Delete'), 'edit and delete are behind the dots');
    await press(A, 'Edit', '#mine');
    await A.evaluate(() => { document.getElementById('nf-title').value = 'Changed title'; });
    await press(A, 'Save', '#form');
    check(await has(A, '#mine', 'Waiting for your teacher'), 'a changed note waits for the teacher again');
    check((await api(2, `/studynotes/${mine.id}/comments`)).status === 404 && (await api(1, `/studynotes/${mine.id}/comments`, 'POST', { body: 'x' })).status !== 201, 'its comments close with it');
    check((await api(0, '/studynotes/' + mine.id, 'PATCH', { status: 'shared', seen: mine.updated_at })).status === 409, 'approving an older version is refused');

    // What is not allowed in.
    const putCover = (i, b) => api(i, `/studynotes/${mine.id}/cover`, 'PUT', b);
    check((await putCover(1, Buffer.from('<script>'))).status === 400 && (await putCover(1, Buffer.alloc(1100000, 1))).status === 413 && (await putCover(2, noisePng(20))).status === 404, 'a cover has to be a small picture, on your own note');
    const bad = await api(1, `/studynotes/${mine.id}/files`, 'POST', { name: 'x.pdf', size: 20 });
    check((await api(1, `/studynotes/${mine.id}/files/${bad.id}/1`, 'PUT', Buffer.from('<script>alert(1)</script>'))).status === 400, 'a web page dressed as a PDF is refused');
    check((await api(1, `/studynotes/${mine.id}/files`, 'POST', { name: 'x.pdf', size: 121 * 1024 * 1024 })).status === 413, 'a file over 120 MB is refused');
    check((await api(1, '/studynotes', 'POST', { title: 'x', link: 'javascript:alert(1)' })).status === 400, 'a script is not a link');
    check((await api(5, '/studynotes?from=students')).notes.length === 0, 'another teacher sees none of it');

    await press(A, 'Delete', '#mine');
    check(await until(async () => (await api(0, '/studynotes?from=students')).notes.length === 0), 'student: deletes their own');
    check((await api(1, '/studynotes/file/' + mine.files[0].id)).status === 404, 'and its file is gone');
    check((await fetch(mine.cover)).status === 404, 'and its cover');
  } catch (e) { failed++; console.log('FAIL', e.stack); }
  console.log(`${passed} passed, ${failed} failed`);
  await b?.close(); dev?.kill(); supa.close(); site.close(); fs.rmSync(top, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
