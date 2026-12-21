// Several students in one class with a real teacher: N link guests (fake
// camera and mic) join MID, turn their mic and camera on, and report what
// each one receives. One sends a chat message; then for WATCH_S seconds
// each reports whether the board is on and how many lines it shows, so a
// teacher drawing in their own browser can be checked.
//   MID=qa-multi KEY=qakey N=4 node qa/multi-qa.cjs
const path = require('path');
const puppeteer = require(path.join(__dirname, '../../../node_modules/puppeteer-core'));
const BASE = process.env.BASE || 'https://lumenlearn.site';
const MID = process.env.MID || 'qa-multi', KEY = process.env.KEY || 'qakey', N = +(process.env.N || 4);
const WATCH_S = +(process.env.WATCH_S || 90);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) failed++; };

async function person(name) {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setViewport({ width: 900, height: 600 });
  p.on('pageerror', e => console.log(name, 'PAGE ERROR', e.message));
  await p.goto(`${BASE}/meet?id=${MID}&k=${KEY}`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('#l-join:not([hidden])', { timeout: 30000 });
  await p.evaluate(n => { document.getElementById('l-name').value = n; }, name);
  await p.click('#l-join');
  await p.waitForFunction(() => document.getElementById('lobby').hidden, { timeout: 30000 });
  return { b, p, name };
}
const state = (x) => x.p.evaluate(async () => {
  const from = {};
  if (sub) (await sub.pc.getStats()).forEach(r => {
    if (r.type !== 'inbound-rtp') return;
    const k = sub.byMid.get(r.mid) || r.mid, who = people.find(p => String(k).startsWith(p.sessionId));
    const tag = (who ? who.name : '?') + '/' + r.kind;
    from[tag] = Math.round((r.bytesReceived || 0) / 1024);
  });
  return { people: people.length, from, wb: wb.on, lines: [...wb.strokes.values()].filter(s => (s.layer || 'board') === 'board' && (s.page || 0) === wb.page).length, page: wb.page + 1 };
});

(async () => {
  const S = [];
  for (let i = 1; i <= N; i++) { S.push(await person(`Student ${i}`)); console.log(`Student ${i} joined`); }
  for (const x of S) await x.p.evaluate(async () => { if (!micOn) await toggleMic(); if (!camOn) await toggleCam(); });
  await sleep(15000);
  const first = await Promise.all(S.map(state));
  first.forEach((s, i) => console.log(`Student ${i + 1}:`, JSON.stringify(s)));
  check(first.every(s => s.people === N + 1), `everyone sees ${N + 1} people (teacher + ${N})`);
  check(first.every(s => Object.entries(s.from).filter(([k, v]) => /audio$/.test(k) && v > 5).length >= N - 1),
    `each student hears the other ${N - 1} students`);
  if (process.env.TEACHER) check(first.every(s => (s.from[process.env.TEACHER + '/audio'] || 0) > 5 && (s.from[process.env.TEACHER + '/video'] || 0) > 5),
    `each student hears and sees the teacher (${process.env.TEACHER})`);
  await S[0].p.evaluate(() => send({ type: 'chat', text: 'Hello from Student 1 — can you see this pop up?' }));
  console.log('Student 1 sent a chat message');
  for (let t = 0; t < WATCH_S; t += 10) {
    await sleep(10000);
    const s = await Promise.all(S.map(state));
    console.log(`[${t + 10}s] board on: ${s.map(x => x.wb).join(',')} · page: ${s.map(x => x.page).join(',')} · lines: ${s.map(x => x.lines).join(',')}`);
  }
  const last = await Promise.all(S.map(state));
  check(last.every(s => s.people === N + 1), `still ${N + 1} people at the end`);
  for (const x of S) await x.b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
