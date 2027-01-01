// The panel beside the whiteboard, and the pencil the teacher gives to
// students she chooses. Everything runs on this computer: the class
// server under `wrangler dev`, a stand-in for the sign-in, made-up people
// and coloured squares for cameras. Nothing real is touched.
//
//   node qa/board-qa.cjs          (Node 20, from cloudflare/meetings)
//   PAGE=<file>   another copy of meet.html    WORKER=<file> of index.js
//   OUT=<folder>  where the pictures go        PORT=<n>  uses n, n+1 and n+2
//
// The video service itself is not part of this: see call-qa.cjs.
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../../..'), HERE = path.join(__dirname, '..');
const puppeteer = require(path.join(ROOT, 'node_modules/puppeteer-core'));
const PAGE = path.resolve(process.env.PAGE || path.join(ROOT, 'meet.html'));
const WORKER = path.resolve(process.env.WORKER || path.join(HERE, 'src/index.js'));
const OUT = process.env.OUT || os.tmpdir();
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = +(process.env.PORT || 8791), SITE = P, SUPA = P + 1, API = P + 2, N = 9;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0;
let dev, b;
setTimeout(() => { console.log('FAIL (took too long)'); dev?.kill(); b?.process()?.kill(); process.exit(1); }, 150000).unref();
const check = (ok, what, extra) => { console.log(ok ? 'PASS' : 'FAIL', what, ok || extra === undefined ? '' : JSON.stringify(extra)); ok ? passed++ : failed++; };
async function until(fn, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; }

const NAMES = ['Ms. Test', 'Adam Sample', 'Bella Sample', 'Carim Sample', 'Dina Sample', 'Ehab Sample', 'Farah Sample', 'Gamal Sample', 'Hana Sample', 'Ismail Sample'];
const CAMS = new Set([1, 2]);              // students with a camera on

// A copy of the class server with its own empty database.
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-board-qa-')), dir = path.join(top, 'cloudflare/meetings');
fs.cpSync(path.join(ROOT, 'api/_lib'), path.join(top, 'api/_lib'), { recursive: true });   // the server shares a file with the site
fs.writeFileSync(path.join(top, 'package.json'), '{"type":"module"}');
fs.cpSync(path.join(HERE, 'src'), path.join(dir, 'src'), { recursive: true });
fs.copyFileSync(WORKER, path.join(dir, 'src/index.js'));
// zoom_id was added to the live table later on; a new one needs it from the start.
fs.writeFileSync(path.join(dir, 'schema.sql'), fs.readFileSync(path.join(HERE, 'schema.sql'), 'utf8').replace(/^(\s*)ended_at\s+TEXT,/m, '$1zoom_id TEXT,\n$&'));
fs.writeFileSync(path.join(dir, 'wrangler.json'), JSON.stringify({ name: 'lumen-board-qa', main: 'src/index.js', compatibility_date: '2026-05-03',   // the newest this Mac's wrangler can run
  vars: { SUPABASE_URL: `http://127.0.0.1:${SUPA}`, SUPABASE_ANON_KEY: 'x', SITE_ORIGINS: '', SFU_APP_ID: 'none', GUEST_SECRET: 'local' },
  d1_databases: [{ binding: 'DB', database_name: 'qa', database_id: '00000000-0000-0000-0000-000000000000' }],
  r2_buckets: [{ binding: 'REC', bucket_name: 'qa-rec' }],
  durable_objects: { bindings: [{ name: 'ROOM', class_name: 'Room' }] }, migrations: [{ tag: 'v1', new_sqlite_classes: ['Room'] }] }));
const WR = process.env.WRANGLER || path.join(path.dirname(process.execPath), 'wrangler');
const wr = (...a) => execFileSync(process.execPath, [fs.realpathSync(WR), ...a], { cwd: dir, stdio: 'pipe', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });

