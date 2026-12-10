// A real call test for live classes: two people who joined by the class
// link (Alice and Bob), in headless Chrome with a fake camera and mic,
// against the real Cloudflare call service.
//
// It checks:
//   1. Alice waits alone (WAIT_MS, default 90 s) before Bob comes: both
//      must still see and hear each other (the 2026-12-10 bug).
//   2. Bob refreshes: he comes back as the same person, not twice.
//   3. Alice's picture stops arriving: Bob sees her initials, not a
//      frozen frame.
//   4. Bob's class connection drops: "Reconnecting…" shows, then goes.
//
// Never on real students: make a throwaway class first, then delete it.
//   cd cloudflare/meetings
//   wrangler d1 execute lumen-meetings --remote --command "INSERT INTO meetings
//     (id, teacher_id, course_id, title, starts_at, duration_min, created_by, created_at, guest_key)
//     VALUES ('qa-call', 'qa-test', 'qa-test', 'QA call test', '<now ISO>', 120, 'qa-test', '<now ISO>', 'qakey')"
//   node qa/call-qa.cjs                       # MID=qa-call KEY=qakey by default
//   wrangler d1 execute lumen-meetings --remote --command "DELETE FROM attendance WHERE meeting_id='qa-call';
//     DELETE FROM sfu_sessions WHERE meeting_id='qa-call'; DELETE FROM meetings WHERE id='qa-call'"
//
// LOCAL=../../meet.html tests the page on disk instead of the live one
// (the live address is opened and this file is served in its place).
// Uses puppeteer-core from the repo's node_modules and the Mac's Chrome.
const path = require('path');
const fs = require('fs');
const puppeteer = require(path.join(__dirname, '../../../node_modules/puppeteer-core'));
const BASE = process.env.BASE || 'https://lumenlearn.site';
const MID = process.env.MID || 'qa-call', KEY = process.env.KEY || 'qakey';
const URL_ = `${BASE}/meet?id=${MID}&k=${KEY}`;
const WAIT_MS = +(process.env.WAIT_MS ?? 90000);
const OUT = process.env.OUT || '/tmp';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) failed++; };

async function person(name) {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 590 });      // the teacher's laptop, as a browser window
  if (process.env.LOCAL) {
    await p.setRequestInterception(true);
    p.on('request', r => {
      const u = new URL(r.url());
      if (u.host === new URL(BASE).host && (u.pathname === '/meet' || u.pathname === '/meet.html'))
        return r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.resolve(process.env.LOCAL), 'utf8') });
      r.continue();
    });
  }
  p.on('pageerror', e => console.log(name, 'PAGE ERROR', e.message));
  return { b, p, name };
}
async function join(x, typeName = true) {
  await x.p.goto(URL_, { waitUntil: 'networkidle2' });
  await x.p.waitForSelector('#l-join:not([hidden])', { timeout: 20000 });
  if (typeName) await x.p.evaluate(n => { document.getElementById('l-name').value = n; }, x.name);
  await x.p.click('#l-join');
  await x.p.waitForFunction(() => document.getElementById('lobby').hidden, { timeout: 20000 });
}
const state = (x) => x.p.evaluate(async () => {
  const inn = {};
  if (sub) (await sub.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp') inn[r.kind] = (inn[r.kind] || 0) + r.bytesReceived; });
  return { names: people.filter(p => p.sessionId).map(p => p.name + ':' + p.userId.slice(0, 12)).join(','), people: people.filter(p => p.sessionId).length, me: me.name, inn, mic: micOn,
    net: !document.getElementById('net').hidden, stale: [...document.querySelectorAll('#tiles .tile')].filter(t => t._stale).length,
    initials: [...document.querySelectorAll('#tiles .tile')].filter(t => t.dataset.key !== 'me' && !t.querySelector('.av').hidden).length };
});
const shot = (x, tag) => x.p.screenshot({ path: `${OUT}/qa-${tag}.png` });

(async () => {
  const A = await person('Alice QA'), B = await person('Bob QA');
  await join(A);
  if (WAIT_MS) { console.log(`Alice waits alone ${WAIT_MS / 1000} s…`); await sleep(WAIT_MS); }
  await join(B);
  await sleep(3000);
  for (const x of [A, B]) await x.p.evaluate(async () => { if (!micOn) toggleMic(); await toggleCam(); });
  await sleep(10000);
  let a = await state(A), b = await state(B);
  check(a.inn.audio > 0 && a.inn.video > 0, `Alice hears and sees Bob ${JSON.stringify(a.inn)}`);
  check(b.inn.audio > 0 && b.inn.video > 0, `Bob hears and sees Alice ${JSON.stringify(b.inn)}`);
  await shot(B, 'call');

  // 2. Refresh
  await B.p.reload({ waitUntil: 'networkidle2' });
  await B.p.waitForSelector('#l-join:not([hidden])', { timeout: 20000 });
  check(await B.p.$eval('#l-join', el => el.textContent) === 'Rejoin class', 'after a refresh the button says Rejoin class');
  check(await B.p.$eval('#l-name', el => el.hidden), 'no need to type the name again');
  await B.p.click('#l-join');
  await B.p.waitForFunction(() => document.getElementById('lobby').hidden, { timeout: 20000 });
  await sleep(6000);
  a = await state(A); b = await state(B);
  check(a.people === 2, `Alice sees 2 people after Bob's refresh (saw ${a.names})`);
  check(b.me === 'Bob QA' && b.mic === true, 'Bob is back as Bob, with his mic still on');

  // 3. Alice's picture stops (the camera stays "on"): Bob sees her initials.
  await B.p.evaluate(() => toggleCam());          // Bob's camera on again after the refresh
  await sleep(4000);
  await A.p.evaluate(() => pub.video.sender.replaceTrack(null));
  await sleep(4000);
  b = await state(B);
  check(b.stale === 1 && b.initials >= 1, `frozen picture shows initials instead (stale ${b.stale})`);
  await shot(B, 'frozen');
  await A.p.evaluate(() => pub.video.sender.replaceTrack(stream.getVideoTracks()[0]));
  await sleep(4000);
  b = await state(B);
  check(b.stale === 0, 'picture comes back when frames do');

  // 4. Bob's class connection drops.
  await B.p.evaluate(() => ws.close());
  await sleep(300);
  check((await state(B)).net, '"Reconnecting…" shows when the connection drops');
  await shot(B, 'reconnecting');
  await sleep(6000);
  b = await state(B); a = await state(A);
  check(!b.net && b.people === 2 && a.people === 2, `back in the class, still 2 people (${a.people}/${b.people})`);

  await A.b.close(); await B.b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
