// The Student notes tab, shared by the student's page (portal/notes.html)
// and the teacher's (teacher/notes.html): a note's card, the form that
// writes one, and sending its files. Kept on Cloudflare
// (cloudflare/meetings/src/study-notes.js).

const NOTE_MAX_MB = 120;
const noteSize = (n) => n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

(() => {
  const s = document.createElement('style');
  s.textContent = `
.content [hidden], .nt-sheet[hidden] { display: none !important; }
  .nt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 215px), 1fr)); gap: 14px; align-items: start; }
  .nt-grid > :not(.nt-card) { grid-column: 1 / -1; }
  .nt-card { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
  .nt-cover { position: relative; display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; height: 116px; padding: 0; border: 1px solid var(--border); border-radius: 10px; font: inherit; color: var(--text); text-align: start; text-decoration: none; cursor: pointer; overflow: hidden;
    background: repeating-linear-gradient(transparent 0 22px, color-mix(in srgb, var(--primary) 16%, transparent) 22px 23px) 0 14px, color-mix(in srgb, var(--primary) 5%, var(--surface)); }
  .nt-cover > span:first-child { transition: transform .2s; }
  .nt-cover:hover > span:first-child { transform: rotate(-3deg) scale(1.05); }
  .nt-cover:focus-visible { outline: 2px solid var(--primary); outline-offset: -3px; }
  .nt-words { align-self: flex-start; width: 100%; max-height: 108px; padding: 14px 12px 0; font-size: .78rem; line-height: 23px; white-space: pre-wrap; overflow: hidden; overflow-wrap: anywhere; }
  .nt-kind { position: absolute; left: 7px; bottom: 7px; padding: 1px 8px; border-radius: 99px; background: var(--surface); border: 1px solid var(--border); color: var(--text-2); font-size: .74rem; font-weight: 500; }
  .nt-add { align-items: center; justify-content: center; gap: 8px; min-height: 183px; align-self: stretch; border: 1.5px dashed color-mix(in srgb, var(--primary) 50%, transparent); background: color-mix(in srgb, var(--primary) 4%, var(--surface)); color: var(--text); cursor: pointer; }
  .nt-add:hover { background: color-mix(in srgb, var(--primary) 10%, var(--surface)); }
  .nt-add > span:first-child { transition: transform .2s; } .nt-add:hover > span:first-child { transform: rotate(-8deg) scale(1.08); }
  .nt-add:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .nt-shelf { margin: 22px 0 12px; font-size: .95rem; font-weight: 600; } .nt-shelf:first-child { margin-top: 0; }
  .nf-ideas { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .nf-ideas button { min-height: 36px; padding: 0 13px; border: 1px solid transparent; border-radius: 99px; background: color-mix(in srgb, var(--primary) 11%, var(--surface)); color: var(--text); font: inherit; font-size: .82rem; font-weight: 500; cursor: pointer; }
  .nf-ideas button:hover, .nf-ideas .on { border-color: var(--primary); }
  .nt-lesson { overflow: hidden; margin-top: 3px; color: var(--primary); font-size: .76rem; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  html[data-theme="dark"] .nt-lesson { color: color-mix(in srgb, var(--primary) 55%, #fff); }
  .nt-pick { position: relative; min-width: 0; }
  .nt-pick > button { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 42px; padding: 0 13px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: .88rem; font-weight: 500; text-align: start; cursor: pointer; }
  .nt-pick > button:hover, .nt-pick > button[aria-expanded=true] { border-color: var(--primary); }
  .nt-pick > button span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-pick svg { flex: none; width: 16px; height: 16px; color: var(--text-2); transition: transform .2s; } .nt-pick [aria-expanded=true] svg { transform: rotate(180deg); }
  .nt-pick > div { position: absolute; inset-inline: 0; top: calc(100% + 6px); z-index: 6; max-height: 270px; overflow-y: auto; overscroll-behavior: contain; padding: 6px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); box-shadow: 0 12px 32px rgba(27, 18, 64, .18); }
  .nt-pick i { color: var(--muted); font-style: normal; font-weight: 400; }
  .nt-pick b { display: block; padding: 10px 10px 4px; color: var(--muted); font-size: .74rem; font-weight: 600; }
  .nt-pick b.crs { color: var(--text); font-size: .84rem; }
  .nt-pick > div button { display: block; width: 100%; padding: 9px 10px; border: 0; border-radius: 9px; background: none; color: var(--text); font: inherit; font-size: .88rem; text-align: start; overflow-wrap: anywhere; cursor: pointer; }
  .nt-pick > div button:hover, .nt-pick > div button:focus { background: color-mix(in srgb, var(--primary) 8%, var(--surface)); }
  .nt-pick > div button[aria-selected=true] { background: color-mix(in srgb, var(--primary) 15%, var(--surface)); font-weight: 600; }
  .nt-pick button:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
  .nt-compose .nt-pick { margin-bottom: 12px; }
  .nt-top { display: flex; align-items: flex-start; gap: 4px; padding: 11px 6px 9px 13px; }
  .nt-top > div:first-child { flex: 1; min-width: 0; }
  .nt-title { font-family: 'Bricolage Grotesque', system-ui, sans-serif; font-weight: 600; font-size: .98rem; line-height: 1.3; }
  .nt-title, .nt-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-meta { font-size: .76rem; margin-top: 1px; }
  .nt-row { position: relative; display: flex; gap: 6px; padding: 0 8px 10px 13px; }
  .nt-row:last-child { padding-bottom: 12px; }
  .nt-main { padding: 0 13px 13px; } .nt-main .btn { width: 100%; justify-content: center; }
  .nt-more { position: relative; flex: none; }
  .nt-more summary { display: grid; place-items: center; width: 36px; height: 36px; margin: -4px 0 -6px; border-radius: 50%; color: var(--text-2); cursor: pointer; list-style: none; }
  .nt-more summary::-webkit-details-marker { display: none; }
  .nt-more summary:hover, .nt-more[open] summary { background: color-mix(in srgb, var(--primary) 10%, var(--surface)); }
  .nt-more summary:focus-visible { outline: 2px solid var(--primary); }
  .nt-more svg { width: 18px; height: 18px; }
  .nt-more > div { position: absolute; right: 0; top: 34px; z-index: 5; min-width: 150px; padding: 5px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); box-shadow: 0 10px 28px rgba(27, 18, 64, .16); }
  .nt-more > div button { display: block; width: 100%; padding: 10px 12px; border: 0; border-radius: 8px; background: none; color: var(--text); font: inherit; font-size: .88rem; text-align: start; white-space: nowrap; cursor: pointer; }
  .nt-more > div button:hover, .nt-more > div button:focus-visible { background: color-mix(in srgb, var(--primary) 9%, var(--surface)); }
  .nt-more > div .bad { color: var(--danger); }
  /* On a card the reactions stand at the side; the five faces open over the cover. */
  .nt-social.nt-side { flex: none; width: 44px; flex-direction: column; justify-content: center; gap: 4px; margin: 0; padding: 0; min-height: 0; }
  .nt-social.nt-side > button, .nt-social.nt-side > .chip { flex-direction: column; justify-content: center; gap: 1px; width: 44px; height: 52px; padding: 0; border-color: transparent; background: none; font-size: .76rem; line-height: 1.2; }
  .nt-social.nt-side > .on { background: color-mix(in srgb, var(--primary) 14%, var(--surface)); border-color: transparent; border-radius: 14px; }
  .nt-side big { font-size: 1.2rem; line-height: 1.2; } .nt-side svg { width: 20px; height: 20px; }
  .nt-side .faces { position: absolute; z-index: 4; left: 13px; right: 8px; top: 34px; display: flex; justify-content: space-between; padding: 4px 5px; border: 1px solid var(--border); border-radius: 99px; background: var(--surface); box-shadow: 0 8px 24px rgba(27, 18, 64, .18); }
  .nt-social.nt-side .faces .face { flex: 1; min-width: 0; width: auto; height: 38px; font-size: 1.25rem; background: none; }
  .nt-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  .nt-files { display: flex; flex-wrap: wrap; gap: 8px; }
  .nt-file { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 9px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--primary-soft); color: inherit; font-size: .86rem; font-weight: 500; text-decoration: none; }
  html[data-theme="dark"] .nt-file { background: color-mix(in srgb, var(--primary) 20%, transparent); }
  .nt-file > span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-file img { width: 34px; height: 34px; object-fit: cover; border-radius: 6px; flex: none; }
  .nt-file button { border: 0; background: none; color: inherit; cursor: pointer; font-size: 1.1rem; line-height: 1; padding: 6px 8px; margin: -4px -6px -4px 0; }
  .nt-cover img { width: 100%; height: 100%; object-fit: cover; object-position: top; transition: transform .25s; }
  .nt-cover:hover img { transform: scale(1.03); }
  .nt-social { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: auto; padding-top: 12px; min-height: 48px; }
  .nt-social button, .nt-social .chip { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 11px; border: 1px solid var(--border); border-radius: 99px; background: var(--surface); color: var(--text-2); font: inherit; font-size: .84rem; font-weight: 500; }
  .nt-social button { cursor: pointer; transition: transform .12s, background .12s; }
  .nt-social button:hover { background: color-mix(in srgb, var(--primary) 8%, var(--surface)); }
  .nt-social button:active { transform: scale(.92); }
  .nt-social button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .nt-social .on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, var(--surface)); color: var(--text); }
  .nt-social .on.just { animation: nt-pop .4s cubic-bezier(.3, 1.8, .5, 1); }
  .nt-social .face { width: 40px; padding: 0; justify-content: center; border-color: transparent; font-size: 1.35rem; animation: nt-pop .3s cubic-bezier(.3, 1.6, .5, 1) backwards; }
  .nt-social .face:hover { transform: scale(1.22) rotate(-6deg); background: none; }
  .nt-social svg { width: 17px; height: 17px; }
  @keyframes nt-pop { from { transform: scale(.4); opacity: 0; } }
  .nt-talk { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--border); }
  .nt-talk ul { list-style: none; margin: 0 0 14px; padding: 0; display: flex; flex-direction: column; gap: 14px; }
  .nt-talk li { display: flex; gap: 10px; }
  .nt-talk .face { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: color-mix(in srgb, var(--primary) 16%, var(--surface)); color: var(--text); font-size: .74rem; font-weight: 600; }
  .nt-talk .who { font-size: .84rem; font-weight: 600; }
  .nt-talk .who span { font-weight: 400; color: var(--muted); }
  .nt-talk .who .tag { padding: 1px 8px; border-radius: 99px; background: color-mix(in srgb, var(--primary) 14%, var(--surface)); color: var(--text); font-size: .74rem; font-weight: 500; }
  .nt-talk .what { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .92rem; line-height: 1.5; }
  .nt-talk .del { border: 0; padding: 4px 0; background: none; color: var(--muted); font: inherit; font-size: .78rem; cursor: pointer; }
  .nt-talk form { display: flex; gap: 8px; align-items: flex-end; }
  .nt-talk textarea { flex: 1; min-height: 44px; height: 44px; padding: 11px 16px; border-radius: 22px; resize: none; }
  .nt-hero { display: block; margin: -26px -28px 20px; height: 170px; overflow: hidden; border-radius: 20px 20px 0 0; border-bottom: 1px solid var(--border); }
  .nt-hero img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .nt-hero ~ .nt-x, .nt-hero + .nt-x, .nt-compose .nt-x { background: var(--surface); border: 1px solid var(--border); z-index: 1; }
  .nf-cover { position: relative; display: grid; place-items: center; margin: -26px -28px 18px; height: 150px; overflow: hidden; border-radius: 20px 20px 0 0; border-bottom: 1px solid var(--border);
    background: repeating-linear-gradient(transparent 0 25px, color-mix(in srgb, var(--primary) 18%, transparent) 25px 26px) 0 14px, color-mix(in srgb, var(--primary) 7%, var(--surface)); }
  .nf-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .nf-cover .doodle { animation: nt-wave 3.2s ease-in-out infinite; }
  @keyframes nt-wave { 50% { transform: rotate(-7deg) translateY(-5px); } }
  .nf-cover .acts { position: absolute; left: 14px; bottom: 12px; display: flex; gap: 6px; flex-wrap: wrap; }
  .nf-cover .acts button, .nf-tools > button:not(.btn) { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 14px; border: 1px solid var(--border); border-radius: 99px; background: var(--surface); color: var(--text); font: inherit; font-size: .84rem; font-weight: 500; cursor: pointer; }
  .nf-cover .acts button:hover, .nf-tools > button:not(.btn):hover { border-color: var(--primary); }
  .nf-tools svg { width: 18px; height: 18px; }
  .nt-compose #nf-title, .nt-compose #nf-body { display: block; width: 100%; padding: 4px 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: var(--text); }
  .nt-compose #nf-title { font-family: 'Bricolage Grotesque', system-ui, sans-serif; font-size: 1.5rem; font-weight: 600; }
  .nt-compose #nf-body { min-height: 92px; margin-bottom: 10px; font: inherit; line-height: 1.6; resize: vertical; }
  .nt-compose #nf-title:focus, .nt-compose #nf-body:focus { outline: 0; box-shadow: none; }
  .nt-compose :is(#nf-title, #nf-body)::placeholder { color: var(--muted); opacity: .75; }
  .nf-files { margin-bottom: 14px; } .nf-files:empty { display: none; }
  .nf-tools { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding-top: 14px; border-top: 1px solid var(--border); }
  .nf-tools .btn { margin-left: auto; min-width: 110px; justify-content: center; border-radius: 99px; }
  .nt-compose.over { outline: 3px dashed var(--primary); outline-offset: -8px; }
  .nt-sheet > .nt-panel { animation: nt-in .32s cubic-bezier(.25, 1.35, .5, 1); }
  @keyframes nt-in { from { transform: translateY(26px) scale(.96); opacity: 0; } }
  .nt-done { text-align: center; overflow: hidden; padding: 56px 28px 40px; }
  .nt-done h2 { margin: 18px 0 6px; font-size: 1.8rem; }
  .nt-done p { margin: 0 0 24px; color: var(--text-2); }
  .nt-done > .star { display: grid; place-items: center; animation: nt-pop .6s cubic-bezier(.3, 1.8, .5, 1); }
  .nt-done .fly { position: absolute; left: 50%; top: 120px; opacity: 0; animation: nt-fly 1.5s cubic-bezier(.15, .7, .4, 1) var(--d) forwards; pointer-events: none; }
  @keyframes nt-fly { 0% { opacity: 1; transform: translate(-50%, 0) scale(.3); } 70% { opacity: 1; } 100% { opacity: 0; transform: translate(calc(-50% + var(--x)), var(--y)) rotate(var(--r)) scale(1); } }
  .nt-groups .crs { font-size: .78rem; font-weight: 600; color: var(--muted); margin: 10px 0 6px; }
  .nt-groups label { display: inline-flex; align-items: center; gap: 8px; margin: 0 6px 6px 0; padding: 8px 13px; border: 1px solid var(--border); border-radius: 99px; font-size: .88rem; cursor: pointer; }
  .nt-groups label:has(:checked) { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, var(--surface)); }
  .nt-groups input { accent-color: var(--primary); width: 16px; height: 16px; }
  .nt-sheet { position: fixed; inset: 0; z-index: 1000; display: flex; padding: 20px; overflow-y: auto; background: rgba(27, 18, 64, .38); }
  .nt-panel { position: relative; width: 100%; max-width: 480px; margin: auto; padding: 26px 28px; border-radius: 20px; background: var(--surface); color: var(--text); }
  .nt-panel h2 { margin: 0 40px 16px 0; font-size: 1.35rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
  .nt-x { position: absolute; top: 18px; right: 18px; width: 38px; height: 38px; border: 0; border-radius: 50%; background: none; color: var(--text-2); font-size: 1.5rem; line-height: 1; cursor: pointer; }
  .nt-x:hover { background: var(--bg); }
  @media (max-width: 600px) { .nt-add { min-height: 120px; } .nf-tools .btn { flex: 1 1 100%; min-height: 44px; } .nt-sheet { padding: 10px; } .nt-panel { padding: 22px 18px; } .nt-hero, .nf-cover { margin: -22px -18px 16px; height: 140px; } }
  @media (prefers-reduced-motion: reduce) { .nt-sheet *, .nt-social *, .nt-cover * { animation: none !important; transition: none !important; } .nt-done .fly { display: none; } }`;
  document.head.appendChild(s);
})();