const supa = http.createServer((q, r) => {
  const i = +(/local-(\d+)/.exec(q.headers.authorization || '')?.[1] ?? 0), id = 'u' + i;
  const out = q.url.startsWith('/auth/') ? { id }
    : q.url.includes('/profiles') ? [{ id, full_name: NAMES[i], role: i ? 'student' : 'teacher', teacher_id: 't1', is_active: true }]
    : q.url.includes('/enrollments') ? [{ course_id: 'c1', group_id: null, teacher_id: 't1' }] : [];
  r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(out));
});
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const site = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  const f = p === '/meet' ? PAGE : path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) && f !== PAGE || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
  let body = fs.readFileSync(f);
  if (p === '/js/auth.js') body = String(body).replace(/const MEETINGS_API = '[^']+'/, `const MEETINGS_API = 'http://127.0.0.1:${API}'`);
  // In place of the sign-in: ?who=<number> says who this is.
  if (p === '/js/auth.js') body += `\nconst QA_WHO = +new URLSearchParams(location.search).get('who');
    requireAuth = async () => ({ role: QA_WHO ? 'student' : 'teacher' });
    ensureFreshSession = async () => ({ access_token: 'local-' + QA_WHO });`;
  r.setHeader('content-type', TYPES[f.split('.').pop()] || 'application/octet-stream'); r.end(body);
});

async function person(b, i, view = { width: 1280, height: 720 }) {
  const ctx = await b.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport(view);
  p.errors = []; p.on('pageerror', e => { p.errors.push(e.message); console.log(NAMES[i], 'PAGE ERROR', e.message); });
  await p.setRequestInterception(true);
  p.on('request', q => ['127.0.0.1', 'localhost'].includes(new URL(q.url()).hostname) || q.url().startsWith('blob:') || q.url().startsWith('data:') ? q.continue() : q.abort());
  const c = await p.createCDPSession(); await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  p.i = i; return p;
}
async function join(p) {
  await p.goto(`http://localhost:${SITE}/meet?id=qa&who=${p.i}`, { waitUntil: 'load' });
  await p.waitForSelector('#l-join:not([hidden])', { timeout: 20000 });
  await p.evaluate((i, cam) => {                   // and of the video service
    getIce = async () => {};
    const tr = () => ({ sender: { track: null, replaceTrack: async () => {}, getStats: async () => new Map() } });
    publish = async () => { pub = { sessionId: 'sess-' + i, audio: tr(), video: cam ? tr() : null, pc: { connectionState: 'connected', close() {}, getStats: async () => new Map() } }; };
    checkMicFlow = async () => {}; diag = async () => {};
    const paint = (key) => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); let t = 0;
      const hue = [...key].reduce((s, x) => s + x.charCodeAt(0) * 37, 0) % 360;
      setInterval(() => { g.fillStyle = `hsl(${hue} 45% 45%)`; g.fillRect(0, 0, 320, 180); g.fillStyle = '#fff'; g.beginPath(); g.arc(160, 90 + 6 * Math.sin(t++ / 4), 40, 0, 7); g.fill(); }, 100);
      return c.captureStream(10).getVideoTracks()[0];
    };
    syncSubs = () => { for (const w of wanted()) { const k = w.sessionId + '/' + w.trackName; if (w.trackName !== 'mic' && !remote.has(k)) remote.set(k, paint(k)); } };
    micOn = false; camOn = cam;
    if (cam) { stream = new MediaStream([paint('me' + i)]); }
  }, p.i, !p.i || CAMS.has(p.i));
  await p.evaluate(() => join());
  await p.waitForFunction(() => document.getElementById('lobby').hidden && you, { timeout: 15000 });
}
const strip = p => p.evaluate(() => [...document.querySelectorAll('#strip-list .tile')].map(el => ({ name: el.querySelector('.nm').textContent, cam: !el.classList.contains('nocam'),
  playing: !el.querySelector('video').paused, h: el.clientHeight, pen: !!el.querySelector('.pen.on') })));
