// Turning the camera off lets go of the camera itself (its light and the
// browser's sign go off), and turning it on again still reaches the others,
// also after more than a minute off: Cloudflare drops a sender that sends
// nothing for about that long.
//
// Two guests against the real call service. Make and delete a throwaway
// class as in call-qa.cjs, whose MID, KEY, BASE and LOCAL work here too.
const path = require('path');
const fs = require('fs');
const puppeteer = require(path.join(__dirname, '../../../node_modules/puppeteer-core'));
const BASE = process.env.BASE || 'https://lumenlearn.site';
const MID = process.env.MID || 'qa-call', KEY = process.env.KEY || 'qakey';
const URL_ = `${BASE}/meet?id=${MID}&k=${KEY}`;
const OFF_MS = +(process.env.OFF_MS ?? 70000);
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
const cams = (x) => x.p.evaluate(() => qaCams.filter(t => t.readyState === 'live').length);
// What Bob gets from Alice: bytes, and how bright her picture is.
const sees = (x) => x.p.evaluate(async () => {
  const o = { audio: 0, video: 0 }; (await sub.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp') o[r.kind] += r.bytesReceived; });
  const el = allTiles().find(t => t.dataset.key !== 'me');
  if (!el) return { ...o, light: 0, covered: true };      // camera off, nothing shared: no tile
  const v = el.querySelector('video'), c = document.createElement('canvas'); c.width = 32; c.height = 18;
  const g = c.getContext('2d'); try { g.drawImage(v, 0, 0, 32, 18); } catch (_) {}
  o.light = Math.round(g.getImageData(0, 0, 32, 18).data.reduce((s, n, i) => i % 4 === 3 ? s : s + n, 0) / (32 * 18 * 3));
  o.covered = !el.querySelector('.av').hidden; return o;
});
(async () => {
  const A = await person('Alice QA'), B = await person('Bob QA');
  await A.p.evaluateOnNewDocument(() => { window.qaCams = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { const s = await g(c); qaCams.push(...s.getVideoTracks()); return s; }; });
  await Promise.all([join(A), join(B)]); await sleep(1500);
  await A.p.evaluate(async () => { if (!micOn) toggleMic(); await toggleCam(); });
  await sleep(7000);
  let b = await sees(B);
  check(await cams(A) === 1 && b.video > 0 && b.light > 20 && !b.covered, `camera on: Bob sees Alice ${JSON.stringify(b)}`);
  await A.p.evaluate(() => toggleCam()); await sleep(2500);
  b = await sees(B);
  check(await cams(A) === 0, 'camera off: Alice\'s camera is let go');
  check(b.covered, 'Bob no longer sees her picture');
  await sleep(OFF_MS);
  const after = await sees(B);
  check(after.audio > b.audio, 'her voice kept coming meanwhile');
  await A.p.evaluate(() => toggleCam()); await sleep(5000);
  b = await sees(B);
  check(await cams(A) === 1 && b.light > 20 && !b.covered, `on again after ${OFF_MS / 1000} s: Bob sees her ${JSON.stringify(b)}`);
  // The phone takes her camera away (she went to another app).
  const back = async (what, ms) => { const end = Date.now() + ms; let x; do { await sleep(1000); x = await sees(B); } while (Date.now() < end && !(x.light > 20 && !x.covered && await cams(A) === 1));
    check(x.light > 20 && !x.covered && await cams(A) === 1, `${what} ${JSON.stringify(x)}`); };
  const hide = (on) => A.p.evaluate(on => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  await hide(true);
  await A.p.evaluate(() => { const t = stream.getVideoTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); }); await sleep(3000);
  check(await cams(A) === 0, 'camera taken while she is away: not asked for from the background');
  await hide(false); await back('she is back: so is her picture', 9000);
  // Still "live", but no pictures come from it.
  await A.p.evaluate(() => { mendAt = 0; const c = document.createElement('canvas'); c.getContext('2d'); const t = c.captureStream(0).getVideoTracks()[0]; swapCam(t); applyLocal(); });
  await back('a camera that hangs is opened again', 22000);
  // Bob opens his own camera: hers goes on.
  const v0 = (await sees(B)).video; await B.p.evaluate(() => toggleCam()); await sleep(4000); b = await sees(B);
  check(await B.p.evaluate(() => camOn) && b.video > v0 && b.light > 20 && !b.covered, 'Bob opens his camera: Alice\'s picture goes on');
  await B.p.evaluate(() => allTiles().find(t => t.dataset.key !== 'me').querySelector('video').pause()); await sleep(1500);
  check(await B.p.evaluate(() => !allTiles().find(t => t.dataset.key !== 'me').querySelector('video').paused), 'a paused picture plays on');
  await A.p.evaluate(() => toggleCam()); await sleep(1000);
  check(await cams(A) === 0, 'off again: let go again');
  await A.b.close(); await B.b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
