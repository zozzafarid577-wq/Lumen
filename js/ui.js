// ─────────────────────────────────────────────────────────────────
// Lumen — page chrome and formatting helpers
//
// Everything here works without a network connection or a signed-in
// user, so it is safe to load before auth.js and to call from a page
// that is still showing its skeleton.
// ─────────────────────────────────────────────────────────────────

// ── Escaping and formatting ───────────────────────────────────────

// Every value that reaches innerHTML goes through this. Student names,
// lesson titles and a teacher's own announcement text are all user input.
function escHtml(str) {
  const d = document.createElement('div');
  d.textContent = str ?? '';
  return d.innerHTML;
}

// A question's text, escaped, with any table written as text rows
// ("| Age | 10 | 26.3% |" or "10 | 5%") drawn as a real table. The
// free-response stimuli carry their data tables this way. The rest of
// the text keeps its line breaks (the box is white-space: pre-line), so
// the table HTML has none of its own.
function qTextHtml(text, { heads = false } = {}) {
  const lines = String(text ?? '').split('\n');
  const piped = (l) => /^\s*\|.*\|\s*$/.test(l);
  const cellsOf = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const isRule = (l) => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.includes('-');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    // A run of rows: lines framed by pipes, or two or more "a | b" lines.
    let j = i;
    if (piped(lines[i])) while (j < lines.length && (piped(lines[j]) || isRule(lines[j]))) j++;
    else if (lines[i].includes(' | ')) { while (j < lines.length && lines[j].includes(' | ')) j++; if (j - i < 2) j = i; }
    if (j > i) {
      const rows = lines.slice(i, j).filter(l => !isRule(l)).map(cellsOf);
      const width = Math.max(...rows.map(r => r.length));
      const cell = (tag, c) => `<${tag} style="border:1px solid var(--border,#ddd);padding:5px 9px;text-align:left;vertical-align:top;font-weight:${tag === 'th' ? 700 : 400}">${escHtml(c)}</${tag}>`;
      out.push({ table: `<div style="overflow-x:auto;margin:8px 0"><table style="border-collapse:collapse;font-size:.88rem;white-space:normal">`
        + rows.map((r, n) => `<tr>${Array.from({ length: width }, (_, k) => cell(n === 0 ? 'th' : 'td', r[k] || '')).join('')}</tr>`).join('')
        + '</table></div>' });
      i = j;
    } else { out.push(heads && isHeadLine(lines[i]) ? `<b class="q-head-line">${escHtml(lines[i].trim())}</b>` : heads ? markPassage(escHtml(lines[i])) : escHtml(lines[i])); i++; }
  }
  // Text lines join with a line break; a table brings its own.
  return out.reduce((s, part, n) => {
    const prevTable = n > 0 && typeof out[n - 1] === 'object';
    if (typeof part === 'object') return s + part.table;
    return s + (n === 0 || prevTable ? '' : '\n') + part;
  }, '');
}