// What a note holds, in a word or two for the corner of its cover.
function noteKind(n) {
  const pdf = n.files.filter(f => f.mime === 'application/pdf').length, pics = n.files.length - pdf;
  if (n.files.length > 1) return pics && pdf ? `${n.files.length} files` : pdf ? `${pdf} PDFs` : `${pics} photos`;
  return pdf ? 'PDF' : pics ? 'Photo' : n.link ? 'Link' : '';
}
// The doodle on a cover: the title's own subject, or something from a desk,
// so a shelf of notes on one subject is not one picture over and over.
function noteDoodle(title) {
  const own = avatarKey({ name: title });
  const set = [own, ...(own === 'leaf' ? ['dna', 'leaf'] : []), 'bulb', 'pen', 'book', 'star', 'flask'];
  let h = 7;
  for (const c of title) h = (h * 31 + c.codePointAt(0)) % 100003;
  return set[h % set.length];
}
const noteFileHref = (f) => '/portal/file.html?n=' + encodeURIComponent(f.id);

// Who is looking: a page sets staff or preview (a teacher on the student's
// page, where nothing they press is saved).
const notesAs = { staff: false, preview: false };
const PREVIEW_SAYS = 'You are looking at the student page, so nothing is sent.';
const REACTIONS = { love: ['❤️', 'Love it'], fire: ['🔥', 'Brilliant'], clap: ['👏', 'Well done'], idea: ['💡', 'This helped me'], wow: ['😮', 'Wow'] };
const noteIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_SMILE = noteIcon('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>');
const ICON_DOTS = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
const ICON_TALK = noteIcon('<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.7-4.6A7.5 7.5 0 1 1 20 11.5z"/>');