// Draw with the real mouse on the board.
async function line(p, y, half) {
  const r = await p.evaluate(() => { const c = wbEl._ink, b = c.getBoundingClientRect(), k = inkRect(c); return { x: b.left + k.x, y: b.top + k.y, w: k.w, h: k.h }; });
  await p.mouse.move(r.x + r.w * .2, r.y + r.h * y); await p.mouse.down();
  for (let k = 0; k <= 12; k++) { await p.mouse.move(r.x + r.w * (.2 + k * .04), r.y + r.h * (y + .02 * Math.sin(k))); await sleep(15); }
  if (!half) await p.mouse.up();
}
const lines = p => p.evaluate(() => wb.strokes.size);
const shot = (p, n) => p.screenshot({ path: path.join(OUT, `board-${n}.png`) });
const penFor = (p, name) => p.evaluate(n => { [...document.querySelectorAll('#strip-list .tile')].find(el => el.querySelector('.nm').textContent.includes(n)).querySelector('button.pen').click(); }, name);

(async () => {
  try {
    if (await fetch(`http://127.0.0.1:${API}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) throw new Error(`something is already running on ${API}: set PORT`);
    wr('d1', 'execute', 'qa', '--local', '--file=schema.sql');
    const t = new Date().toISOString();
    wr('d1', 'execute', 'qa', '--local', '--command', `INSERT INTO meetings (id, teacher_id, course_id, title, starts_at, duration_min, created_by, created_at) VALUES ('qa', 't1', 'c1', 'Sample class', '${t}', 60, 'u0', '${t}')`);
    supa.listen(SUPA, '127.0.0.1'); site.listen(SITE, 'localhost');
    dev = spawn(process.execPath, [fs.realpathSync(WR), 'dev', '--local', '--port', String(API), '--ip', '127.0.0.1'], { cwd: dir, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
    let log = ''; dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
    const up = await until(() => /Build failed/.test(log) || fetch(`http://127.0.0.1:${API}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false), 30000);
    if (!up || /Build failed/.test(log)) throw new Error('class server did not start: ' + log.slice(-4000));
    b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

    const T = await person(b, 0); await join(T);
    const S = [null];
    for (let i = 1; i <= N; i++) { S.push(await person(b, i, i === 3 ? { width: 390, height: 780, isMobile: true, hasTouch: true } : undefined)); await join(S[i]); }
    const all = [T, ...S.slice(1)];
    check(await until(() => T.evaluate(n => people.length === n, N + 1)), 'everyone is in the class');

    // Without a board: the cameras fill the stage, as before.
    check(await T.evaluate(() => $('strip').hidden && $('tiles').children.length === 3 && !$('tiles').classList.contains('focus')), 'no board: cameras on the stage, no panel');

    // The panel.
    await T.click('#b-board');
    check(await until(async () => (await strip(T)).length === N + 1), 'board open: the panel has everyone in it', await strip(T));
    await sleep(800);
    let st = await strip(T);
    check(st[0].name.includes('(you)') && st.filter(x => x.cam).length === 3, 'cameras come first as pictures', st);
    check(st.filter(x => x.cam).every(x => x.playing), 'pictures keep playing after moving into the panel', st);
    check(st.filter(x => !x.cam).every(x => x.h <= 46), 'camera off: a short row with the name');
    check(await T.evaluate(() => { const a = document.querySelector('.tile.board').getBoundingClientRect(), c = $('strip').getBoundingClientRect(); return a.right <= c.left && a.height > 500; }), 'the panel is beside the board, not over it');
    check((await strip(S[4])).length === N + 1, 'students have the panel too');
    await shot(T, 'teacher-video');
    await T.evaluate(() => stripView('names')); await sleep(200);
    check((await strip(T)).every(x => x.h <= 36) && await T.evaluate(() => new Set([...document.querySelectorAll('.strip .nm')].map(x => x.getBoundingClientRect().left)).size === 1), 'names only: one line each, in line');
    await shot(T, 'teacher-names');
    await sleep(7000); await T.evaluate(() => stripView('video')); await sleep(150);
    check(await T.evaluate(() => !document.querySelector('.strip .tile.stale')), 'back to pictures: no camera taken for stopped');
    await T.evaluate(() => stripView('off'));
    check(await T.evaluate(() => $('strip').hidden && !$('strip-show').hidden), 'Hide: the board has the room, "Show people" brings it back');
    await T.click('#strip-show');
    await T.evaluate(() => toggleMax(wbEl)); await sleep(500);
    check(await T.evaluate(() => { const a = document.querySelector('.tile.board').getBoundingClientRect(), c = $('strip').getBoundingClientRect(); return a.top === 0 && c.top === 0 && Math.abs(a.right - c.left) < 2 && c.right === innerWidth; }), 'full screen: board and panel side by side');
    await shot(T, 'teacher-full'); await T.evaluate(() => toggleMax(null)); await sleep(400);

    // The pencil.
    const A = S[4], B = S[5];               // Dina gets it, Ehab does not
    check(await A.evaluate(() => !canDraw()), 'before: a student cannot draw');
    await penFor(T, 'Dina');
    check(await until(() => A.evaluate(() => canDraw())), 'the teacher gives Dina the pencil: she can draw');
    check(await A.evaluate(() => /gave you the pencil/.test(document.body.textContent)), 'Dina is told');
    check(await B.evaluate(() => !canDraw()), 'Ehab still cannot');
    check((await strip(B)).find(x => x.name.includes('Dina')).pen, 'others see who has the pencil');
    check(await B.evaluate(() => !document.querySelector('.strip button.pen')), 'students have no button to give it');
    await A.bringToFront(); await line(A, .3);
    check(await until(async () => (await Promise.all(all.map(lines))).every(n => n === 1)), 'Dina draws: everyone sees the line', await Promise.all(all.map(lines)));
    await shot(A, 'student-pencil');
    await B.bringToFront(); await line(B, .6); await sleep(500);
    check((await lines(T)) === 1, 'Ehab tries to draw: nothing');
    // Past the page: the server refuses too.
    await B.evaluate(() => { send({ type: 'wb-stroke', stroke: { id: 'forged-1', layer: 'board', page: 0, color: '#E5484D', size: .003, pts: [[.1, .1], [.2, .2]] } }); send({ type: 'pen', cid: you.cid, on: true }); });
    await sleep(500);
    check((await lines(T)) === 1 && await T.evaluate(() => people.filter(p => p.pen).length === 1), 'the class server refuses a student without it, and a student giving it to themselves');
    // Another's line cannot be replaced.
    await T.bringToFront(); await line(T, .5); await until(async () => (await lines(A)) === 2);
    await A.evaluate(() => { const o = [...wb.strokes.keys()].find(id => !myStrokes.includes(id)); send({ type: 'wb-stroke', stroke: { id: o, layer: 'board', page: 0, color: '#E5484D', size: .003, pts: [[0, 0], [1, 1]] } }); send({ type: 'wb-erase', ids: [o] }); });
    await sleep(500);
    check(await T.evaluate(() => { const l = [...wb.strokes.values()]; return l.length === 2 && l[1].pts.length > 2; }), 'Dina cannot change or rub out the teacher’s line');
    // Refresh keeps it.
    await A.bringToFront(); await A.reload({ waitUntil: 'load' }); await join(A);
    check(await until(() => A.evaluate(() => canDraw())), 'Dina refreshes: still has the pencil');
    // Taken back half way through a line.
    await until(() => A.evaluate(() => wb.on && wbEl?.isConnected && wb.strokes.size === 2)); await sleep(400);
    await line(A, .75, true);
    check(await until(async () => (await lines(T)) === 3), 'half a line shows as it is drawn');
    await until(async () => (await strip(T)).some(x => x.name.includes('Dina'))); await penFor(T, 'Dina');
    check(await until(async () => (await Promise.all(all.map(lines))).every(n => n === 2)), 'pencil taken back mid-line: the piece goes for everyone', await Promise.all(all.map(lines)));
    await A.mouse.up();
    check(await A.evaluate(() => !canDraw()), 'Dina can no longer draw');
    // Several, from the People list, and all back at once.
    await T.bringToFront(); await T.click('#b-side'); await sleep(200);
    await T.evaluate(() => { for (const n of ['Adam', 'Bella']) [...document.querySelectorAll('#side-people .who')].find(x => x.textContent.includes(n)).querySelector('button.pen').click(); });
    check(await until(async () => (await S[1].evaluate(() => canDraw())) && (await S[2].evaluate(() => canDraw()))), 'pencils given from the People list, to two students');
    await sleep(300); await shot(T, 'teacher-people');
    await T.evaluate(() => [...document.querySelectorAll('.host-box .mini')].find(x => /Take back all/.test(x.textContent)).click());
    check(await until(async () => !(await S[1].evaluate(() => canDraw())) && !(await S[2].evaluate(() => canDraw()))), 'Take back all pencils');
    // The old switch still works.
    await T.evaluate(() => wbAllow());
    check(await until(async () => (await Promise.all(S.slice(1).map(p => p.evaluate(() => canDraw())))).every(Boolean)), 'Every student can draw: all of them');
    await T.evaluate(() => wbAllow());
    check(await until(async () => (await Promise.all(S.slice(1).map(p => p.evaluate(() => canDraw())))).every(x => !x)), 'and back to only chosen students');

    // A phone: the people are under the board.
    await S[3].bringToFront(); await sleep(500);
    check(await S[3].evaluate(() => { const a = document.querySelector('.tile.board').getBoundingClientRect(), c = $('strip').getBoundingClientRect(); return a.bottom <= c.top + 1 && c.right <= 390 && a.right <= 390 && document.documentElement.scrollWidth <= 390 && document.querySelector('.cb.hang').getBoundingClientRect().right <= 390 && a.height > 200; }), 'on a phone the panel is under the board');
    await shot(S[3], 'phone');
    // Board closed again.
    await T.click('#b-board');
    check(await until(() => T.evaluate(() => $('strip').hidden && $('tiles').children.length === 3 && [...$('tiles').children].every(el => el.clientWidth > 250 && !el.querySelector('video').paused))), 'board closed: cameras back on the stage, playing');
    // A shared screen gets the same panel, and the pencil works on it.
    await T.evaluate(() => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); setInterval(() => { g.fillStyle = '#dfe8ff'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#1B1240'; g.font = '60px sans-serif'; g.fillText('Shared screen', 420, 380); }, 100);
      screen = { stream: c.captureStream(10), name: 'screen-qa' }; draw(); sendState(); });
    check(await until(async () => (await strip(A)).length === N + 1 && await A.evaluate(() => !!document.querySelector('#tiles .tile.screen.big'))), 'shared screen: the panel is there too');
    await penFor(T, 'Dina');
    check(await until(() => A.evaluate(() => canDraw() && !document.querySelector('.tile.screen .ink-pen').hidden)) && await B.evaluate(() => document.querySelector('.tile.screen .ink-pen').hidden), 'with the pencil: "Draw on screen" for Dina, not for Ehab');
    await A.bringToFront(); await sleep(400); await shot(A, 'student-screen');
    // Over other apps: the panel in its own small window.
    const small = () => T.evaluate(() => pip && ({ n: pip.document.querySelectorAll('.strip-list .tile').length, w: pip.innerWidth, wide: pip.document.documentElement.scrollWidth,
      col: pip.getComputedStyle(pip.document.getElementById('strip')).flexDirection, playing: [...pip.document.querySelectorAll('.tile:not(.nocam) video')].every(v => !v.paused && v.videoWidth > 0),
      stale: pip.document.querySelectorAll('.stale').length, cams: pip.document.querySelectorAll('.tile:not(.nocam)').length }));
    await T.bringToFront(); await T.click('#b-pop');
    check(await until(async () => (await small())?.n === N + 1), 'small window: everyone is in it');
    await sleep(7000);
    let w = await small();
    check(w.playing && w.cams === 3 && !w.stale, 'small window: cameras play, none taken for stopped', w);
    check(w.col === 'column' && w.wide <= w.w, 'small window: laid out as a column that fits', w);
    check(await T.evaluate(() => !document.getElementById('strip') && document.querySelector('.tile.big').clientWidth > 900), 'the shared screen has the whole page meanwhile');
    const adam = () => S[1].evaluate(() => canDraw());
    await T.evaluate(() => [...pip.document.querySelectorAll('.tile')].find(x => x.textContent.includes('Adam')).querySelector('button.pen').click());
    check(await until(adam), 'small window: giving the pencil works from it');
    await T.evaluate(() => pip.document.getElementById('p-cam').click());
    check(await until(() => T.evaluate(() => !camOn && pip.document.getElementById('p-cam').classList.contains('off'))), 'small window: its camera button works');
    await T.evaluate(() => { toggleCam(); }); await S[2].evaluate(() => send({ type: 'chat', text: 'QA hello' }));
    check(await until(() => T.evaluate(() => /Bella Sample: QA hello/.test(pip.document.body.textContent))), 'small window: a chat message shows in it');
    { const c = await T.createCDPSession(); fs.writeFileSync(path.join(OUT, 'pip.html'), await T.evaluate(() => pip.document.documentElement.outerHTML)); await c.detach(); }
    await T.evaluate(() => pip.document.querySelector('.pip-bar .mini').click());
    check(await until(() => T.evaluate(() => !pip && !!document.querySelector('.stage > #strip') && document.querySelectorAll('#strip-list .tile').length === 10 && [...document.querySelectorAll('#strip-list .tile:not(.nocam) video')].every(v => !v.paused))), 'Back to class: the panel is beside the screen again, cameras playing');
    // Closed by its own X, with nothing shared.
    await T.evaluate(() => { screen = null; draw(); sendState(); }); await T.click('#b-pop');
    check(await until(async () => (await small())?.n === N + 1) && await T.evaluate(() => !$('popped').hidden), 'nothing shared: everyone goes to the small window, the page says so');
    await T.evaluate(() => pip.close());
    check(await until(() => T.evaluate(() => !pip && $('strip').hidden && $('popped').hidden && $('tiles').children.length === 3 && [...$('tiles').children].every(el => el.clientWidth > 250 && !el.querySelector('video').paused))), 'its X: cameras back on the stage, playing');
    // Sharing: one click both asks for the screen and opens the window.
    await T.evaluate(() => { const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      window.qaAsk = null; navigator.mediaDevices.getDisplayMedia = async () => { try { window.qaAsk = navigator.userActivation.isActive; } catch (_) {} await new Promise(r => setTimeout(r, 1500)); throw new DOMException('no', 'NotAllowedError'); }; window.qaReal = real; });
    await T.click('#b-screen');
    check(await until(() => T.evaluate(() => !!pip && window.qaAsk === true)), 'Share: the window opens in the same click');
    check(await until(() => T.evaluate(() => !pip)), 'Share cancelled: it closes again');
    // Camera off lets go of the camera (its light goes off), before the
    // class, after a refresh and in it. The browser's own camera here.
    await T.evaluateOnNewDocument(() => { window.qaCams = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async c => { const s = await g(c); qaCams.push(...s.getVideoTracks()); return s; }; });
    const open = () => T.evaluate(() => qaCams.filter(t => t.readyState === 'live').length);
    const enter = async (cam) => { await T.evaluate(c => save({ inCall: true, cam: c }), cam); await T.goto(`http://localhost:${SITE}/meet?id=qa&who=0`, { waitUntil: 'load' }); await T.waitForSelector('#l-join:not([hidden])', { timeout: 20000 }); };
    await enter(true);
    check(await open() === 1, 'before the class: the camera is on');
    await T.click('#l-cam'); check(await until(async () => await open() === 0) && await T.evaluate(() => !camOn && $('l-cam').classList.contains('off')), 'camera off there: the camera is let go');
    await T.click('#l-cam'); check(await until(() => T.evaluate(() => camOn && qaCams.filter(t => t.readyState === 'live').length === 1 && $('l-video').videoWidth > 0)), 'and on again');
    await enter(false);
    check(await open() === 0 && await T.evaluate(() => qaCams.length === 0 && !camOn), 'back after a refresh with the camera off: it is never opened');
    await T.click('#l-cam'); check(await until(async () => await open() === 1), 'and it can be turned on');
    await T.evaluate(() => { lobbyCam(); lobbyCam(); lobbyCam(); }); await sleep(1500);
    check(await T.evaluate(() => qaCams.filter(t => t.readyState === 'live').length === (camOn ? 1 : 0)), 'fast taps leave no camera open behind');
    // The Lumen app on Android: the bar and the pen over other apps, with
    // a stand-in for the app's own side (ClassBarPlugin, ScreenSharePlugin).
    await T.evaluateOnNewDocument(() => {
      const on = {}, calls = window.qaCalls = []; window.qaSay = (e, m) => (on[e] || []).forEach(f => f(m)); window.qaAllowed = false;
      const plug = (name, more) => new Proxy(more, { get: (t, k) => k === 'addListener' ? (e, f) => { (on[e] ||= []).push(f); return Promise.resolve({ remove() {} }); } : t[k] || (async (x) => { calls.push([k, x]); }) });
      const Plugins = { ClassBar: plug('ClassBar', { status: async () => ({ overlay: window.qaAllowed, pip: true }), allow: async () => { window.qaAllowed = true; calls.push(['allow']); return { overlay: true }; } }), ScreenShare: plug('ScreenShare', {}), CallAudio: plug('CallAudio', {}) };
      window.Capacitor = { isPluginAvailable: n => !!Plugins[n], Plugins };
      delete MediaDevices.prototype.getDisplayMedia;
    });
    await T.setViewport({ width: 390, height: 780, isMobile: true, hasTouch: true });
    await T.evaluate(() => save({ inCall: false }));
    await S[1].evaluate(() => { if (wb.allow) throw new Error('allow left on'); });
    await join(T);
    const last = (k) => T.evaluate(k => qaCalls.filter(c => c[0] === k).at(-1)?.[1], k);
    check((await last('update'))?.inClass === true && (await last('update')).students !== 'yes', 'app: told that a class is on', await last('update'));
    await T.evaluate(() => { window.qaShare = appScreenStream(); });
    check(await until(() => T.evaluate(() => !$('dialog').hidden && /over other apps/.test($('dialog-card').textContent))), 'app: sharing explains the permission first');
    await shot(T, 'app-ask');
    await T.evaluate(() => [...$('dialog-card').querySelectorAll('button')][0].click());
    check(await until(() => T.evaluate(() => qaCalls.some(c => c[0] === 'allow') && qaCalls.some(c => c[0] === 'start'))), 'app: asked for, then sharing starts');
    await T.evaluate(async () => { const st = await qaShare; screen = { stream: st, name: 'screen-qa' }; sendState(); draw(); inkSync(true); });
    check((await last('ink'))?.reset === true, 'app: lines of an earlier share are cleared');
    // A line drawn over WhatsApp.
    const got = () => S[1].evaluate(() => [...wb.strokes.values()].filter(x => x.layer === 'screen').map(x => ({ id: x.id, n: x.pts.length, color: x.color })));
    const had = (await got()).length;
    await T.evaluate(() => { qaSay('line', { phase: 'start', id: 'over-1', color: '#E5484D', size: 0.007, pts: [[.2, .2]] }); qaSay('line', { phase: 'move', id: 'over-1', pts: [[.3, .3], [.4, .3]] }); });
    check(await until(async () => (await got()).some(x => x.id === 'over-1')), 'app: a line drawn over another app reaches students while it is drawn');
    await T.evaluate(() => qaSay('line', { phase: 'end', id: 'over-1', pts: [[.5, .5]] }));
    check(await until(async () => (await got()).find(x => x.id === 'over-1')?.n === 4), 'app: and all of it when done', await got());
    // Students yes / no.
    const can = () => Promise.all(S.slice(1).map(p => p.evaluate(() => canDraw())));
    await T.evaluate(() => qaSay('tap', { what: 'students-yes' }));
    check(await until(async () => (await can()).every(Boolean)) && await until(async () => (await last('update')).students === 'yes'), 'app: Students yes: every student can draw, the bar says so');
    await S[2].evaluate(() => { const st = { id: 'stud-1', layer: 'screen', page: 0, color: '#2F6FED', size: .008, pts: [[.1, .9], [.2, .9]] }; send({ type: 'wb-stroke', stroke: st }); });
    check(await until(() => T.evaluate(() => qaCalls.some(c => c[0] === 'ink' && c[1].set.some(x => x.id === 'stud-1')))), 'app: a student\'s line goes to the sheet over the phone');
    await T.evaluate(() => qaSay('tap', { what: 'undo' }));
    check(await until(async () => !(await got()).some(x => x.id === 'over-1')) && await until(() => T.evaluate(() => qaCalls.some(c => c[0] === 'ink' && c[1].del.includes('over-1')))), 'app: Undo takes the line away, there and for students');
    await T.evaluate(() => qaSay('tap', { what: 'students-no' }));
    check(await until(async () => (await can()).every(x => !x)) && await until(async () => (await last('update')).students === 'no'), 'app: Students no: nobody can, pencils included');
    await T.evaluate(() => qaSay('tap', { what: 'clear' }));
    check(await until(async () => (await got()).length === 0), 'app: Clear empties the screen for everyone', had);
    const cam0 = await T.evaluate(() => camOn); await T.evaluate(() => qaSay('tap', { what: 'cam' }));
    check(await until(async () => (await last('update')).cam === !cam0), 'app: the camera button works'); await T.evaluate(() => { if (!camOn) toggleCam(); }); await sleep(800);
    // Android's small window.
    await T.setViewport({ width: 220, height: 165, isMobile: true, hasTouch: true }); await T.evaluate(() => qaSay('pip', { on: true })); await sleep(900);
    const m = await T.evaluate(() => { const r = [...$('tiles').children].map(e => e.getBoundingClientRect()); return { n: r.length, fit: r.every(b => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.width >= 70), screen: !!document.querySelector('.tile.screen'), bar: document.querySelector('.call > .bar').offsetHeight, play: [...$('tiles').querySelectorAll('.tile:not(.nocam) video')].every(v => !v.paused) }; });
    check(m.n >= 2 && m.n <= 4 && m.fit && !m.screen && !m.bar && m.play, 'app: the small window shows only the cameras, all in view', m);
    await shot(T, 'app-mini');
    await T.setViewport({ width: 390, height: 780, isMobile: true, hasTouch: true }); await T.evaluate(() => qaSay('pip', { on: false }));
    check(await until(() => T.evaluate(() => !!document.querySelector('.tile.screen') && document.querySelector('.call > .bar').offsetHeight > 0)), 'app: back in Lumen, the whole class page is there');
    await T.evaluate(() => { screen = null; endScreen('bye'); });
    check(await until(async () => (await last('update')).inClass === false), 'app: leaving the class puts the bar away');
    check(all.every(p => !p.errors.length), 'no errors on any page', all.flatMap(p => p.errors));
  } catch (err) { console.error('FAIL (stopped)', err.stack); failed++; }
  finally {
    await b?.close().catch(() => {}); dev?.kill(); supa.close(); site.close();
    await sleep(500); fs.rmSync(top, { recursive: true, force: true });
    console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
  }
})();