// A heading inside a long free-response passage — "Introduction",
// "Participants", "Results and Discussion", "Source 2", "Table 1: …",
// "Question 1 · Article Analysis Question" — so the student can find
// their way through it. A short line that does not end like a sentence.
function isHeadLine(line) {
  const l = String(line || '').trim();
  if (/^Question \d/.test(l) || /^(Table|Figure) \d/.test(l)) return true;
  return l.length > 0 && l.length <= 60 && /^[A-Z]/.test(l) && !/[.?!:;,"”’)]$/.test(l)
    && !/^(\d+\.|•|\[)/.test(l) && l.split(/\s+/).length <= 7;
}

// Inside a long passage (already escaped): the facts a student has to
// find again are bold — numbers and statistics, a list item's name before
// its colon — and the words that carry the study are underlined: what was
// hypothesized, found, measured, the variables and groups, and the
// instructions that cost points when missed ("all parts", "complete
// sentences").
const PASSAGE_KEYS = [
  'hypothesi[sz]e[ds]?', 'hypothesis', 'predicted', 'found that', 'results (?:showed|indicated|suggest(?:ed)?)', 'concluded',
  'independent variable', 'dependent variable', 'operational(?:ly)? defin\\w*', 'control (?:group|condition)', 'experimental (?:group|condition)',
  'randomly assigned', 'random assignment', 'random(?:ly)? (?:selected|sample)', 'correlation(?:al)?', 'statistically significant', 'significant(?:ly)?',
  'measured', 'confounding variable', 'double-blind', 'single-blind', 'placebo', 'informed consent', 'debrief(?:ed|ing)?',
  'all parts', '(?:two|three|four|five|six|seven) parts', 'complete sentences', 'each part', 'cite', 'source provided', 'not acceptable',
];
const PASSAGE_RE = new RegExp(`\\b(${PASSAGE_KEYS.join('|')})\\b`, 'gi');
function markPassage(h) {
  let out = h.replace(/^(\s*(?:•|\d+\.|\(?[a-z]\)|-)\s*)([^:<]{2,60}):/, '$1<b>$2:</b>');
  // Numbers with what they count: 127 students, 65%, 21.21, (M = 3.2), p &lt; .05
  out = out.replace(/(\b(?:mean|median|mode|standard deviation|SD|M|N|n|r|p)(?: [a-z]+)?\s*(?:=|&lt;|&gt;)\s*-?[\d.]+)/g, '<b>$1</b>');
  // (No lookbehind: older iPhones cannot parse it, and it would stop this whole file.)
  out = out.replace(/(^|[^\w.>])(\d[\d,]*(?:\.\d+)?\s?%)/g, '$1<b>$2</b>');
  out = out.replace(/(^|[^\w.>=;])(\d[\d,]*(?:\.\d+)?)(\s+(?:participants|students|adults|children|people|women|men|subjects|patients|infants|minutes|seconds|hours|days|weeks|months|years|trials|sentences|questions|items|words)\b)/g, '$1<b>$2$3</b>');
  out = out.replace(PASSAGE_RE, '<u>$1</u>');
  return out;
}

// One part of a free-response question: "Part A:" in bold and the task
// word that says what to do (Identify, Explain, Describe…) underlined.
const TASK_WORDS = 'Identify|Explain|Describe|State|Define|Propose|Predict|Justify|Calculate|Determine|Construct|Compare|Contrast|Discuss|Evaluate|Give|Provide|Create|Draw|Make|Support|Use|Using|Choose|Select|List|Name|Apply|Analyze|Interpret|Summarize|Outline|Develop|Design|Pose|Represent';
function promptHtml(text) {
  let h = escHtml(text);
  h = h.replace(/^((?:Part\s+)?\(?[A-Z](?:\([ivx]+\))?\)?[.:])\s*/, '<b>$1</b> ');
  h = h.replace(new RegExp(`\\b(${TASK_WORDS})\\b`, 'g'), '<u>$1</u>');
  // How much is asked for, and what it must be about.
  h = h.replace(/\b(at least (?:one|two|three)|one|two|three|both|each|specific|only|not|in the study|from the (?:study|source)|using (?:the )?(?:study|source|data|table|graph))\b/gi, '<b>$1</b>');
  h = h.replace(/(“[^”]{2,80}”|&quot;[^&]{2,80}&quot;)/g, '<b>$1</b>');
  return h;
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

// For <input type="datetime-local">, which wants local time with no zone.
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function timeAgo(iso) {
  if (!iso) return '';
  const secs = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (secs < 60)    return 'just now';
  if (secs < 3600)  return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  if (secs < 2592000) return `${Math.floor(secs / 86400)}d ago`;
  return fmtDate(iso);
}

function initials(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

// ── Groups ────────────────────────────────────────────────────────
// A group's days are stored 0–6 matching JavaScript's getDay(), so this
// is an index rather than a lookup.
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// '16:30:00' from Postgres, or '16:30' from an <input type="time">.
function fmtTime(value) {
  if (!value) return '';
  const [h, m] = String(value).split(':');
  const hour = parseInt(h, 10);
  if (!Number.isFinite(hour)) return '';
  const suffix = hour < 12 ? 'am' : 'pm';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${m ?? '00'}${suffix}`;
}

// "Sun & Tue, 4:00pm" — how a group is said everywhere it appears. A
// group with no days set yet is not a bug: the name alone is useful
// before the timetable is settled, so this returns nothing rather than
// inventing a schedule.
function groupWhen(group, { always = false } = {}) {
  if (!group) return '';
  // A name like "Senior 2 · Tuesday 1:00 PM" already says when; saying it
  // again reads as "… Tuesday 1:00 PM · Tue, 1:00pm".
  if (!always && nameSaysWhen(group.name)) return '';
  const days = [...(group.days || [])].sort((a, b) => a - b).map(d => DAY_SHORT[d]).filter(Boolean);
  const time = fmtTime(group.start_time);
  if (!days.length) return time;
  const when = days.length > 2 ? days.join(', ') : days.join(' & ');
  return time ? `${when}, ${time}` : when;
}

const DAY_WORDS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function nameSaysWhen(name) {
  const n = String(name || '').toLowerCase();
  return DAY_WORDS.some(d => n.includes(d));
}

// Course and group together, without "Senior 2 · Senior 2 · …" when the
// group's name already starts with its course.
function groupPlace(courseTitle, group) {
  const name = group?.name || '';
  if (!name) return courseTitle || '';
  if (courseTitle && name.toLowerCase().startsWith(String(courseTitle).toLowerCase())) return name;
  return [courseTitle, name].filter(Boolean).join(' · ');
}

// The name with its schedule after it, for a badge or a chip.
function groupLabel(group) {
  if (!group) return '';
  const when = groupWhen(group);
  return when ? `${group.name} · ${when}` : group.name;
}

// The origin to put in something a teacher hands to somebody else: an
// invite link pasted into WhatsApp, a student's sign-in details read out
// loud. LUMEN_CONFIG.SITE_URL when it is set, the current origin when it
// is not — so a deployment that has no custom domain yet still produces
// links that work.
//
// Not for navigating inside the app, which stays relative: a teacher who
// opened a preview deployment should keep browsing that preview rather
// than being thrown to the live site half way through a page.
function siteOrigin() {
  const configured = String(window.LUMEN_CONFIG?.SITE_URL || '').trim().replace(/\/+$/, '');
  if (!configured) return location.origin;
  // Tolerate "lumenlearn.site" as well as "https://lumenlearn.site".
  // This is edited by hand when a domain changes, and a missing scheme
  // would otherwise produce a link that goes nowhere.
  return /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
}

// A–Z the way a person reads a list, which is not the way Postgres
// sorts one. `.order('name')` compares text by the database's collation:
// "Group 10" lands before "Group 2" because 1 comes before 2, and a
// group typed in lower case can sort after every capitalised one. A
// teacher looking for Sunday among fifteen groups reads that as the list
// being in no order at all.
//
// numeric reads a run of digits as a number, so 2 comes before 10.
// sensitivity 'base' ignores case and accents, so "sunday" files with
// "Sunday" rather than after it.
function compareNames(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
}

// Sorted copy, never in place: the array handed in is usually the page's
// own state and something else is probably rendering from it.
function sortByName(list, name = (x) => x?.name) {
  return [...(list || [])].sort((a, b) => compareNames(name(a), name(b)));
}

// Egyptian pounds, the currency every price in Lumen is quoted in.
function egp(amount) {
  if (amount == null) return '—';
  return Number(amount).toLocaleString('en-US') + ' EGP';
}

function pct(n, digits = 0) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toFixed(digits) + '%';
}

// A mark as the marks it is — 18/20 — which is how Lumen shows every
// score. Percentages are still stored and still decide pass, colour and
// order; they are just not what anybody reads. An attempt saved without
// its marks (none should be) falls back to its percentage.
function marks(score, max) {
  if (score == null || max == null || isNaN(score) || isNaN(max)) return '—';
  return `${+score}/${+max}`;
}
// The pass mark in marks — "10/20" — once the test's total is known.
// The setting itself stays a percentage; this is only how it reads.
function passMarks(passPct, max) {
  if (passPct == null || !max) return passPct == null ? '—' : passPct + '%';
  return marks(Math.ceil((Number(passPct) / 100) * Number(max) - 1e-9), max);
}
function mark(attempt) {
  if (attempt?.score != null && attempt?.max_score != null) return marks(attempt.score, attempt.max_score);
  return pct(attempt?.percentage);
}

// ── Toasts ────────────────────────────────────────────────────────

function showToast(msg, type = '') {
  let wrap = document.getElementById('toasts');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'toasts';
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = 'toast-msg' + (type ? ' toast-' + type : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
const toast = showToast;

// ── Modals ────────────────────────────────────────────────────────

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('open', 'show');
  // Give the first field focus so a keyboard user does not have to hunt
  // for it, but never a button — that turns Enter into an accidental save.
  const first = el.querySelector('input:not([type=hidden]), select, textarea');
  if (first) setTimeout(() => first.focus(), 60);
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open', 'show');
}

// Escape closes the topmost open modal — expected of any dialog.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = [...document.querySelectorAll('.modal-backdrop.open, .modal-overlay.show')].pop();
  if (open) open.classList.remove('open', 'show');
});

// ── Sidebar (mobile) ──────────────────────────────────────────────

function toggleSidebar() {
  document.getElementById('sidebar')?.classList.toggle('open');
  document.getElementById('overlay')?.classList.toggle('show');
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('overlay')?.classList.remove('show');
}

// Mark the nav link for the page we are on, so every page does not have
// to hard-code `class="active"` on a different item.
// A link with ?mode= is the page in that mode (summaries: attendance
// sheet or summary); data-also lists other pages that count as it.
function markActiveNav() {
  const strip = (p) => p.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  const here = strip(location.pathname);
  const mode = new URLSearchParams(location.search).get('mode') || 'report';
  document.querySelectorAll('.sidebar a.nav-item').forEach(a => {
    const u = new URL(a.getAttribute('href') || '/', location.origin);
    const want = u.searchParams.get('mode');
    const on = !a.dataset.group && ((strip(u.pathname) === here && (!want || want === mode))
      || (a.dataset.also || '').split(' ').includes(here));
    a.classList.toggle('active', on);
  });
}

// ── The page could not be drawn ───────────────────────────────────
// Better than a skeleton that never resolves: say what happened, and
// leave the session alone so a reload puts them straight back.
const SERVICE_DOWN_MESSAGE =
  'This page is temporarily unavailable while we carry out maintenance. Nothing has been lost — your work and your students’ results are safe. Please try again in a little while.';
const CONNECTION_FAILED_MESSAGE =
  'We could not connect. Please check your internet connection and try again. Your work is safe.';

// ── Sections, and the colour a teacher gave them ──────────────────
// A section is a label — Vocabulary, Grammar, Listening — and on a unit
// with four papers the label is the only thing telling them apart. All
// of them in the same brand purple told nothing apart, so each carries
// its own colour.
//
// These eight are what a new section is offered first, in this order, so
// a teacher who never opens the picker still ends up with sections that
// differ from each other.
const SECTION_COLORS = [
  '#7B3FE4', '#2563EB', '#147A57', '#B4690E',
  '#C62F45', '#6D28D9', '#0E7490', '#BE185D',
];

// Black or white, whichever can actually be read on that colour. The
// teacher picks any hex they like; this is what keeps it legible in both
// themes without asking them to think about contrast.
function readableOn(hex) {
  const c = String(hex || '').replace('#', '');
  if (c.length !== 6) return '#ffffff';
  const channel = (i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.45 ? '#1B1519' : '#ffffff';
}

function sectionColor(section) {
  const c = section?.color;
  return /^#[0-9a-f]{6}$/i.test(c || '') ? c : SECTION_COLORS[0];
}

// The one place a section is drawn, so the colour a teacher chose looks
// the same on their course page, in their bank, and in the student's
// portal.
function sectionBadge(section, style = '') {
  if (!section?.name) return '';
  const color = sectionColor(section);
  return `<span class="badge section-badge" style="background:${color};color:${readableOn(color)};${style}">`
    + `${escHtml(section.name)}</span>`;
}

// ── Dragging a block into a new place ─────────────────────────────
// A teacher orders their course by dragging, not by typing numbers into
// a field. The drag starts on a handle rather than anywhere on the row,
// or every attempt to click Edit would pick the row up instead.
//
// `container` is the element the items sit directly inside; `onReorder`
// is handed the ids in their new order, top to bottom.
function makeSortable(container, { itemSelector, handleSelector, onReorder }) {
  // Lists are redrawn by replacing innerHTML, so this is called again
  // after every render. A container that still carries the mark is one
  // that already has these listeners.
  if (!container || container.dataset.sortable === '1') return;
  container.dataset.sortable = '1';

  let dragged = null;

  // Nothing is draggable until a handle is pressed. Delegated, so items
  // drawn after this runs behave the same as the ones already there.
  const arm = (e) => {
    const handle = e.target.closest?.(handleSelector);
    const item = handle && handle.closest(itemSelector);
    if (item && container.contains(item)) item.draggable = true;
  };
  container.addEventListener('mousedown', arm);
  container.addEventListener('touchstart', arm, { passive: true });

  container.addEventListener('dragstart', (e) => {
    const item = e.target.closest?.(itemSelector);
    if (!item || !item.draggable) return;
    dragged = item;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    // Firefox starts no drag at all without something on the transfer.
    try { e.dataTransfer.setData('text/plain', item.dataset.id || ''); } catch (_) {}
  });

  // The row is moved as the pointer passes the halfway line of whatever
  // it is over, so what you see while dragging is what you get on drop.
  container.addEventListener('dragover', (e) => {
    if (!dragged) return;
    const over = e.target.closest?.(itemSelector);
    if (!over || over === dragged || over.parentElement !== dragged.parentElement) return;
    e.preventDefault();
    const box = over.getBoundingClientRect();
    const below = (e.clientY - box.top) > box.height / 2;
    over.parentElement.insertBefore(dragged, below ? over.nextSibling : over);
  });

  container.addEventListener('drop', (e) => e.preventDefault());

  container.addEventListener('dragend', () => {
    if (!dragged) return;
    const parent = dragged.parentElement;
    dragged.classList.remove('dragging');
    dragged.draggable = false;
    dragged = null;
    const ids = [...parent.children]
      .filter(el => el.matches?.(itemSelector))
      .map(el => el.dataset.id)
      .filter(Boolean);
    if (ids.length) onReorder(ids, parent);
  });
}

function onBodyReady(fn) {
  if (typeof document === 'undefined') return;
  if (document.body) { fn(); return; }
  document.addEventListener('DOMContentLoaded', fn, { once: true });
}

function showOutageScreen(message) {
  if (!document.body) { onBodyReady(() => showOutageScreen(message)); return; }
  if (document.getElementById('outage-screen')) return;
  const el = document.createElement('div');
  el.id = 'outage-screen';
  el.setAttribute('role', 'alert');
  el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#FDF6F7;display:flex;align-items:center;'
    + 'justify-content:center;padding:24px;font-family:Inter,system-ui,sans-serif';
  el.innerHTML = `
    <div style="max-width:430px;background:#fff;border:1px solid #EDDDE6;border-radius:18px;padding:34px;text-align:center;box-shadow:0 10px 34px rgba(27,21,25,.09)">
      <div style="font-family:Manrope,sans-serif;font-size:1.6rem;font-weight:500;letter-spacing:-.045em;margin-bottom:16px">L<span style="color:#7C5CD6;font-weight:700;border-bottom:.12em solid #7C5CD6">u</span>men</div>
      <div style="font-family:Manrope,sans-serif;font-size:1.05rem;font-weight:800;color:#1B1519;margin-bottom:10px">Back shortly</div>
      <p style="margin:0 0 20px;font-size:.9rem;line-height:1.6;color:#554C53">${escHtml(message || SERVICE_DOWN_MESSAGE)}</p>
      <button onclick="location.reload()" style="background:#7C5CD6;color:#fff;border:0;border-radius:9999px;padding:12px 26px;font-size:.88rem;font-weight:600;cursor:pointer;font-family:Manrope,sans-serif">Try again</button>
    </div>`;
  document.body.appendChild(el);
}

// Supabase's own operational wording ("exceed_egress_quota") tells a
// student nothing except that something is broken. Recognise the ones
// that mean "not your fault, try later" and say that instead.
function isServiceOutage(message) {
  const m = String(message || '').toLowerCase();
  return m.includes('quota')
    || m.includes('is restricted')
    || m.includes('project is paused')
    || m.includes('violations')
    || m.includes('service unavailable')
    || m.includes('failed to fetch')
    || m.includes('networkerror')
    || m.includes('load failed');
}

function friendlyError(message) {
  return isServiceOutage(message) ? SERVICE_DOWN_MESSAGE : String(message || 'Something went wrong.');
}

// ── Theme ─────────────────────────────────────────────────────────
(function theme() {
  const KEY = 'lumen_theme';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const SUN  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

  const current = () => document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

  function apply(t) {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem(KEY, t); } catch (_) {}
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.innerHTML = t === 'dark' ? SUN : MOON;
  }

  function mount() {
    // Only on the app shell. A test page or the printable review has no
    // business growing a floating button.
    if (!document.querySelector('.main') || document.getElementById('theme-toggle')) return;
    const btn = document.createElement('button');
    btn.id = 'theme-toggle';
    btn.className = 'theme-toggle no-print';
    btn.type = 'button';
    btn.title = 'Switch between light and dark';
    btn.setAttribute('aria-label', 'Switch between light and dark');
    btn.innerHTML = current() === 'dark' ? SUN : MOON;
    btn.onclick = () => apply(current() === 'dark' ? 'light' : 'dark');
    document.body.appendChild(btn);
  }

  try { if (localStorage.getItem(KEY) === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); } catch (_) {}
  onBodyReady(mount);
})();

// ── Install button ────────────────────────────────────────────────
// Lumen installs like an app: added to the home screen it gets its own
// icon, opens without the browser's bars, and keeps the student signed
// in. One button offers it.
//
// Chrome on Android can install the page itself, and announces that it
// can before anything asks; the event is kept so the button can use it.
// An iPhone has no such thing — Apple lets nothing but the person add a
// site to the home screen, through Share — so there the same button
// opens a two-step picture of where to tap.
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });

function isInstalledApp() {
  try {
    // The Lumen phone app says so in its user agent; inside it there is
    // nothing left to install.
    return /LumenApp\//.test(navigator.userAgent || '')
      || window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
  } catch (_) { return false; }
}

function installDevice() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return {
    ios,
    android: /Android/.test(ua),
    // Safari's Share button is at the bottom on an iPhone; the arrow
    // points at it only there.
    iphoneSafari: /iPhone|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua),
    // WhatsApp, Instagram and Facebook open links in a browser of their
    // own, which can install nothing and forgets the sign-in on close.
    inApp: /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|TikTok/i.test(ua),
  };
}

const INSTALL_ICONS = {
  down:  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><polyline points="7 10 12 15 17 10"/><path d="M5 20h14"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><polyline points="8 7 12 3 16 7"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  plus:  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  dots:  '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
};

function installStyles() {
  if (document.getElementById('install-css')) return;
  const css = document.createElement('style');
  css.id = 'install-css';
  css.textContent = `
    .install-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px;
      font: 700 .86rem/1 Manrope, system-ui, sans-serif; color:#fff; background:#7C5CD6;
      border:0; border-radius:9999px; padding:11px 18px; cursor:pointer;
      box-shadow:0 4px 14px rgba(124,92,214,.28); -webkit-tap-highlight-color:transparent; }
    .install-btn:active { transform:scale(.97); }
    .install-btn.block { display:flex; width:100%; padding:14px 18px; font-size:.95rem; }
    .install-btn.soft { color:#7C5CD6; background:rgba(124,92,214,.1); box-shadow:none; padding:9px 14px; font-size:.8rem; }
    .install-veil { position:fixed; inset:0; z-index:10000; background:rgba(20,10,22,.55);
      display:flex; align-items:flex-end; justify-content:center; animation:inst-fade .2s ease; }
    .install-sheet { width:100%; max-width:440px; background:#fff; color:#1c1720; border-radius:22px 22px 0 0;
      padding:22px 22px calc(26px + env(safe-area-inset-bottom)); box-shadow:0 -10px 40px rgba(0,0,0,.18);
      animation:inst-up .26s cubic-bezier(.2,.8,.2,1); font-family:Manrope, system-ui, sans-serif; }
    .install-sheet h3 { margin:12px 0 4px; font-size:1.15rem; font-weight:800; text-align:center; }
    .install-sheet .lead { margin:0 0 18px; color:#6f6672; font-size:.86rem; text-align:center; line-height:1.45; }
    .install-step { display:flex; align-items:center; gap:14px; padding:13px 14px; border-radius:14px;
      background:#f7f1f7; margin-bottom:10px; font-size:.92rem; line-height:1.35; }
    .install-step .n { width:26px; height:26px; flex-shrink:0; border-radius:50%; background:#7C5CD6; color:#fff;
      font-weight:800; font-size:.8rem; display:flex; align-items:center; justify-content:center; }
    .install-step .ic { margin-left:auto; color:#2f7cf6; display:flex; }
    .install-close { display:block; margin:16px auto 0; background:none; border:0; color:#8b8089;
      font:700 .88rem Manrope, system-ui, sans-serif; cursor:pointer; padding:8px 16px; }
    .install-arrow { position:fixed; left:50%; bottom:calc(8px + env(safe-area-inset-bottom)); z-index:10001;
      transform:translateX(-50%); color:#fff; animation:inst-bob 1s ease-in-out infinite; pointer-events:none; }
    /* With the arrow, the sheet floats clear of the bottom edge so the
       arrow can sit under it, pointing at Safari's own Share button. */
    .install-veil.with-arrow { padding:0 10px calc(64px + env(safe-area-inset-bottom)); }
    .install-veil.with-arrow .install-sheet { border-radius:22px; padding-bottom:22px; }
    @keyframes inst-fade { from { opacity:0 } }
    @keyframes inst-up { from { transform:translateY(100%) } }
    @keyframes inst-bob { 50% { transform:translate(-50%, 8px) } }
  `;
  document.head.appendChild(css);
}

function apkUrl() {
  try { return (window.LUMEN_CONFIG || {}).ANDROID_APK_URL || ''; } catch (_) { return ''; }
}

function openInstallGuide() {
  const d = installDevice();
  installStyles();
  const step = (n, text, ic) =>
    `<div class="install-step"><span class="n">${n}</span><span>${text}</span>${ic ? `<span class="ic">${ic}</span>` : ''}</div>`;

  let steps;
  if (d.inApp) {
    steps = step(1, `Tap <strong>⋯</strong> at the top of this screen`, INSTALL_ICONS.dots)
      + step(2, `Choose <strong>Open in ${d.ios ? 'Safari' : 'browser'}</strong>`)
      + step(3, `Tap <strong>Install app</strong> there`);
  } else if (d.ios) {
    steps = step(1, `Tap the <strong>Share</strong> button ${d.iphoneSafari ? 'at the bottom of the screen' : 'in the address bar'}`, INSTALL_ICONS.share)
      + step(2, `Tap <strong>Add to Home Screen</strong>`, INSTALL_ICONS.plus)
      + step(3, `Tap <strong>Add</strong>`);
  } else if (apkUrl()) {
    // The download has already started by the time this shows.
    steps = step(1, `Wait for <strong>lumen.apk</strong> to finish downloading`)
      + step(2, `Tap it to open it — if your phone asks, allow installing from this browser`)
      + step(3, `Tap <strong>Install</strong>, then <strong>Open</strong>`);
  } else {
    steps = step(1, `Tap <strong>⋮</strong> at the top right`, INSTALL_ICONS.dots)
      + step(2, `Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>`, INSTALL_ICONS.plus);
  }

  const veil = document.createElement('div');
  const arrow = d.iphoneSafari && !d.inApp;
  veil.className = 'install-veil' + (arrow ? ' with-arrow' : '');
  veil.innerHTML = `
    <div class="install-sheet" role="dialog" aria-modal="true" aria-label="Install the app">
      <div style="text-align:center"><img src="/assets/app/icon-192.png" alt="" width="64" height="64" style="border-radius:15px"></div>
      <h3>${d.android && !d.inApp && apkUrl() ? 'Installing the app' : 'Put this on your home screen'}</h3>
      <p class="lead">${d.inApp
        ? 'This app’s browser can’t install it, and it forgets your sign-in.'
        : 'It opens like an app, and you stay signed in.'}</p>
      ${steps}
      <button type="button" class="install-close">${d.android && !d.inApp && apkUrl() ? 'Done' : 'Not now'}</button>
    </div>
    ${arrow ? `<div class="install-arrow">${INSTALL_ICONS.down.replace(/17/g, '34')}</div>` : ''}`;
  const close = () => veil.remove();
  veil.addEventListener('click', e => { if (e.target === veil) close(); });
  veil.querySelector('.install-close').onclick = close;
  document.body.appendChild(veil);
}

// The button. `style` is 'block' (full width, for the sign-in page),
// 'soft' (small, for a top bar) or '' (a normal pill).
function mountInstallButton(host, { style = '', label = 'Install the app' } = {}) {
  if (!host || isInstalledApp()) return;
  const d = installDevice();
  if (!d.ios && !d.android) return;   // a computer has nothing to install
  installStyles();

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'install-btn' + (style ? ' ' + style : '');
  btn.innerHTML = INSTALL_ICONS.down + `<span>${escHtml(label)}</span>`;
  btn.onclick = async () => {
    // On Android, the app itself: a file they download and install,
    // with its steps on screen while it downloads. Not from inside
    // WhatsApp or Instagram, whose browsers cannot install a file.
    if (d.android && !d.inApp && apkUrl()) {
      const a = document.createElement('a');
      a.href = apkUrl();
      a.download = 'lumen.apk';
      document.body.appendChild(a);
      a.click();
      a.remove();
      openInstallGuide();
      return;
    }
    // Where Chrome offers it, one tap is the whole thing.
    if (deferredInstall && !d.inApp) {
      const ev = deferredInstall;
      deferredInstall = null;
      ev.prompt();
      try { if ((await ev.userChoice).outcome === 'accepted') btn.remove(); } catch (_) {}
      return;
    }
    openInstallGuide();
  };
  host.appendChild(btn);
  window.addEventListener('appinstalled', () => btn.remove());
}

// ─────────────────────────────────────────────────────────────────
// A teacher's own look (teachers.branding, migration v19)
//
// One colour drives the whole palette: the button colour, its hover,
// the soft tint behind selected things, the outline, the glow. A theme
// is a colour with a name; "custom" is any colour the teacher picks.
// The space's name (or uploaded logo) can stand where Lumen's logo does.
//
// Applied on every portal page by renderShell, and remembered on the
// device so the next page opens in the teacher's colours rather than
// flashing Lumen purple first.
// ─────────────────────────────────────────────────────────────────
const BRAND_THEMES = [
  // The logo's own purple: the default for every space that has not
  // chosen another.
  { key: 'lumen',    name: 'Lumen',    color: '#7C5CD6' },
  { key: 'plum',     name: 'Plum',     color: '#A2509F' },
  { key: 'ocean',    name: 'Ocean',    color: '#1F6FB2' },
  { key: 'emerald',  name: 'Emerald',  color: '#138A63' },
  { key: 'sunset',   name: 'Sunset',   color: '#D9622B' },
  { key: 'navy',     name: 'Navy',     color: '#2D3A8C' },
  { key: 'rose',     name: 'Rose',     color: '#C93F72' },
  { key: 'teal',     name: 'Teal',     color: '#0E8388' },
  { key: 'graphite', name: 'Graphite', color: '#3D4451' },
  // A whole template, not just a colour: Dr. Mai's AP Psychology design —
  // slate and taupe, warm paper background, Poppins headings, a banner with
  // a network and a faint Ψ, and line doodles in the margins.
  { key: 'mind', name: 'Calm Mind', color: '#5F6B88', template: 'mind' },
];

// ── Templates: more than a colour ─────────────────────────────────
const NETWORK_SVG = "url(\"data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 150"><g stroke="#ffffff" stroke-opacity=".45" stroke-width="1.2" fill="none">'
  + '<path d="M20 112 L90 70 L140 104 L210 26 L250 72 L300 18"/><path d="M90 70 L110 12 L210 26"/><path d="M140 104 L180 128 L250 72 L230 112"/><path d="M20 112 L50 135 L140 104"/></g>'
  + '<g fill="#ffffff" fill-opacity=".55"><circle cx="20" cy="112" r="4"/><circle cx="90" cy="70" r="5"/><circle cx="140" cy="104" r="4"/><circle cx="210" cy="26" r="6"/><circle cx="250" cy="72" r="4"/><circle cx="300" cy="18" r="3.5"/><circle cx="110" cy="12" r="3.5"/><circle cx="180" cy="128" r="3.5"/><circle cx="230" cy="112" r="3.5"/><circle cx="50" cy="135" r="3.5"/></g>'
  + '<text x="236" y="122" font-family="Georgia,serif" font-size="86" font-weight="700" fill="#ffffff" fill-opacity=".16">\u03A8</text></svg>') + "\")";

const DOODLE_SVG = (paths) => "url(\"data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#E7E1DE" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`) + "\")";
const DOODLES = [
  ['brain', '<path d="M9.5 3a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-2z"/><path d="M14.5 3a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>', '13%', '18%'],
  ['chat', '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', '9%', '46%'],
  ['bulb', '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>', '15%', '70%'],
  ['heart', '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>', '8%', '88%'],
  ['share', '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>', '93%', '84%'],
];

const TEMPLATE_CSS = {
  mind: `
    html.tpl-mind { --bg: #FBFAF9; --text: #3B3533; --text-2: #6B6461; --muted: #8F8885; --border: #ECE7E4; --surface: #ffffff; }
    html.tpl-mind body { background: var(--bg); }
    html.tpl-mind .page-title, html.tpl-mind .card-title, html.tpl-mind .welcome-name, html.tpl-mind .hero-hi,
    html.tpl-mind .stat-n, html.tpl-mind h1, html.tpl-mind h2, html.tpl-mind h3 { font-family: 'Poppins', Manrope, sans-serif !important; letter-spacing: -.01em; }
    html.tpl-mind .welcome-banner {
      background: linear-gradient(100deg, #6C6567 0%, #717584 50%, #7787A5 100%) !important;
      background-image: ${'${NETWORK}'}, linear-gradient(100deg, #6C6567 0%, #717584 50%, #7787A5 100%) !important;
      background-repeat: no-repeat !important; background-position: right 24px center, 0 0 !important; background-size: auto 86%, cover !important;
      box-shadow: 0 10px 30px rgba(95,107,136,.18);
    }
    html.tpl-mind .welcome-banner::before, html.tpl-mind .welcome-banner::after { display: none; }
    html.tpl-mind .stat-card { border-top: 3px solid #B7BCCB; }
    html.tpl-mind .main { position: relative; }
    html.tpl-mind body::before { content: ''; position: fixed; inset: 0; pointer-events: none; z-index: 0;
      background-image: ${'${DOODLES}'}; background-repeat: no-repeat; background-size: 46px 46px; background-position: ${'${DOODLE_POS}'}; }
    /* Above the margin doodles. The sidebar keeps its own fixed position and z-index. */
    html.tpl-mind .main { position: relative; z-index: 1; }
    @media (max-width: 1100px) { html.tpl-mind body::before { display: none; } }`,
};

function paintTemplate(key) {
  const root = document.documentElement;
  Object.keys(TEMPLATE_CSS).forEach(k => root.classList.toggle('tpl-' + k, k === key));
  let st = document.getElementById('brand-template-css');
  if (!key || !TEMPLATE_CSS[key]) { if (st) st.remove(); return; }
  if (!st) { st = document.createElement('style'); st.id = 'brand-template-css'; document.head.appendChild(st); }
  st.textContent = TEMPLATE_CSS[key]
    .replace('${NETWORK}', NETWORK_SVG)
    .replace('${DOODLES}', DOODLES.map(d => DOODLE_SVG(d[1])).join(','))
    .replace('${DOODLE_POS}', DOODLES.map(d => `${d[2]} ${d[3]}`).join(','));
  if (key === 'mind' && !document.getElementById('font-poppins')) {
    const l = document.createElement('link');
    l.id = 'font-poppins'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&display=swap';
    document.head.appendChild(l);
  }
}

function brandTemplate(branding) {
  return (BRAND_THEMES.find(t => t.key === (branding || {}).theme) || {}).template || null;
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
const rgbToHex = (rgb) => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function brandColor(branding) {
  const b = branding || {};
  if (b.theme === 'custom' && hexToRgb(b.primary)) return b.primary;
  return (BRAND_THEMES.find(t => t.key === b.theme) || BRAND_THEMES[0]).color;
}

function brandPalette(hex) {
  const rgb = hexToRgb(hex) || hexToRgb('#7C5CD6');
  return {
    '--primary': rgbToHex(rgb),
    '--primary-hover': rgbToHex(mixRgb(rgb, [0, 0, 0], 0.16)),
    '--primary-soft': rgbToHex(mixRgb(rgb, [255, 255, 255], 0.9)),
    '--primary-line': rgbToHex(mixRgb(rgb, [255, 255, 255], 0.72)),
    '--accent': rgbToHex(rgb),
    '--brand-rgb': rgb.join(','),
    '--brand-dark': rgbToHex(mixRgb(rgb, [20, 14, 20], 0.62)),
    '--shadow-brand': `0 6px 22px rgba(${rgb.join(',')},.26)`,
  };
}

// The tab's icon: the teacher's, when they uploaded one.
function setFavicon(url) {
  if (!url) return;
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(l => l.remove());
  const icon = document.createElement('link'); icon.rel = 'icon'; icon.href = url;
  const touch = document.createElement('link'); touch.rel = 'apple-touch-icon'; touch.href = url;
  document.head.append(icon, touch);
}

function paintBrandColors(hex) {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(brandPalette(hex))) root.style.setProperty(k, v);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', brandPalette(hex)['--primary']);
}

// ── A picture for every teacher ───────────────────────────────────
// A space with no logo of its own wears one of these, in its colour. It
// follows the subject; a space without one gets a picture picked from its
// name, so it is always the same. Settings can choose another. The rule is
// also in api/_lib/space-look.js, for the emails.
const AVATAR_ART = {
  atom: '<circle cx="12" cy="12" r="1.5" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.2" ry="3.7"/><ellipse cx="12" cy="12" rx="9.2" ry="3.7" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.2" ry="3.7" transform="rotate(120 12 12)"/>',
  flask: '<path d="M9 3h6M10.3 3v6.2L4.9 18.4A1.7 1.7 0 0 0 6.4 21h11.2a1.7 1.7 0 0 0 1.5-2.6L13.7 9.2V3M7.6 14.8h8.8"/>',
  leaf: '<path d="M20 4C10 4 5 8.5 5 14.4c0 1.7.5 3.1 1.2 4.1C14 19 20 14 20 4zM4 21c2-5 5.2-8.4 9.7-11"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.7c.7.6 1 1.3 1 2.3h5.6c0-1 .3-1.7 1-2.3A6 6 0 0 0 12 3z"/>',
  shapes: '<path d="M3.5 20.5V5L19 20.5zM7.5 16.5v-3.2l3.2 3.2z"/><circle cx="17" cy="7" r="3.5"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  column: '<path d="M4 9l8-5 8 5zM6.5 9v8M12 9v8M17.5 9v8M5 17h14M4 20.5h16"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 3.5 4.8v13.5C7 18 10 18.5 12 20c2-1.5 5-2 8.5-1.7V4.8C17 4.5 14 5 12 6.5zM12 6.5V20"/>',
  pen: '<path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 2.9 0l.6.6a2 2 0 0 1 0 2.9L8.5 19zM14 6.5l3.5 3.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
  planet: '<circle cx="12" cy="12" r="5.3"/><ellipse cx="12" cy="12" rx="10.3" ry="3" transform="rotate(-22 12 12)"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/>',
  mountain: '<path d="M2.5 19.5L9 6.5l4 7.5 2.5-4 6 9.5zM7 10.5l2 1.7 2-1.7"/>',
  kite: '<path d="M12 2.5l6 7-6 8-6-8zM12 2.5v15M6 9.5h12M12 17.5c0 2.5 3 1.5 3 4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.7 8.3l-2.2 5.2-5.2 2.2 2.2-5.2z"/>',
};
const AVATAR_WORDS = [
  ['atom', /physic|فيزي/i], ['flask', /chem|كيمي/i], ['leaf', /biolog|أحياء|احياء/i],
  ['bulb', /psych|نفس/i], ['shapes', /math|calculus|algebra|geometr|statist|رياض/i],
  ['code', /comput|program|coding|برمج|حاسب/i], ['globe', /geograph|social|جغراف/i], ['column', /histor|تاريخ/i],
  ['book', /english|literat|reading|french|german|spanish|انجليز|إنجليز/i], ['pen', /arabic|writing|عربي/i],
];
const AVATAR_ANY = ['star', 'planet', 'sun', 'mountain', 'kite', 'compass'];
function avatarKey({ avatar, subject, name } = {}) {
  if (Object.keys(AVATAR_ART).includes(avatar)) return avatar;
  const text = `${subject || ''} ${name || ''}`;
  const hit = AVATAR_WORDS.find(([, re]) => re.test(text));
  if (hit) return hit[0];
  let h = 7;
  for (const c of String(name || '')) h = (h * 31 + c.codePointAt(0)) % 100003;
  return AVATAR_ANY[h % AVATAR_ANY.length];
}
function avatarSvg(key, { size = 48, color = 'var(--primary)' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}" style="display:block;flex:none;color:#fff" aria-hidden="true"><rect width="48" height="48" rx="14" fill="${color}"/><g transform="translate(9 9) scale(1.25)" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${AVATAR_ART[key] || AVATAR_ART.star}</g></svg>`;
}
// The tab icon, for a space that has not uploaded one.
function avatarIcon(key, color) { return 'data:image/svg+xml,' + encodeURIComponent(avatarSvg(key, { color }).replace('color:#fff', 'color:white')); }

// The brand mark in the sidebar: the space's logo, or its name in the
// sidebar's own type, instead of Lumen's.
// A student always sees their teacher's; the teacher and their assistants
// see it when "own name" is on in Settings.
const inStudentPages = () => /^\/portal\//.test(location.pathname);
function paintBrandMark(teacher) {
  const b = teacher?.branding || {};
  if (!b.own_name && !inStudentPages()) return;
  const name = teacher.display_name || 'My space';
  const logo = b.logo_url || teacher.logo_url;
  const key = avatarKey({ avatar: b.avatar, subject: teacher.subject, name });
  const full = document.querySelector('.sidebar-brand .b-full');
  const mark = document.querySelector('.sidebar-brand .b-mark');
  document.querySelector('.sidebar-brand')?.setAttribute('aria-label', name);
  if (full) {
    full.innerHTML = logo
      ? `<img src="${escHtml(logo)}" alt="${escHtml(name)}" style="max-height:34px;max-width:170px;object-fit:contain;display:block">`
        + (b.tagline_under_logo === false ? '' : `<span class="brand-sub">${escHtml(teacher.tagline || name)}</span>`)
      : `<span style="display:flex;align-items:center;gap:10px">${avatarSvg(key, { size: 34 })}<span style="font-family:Bricolage Grotesque,Manrope,sans-serif;font-weight:600;font-size:1rem;color:var(--text);line-height:1.2">${escHtml(name)}</span></span>`
        + (teacher.tagline ? `<span class="brand-sub">${escHtml(teacher.tagline)}</span>` : '');
  }
  if (mark) {
    mark.innerHTML = logo
      ? `<img src="${escHtml(logo)}" alt="" style="width:30px;height:30px;object-fit:contain;border-radius:8px">`
      : avatarSvg(key, { size: 34 });
  }
  // The test page has no menu, only this corner.
  const exam = document.querySelector('.exam-brand');
  if (exam) {
    exam.setAttribute('aria-label', name);
    exam.innerHTML = teacherMark({ name, logo, avatar: key, size: 32 });
  }
}

function applyBrand(teacher) {
  if (!teacher) return;
  const b = teacher.branding || {};
  paintBrandColors(brandColor(b));
  paintTemplate(brandTemplate(b));
  paintBrandMark(teacher);
  const name = teacher.display_name || null;
  const avatar = avatarKey({ avatar: b.avatar, subject: teacher.subject, name });
  if (b.favicon_url) setFavicon(b.favicon_url);
  else if (inStudentPages()) setFavicon(avatarIcon(avatar, brandColor(b)));
  // What an iPhone calls the page when it is added to the home screen.
  if (inStudentPages() && name) document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
  try {
    const before = JSON.parse(localStorage.getItem('lumen_brand') || 'null') || {};
    const slug = teacher.slug || null;
    localStorage.setItem('lumen_brand', JSON.stringify({
      slug, space: slug && before.slug === slug ? before.space || null : null,
      color: brandColor(b), template: brandTemplate(b), own: !!b.own_name, avatar,
      name: teacher.display_name || null, logo: b.logo_url || teacher.logo_url || null,
      cover: b.cover_url || null, favicon: b.favicon_url || null,
    }));
  } catch (_) {}
}

// ── The sign-in pages in a teacher's own look ─────────────────────
// /login/<teacher> comes with whose page it is (window.LUMEN_SPACE, put
// there by api/join.js). The password pages have no teacher in their
// address, so they use what this device saw last.
function teacherMark({ name, subject, logo, avatar, size = 48 }) {
  const mark = logo
    ? `<img src="${escHtml(logo)}" alt="" style="height:${size}px;width:auto;max-width:130px;object-fit:contain;border-radius:12px;flex:none">`
    : avatarSvg(avatarKey({ avatar, subject, name }), { size });
  return `<span style="display:flex;align-items:center;justify-content:center;gap:12px">${mark}<span style="text-align:left;min-width:0"><span style="display:block;font-family:Bricolage Grotesque,Manrope,sans-serif;font-weight:600;font-size:${size > 40 ? 1.15 : 1}rem;color:var(--ink, var(--text));line-height:1.2">${escHtml(name)}</span>${subject ? `<span style="display:block;font-size:.85rem;color:var(--muted)">${escHtml(subject)}</span>` : ''}</span></span>`;
}

// `look` is the server's answer on a page opened from an emailed link.
function brandAuthPage(look = null) {
  let last = null;
  try { last = JSON.parse(localStorage.getItem('lumen_brand') || 'null'); } catch (_) {}
  const sp = window.LUMEN_SPACE || null;
  if (sp) {
    last = { slug: sp.slug, own: !!sp.own_name, color: brandColor(sp),
      template: last?.slug === sp.slug ? last?.template : undefined,
      name: sp.name, avatar: sp.avatar, logo: sp.logo_url, cover: sp.cover_url, favicon: sp.favicon_url,
      space: { name: sp.name, subject: sp.subject, avatar: sp.avatar, logo: sp.logo_url || sp.favicon_url } };
    try { localStorage.setItem('lumen_brand', JSON.stringify(last)); } catch (_) {}
  }
  if (look) last = { color: look.color, name: look.name, space: look };
  if (!last) return;
  if (last.color) { try { paintBrandColors(last.color); } catch (_) {} }
  const who = last.space || (last.name ? { name: last.name, avatar: last.avatar, logo: last.logo || last.favicon } : null);
  const top = document.querySelector('.auth-card .card-logo');
  if (last.favicon) setFavicon(last.favicon);
  else if (who) setFavicon(avatarIcon(avatarKey(who), last.color || '#7C5CD6'));
  if (who && top) {
    top.removeAttribute('href'); top.removeAttribute('aria-label');
    top.innerHTML = teacherMark(who);
    document.title = document.title.replace(/\| Lumen$/, () => `| ${who.name}`);
  }
  const side = document.querySelector('.auth-side');
  if (last.cover && side) {
    side.classList.add('has-cover');
    side.parentElement.classList.add('with-cover');
    side.style.setProperty('--cover', `url("${String(last.cover).replace(/["\\]/g, '')}")`);
    // The picture is the teacher's: nothing of Lumen's goes over it.
    side.replaceChildren();
  }
}

// The colour from the last visit, straight away, before the page has
// asked who is signed in.
(function brandFromLastVisit() {
  try {
    const last = JSON.parse(localStorage.getItem('lumen_brand') || 'null');
    if (last?.color && /\/(portal|teacher)\//.test(location.pathname)) {
      paintBrandColors(last.color);
      if (last.template) paintTemplate(last.template);
    }
  } catch (_) {}
})();

// ─────────────────────────────────────────────────────────────────
// Settings as a side menu
//
// The Settings pages are a column of cards. This turns them into one card
// at a time with a menu beside it — Password, Your details, Look & feel… —
// so a teacher goes straight to the one they want instead of scrolling
// past the rest. Cards that are hidden (a teacher-only card for an
// assistant) are left out of the menu. On a phone the menu is a row of
// tabs across the top. The open section is kept in the address (#look),
// so a link or a reload opens it again.
// ─────────────────────────────────────────────────────────────────
const SETTINGS_ICONS = {
  password: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  details: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  space: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  look: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.53-.21-1.01-.55-1.37-.33-.36-.53-.84-.53-1.36 0-1.1.9-2 2-2h2.36A5.3 5.3 0 0 0 22 10c0-4.42-4.48-8-10-8z"/>',
  sections: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  teacher: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  session: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  integrations: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
  reports: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  other: '<circle cx="12" cy="12" r="3"/>',
};

function settingsKey(title) {
  const t = title.toLowerCase();
  if (/integration/.test(t)) return 'integrations';
  if (/report/.test(t)) return 'reports';
  if (/password/.test(t)) return 'password';
  if (/detail/.test(t)) return 'details';
  if (/space/.test(t)) return 'space';
  if (/look/.test(t)) return 'look';
  if (/section/.test(t)) return 'sections';
  if (/teacher/.test(t)) return 'teacher';
  if (/session|sign/.test(t)) return 'session';
  return t.replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') || 'other';
}

function makeSettingsTabs() {
  const main = document.querySelector('main.content');
  if (!main || main.dataset.tabbed) return;
  const cards = [...main.children].filter(el => el.classList.contains('card') && el.querySelector('.card-title'));
  const shown = cards.filter(c => c.style.display !== 'none');
  if (shown.length < 2) return;
  main.dataset.tabbed = '1';
  main.style.maxWidth = '1080px';

  if (!document.getElementById('settings-tabs-css')) {
    const st = document.createElement('style');
    st.id = 'settings-tabs-css';
    st.textContent = `
      .set-layout { display: grid; grid-template-columns: 230px 1fr; gap: 22px; align-items: start; }
      .set-nav { position: sticky; top: calc(var(--top) + 18px); background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 8px; }
      .set-nav button { display: flex; align-items: center; gap: 10px; width: 100%; border: 0; background: none; text-align: left; font: inherit;
        font-size: .86rem; font-weight: 600; color: var(--text-2); padding: 10px 12px; border-radius: 10px; cursor: pointer; }
      .set-nav button svg { width: 17px; height: 17px; flex-shrink: 0; opacity: .75; }
      .set-nav button:hover { background: var(--bg); color: var(--text); }
      .set-nav button.on { background: var(--primary-soft); color: var(--primary); }
      .set-nav button.on svg { opacity: 1; }
      .set-pane > .card { margin-bottom: 0 !important; animation: setIn .18s ease; }
      @keyframes setIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) { .set-pane > .card { animation: none; } }
      @media (max-width: 860px) {
        .set-layout { grid-template-columns: 1fr; gap: 14px; }
        .set-nav { position: static; padding: 0; border: 0; background: none; }
        .set-nav button { display: none; }
        .set-pick { display: block !important; }
      }
      /* On a phone the menu is one dropdown, not a row to scroll sideways. */
      .set-pick { display: none; position: relative; }
      .set-pick select { width: 100%; appearance: none; -webkit-appearance: none; font: inherit; font-size: .95rem; font-weight: 700;
        color: var(--primary); background: var(--card); border: 1px solid var(--border); border-radius: 14px;
        padding: 13px 44px 13px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.04); }
      .set-pick svg { position: absolute; right: 16px; top: 50%; width: 18px; height: 18px; transform: translateY(-50%); color: var(--primary); pointer-events: none; }`;
    document.head.appendChild(st);
  }

  const layout = document.createElement('div');
  layout.className = 'set-layout';
  const nav = document.createElement('nav');
  nav.className = 'set-nav';
  nav.setAttribute('aria-label', 'Settings');
  const pick = document.createElement('label');
  pick.className = 'set-pick';
  pick.innerHTML = '<select aria-label="Settings section"></select><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>';
  const sel = pick.querySelector('select');
  sel.onchange = () => open(sel.value, true);
  nav.appendChild(pick);
  const pane = document.createElement('div');
  pane.className = 'set-pane';
  shown[0].before(layout);
  layout.append(nav, pane);

  const items = shown.map(card => {
    const title = card.querySelector('.card-title').firstChild?.textContent?.trim() || card.querySelector('.card-title').textContent.trim();
    const key = settingsKey(title);
    pane.appendChild(card);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${SETTINGS_ICONS[key] || SETTINGS_ICONS.other}</svg>${escHtml(title)}`;
    btn.onclick = () => open(key, true);
    nav.appendChild(btn);
    sel.add(new Option(title, key));
    return { key, card, btn };
  });
  // Cards left hidden (not for this person) stay out of the way entirely.
  cards.filter(c => !shown.includes(c)).forEach(c => pane.appendChild(c));

  function open(key, user) {
    const it = items.find(x => x.key === key) || items[0];
    items.forEach(x => { x.card.style.display = x === it ? '' : 'none'; x.btn.classList.toggle('on', x === it); });
    sel.value = it.key;
    if (user) {
      try { history.replaceState(null, '', '#' + it.key); } catch (_) {}
      if (window.innerWidth <= 860) layout.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }
  open((location.hash || '').slice(1));
  window.addEventListener('hashchange', () => open((location.hash || '').slice(1)));
}

// ── Files uploaded to a lesson ────────────────────────────────────
// A material is either a link or an uploaded file. Uploaded files live
// on Cloudflare R2, stored as "r2:<key>" (older ones, until they are
// moved, in Supabase storage as "lumen-file:<path>"). Either way the key
// starts with the teacher's id, the bucket is private, and the file page
// asks the server for a link that works for an hour — a student cannot
// pass on a permanent link to it.
const LESSON_FILE = 'lumen-file:';
const R2_FILE = 'r2:';
const LESSON_FILE_MAX_MB = 50;

function isLessonFile(url) {
  return typeof url === 'string' && (url.startsWith(R2_FILE) || url.startsWith(LESSON_FILE));
}

// The storage key of an uploaded file, without its "r2:" or "lumen-file:".
function lessonFileKey(url) {
  return String(url).startsWith(R2_FILE) ? url.slice(R2_FILE.length) : String(url).slice(LESSON_FILE.length);
}

// Where a material opens: a link goes where it points; an uploaded file
// opens on Lumen's own file page (portal/file.html), which signs it and
// shows it — in the phone app too, where a storage link shows nothing.
function materialHref(m) {
  return isLessonFile(m.file_url) ? `/portal/file.html?m=${encodeURIComponent(m.id)}` : m.file_url;
}

// What an uploaded file is, from its name: "PDF", "Word", "Image"…
function lessonFileLabel(url) {
  const ext = (String(url).split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return 'PDF';
  if (['doc', 'docx'].includes(ext)) return 'Word file';
  if (['ppt', 'pptx'].includes(ext)) return 'Slides';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return 'Spreadsheet';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext)) return 'Image';
  if (['mp4', 'mov', 'webm', 'm4v'].includes(ext)) return 'Video';
  if (['mp3', 'm4a', 'wav', 'ogg'].includes(ext)) return 'Audio';
  return 'File';
}

// ─────────────────────────────────────────────────────────────────
// The Lumen wordmark, drawn in place
//
// "lumen" with the n as a bent pencil: the eraser is the dot, the wood
// and lead are the n's right foot. Inline SVG rather than the PNG, so it
// is sharp at any size and takes the page's ink (currentColor) in light
// and dark alike. With { animate: true } it is sketched in: each letter's
// outline is drawn, it fills, and then the pencil arrives — wood, lead,
// the ferrule, and last the eraser, which glows once.
// ─────────────────────────────────────────────────────────────────
const LUMEN_GLYPHS = [
  [0,    'M242 -9Q196 -9 161.5 -5.0Q127 -1 103.0 11.0Q79 23 64.0 45.5Q49 68 42.0 104.5Q35 141 35 196V639Q35 662 39.0 682.5Q43 703 62.0 716.5Q81 730 126 730Q171 730 189.5 716.5Q208 703 212.0 682.0Q216 661 216 638V207Q216 192 216.5 183.5Q217 175 219.5 171.0Q222 167 227.5 166.5Q233 166 243 166Q256 166 270.5 162.5Q285 159 295.5 141.5Q306 124 306 81Q306 36 295.5 17.0Q285 -2 270.0 -5.5Q255 -9 242 -9Z'],
  [299,  'M257 -7Q209 -7 167.5 12.0Q126 31 95.0 65.5Q64 100 47.0 146.0Q30 192 30 246V409Q30 432 34.0 452.5Q38 473 57.0 486.5Q76 500 121 500Q167 500 185.5 486.5Q204 473 208.0 452.0Q212 431 212 408V246Q212 223 220.5 207.0Q229 191 245.5 182.5Q262 174 284 174Q306 174 322.0 183.0Q338 192 347.0 208.0Q356 224 356 246V410Q356 433 360.0 453.5Q364 474 383.0 487.0Q402 500 447 500Q493 500 511.5 486.5Q530 473 534.0 452.0Q538 431 538 409V80Q538 58 534.0 38.0Q530 18 511.0 5.0Q492 -8 447 -8Q414 -8 395.5 -0.5Q377 7 369.0 18.5Q361 30 359.5 41.5Q358 53 358 61L375 56Q375 56 367.0 46.5Q359 37 343.5 24.5Q328 12 306.5 2.5Q285 -7 257 -7Z'],
  [855,  'M118 -9Q73 -9 54.0 4.5Q35 18 31.5 39.0Q28 60 28 82V409Q28 432 32.0 452.5Q36 473 55.0 486.0Q74 499 120 499Q165 499 185.5 481.5Q206 464 206 425L189 430Q189 430 196.5 440.5Q204 451 218.5 465.0Q233 479 254.0 489.5Q275 500 302 500Q333 500 359.0 492.0Q385 484 406.5 467.5Q428 451 444 427Q455 440 474.0 457.0Q493 474 519.5 487.0Q546 500 579 500Q638 500 679.5 470.0Q721 440 742.5 383.0Q764 326 764 245V82Q764 60 760.0 39.0Q756 18 737.0 4.5Q718 -9 672 -9Q627 -9 608.0 5.0Q589 19 585.5 40.0Q582 61 582 83V246Q582 270 576.5 285.5Q571 301 560.5 309.0Q550 317 534 317Q517 317 506.5 310.0Q496 303 491.5 287.5Q487 272 487 245V82Q487 60 483.0 39.0Q479 18 460.0 4.5Q441 -9 395 -9Q350 -9 331.0 5.0Q312 19 308.5 40.0Q305 61 305 83V246Q305 270 300.0 286.0Q295 302 284.5 309.5Q274 317 257 317Q237 317 227.0 307.0Q217 297 213.5 281.0Q210 265 210 246V81Q210 59 206.0 38.0Q202 17 183.0 4.0Q164 -9 118 -9Z'],
  [1634, 'M288 -20Q213 -20 161.0 4.5Q109 29 77.0 68.5Q45 108 30.0 154.0Q15 200 15 243Q15 322 50.0 382.0Q85 442 147.0 476.0Q209 510 289 510Q351 510 395.0 490.0Q439 470 466.5 439.0Q494 408 507.0 373.0Q520 338 520 308Q520 251 492.0 221.0Q464 191 420 191H207Q211 175 223.5 163.5Q236 152 255.0 145.5Q274 139 296 139Q318 139 335.0 141.5Q352 144 364.5 148.0Q377 152 387.5 156.0Q398 160 406.5 162.5Q415 165 423 165Q441 165 456.0 153.0Q471 141 483 117Q490 104 493.0 92.5Q496 81 496 71Q496 41 471.5 21.0Q447 1 401.0 -9.5Q355 -20 288 -20ZM207 285H319Q333 285 339.5 291.0Q346 297 346 309Q346 322 338.5 331.0Q331 340 318.0 344.5Q305 349 287 349Q263 349 245.0 339.5Q227 330 217.5 315.5Q208 301 207 285Z'],
];
const LUMEN_N = 'M120 -8Q75 -8 56.0 5.5Q37 19 33.5 40.0Q30 61 30 83V412Q30 434 34.0 454.0Q38 474 57.0 486.5Q76 499 121 499Q162 499 180.5 488.5Q199 478 204.0 463.0Q209 448 208.5 435.5Q208 423 210 420L202 414Q201 429 213.5 444.0Q226 459 246.5 471.5Q267 484 290.5 491.5Q314 499 335 499Q385 499 423.0 480.0Q461 461 486.5 426.5Q512 392 525.0 346.0Q538 300 538 246V82Q538 60 534.0 39.0Q530 18 511.5 5.0Q493 -8 447 -8Q401 -8 382.0 5.5Q363 19 359.0 40.0Q355 61 355 83V246Q355 269 346.5 285.0Q338 301 322.5 309.5Q307 318 284 318Q262 318 245.5 309.0Q229 300 220.0 284.0Q211 268 211 246V82Q211 60 207.0 39.0Q203 18 184.5 5.0Q166 -8 120 -8Z';
const LUMEN_ERASER = 'M30 420H211V458A62 62 0 0 1 149 520H92A62 62 0 0 1 30 458Z';
let lumenMarkSeq = 0;

function lumenWordmark({ animate = false, cls = '', title = 'Lumen' } = {}) {
  ensureLumenSketchCss();
  const id = 'lw' + (++lumenMarkSeq);
  const letters = LUMEN_GLYPHS.map(([x, d], i) =>
    `<g transform="translate(${x} 0)"><path class="lw-ink" style="--i:${i}" pathLength="1" d="${d}"/></g>`).join('');
  return `<svg class="lumen-word${animate ? ' is-sketching' : ''} ${cls}" viewBox="0 -760 2720 930" role="img" aria-label="${escHtml(title)}">
    <defs><filter id="${id}g" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="45"/></filter>
      <clipPath id="${id}c"><rect x="-50" y="-200" width="390" height="580"/><rect x="215" y="40" width="500" height="1200"/></clipPath></defs>
    <g transform="scale(1 -1)">${letters}
      <g transform="translate(2157 0)">
        <path class="lw-ink" style="--i:4" pathLength="1" d="${LUMEN_N}" clip-path="url(#${id}c)"/>
        <g class="lw-body"><rect x="30" y="330" width="181" height="50"/><rect x="355" y="40" width="183" height="80"/></g>
        <g class="lw-tip"><path d="M355 41H538L446.5 -150Z" fill="#F6D6A8"/><path d="M413 -80H480L446.5 -150Z" fill="#4B4560"/></g>
        <g class="lw-ferrule"><rect x="26" y="380" width="189" height="40" fill="#E3D9FF"/><path d="M26 400H215" stroke="#7C5CD6" stroke-opacity=".35" stroke-width="9"/></g>
        <g class="lw-eraser" fill="#FFD23F"><g class="lw-glow" filter="url(#${id}g)"><path d="${LUMEN_ERASER}"/></g><path d="${LUMEN_ERASER}"/></g>
        <path class="lw-grain" d="M120.5 110V350M446.5 70V230" stroke="#7C5CD6" stroke-opacity=".22" stroke-width="14" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;
}

function ensureLumenSketchCss() {
  if (document.getElementById('lumen-sketch-css')) return;
  const st = document.createElement('style');
  st.id = 'lumen-sketch-css';
  st.textContent = `
    .lumen-word { display: block; height: 100%; width: auto; overflow: visible; color: inherit; }
    .lumen-word .lw-ink, .lumen-word .lw-body { fill: currentColor; }
    .lumen-word .lw-glow { opacity: .75; }
    @media (prefers-reduced-motion: no-preference) {
      .lumen-word.is-sketching .lw-ink {
        stroke: currentColor; stroke-width: 16; stroke-linejoin: round;
        stroke-dasharray: 1; stroke-dashoffset: 1; fill-opacity: 0;
        animation: lw-draw .62s cubic-bezier(.55,.1,.4,1) calc(var(--i) * .15s) forwards,
                   lw-fill .38s ease calc(var(--i) * .15s + .5s) forwards;
      }
      .lumen-word.is-sketching .lw-body { opacity: 0; animation: lw-in .3s ease 1.1s forwards; }
      .lumen-word.is-sketching .lw-tip,
      .lumen-word.is-sketching .lw-ferrule,
      .lumen-word.is-sketching .lw-eraser { opacity: 0; transform-box: fill-box; transform-origin: 50% 50%; }
      .lumen-word.is-sketching .lw-tip     { animation: lw-pop .42s cubic-bezier(.3,1.6,.5,1) 1.2s forwards; }
      .lumen-word.is-sketching .lw-ferrule { animation: lw-pop .42s cubic-bezier(.3,1.6,.5,1) 1.38s forwards; }
      .lumen-word.is-sketching .lw-eraser  { animation: lw-pop .5s cubic-bezier(.3,1.7,.5,1) 1.54s forwards; }
      .lumen-word.is-sketching .lw-glow    { opacity: 0; animation: lw-glow 1.1s ease 1.9s forwards; }
      .lumen-word.is-sketching .lw-grain   { opacity: 0; animation: lw-in .4s ease 1.5s forwards; }
    }
    @keyframes lw-draw { to { stroke-dashoffset: 0; } }
    @keyframes lw-fill { to { fill-opacity: 1; stroke-width: 0; } }
    @keyframes lw-in   { to { opacity: 1; } }
    @keyframes lw-pop  { 0% { opacity: 0; transform: scale(.4) rotate(-12deg); } 60% { opacity: 1; } 100% { opacity: 1; transform: none; } }
    @keyframes lw-glow { 0% { opacity: 0; } 45% { opacity: 1; } 100% { opacity: .75; } }

    .lumen-splash { position: fixed; inset: 0; z-index: 9999; display: grid; place-items: center;
      background: var(--bg, #F8F7FC); color: var(--text, #1B1240); cursor: pointer; transition: opacity .35s ease; }
    .lumen-splash .lumen-word { height: clamp(56px, 12vw, 92px); }
    .lumen-splash.is-done { opacity: 0; pointer-events: none; }`;
  document.head.appendChild(st);
}

// Once per browser session, the first page a teacher opens is
// greeted by the sketch while it signs them in; students never see it. Tap, click or any key
// skips it. Not for people who asked their device for less motion, and
// not in a space that shows its own name instead of Lumen's.
(function lumenSplash() {
  try {
    if (!/^\/teacher\//.test(location.pathname)) return;
    if (sessionStorage.getItem('lumen_splash')) return;
    sessionStorage.setItem('lumen_splash', '1');
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (JSON.parse(localStorage.getItem('lumen_brand') || 'null')?.own) return;
  } catch (_) { return; }
  const show = () => {
    const el = document.createElement('div');
    el.className = 'lumen-splash';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = lumenWordmark({ animate: true });
    document.body.appendChild(el);
    let gone = false;
    const done = () => {
      if (gone) return; gone = true;
      el.classList.add('is-done');
      setTimeout(() => el.remove(), 400);
      removeEventListener('keydown', done);
    };
    el.addEventListener('click', done);
    addEventListener('keydown', done);
    setTimeout(done, 2500);
  };
  if (document.body) show(); else addEventListener('DOMContentLoaded', show);
})();

// An out-of-date Lumen phone app gets a full-screen Update now (js/app-update.js).
(function () {
  if (!/LumenApp\//.test(navigator.userAgent || '')) return;
  const s = document.createElement('script'); s.src = '/js/app-update.js'; s.defer = true;
  document.head.appendChild(s);
})();