// ── Which lesson a note is about ─────────────────────────────
// The courses, units and lessons this person can open. A note is about one
// lesson, 'l:<id>', or a whole course, 'c:<id>'. If they cannot be read the
// page works without them.
let noteCourses = [];
const NOTE_LESSONS = new Map();
async function loadNoteLessons(teacherId) {
  const [c, m] = await Promise.all([
    sb.from('courses').select('id, title').eq('teacher_id', teacherId).order('title'),
    sb.from('modules').select('id, title, course_id, order_index, lessons(id, title, order_index)').eq('teacher_id', teacherId).order('order_index'),
  ]).catch(() => [{}, {}]);
  noteCourses = (c.data || []).map(x => ({ id: x.id, title: x.title, units: (m.data || []).filter(u => u.course_id === x.id && u.lessons?.length)
    .map(u => ({ title: u.title, lessons: [...u.lessons].sort((a, b) => a.order_index - b.order_index) })) }));
  noteCourses.forEach(x => x.units.forEach(u => u.lessons.forEach(l => NOTE_LESSONS.set(l.id, l.title))));
}
function noteAbout(n) {
  if (!NOTE_LESSONS.size) return '';
  if (n.lesson) return NOTE_LESSONS.get(n.lesson) || '';
  return noteCourses.length > 1 && noteCourses.find(c => c.id === n.course)?.title || 'Whole course';
}
const isAbout = (n, v) => !v || (v[0] === 'l' ? n.lesson === v.slice(2) : !n.lesson && (!n.course || n.course === v.slice(2)));
// What a drop-down offers: `all` first if given, then each course by unit.
const lessonItems = (all, whole = true) => [...(all ? [{ v: '', t: all }] : []), ...noteCourses.flatMap(c => [
  ...(noteCourses.length > 1 ? [{ h: c.title, crs: true }] : []), ...(whole ? [{ v: 'c:' + c.id, t: 'Whole course' }] : []),
  ...c.units.flatMap(u => [{ h: u.title }, ...u.lessons.map(l => ({ v: 'l:' + l.id, t: l.title }))])])];

// A drop-down of our own, not the browser's.
function notePicker(box, { label, tag = '', items, value, onPick }) {
  const shown = (v) => { const i = items.findIndex(x => x.v === v), x = items[i]; if (!x) return items.find(y => y.t)?.t || '';
    return v[0] === 'c' && noteCourses.length > 1 ? noteCourses.find(c => 'c:' + c.id === v).title : x.t; };
  box.className = 'nt-pick';
  box.innerHTML = `<button type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${escHtml(label)}: ${escHtml(shown(value))}">${tag ? `<i>${tag}</i>` : ''}<span dir="auto">${escHtml(shown(value))}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
    <div role="listbox" aria-label="${escHtml(label)}" hidden>${items.map(x => x.h ? `<b dir="auto"${x.crs ? ' class="crs"' : ''}>${escHtml(x.h)}</b>`
      : `<button type="button" role="option" tabindex="-1" dir="auto" data-v="${escHtml(x.v)}" aria-selected="${x.v === value}">${escHtml(x.t)}</button>`).join('')}</div>`;
  const btn = box.firstElementChild, menu = box.lastElementChild, picks = [...menu.querySelectorAll('button')];
  const open = (yes) => { menu.hidden = !yes; btn.setAttribute('aria-expanded', yes); if (yes) (picks.find(p => p.getAttribute('aria-selected') === 'true') || picks[0]).focus(); };
  btn.onclick = () => open(menu.hidden);
  box.onkeydown = (e) => {
    if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); open(false); btn.focus(); }
    const at = picks.indexOf(document.activeElement), to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: picks.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (menu.hidden) open(true); else picks[(to + picks.length) % picks.length].focus();
  };
  box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget)) open(false); });
  menu.onclick = (e) => {
    const p = e.target.closest('button'); if (!p) return;
    picks.forEach(x => x.setAttribute('aria-selected', x === p));
    btn.querySelector('span').textContent = shown(p.dataset.v);
    btn.setAttribute('aria-label', `${label}: ${shown(p.dataset.v)}`);
    open(false); btn.focus(); onPick(p.dataset.v);
  };
}

// A note with a file but no cover of its own shows the file's first page,
// drawn here as the card comes near the screen, one at a time.
const COVERS_MADE = new Map();
const noteCover = (n) => n.cover || COVERS_MADE.get(n.files[0]?.id) || '';
let coverSoon = 0, coverLine = Promise.resolve();
const coverWatch = new IntersectionObserver((seen) => seen.forEach(({ isIntersecting, target }) => {
  if (!isIntersecting) return;
  coverWatch.unobserve(target);
  coverLine = coverLine.then(async () => {
    const { n } = NOTES_DRAWN.get(target.dataset.make) || {}, f = n?.files[0];
    if (!f || !target.isConnected) return;
    if (!COVERS_MADE.has(f.id)) COVERS_MADE.set(f.id, URL.createObjectURL(await makeNoteCover({ mime: f.mime, url: (await meetingsApi('/studynotes/file/' + f.id)).url })));
    target.firstElementChild.outerHTML = `<img src="${COVERS_MADE.get(f.id)}" alt="">`;
  }).catch(() => {});                          // the doodle stays
}), { rootMargin: '200px' });
const fillNoteCovers = () => document.querySelectorAll('.nt-cover[data-make]').forEach(el => coverWatch.observe(el));

// A page out of a notebook: its cover picture, else its own words, else a
// doodle. It opens in a panel, with the comments. meta is HTML the page has
// already escaped; actions, the buttons behind the dots, and main, the one
// left in sight, too. own: whoever is looking wrote it.
const NOTES_DRAWN = new Map();
function noteCardHtml(n, { meta = '', actions = '', main = '', own = false } = {}) {
  NOTES_DRAWN.set(n.id, { n, meta, own });
  const words = (n.body || '').trim(), kind = noteKind(n);
  const pic = noteCover(n), make = !pic && n.files.length;
  if (make) { clearTimeout(coverSoon); coverSoon = setTimeout(fillNoteCovers); }
  const cover = (pic ? `<img src="${escHtml(pic)}" alt="" loading="lazy">`
    : words ? `<span class="nt-words" dir="auto">${escHtml(words.slice(0, 320))}</span>` : avatarHtml(noteDoodle(n.title), { size: 70 }))
    + (kind ? `<span class="nt-kind">${kind}</span>` : '');
  return `<article class="nt-card">
    <div class="nt-top"><div><div class="nt-title" dir="auto" title="${escHtml(n.title)}">${escHtml(n.title)}</div>
      ${meta ? `<div class="nt-meta muted">${meta}</div>` : ''}${noteAbout(n) ? `<div class="nt-lesson" dir="auto">${escHtml(noteAbout(n))}</div>` : ''}</div>
      ${actions ? `<details class="nt-more"><summary aria-label="More for ${escHtml(n.title)}">${ICON_DOTS}</summary><div>${actions}</div></details>` : ''}</div>
    <div class="nt-row"><button type="button" class="nt-cover"${make ? ` data-make="${escHtml(n.id)}"` : ''} aria-label="Open ${escHtml(n.title)}" onclick="openStudyNote('${escHtml(n.id)}')">${cover}</button>
      ${noteSocial(n.id, true)}</div>
    ${main ? `<div class="nt-main">${main}</div>` : ''}
  </article>`;
}

// The first place on the shelf is an empty one.
const noteAddHtml = () => `<button type="button" class="nt-card nt-add" onclick="addNote()">${avatarHtml('pen', { size: 66 })}<span class="nt-title">Add yours</span></button>`;

// Reactions, and the way to the comments. Only a shared note has them.
const noteSocial = (id, card) => NOTES_DRAWN.get(id).n.status === 'shared'
  ? `<div class="nt-social${card ? ' nt-side' : ''}" data-social="${escHtml(id)}" data-card="${card ? 1 : ''}">${socialHtml(id, card)}</div>` : '';
function socialHtml(id, card, just = '') {
  const { n, own } = NOTES_DRAWN.get(id), got = n.reactions || {};
  if (card) {
    // One button for all of them: your own face, else the most used one.
    const all = Object.values(got).reduce((a, b) => a + b, 0), face = n.reacted || Object.keys(REACTIONS).sort((a, b) => (got[b] || 0) - (got[a] || 0))[0];
    const inside = all ? `<big>${REACTIONS[face][0]}</big>${all}` : ICON_SMILE;
    return (!own ? `<button type="button" data-faces class="${n.reacted ? 'on' : ''} ${just ? 'just' : ''}" aria-label="${all ? `React, ${all} so far` : 'React'}">${inside}</button>`
      : all ? `<span class="chip" title="Reactions">${inside}</span>` : '')
      + `<button type="button" data-talk aria-label="Comments, ${n.comments || 0}">${ICON_TALK}${n.comments || ''}</button>`;
  }
  const chips = Object.keys(REACTIONS).filter(k => got[k]).map(k => {
    const [face, name] = REACTIONS[k], on = n.reacted === k, cls = `${on ? 'on' : ''} ${k === just ? 'just' : ''}`;
    return own ? `<span class="chip" title="${name}">${face} ${got[k]}</span>`
      : `<button type="button" class="${cls}" data-react="${k}" aria-pressed="${on}" aria-label="${name}, ${got[k]}">${face} ${got[k]}</button>`;
  }).join('');
  return chips + (own ? '' : `<button type="button" data-faces aria-label="Add a reaction">${ICON_SMILE}${chips ? '' : 'React'}</button>`);
}
const drawSocial = (id, just) => document.querySelectorAll('[data-social]').forEach(el => {
  if (el.dataset.social === id) el.innerHTML = socialHtml(id, el.dataset.card, el.contains(document.activeElement) || just ? just : '');
});
async function reactToNote(id, emoji) {
  const { n } = NOTES_DRAWN.get(id), was = { reactions: n.reactions, reacted: n.reacted };
  if (notesAs.preview) { drawSocial(id); return showToast(PREVIEW_SAYS); }
  // Shown at once; put back if it did not go through.
  const next = n.reacted === emoji ? null : emoji, counts = { ...n.reactions };
  if (n.reacted) counts[n.reacted]--;
  if (next) counts[next] = (counts[next] || 0) + 1;
  Object.assign(n, { reactions: counts, reacted: next });
  drawSocial(id, next);
  try { Object.assign(n, await meetingsApi(`/studynotes/${id}/reaction`, { method: 'PUT', body: { emoji: next } })); drawSocial(id); }
  catch (e) { Object.assign(n, was); drawSocial(id); showToast(e.message, 'error'); }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-social] button'); if (!b) return;
  const el = b.closest('[data-social]'), id = el.dataset.social;
  if ('faces' in b.dataset && el.querySelector('.faces')) return drawSocial(id);
  if (b.dataset.react) return reactToNote(id, b.dataset.react);
  if ('talk' in b.dataset) return openStudyNote(id, true);
  if ('close' in b.dataset) return drawSocial(id);
  const faces = Object.entries(REACTIONS).map(([k, [face, name]], i) =>
    `<button type="button" class="face" style="animation-delay:${i * 35}ms" data-react="${k}" aria-label="${name}" title="${name}">${face}</button>`).join('')
    + '<button type="button" class="face" data-close aria-label="Close" style="font-size:1.1rem">×</button>';
  if (el.dataset.card) el.insertAdjacentHTML('beforeend', `<span class="faces">${faces}</span>`); else el.innerHTML = faces;
  el.querySelector('.face').focus();
});

// A press anywhere else, or Escape, closes an open menu or row of faces.
const shutMenus = (except) => {
  document.querySelectorAll('.nt-more[open]').forEach(d => { if (!d.contains(except)) d.open = false; });
  document.querySelectorAll('.nt-side .faces').forEach(f => { const el = f.closest('[data-social]'); if (!el.contains(except)) f.remove(); });
};
document.addEventListener('click', (e) => shutMenus(e.target.closest('.nt-more summary') || e.target.closest('[data-social]')));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') shutMenus(null); });

// The whole note: its words, its files, its link, and what people say.
function openStudyNote(id, talk = false) {
  if (!NOTES_DRAWN.has(id)) return;
  const { n, meta } = NOTES_DRAWN.get(id), from = document.activeElement, box = document.createElement('div');
  box.className = 'nt-sheet';
  box.innerHTML = `<div class="nt-panel" role="dialog" aria-modal="true" aria-label="${escHtml(n.title)}">
    ${noteCover(n) ? `<${n.files[0] ? `a href="${noteFileHref(n.files[0])}" aria-label="Open ${escHtml(n.files[0].name)}"` : 'div'} class="nt-hero"><img src="${escHtml(noteCover(n))}" alt=""></${n.files[0] ? 'a' : 'div'}>` : ''}
    <button type="button" class="nt-x" aria-label="Close">×</button>
    <h2 dir="auto" style="margin-bottom:4px">${escHtml(n.title)}</h2>
    ${meta ? `<div class="small muted">${meta}</div>` : ''}${noteAbout(n) ? `<div class="nt-lesson" dir="auto">${escHtml(noteAbout(n))}</div>` : ''}
    ${n.body ? `<div class="nt-body" dir="auto" style="margin-top:14px">${escHtml(n.body)}</div>` : ''}
    <div class="nt-files" style="margin-top:16px">
      ${n.files.map(f => `<a class="nt-file" href="${noteFileHref(f)}"><span dir="auto">${escHtml(f.name)}</span><span class="muted">${noteSize(f.size)}</span></a>`).join('')}
      ${n.link ? `<a class="nt-file" href="${escHtml(n.link)}" target="_blank" rel="noopener noreferrer"><span>${escHtml(n.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span><span class="muted">Link</span></a>` : ''}
    </div>
    ${noteSocial(id, false)}
    ${n.status === 'shared' ? `<div class="nt-talk"><ul></ul>
      <form><textarea class="form-textarea" rows="1" dir="auto" maxlength="1000" placeholder="Write a comment" aria-label="Write a comment"></textarea>
      <button class="btn btn-primary" style="border-radius:99px;min-height:44px">Send</button></form></div>` : ''}
    </div>`;
  const key = (e) => { if (e.key === 'Escape') shut(); };
  const shut = () => { box.remove(); document.removeEventListener('keydown', key); from?.focus?.(); };
  box.addEventListener('click', (e) => { if ((e.target === box && !box.querySelector('textarea')?.value.trim()) || e.target.closest('.nt-x')) shut(); });
  document.addEventListener('keydown', key);
  document.body.appendChild(box);
  if (n.status === 'shared') noteTalk(id, box.querySelector('.nt-talk'));
  const write = box.querySelector('textarea');
  if (talk && write) { write.focus({ preventScroll: true }); write.scrollIntoView({ block: 'center' }); }
  else box.querySelector('.nt-x').focus();
}

function noteTalk(id, host) {
  const { n } = NOTES_DRAWN.get(id), ul = host.querySelector('ul'), form = host.querySelector('form'), write = form.querySelector('textarea');
  let list = [];
  const base = `/studynotes/${id}/comments`;
  const draw = () => {
    n.comments = list.length; drawSocial(id);
    ul.innerHTML = list.map(c => `<li><span class="face" aria-hidden="true">${escHtml(initials(c.name))}</span><div style="min-width:0;flex:1">
      <div class="who">${escHtml(c.name)} ${c.role === 'student' ? '' : `<span class="tag">${c.role === 'assistant' ? 'Assistant' : 'Teacher'}</span>`} <span>${escHtml(timeAgo(c.created_at))}</span></div>
      <div class="what" dir="auto">${escHtml(c.body)}</div>
      ${!notesAs.preview && (c.mine || notesAs.staff) ? `<button type="button" class="del" data-del="${escHtml(c.id)}">Delete</button>` : ''}</div></li>`).join('');
    ul.style.display = list.length ? '' : 'none';
  };
  // Theirs may be sent before the others have arrived, so the two are joined.
  const join = (a, b) => { list = [...a, ...b.filter(c => !a.some(x => x.id === c.id))]; draw(); };
  ul.style.display = 'none';
  meetingsApi(base).then(r => { join(r.comments, list); }).catch(e => { ul.style.display = ''; ul.innerHTML = `<li class="small muted">${escHtml(e.message)}</li>`; });
  ul.onclick = async (e) => {
    const b = e.target.closest('[data-del]'); if (!b || !confirm('Delete this comment?')) return;
    try { await meetingsApi(`${base}/${b.dataset.del}`, { method: 'DELETE' }); list = list.filter(c => c.id !== b.dataset.del); draw(); }
    catch (err) { showToast(err.message, 'error'); }
  };
  write.oninput = () => { write.style.height = '44px'; write.style.height = Math.min(write.scrollHeight + 2, 160) + 'px'; };
  // Enter sends from a keyboard; on a phone it makes a new line.
  write.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = write.value.trim(), btn = form.querySelector('button');
    if (!body || btn.disabled) return;
    if (notesAs.preview) return showToast(PREVIEW_SAYS);
    btn.disabled = true;
    try { const c = await meetingsApi(base, { method: 'POST', body: { body } }); write.value = ''; write.oninput(); join(list, [c]); }
    catch (err) { showToast(err.message, 'error'); }
    btn.disabled = false; write.focus();
  };
}

// ── Sending a file, in parts so a slow line only repeats one part ──
async function notePart(path, blob) {
  let last;
  for (let go = 0; go < 4; go++) {
    if (go) await new Promise(r => setTimeout(r, 1500 * go));
    try {
      const session = await ensureFreshSession();
      if (!session) throw Object.assign(new Error('Your session has expired. Please sign in again.'), { stop: true });
      const r = await fetch(MEETINGS_API + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + session.access_token }, body: blob });
      const data = await r.json().catch(() => ({}));
      if (r.ok) return data;
      throw Object.assign(new Error(data.error || 'The file could not be sent.'), { stop: r.status < 500 });
    } catch (e) { last = e; if (e.stop) break; }
  }
  throw last instanceof TypeError ? new Error('The connection dropped while sending the file. Press the button to try again.') : last;
}
async function sendNoteFile(noteId, file, onProgress) {
  const base = `/studynotes/${noteId}/files`;
  const { id, partSize } = await meetingsApi(base, { method: 'POST', body: { name: file.name, size: file.size } });
  try {
    const parts = [];
    for (let n = 1, at = 0; at < file.size; n++, at += partSize) {
      onProgress(at / file.size);
      parts.push(await notePart(`${base}/${id}/${n}`, file.slice(at, at + partSize)));
    }
    await meetingsApi(`${base}/${id}`, { method: 'POST', body: { parts } });
  } catch (e) {
    meetingsApi(`${base}/${id}`, { method: 'DELETE' }).catch(() => {});
    throw e;
  }
}

// A photo is made smaller first. A phone's HEIC becomes a JPG this way,
// where the browser can open it.
async function noteShrink(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(`${file.name} could not be opened. Try a JPG or PNG.`);
  const s = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}

// A small cover out of a picture, or the first page of a PDF: the top of
// it, as wide as a card. src is a File, or { url, mime } already on a note.
async function makeNoteCover(src) {
  const pdf = src instanceof File ? src.type === 'application/pdf' || /\.pdf$/i.test(src.name) : src.mime === 'application/pdf';
  const W = 720, c = document.createElement('canvas'), x = c.getContext('2d');
  const size = (w, h) => { c.width = W; c.height = Math.round(Math.min(W * h / w, W)); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); };
  if (pdf) {
    const dir = '/assets/vendor/pdfjs-4.10.38/', lib = await import(dir + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = dir + 'pdf.worker.min.mjs';
    const url = src.url || URL.createObjectURL(src);
    const task = lib.getDocument({ url, isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 524288 });
    try {
      const page = await (await task.promise).getPage(1), one = page.getViewport({ scale: 1 });
      size(one.width, one.height);
      await page.render({ canvasContext: x, viewport: page.getViewport({ scale: W / one.width }) }).promise;
    } finally { task.destroy(); if (!src.url) URL.revokeObjectURL(url); }
  } else {
    const bmp = await createImageBitmap(src.url ? await (await fetch(src.url)).blob() : src);
    size(bmp.width, bmp.height);
    x.drawImage(bmp, 0, 0, W, W * bmp.height / bmp.width);
  }
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.8));
  if (!blob) throw new Error('no picture');
  return blob;
}

// Something to start from: a title to finish, and what to write under it.
const NOTE_IDEAS = [
  ['Summary', 'Summary: ', 'The main points, in your own words'],
  ['Memory trick', 'How I remember ', 'Share the trick: a rhyme, a word, a picture'],
  ['Common mistakes', 'Watch out for ', 'What goes wrong, and how to get it right'],
  ['Diagram', 'Diagram: ', 'Add a photo of it, and say what it shows'],
];

// ── The form ──────────────────────────────────────────────────────
// groups: null for a student, or [{ course_id, title, groups: [{ id, name }] }].
// onDone runs after a save; after says who sees a new one. tryOut: a teacher looking at the student's page
// may open the form, and is told nothing is sent.
function noteForm(host, { groups = null, hint = '', after = '', tryOut = false, onDone }) {
  host.className = 'nt-sheet';
  document.body.appendChild(host);              // over the whole page, menu included
  const goLabel = () => isNew ? 'Post' : 'Save';
  let note = null, isNew = true, kept = [], added = [], gone = [], busy = false, back = null;
  // cover: { url, blob, auto } or null for the doodle. auto: made from the
  // first file, and follows it until someone picks a picture of their own.
  let cover = null, touched = false, making = null, turn = 0;
  let about = '', chose = false;                // the lesson, and whether they changed it
  const q = (s) => host.querySelector(s);

  function draw() {
    const ticked = new Set((note?.targets || []).map(t => `${t.course_id}|${t.group_id || ''}`));
    const box = (c, g, label) => `<label><input type="checkbox" data-c="${c}" data-g="${g}"${ticked.has(`${c}|${g}`) ? ' checked' : ''}>${escHtml(label)}</label>`;
    host.innerHTML = `<div class="nt-panel nt-compose" role="dialog" aria-modal="true" aria-label="${isNew ? 'New note' : 'Edit note'}">
      <button type="button" class="nt-x" data-do="cancel" aria-label="Close">×</button>
      <div class="nf-cover"></div>
      <div class="alert alert-error nf-alert" style="display:none;margin-bottom:12px"></div>
      ${isNew && !groups ? `<div class="nf-ideas" role="group" aria-label="Ideas">${NOTE_IDEAS.map(([name], i) => `<button type="button" data-idea="${i}">${name}</button>`).join('')}</div>` : ''}
      <div id="nf-lesson"></div>
      <input id="nf-title" dir="auto" maxlength="160" placeholder="Give it a title" aria-label="Title" value="${escHtml(note?.title || '')}">
      <textarea id="nf-body" dir="auto" maxlength="20000" placeholder="Write your notes here, or add a photo or PDF" aria-label="Your notes">${escHtml(note?.body || '')}</textarea>
      <div class="nt-files nf-files"></div>
      <div class="form-group" id="nf-link-row"${note?.link ? '' : ' hidden'}>
        <input class="form-input" id="nf-link" inputmode="url" maxlength="1000" placeholder="https://" aria-label="Link" value="${escHtml(note?.link || '')}"></div>
      ${groups ? `<div class="form-group"><input class="form-input" id="nf-author" dir="auto" maxlength="80" placeholder="Whose notes are they? (optional)" aria-label="Whose notes are they? (optional)" value="${escHtml(note?.by || '')}"></div>
      <div class="form-group"><label class="form-label">Who sees it?</label><div class="nt-groups">${groups.map(c =>
        `<div class="crs">${escHtml(c.title)}</div>${c.groups.map(g => box(c.course_id, g.id, g.name)).join('')}${box(c.course_id, '', c.groups.length ? 'Everyone in this course' : 'Everyone in ' + c.title)}`).join('')
        || '<div class="small muted">Make a course first.</div>'}</div></div>` : ''}
      <div class="nf-tools">
        <button type="button" data-do="pick">${noteIcon('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 18 5.5-5 3.5 3 3-2.5 4 3.5"/>')}Photo or PDF</button>
        <button type="button" data-do="link">${noteIcon('<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>')}Link</button>
        <button class="btn btn-primary" type="button" data-do="save">${goLabel()}</button>
      </div>
      ${hint ? `<p class="small muted" style="margin:12px 0 0">${escHtml(hint)}</p>` : ''}
      <input type="file" id="nf-pick" accept="image/*,application/pdf" multiple hidden>
      <input type="file" id="nf-pic" accept="image/*" hidden>
    </div>`;
    drawFiles(); drawCover();
    if (NOTE_LESSONS.size) notePicker(q('#nf-lesson'), { label: 'Lesson', tag: 'Lesson', value: about, onPick: (v) => { about = v; chose = touched = true; },
      items: groups ? lessonItems('Whole course', false) : lessonItems(noteCourses.length > 1 ? 'All my courses' : '') });
    q('#nf-pick').onchange = (e) => { const list = [...e.target.files]; e.target.value = ''; add(list); };
    q('#nf-pic').onchange = (e) => { const [f] = e.target.files; e.target.value = ''; if (f) coverFrom(f, false); };
    q('#nf-title').oninput = () => { if (!cover) drawCover(); };
  }
  const firstFile = () => kept.find(f => f.id) || added[0];
  function drawCover() {
    const first = firstFile();
    q('.nf-cover').innerHTML = (cover ? `<img src="${escHtml(cover.url)}" alt="">` : `<span class="doodle">${avatarHtml(making ? 'pen' : q('#nf-title').value.trim() ? noteDoodle(q('#nf-title').value.trim()) : 'pen', { size: 88 })}</span>`)
      + `<div class="acts">${making ? '<button type="button" disabled>Making a cover…</button>' : `<button type="button" data-do="cover">${cover ? 'Change cover' : 'Add a cover'}</button>
        ${cover && !cover.auto ? first ? `<button type="button" data-do="first">Use the ${/pdf/i.test(first.mime || first.type || first.name) ? 'first page' : 'photo'}</button>` : '<button type="button" data-do="nocover">Remove</button>' : ''}`}</div>`;
  }
  function setCover(c) { if (cover?.blob) URL.revokeObjectURL(cover.url); cover = c; }
  // Makes the cover while they go on typing. The last one asked for wins.
  function coverFrom(src, isAuto) {
    const mine = ++turn;
    if (!isAuto) touched = true;
    const job = making = (async () => {
      try {
        const blob = await makeNoteCover(src.id ? { mime: src.mime, url: (await meetingsApi('/studynotes/file/' + src.id)).url } : src);
        if (mine === turn) setCover({ blob, url: URL.createObjectURL(blob), auto: isAuto });
      } catch (_) { if (mine === turn && !isAuto) say('That picture could not be opened. Try a JPG or PNG.'); }
      if (mine === turn) { making = null; if (q('.nf-cover')) drawCover(); }
    })();
    drawCover();
    return job;
  }
  function suggestCover() {
    if (cover && !cover.auto) return drawCover();
    if (firstFile()) return coverFrom(firstFile(), true);
    turn++; making = null; setCover(null); drawCover();
  }
  function drawFiles() {
    const chip = (name, size, k, pic) => `<span class="nt-file">${pic ? `<img src="${pic}" alt="">` : ''}<span dir="auto">${escHtml(name)}</span><span class="muted">${noteSize(size)}</span><button type="button" data-drop="${k}" aria-label="Remove ${escHtml(name)}">×</button></span>`;
    q('.nf-files').innerHTML = kept.map((f, i) => chip(f.name, f.size, 'k' + i)).join('') + added.map((f, i) => chip(f.name, f.size, 'a' + i, f.type.startsWith('image/') ? (f.pic ||= URL.createObjectURL(f)) : '')).join('');
  }
  const say = (m) => { const a = q('.nf-alert'); a.textContent = m; a.style.display = m ? 'block' : 'none'; if (m) a.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  async function add(list) {
    say('');
    for (const f of list) {
      try {
        if (kept.length + added.length >= 10) throw new Error('A note can have 10 files.');
        const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        if (!pdf && !f.type.startsWith('image/') && !/\.(heic|heif)$/i.test(f.name)) throw new Error(`${f.name}: only pictures and PDFs can be added.`);
        const ready = pdf ? f : await noteShrink(f);
        if (ready.size > NOTE_MAX_MB * 1024 * 1024) throw new Error(`${f.name} is over ${NOTE_MAX_MB} MB.`);
        added.push(ready);
      } catch (e) { say(e.message); }
    }
    drawFiles();
    if (added.length && !cover && !making) suggestCover();
    const t = q('#nf-title');
    if (!t.value.trim() && added.length) t.value = added[0].name.replace(/\.\w+$/, '').replace(/_/g, ' ').trim();
    if (!cover) drawCover();
  }

  async function save() {
    if (busy) return;
    if (tryOut) return say(PREVIEW_SAYS + ' Your students press this to post theirs.');
    say('');
    const body = { title: q('#nf-title').value.trim(), body: q('#nf-body').value.trim(), link: q('#nf-link').value.trim() };
    if (!body.title) return say('Give the note a title.');
    if (!body.body && !body.link && !kept.length && !added.length) return say('Add a file, some text or a link.');
    if (NOTE_LESSONS.size && (isNew || chose)) { body.lesson = about[0] === 'l' ? about.slice(2) : null; body.course = about[0] === 'c' ? about.slice(2) : null; }
    if (groups) {
      body.author = q('#nf-author').value.trim();
      body.targets = [...host.querySelectorAll('.nt-groups input:checked')].map(i => ({ course_id: i.dataset.c, group_id: i.dataset.g || null }));
      if (!body.targets.length) return say('Choose who sees it.');
    }
    const btn = q('[data-do=save]');
    busy = true; host.querySelectorAll('button, input, textarea').forEach(b => { b.disabled = true; });
    btn.textContent = isNew ? 'Posting…' : 'Saving…';
    const leave = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    try {
      if (note) await meetingsApi('/studynotes/' + note.id, { method: 'PUT', body });
      else note = { ...body, by: body.author, id: (await meetingsApi('/studynotes', { method: 'POST', body })).id };
      while (gone.length) { await meetingsApi(`/studynotes/${note.id}/files/${gone[0]}`, { method: 'DELETE' }); gone.shift(); }
      const total = added.length;
      while (added.length) {
        const n = total - added.length + 1;
        await sendNoteFile(note.id, added[0], (p) => { btn.textContent = `Sending ${total > 1 ? `file ${n} of ${total}` : 'file'}… ${Math.round(p * 100)}%`; });
        const f = added.shift();
        kept.push({ id: null, name: f.name, size: f.size });
      }
      // A cover still being drawn is worth a short wait, not a long one.
      if (making) await Promise.race([making, new Promise(ok => setTimeout(ok, 15000))]);
      if (cover?.blob) { await notePart(`/studynotes/${note.id}/cover`, cover.blob); note.cover = cover.url; cover = { ...cover, blob: null }; }
      else if (note.cover && !cover) { await meetingsApi(`/studynotes/${note.id}/cover`, { method: 'DELETE' }); note.cover = ''; }
      onDone();
      if (isNew) posted(); else { showToast('Note saved', 'success'); close(); }
    } catch (e) {
      // What was saved stays saved: pressing Save again carries on from here.
      say(e.message);
      if (note) onDone();
    } finally {
      window.removeEventListener('beforeunload', leave);
      busy = false;
      host.querySelectorAll('button, input, textarea').forEach(b => { b.disabled = false; });
      const b = q('[data-do=save]'); if (b) b.textContent = goLabel();
    }
  }

  // Posted: doodles fly, and it says who sees it now.
  function posted() {
    const bits = ['star', 'pen', 'bulb', 'book', 'kite', 'sun', 'shapes', 'flask', 'planet', 'leaf', 'star', 'pen'];
    host.innerHTML = `<div class="nt-panel nt-done" role="dialog" aria-modal="true" aria-label="Posted">
      ${bits.map((k, i) => { const a = Math.PI * 2 * i / bits.length; return `<span class="fly" style="--x:${Math.round(Math.cos(a) * 230)}px;--y:${Math.round(Math.sin(a) * 150)}px;--r:${i % 2 ? 40 : -40}deg;--d:${i % 3 * 70}ms">${avatarHtml(k, { size: 44 })}</span>`; }).join('')}
      <span class="star">${avatarHtml('star', { size: 120 })}</span>
      <h2>Posted!</h2><p>${escHtml(after)}</p>
      <button class="btn btn-primary" type="button" data-do="cancel" style="border-radius:99px;min-width:130px;justify-content:center">Done</button></div>`;
    q('[data-do=cancel]').focus();
  }

  function open(n = null, on = '') {
    if (busy) return;
    chose = false;
    about = n ? (n.lesson ? 'l:' + n.lesson : n.course ? 'c:' + n.course : '') : on;
    if (groups && about[0] === 'c') about = '';
    else if (!groups && !about && noteCourses.length === 1) about = 'c:' + noteCourses[0].id;
    note = n; isNew = !n; cover = n?.cover ? { url: n.cover } : null; touched = false; making = null; turn++;
    kept = [...(n?.files || [])]; added = []; gone = [];
    back = document.activeElement;
    draw(); host.hidden = false; host.scrollTop = 0;
    if (n && !cover) suggestCover();
    q('[data-do=pick]').focus({ preventScroll: true });
  }
  function close() { turn++; setCover(null); host.hidden = true; host.innerHTML = ''; note = null; back?.focus?.(); }
  // Escape, or a tap beside the form, leaves only when nothing would be lost.
  const untouched = () => !!q('.nt-done') || !touched && !added.length && !gone.length && [...host.querySelectorAll('input:not([type=file]), textarea')].every(i => i.type === 'checkbox' ? i.checked === i.defaultChecked : i.value === i.defaultValue);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !host.hidden && !busy && untouched()) close(); });
  for (const t of ['dragenter', 'dragover', 'dragleave', 'drop']) host.addEventListener(t, (e) => {
    e.preventDefault();
    q('.nt-compose')?.classList.toggle('over', t === 'dragenter' || t === 'dragover');
    if (t === 'drop' && !busy && e.dataTransfer?.files.length) add([...e.dataTransfer.files]);
  });

  host.addEventListener('click', (e) => {
    if (e.target === host && !busy && untouched()) return close();
    const b = e.target.closest('button'); if (!b || busy) return;
    if (b.dataset.do === 'pick') q('#nf-pick').click();
    else if (b.dataset.do === 'cover') q('#nf-pic').click();
    else if (b.dataset.do === 'first') { touched = true; coverFrom(firstFile(), true); }
    else if (b.dataset.do === 'nocover') { touched = true; setCover(null); drawCover(); }
    else if (b.dataset.do === 'link') { q('#nf-link-row').hidden = false; q('#nf-link').focus(); }
    else if (b.dataset.idea) {
      const [, start, words] = NOTE_IDEAS[b.dataset.idea], t = q('#nf-title');
      host.querySelectorAll('[data-idea]').forEach(x => x.classList.toggle('on', x === b));
      if (!t.value.trim() || NOTE_IDEAS.some(i => i[1] === t.value)) t.value = start;
      q('#nf-body').placeholder = words;
      if (!cover) drawCover();
      t.focus(); t.setSelectionRange(t.value.length, t.value.length);
    }
    else if (b.dataset.do === 'save') save();
    else if (b.dataset.do === 'cancel') close();
    else if (b.dataset.drop) {
      const i = Number(b.dataset.drop.slice(1));
      if (b.dataset.drop[0] === 'a') added.splice(i, 1);
      else { const [f] = kept.splice(i, 1); if (f.id) gone.push(f.id); }
      drawFiles();
      if (/^.0$/.test(b.dataset.drop)) suggestCover(); else drawCover();
    }
  });
  return { open, close };
}

async function deleteStudyNote(id, then) {
  if (!confirm('Delete this note and its files?')) return;
  try { await meetingsApi('/studynotes/' + id, { method: 'DELETE' }); }
  catch (e) { return showToast(e.message, 'error'); }
  then();
}
