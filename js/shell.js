// ─────────────────────────────────────────────────────────────────
// Lumen — the app shell
//
// The sidebar and topbar are identical on every page of a portal, and a
// menu copied into eleven files is a menu that is wrong in three of them.
// Each page carries an empty <aside class="sidebar"> and calls
// renderShell(); this fills it.
// ─────────────────────────────────────────────────────────────────

const ICON = {
  dashboard: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9,22 9,12 15,12 15,22"/>',
  students:  '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  courses:   '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  bank:      '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  tests:     '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/>',
  tasks:     '<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>',
  chart:     '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  bell:      '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  team:      '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/>',
  card:      '<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
  cog:       '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6 1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  play:      '<polygon points="5 3 19 12 5 21 5 3"/>',
  award:     '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
  building:  '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="14" y1="8" x2="17" y2="8"/><line x1="14" y1="12" x2="17" y2="12"/>',
  tag:       '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  notes:     '<path d="M4 4h16v16H4z"/><path d="M8 9h8"/><path d="M8 13h8"/><path d="M8 17h5"/>',
  mock:      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>',
  frq:       '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  cards:     '<rect x="2" y="6" width="15" height="14" rx="2"/><path d="M7 2h13a2 2 0 0 1 2 2v11"/>',
  practice:  '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  chat:      '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  video:     '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  inbox:     '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
};

const NAVS = {
  teacher: [
    { section: 'Overview' },
    { href: '/teacher/',                    icon: 'dashboard', label: 'Dashboard' },
    { section: 'Class' },
    { href: '/teacher/students.html',       icon: 'students',  label: 'Students' },
    { href: '/teacher/messages.html',       icon: 'chat',      label: 'Messages' },
    { href: '/teacher/meetings.html',       icon: 'video',     label: 'Live classes' },
    // Class management: the attendance sheet, the summary and progress
    // (with test results and in-class marks as tabs inside it).
    { href: '/teacher/summaries.html?mode=report', icon: 'notes', label: 'Class management', group: 'class' },
    { href: '/teacher/summaries.html?mode=report', icon: 'tasks', label: 'Attendance sheet', sub: 'class' },
    { href: '/teacher/summaries.html?mode=summary', icon: 'notes', label: 'Summary', sub: 'class' },
    { href: '/teacher/progress.html',       icon: 'chart',     label: 'Progress', sub: 'class', also: ['/teacher/results', '/teacher/marks'] },
    { section: 'Content' },
    { href: '/teacher/courses.html',        icon: 'courses',   label: 'Courses & lessons' },
    { href: '/teacher/question-bank.html',  icon: 'bank',      label: 'Question bank' },
    { href: '/teacher/tests.html',          icon: 'tests',     label: 'Tests' },
    { href: '/teacher/assignments.html',    icon: 'tasks',     label: 'Assignments' },
    { href: '/teacher/notes.html',          icon: 'frq',       label: 'Student notes' },
    { section: 'Your space' },
    { href: '/teacher/team.html',           icon: 'team',      label: 'Assistants', teacherOnly: true },
    { href: '/teacher/settings.html',       icon: 'cog',       label: 'Settings' },
  ],
  // A student has one place to work from: their course. The units, the
  // handouts on each lesson and the papers set on them are all on that
  // page — which is why there is no Lessons tab, no Tests tab, and no
  // dashboard in front of it. Those pages all send you here.
  // Mock tests, FRQs and Flashcards (`when`) show only once the
  // student's courses have some: an empty tab is a promise not kept.
  student: [
    { section: 'Course' },
    { href: '/portal/courses.html',         icon: 'courses',   label: 'My courses' },
    { href: '/portal/practice.html',        icon: 'practice',  label: 'Practice' },
    { href: '/portal/meetings.html',        icon: 'video',     label: 'Live classes' },
    { section: 'Exam practice' },
    { href: '/portal/mocks.html',           icon: 'mock',      label: 'Mock tests', when: 'mock' },
    { href: '/portal/frqs.html',            icon: 'frq',       label: 'FRQs',       when: 'frq' },
    { section: 'Revision' },
    { href: '/portal/notes.html',           icon: 'frq',       label: 'Student notes' },   // shared with the class; students add theirs
    { href: '/portal/summaries.html',       icon: 'notes',     label: 'Summary notes', when: 'notes' },
    { href: '/portal/flashcards.html',      icon: 'cards',     label: 'Flashcards' },   // students make their own too
    { section: 'Work' },
    { href: '/portal/assignments.html',     icon: 'tasks',     label: 'Assignments' },
    { href: '/portal/scores.html',          icon: 'award',     label: 'My scores' },
    { section: 'More' },
    { href: '/portal/messages.html',        icon: 'chat',      label: 'Messages' },
    { href: '/portal/settings.html',        icon: 'cog',       label: 'Settings' },
  ],
  admin: [
    { section: 'Lumen' },
    { href: '/admin/',                      icon: 'dashboard', label: 'Overview' },
    { href: '/admin/teachers.html',         icon: 'building',  label: 'Teacher spaces' },
    { href: '/admin/billing.html',          icon: 'card',      label: 'Billing' },
    { href: '/admin/plans.html',            icon: 'tag',       label: 'Plans & pricing' },
    { href: '/admin/leads.html',            icon: 'inbox',     label: 'Leads' },
  ],
};

// `which` is 'teacher' | 'student' | 'admin'; `profile` is what
// requireAuth returned, so the menu can leave out what this person may
// not use.
function renderShell(which, profile, { title } = {}) {
  const aside = document.getElementById('sidebar');
  if (aside) aside.innerHTML = sidebarHtml(which, profile);

  const titleEl = document.querySelector('.page-title');
  if (titleEl && title) titleEl.textContent = title;

  // The tenant name goes in the sidebar brand for teachers and students —
  // a student should see whose space they are in, not a product name.
  paintIdentity(profile);
  // The teacher's own colours and name, for their staff and students.
  if (which !== 'admin') applyBrand(profile.teacher);
  markActiveNav();
  applyNavGroups();
  if (which === 'student') refreshStudyTabs(which, profile);

  // Lumi rides along on every student page, not just the dashboard: a
  // page that will not load is exactly the page they are stuck on.
  if (which === 'student' && !profile.preview) mountHelper(profile);
  if (profile.preview) mountPreviewBanner();
  if (which === 'teacher' && !profile.preview) { mountStudentView(); mountPageTabs(); }
  // The bell, the unread count on Messages, and phone pop-ups.
  if (which !== 'admin' && !profile.preview) mountBell(which, profile);
  if (which === 'teacher' && profile.role === 'teacher' && !profile.preview) mountSpaceSwitcher(profile);
  // A student in several subjects (another of the teacher's, or another
  // teacher's) switches the same way.
  if (which === 'student' && profile.role === 'student' && !profile.preview) mountSpaceSwitcher(profile);
  if (which === 'student' && !profile.preview && !location.pathname.startsWith('/meet')) mountLiveBanner();
}

// A class that is on now, across the top of every student page, so
// nobody has to go looking for the Join button. Asked once per page.
async function mountLiveBanner() {
  if (typeof meetingsApi !== 'function') return;
  let list = [];
  try { list = (await meetingsApi('/meetings')).meetings || []; } catch (_) { return; }
  const on = list.filter(m => m.open).sort((a, b) => (b.live - a.live) || a.starts_at.localeCompare(b.starts_at))[0];
  const host = document.querySelector('.main');
  if (!on || !host || document.getElementById('live-banner')) return;
  const bar = document.createElement('a');
  bar.id = 'live-banner';
  bar.href = '/meet.html?id=' + encodeURIComponent(on.id);
  bar.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 18px;background:var(--primary);color:#fff;font-weight:600;text-decoration:none;font-size:.88rem';
  const when = new Date(on.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  bar.innerHTML = `<span style="width:9px;height:9px;border-radius:50%;background:${on.live ? '#FF5A6E' : 'var(--sun)'};flex:none"></span>
    <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${on.live ? 'Live now' : 'Starting at ' + escHtml(when)}: ${escHtml(on.title)}</span>
    <span style="background:#fff;color:var(--primary);border-radius:999px;padding:5px 14px;font-size:.8rem">Join</span>`;
  host.insertBefore(bar, host.firstChild);
}

// A teacher with several subjects (api/_lib/spaces.js) gets a menu at the
// top of the sidebar to move between them. One sign-in: switching moves
// the account to that subject and refreshes the session, so every page
// after it reads that subject's students and courses. Asked for once per
// visit and kept for the tab, so it costs nothing on every page after.
async function mountSpaceSwitcher(profile) {
  const key = `lumen_spaces:v2:${profile.id}:${profile.teacher_id}`;
  let list = null;
  try { list = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (_) {}
  if (!list) {
    try {
      const out = await apiPost('/api/support', { flow: 'my-spaces' });
      list = out.spaces || [];
      try { sessionStorage.setItem(key, JSON.stringify(list)); } catch (_) {}
    } catch (_) { return; }
  }
  // The main space only holds the plan when it has subjects under it:
  // nothing is taught there, so it stays out of the menu unless it is
  // where this sign-in is right now.
  if (list.some(x => !x.main)) list = list.filter(x => !x.main || x.id === profile.teacher_id);
  if (list.length < 2) return;
  const scroll = document.querySelector('#sidebar .sidebar-scroll');
  if (!scroll || document.getElementById('space-switch')) return;
  const box = document.createElement('div');
  box.id = 'space-switch';
  box.style.cssText = 'padding:0 0 10px';
  // A drop-down of our own, not the browser's: the subject being taught
  // now with its doodle, and the others in a list that opens under it.
  const face = (x) => {
    const color = /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : 'var(--primary)';
    const pic = x.logo
      ? `<img src="${escHtml(x.logo)}" alt="" style="width:32px;height:32px;object-fit:contain;border-radius:9px;flex:none">`
      : avatarHtml(avatarKey({ avatar: x.avatar, subject: x.subject, name: x.name }), { size: 34, color });
    return `${pic}<span>${escHtml(x.name)}</span>`;
  };
  const now = list.find(x => x.id === profile.teacher_id) || list[0];
  box.innerHTML = `<div class="nav-section" id="space-label">Subject</div>
    <button type="button" class="space-now" id="space-now" aria-haspopup="listbox" aria-expanded="false" aria-controls="space-list" aria-labelledby="space-label space-now">${face(now)}
      <svg class="space-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="space-list" id="space-list" role="listbox" aria-labelledby="space-label" hidden>
      ${list.map(x => `<button type="button" role="option" class="space-pick" tabindex="-1" data-space="${escHtml(x.id)}" aria-selected="${x.id === profile.teacher_id}">${face(x)}</button>`).join('')}
    </div>`;
  scroll.insertBefore(box, scroll.firstChild);
  const btn = box.querySelector('.space-now');
  const was = btn.innerHTML;
  const menu = box.querySelector('.space-list');
  const picks = [...box.querySelectorAll('.space-pick')];
  const open = (yes) => { menu.hidden = !yes; btn.setAttribute('aria-expanded', String(yes)); };
  const openAt = () => { open(true); (picks.find(b => b.getAttribute('aria-selected') === 'true') || picks[0]).focus(); };
  btn.addEventListener('click', () => (menu.hidden ? openAt() : open(false)));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openAt(); }
  });
  menu.addEventListener('keydown', (e) => {
    const at = picks.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: picks.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); picks[(to + picks.length) % picks.length].focus(); }
    // Escape closes this list only, not the phone's side menu around it.
    if (e.key === 'Escape') { e.stopPropagation(); open(false); btn.focus(); }
  });
  box.addEventListener('focusout', (e) => { if (e.relatedTarget && !box.contains(e.relatedTarget)) open(false); });
  document.addEventListener('click', (e) => { if (!box.contains(e.target)) open(false); });
  picks.forEach(b => b.addEventListener('click', async () => {
    const target = b.dataset.space;
    open(false);
    btn.focus();
    if (target === profile.teacher_id) return;
    btn.innerHTML = b.innerHTML;
    btn.disabled = true;
    try {
      await apiPost('/api/support', { flow: 'switch-space', teacher_id: target });
      await sb.auth.refreshSession();
      try { Object.keys(sessionStorage).filter(k => k.startsWith('lumen_spaces:')).forEach(k => sessionStorage.removeItem(k)); } catch (_) {}
      location.href = profile.role === 'student' ? homeFor('student') : '/teacher/';
    } catch (err) {
      btn.innerHTML = was;
      btn.disabled = false;
      showToast(err.message || 'Could not switch subject.', 'error');
    }
  }));
}

// After a look is saved: the drop-down shows it too, so read it afresh.
function refreshSpaceSwitcher(profile) {
  try { Object.keys(sessionStorage).filter(k => k.startsWith('lumen_spaces:')).forEach(k => sessionStorage.removeItem(k)); } catch (_) {}
  document.getElementById('space-switch')?.remove();
  if (profile.role === 'teacher') mountSpaceSwitcher(profile);
}

// The strip across the top of every student page a teacher is
// previewing: what they are looking at, that nothing is saved, and the
// way back.
function mountPreviewBanner() {
  if (document.getElementById('preview-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'preview-banner';
  bar.className = 'no-print';
  bar.style.cssText = 'position:sticky;top:0;z-index:300;display:flex;align-items:center;justify-content:center;gap:12px;'
    + 'flex-wrap:wrap;padding:9px 16px;background:#1B1519;color:#fff;font-size:.82rem;font-weight:600;text-align:center';
  bar.innerHTML = '<span>Student view — this is what your students see. Nothing you do here is saved.</span>'
    + '<button type="button" style="border:0;border-radius:9999px;padding:6px 14px;background:#fff;color:#1B1519;font:inherit;font-weight:800;cursor:pointer">Exit student view</button>';
  bar.querySelector('button').onclick = () => {
    try { sessionStorage.removeItem('lumen_preview'); } catch (_) {}
    location.href = '/teacher/';
  };
  const main = document.querySelector('.main') || document.body;
  main.insertBefore(bar, main.firstChild);
}

// ─────────────────────────────────────────────────────────────────
// Lumi — the Lumen character
//
// A student who cannot open a PDF, or whose test will not load, has
// nowhere to say so. They will not email, and they should not have to
// find their teacher's phone number to report that a page is broken. So
// there is a face in the corner, and what they type goes through
// POST /api/support — on to Lumen's inbox, and into support_requests
// as well when that table is there.
// ─────────────────────────────────────────────────────────────────

// The lamp from the logo, given eyes. The "u" is its body and the bar
// under it is the base it stands on, so the character and the mark in
// the browser tab are recognisably the same thing.
const LUMI_SVG = `
<svg viewBox="0 0 64 64" aria-hidden="true" class="lumi-face">
  <defs>
    <linearGradient id="lumi-body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#A57CF0"/><stop offset="1" stop-color="#6735C0"/>
    </linearGradient>
  </defs>
  <g class="lumi-rays" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".5">
    <line x1="32" y1="2" x2="32" y2="7"/>
    <line x1="11" y1="9" x2="14.5" y2="12.5"/>
    <line x1="53" y1="9" x2="49.5" y2="12.5"/>
  </g>
  <rect x="11" y="12" width="42" height="36" rx="15" fill="url(#lumi-body)"/>
  <g class="lumi-eyes">
    <circle cx="24" cy="28" r="4.2" fill="#fff"/><circle cx="40" cy="28" r="4.2" fill="#fff"/>
    <circle cx="24.9" cy="29" r="1.9" fill="#3A1F39"/><circle cx="40.9" cy="29" r="1.9" fill="#3A1F39"/>
  </g>
  <path d="M25.5 37.5q6.5 5.5 13 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <rect x="29" y="46" width="6" height="7" fill="currentColor"/>
  <rect x="18" y="52" width="28" height="7" rx="3.5" fill="currentColor"/>
</svg>`;

const HELP_KINDS = [
  ['technical', 'Something is broken'],
  ['course',    'A question about my course'],
  ['other',     'Something else'],
];

function mountHelper(profile) {
  if (document.getElementById('lumi')) return;   // pages re-render; Lumi does not

  const host = document.createElement('div');
  host.id = 'lumi';
  host.innerHTML = `
    <button class="lumi-btn" type="button" onclick="toggleHelp()" aria-label="Ask for help">
      ${LUMI_SVG}
      <span class="lumi-bubble">Need a hand?</span>
    </button>
    <div class="lumi-panel" id="lumi-panel" role="dialog" aria-label="Ask for help">
      <div class="lumi-head">
        <div>
          <div class="lumi-name">How can we help?</div>
          <div class="lumi-sub">Tell us what is wrong and we will look into it.</div>
        </div>
        <button class="modal-close" type="button" onclick="toggleHelp(false)" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="lumi-body">
        <div class="alert alert-error" id="lumi-alert" style="display:none;margin-bottom:12px"></div>
        <div class="form-group">
          <label class="form-label" for="lumi-name">Your name</label>
          <input type="text" class="form-input" id="lumi-name" value="${escHtml(profile.full_name || '')}">
        </div>
        <div class="form-group">
          <label class="form-label" for="lumi-kind">What is it about?</label>
          <select class="form-select" id="lumi-kind">
            ${HELP_KINDS.map(([v, label]) => `<option value="${v}">${escHtml(label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label" for="lumi-msg">What happened?</label>
          <textarea class="form-textarea" id="lumi-msg" style="min-height:92px"
            placeholder="The PDF on lesson 3 will not open on my phone."></textarea>
        </div>
      </div>
      <div class="lumi-foot">
        <button class="btn btn-primary btn-sm" id="lumi-send" type="button" onclick="sendHelp()">Send to my teacher</button>
      </div>
    </div>`;
  document.body.appendChild(host);
  window.__lumiProfile = profile;
}

function toggleHelp(force) {
  const panel = document.getElementById('lumi-panel');
  if (!panel) return;
  const open = force === undefined ? !panel.classList.contains('open') : force;
  panel.classList.toggle('open', open);
  if (open) document.getElementById('lumi-msg').focus();
}

async function sendHelp() {
  const name = document.getElementById('lumi-name').value.trim();
  const message = document.getElementById('lumi-msg').value.trim();
  const alert = document.getElementById('lumi-alert');

  const say = (msg) => { alert.textContent = msg; alert.style.display = msg ? 'flex' : 'none'; };
  if (!name) { say('Put your name in so your teacher knows who asked.'); return; }
  if (message.length < 5) { say('Tell us a little about what went wrong.'); return; }

  const btn = document.getElementById('lumi-send');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  say('');

  // Through the API rather than straight at the table: the server sends
  // it on as an email, which is what makes it arrive in something
  // somebody already watches, and files the row as well when it can.
  try {
    await apiPost('/api/support', {
      name,
      message,
      kind: document.getElementById('lumi-kind').value,
    });
  } catch (err) {
    btn.disabled = false;
    btn.textContent = 'Send to my teacher';
    say(err.message);
    return;
  }

  btn.disabled = false;
  btn.textContent = 'Send to my teacher';

  // The panel becomes the receipt rather than closing on them — a form
  // that empties itself and vanishes leaves a child wondering whether
  // anything happened at all.
  document.querySelector('.lumi-body').innerHTML = `
    <div style="text-align:center;padding:14px 6px">
      <div style="font-weight:700;font-size:.92rem;margin-bottom:6px">Sent</div>
      <p class="small muted">Your message is on its way. You can close this now.</p>
    </div>`;
  document.querySelector('.lumi-foot').innerHTML =
    '<button class="btn btn-ghost btn-sm" type="button" onclick="toggleHelp(false)">Close</button>';
}

// Which of the optional study tabs this student's courses fill, kept for
// the session so the menu is drawn right first time on the next page.
function studyHas() {
  try { return JSON.parse(sessionStorage.getItem('lumen_has') || '[]'); } catch (_) { return []; }
}
async function refreshStudyTabs(which, profile) {
  const count = (q) => q.then(r => (!r.error && r.count > 0)).catch(() => false);
  const [mock, frq, cards, notes] = await Promise.all([
    count(sb.from('practice_tests').select('id', { count: 'exact', head: true }).eq('kind', 'mock').eq('is_active', true)),
    count(sb.from('practice_tests').select('id', { count: 'exact', head: true }).eq('kind', 'frq').eq('is_active', true)),
    count(sb.from('flashcard_decks').select('id', { count: 'exact', head: true }).eq('is_active', true)),
    meetingsApi('/notes').then(r => (r.notes || []).length > 0).catch(() => false),
  ]);
  const has = [mock && 'mock', frq && 'frq', cards && 'cards', notes && 'notes'].filter(Boolean);
  if (has.join() === studyHas().join()) return;
  try { sessionStorage.setItem('lumen_has', JSON.stringify(has)); } catch (_) {}
  const aside = document.getElementById('sidebar');
  if (!aside) return;
  aside.innerHTML = sidebarHtml(which, profile);
  paintIdentity(profile);
  if (profile.teacher) paintBrandMark(profile.teacher);
  markActiveNav();
  // The redraw takes the subject drop-down with it: put it back.
  if (profile.role === 'student' && !profile.preview) mountSpaceSwitcher(profile);
}

function sidebarHtml(which, profile) {
  const items = (NAVS[which] || []).filter(i => !(i.teacherOnly && profile.role === 'assistant'))
    // In student view the student's own settings are not the teacher's to
    // open: they are the teacher's settings underneath.
    .filter(i => !(profile.preview && ['/portal/settings.html', '/portal/messages.html'].includes(i.href)))
    .filter(i => !i.when || studyHas().includes(i.when))
    // A heading with nothing under it goes too.
    .filter((i, n, all) => !i.section || (all[n + 1] && !all[n + 1].section));

  // The supplied logo wherever there is room for it. The rail collapses
  // to 74px on desktop, where there is not — so the pencil n alone stands in
  // there, the same mark as the browser tab.
  const subtitle = which === 'admin'
    ? '<span class="brand-sub">Console</span>'
    : '<span class="brand-sub" data-tenant-name></span>';

  const nav = items.map(i => i.section
    ? `<div class="nav-section">${escHtml(i.section)}</div>`
    : i.group
    // A heading that folds its sub-pages open and shut.
    ? `<a href="${i.href}" class="nav-item nav-group" data-group="${i.group}" title="${escHtml(i.label)}" onclick="toggleNavGroup(event, '${i.group}')">
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICON[i.icon] || ''}</svg>${escHtml(i.label)}
         <span class="nav-chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg></span>
       </a>`
    : `<a href="${i.href}" class="nav-item${i.sub ? ' nav-sub' : ''}" title="${escHtml(i.label)}"${i.sub ? ` data-parent="${i.sub}"` : ''}${i.also ? ` data-also="${i.also.join(' ')}"` : ''}>
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICON[i.icon] || ''}</svg>${escHtml(i.label)}
       </a>`).join('');

  return `
    <a class="sidebar-brand" href="${which === 'admin' ? '/admin/' : which === 'teacher' ? '/teacher/' : '/portal/courses.html'}" aria-label="${which === 'student' ? 'My courses' : 'Lumen'}">
      <span class="b-mark" aria-hidden="true"><svg viewBox="10 -536 548 702"><g transform="scale(1 -1)">
        <clipPath id="lumen-pn"><rect x="-50" y="-200" width="390" height="580"/><rect x="215" y="40" width="500" height="1200"/></clipPath><path d="M120 -8Q75 -8 56.0 5.5Q37 19 33.5 40.0Q30 61 30 83V412Q30 434 34.0 454.0Q38 474 57.0 486.5Q76 499 121 499Q162 499 180.5 488.5Q199 478 204.0 463.0Q209 448 208.5 435.5Q208 423 210 420L202 414Q201 429 213.5 444.0Q226 459 246.5 471.5Q267 484 290.5 491.5Q314 499 335 499Q385 499 423.0 480.0Q461 461 486.5 426.5Q512 392 525.0 346.0Q538 300 538 246V82Q538 60 534.0 39.0Q530 18 511.5 5.0Q493 -8 447 -8Q401 -8 382.0 5.5Q363 19 359.0 40.0Q355 61 355 83V246Q355 269 346.5 285.0Q338 301 322.5 309.5Q307 318 284 318Q262 318 245.5 309.0Q229 300 220.0 284.0Q211 268 211 246V82Q211 60 207.0 39.0Q203 18 184.5 5.0Q166 -8 120 -8Z" clip-path="url(#lumen-pn)" fill="currentColor"/><rect x="30" y="330" width="181" height="50" fill="currentColor"/><rect x="355" y="40" width="183" height="80" fill="currentColor"/><rect x="26" y="380" width="189" height="40" fill="#E3D9FF"/><path d="M26 400H215" stroke="#7B3FE4" stroke-opacity=".35" stroke-width="9"/><g fill="#FFD23F"><path d="M30 420H211V458A62 62 0 0 1 149 520H92A62 62 0 0 1 30 458Z"/></g><path d="M355 41H538L446.5 -150Z" fill="#F6D6A8"/><path d="M413 -80H480L446.5 -150Z" fill="#4B4560"/>
      </g></svg></span>
      <span class="b-full">
        <span class="logo-side">${which === 'student' ? '' : lumenWordmark()}</span>
        ${subtitle}
      </span>
    </a>
    <div class="sidebar-scroll">${nav}</div>
    <div class="sidebar-foot">
      <button class="nav-collapse" type="button" onclick="toggleNav()" title="Collapse or expand the menu" aria-label="Collapse or expand the menu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg><span>Collapse menu</span>
      </button>
      <div class="user-row">
        <div class="user-avatar" data-me-initials>?</div>
        <div class="user-info">
          <div class="user-name" data-me-name>—</div>
          <div class="user-role" data-me-role>—</div>
        </div>
        <button class="logout-btn" type="button" onclick="signOut()" title="Sign out" aria-label="Sign out">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
      </div>
    </div>`;
}

// ── Small rendering helpers the pages share ───────────────────────

// A table body that says something useful when there is nothing in it,
// instead of collapsing to a 1px line.
function emptyRow(colspan, text) {
  return `<tr><td colspan="${colspan}" style="text-align:center;color:var(--muted);font-size:.82rem;padding:30px 18px">${escHtml(text)}</td></tr>`;
}

// Grey bars where the rows will be, breathing until they arrive. One bar
// per column, shorter in the later columns, so the table keeps its shape.
function skeletonRows(colspan, rows = 3) {
  return Array.from({ length: rows }, (_, i) =>
    `<tr class="skel-row">${Array.from({ length: colspan }, (_, c) =>
      `<td><div class="skel" style="width:${c === 0 ? 72 - i * 7 : 46 + ((i + c) % 3) * 12}%"></div></td>`).join('')}</tr>`).join('');
}

function emptyState(title, body, action) {
  return `<div class="empty-state">
    <div class="empty-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h5l2 3h4l2-3h5"/><path d="M5 5h14l2 7v7H3v-7z"/></svg></div>
    <h3>${escHtml(title)}</h3>
    <p>${escHtml(body)}</p>
    ${action || ''}
  </div>`;
}

// A number that has not arrived yet is a grey bar, never a 0 —
// "0 students" and "we haven't counted yet" are different facts. When it
// lands, the bar gives way to the number, which counts up to itself.
function setStat(id, value, suffix = '') {
  const el = document.getElementById(id);
  if (!el) return;
  const first = el.classList.contains('stat-wait');
  el.classList.remove('stat-wait');
  const text = value == null ? '—' : value + suffix;
  const n = typeof value === 'number' && Number.isFinite(value) ? value : null;
  if (!first || n == null || n === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = text; }
  else {
    const t0 = performance.now(), whole = Number.isInteger(n);
    const step = now => {
      const k = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - k, 3), v = n * e;
      el.textContent = (whole ? Math.round(v) : v.toFixed(1)) + suffix;
      if (k < 1) requestAnimationFrame(step); else el.textContent = text;
    };
    requestAnimationFrame(step);
  }
  if (first) { el.classList.add('stat-land'); el.addEventListener('animationend', () => el.classList.remove('stat-land'), { once: true }); }
}

// Every stat card starts as a bar, and rows that reach a table arrive one
// after another: done here once, for every page, rather than per page.
(function skeletons() {
  const prime = () => document.querySelectorAll('.stat-n').forEach(el => { if (el.textContent.trim() === '—') el.classList.add('stat-wait'); });
  const land = tbody => {
    const rows = Array.from(tbody.children).filter(tr => !tr.classList.contains('skel-row') && !tr.classList.contains('land'));
    rows.forEach((tr, i) => { tr.style.setProperty('--i', Math.min(i, 12)); tr.classList.add('land'); });
  };
  const watch = () => {
    document.querySelectorAll('.tbl tbody').forEach(tb => {
      if (tb.__landing) return;
      tb.__landing = new MutationObserver(() => land(tb));
      tb.__landing.observe(tb, { childList: true });
      land(tb);
    });
  };
  const go = () => { prime(); watch(); new MutationObserver(watch).observe(document.body, { childList: true, subtree: true }); };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go();
})();

// ─────────────────────────────────────────────────────────────────
// The bell, Messages, and phone pop-ups
//
// The bell is built from what is already in the database — tests,
// lessons, announcements, deadlines, messages — read under the same
// row-level security as every other page, so a student is only ever told
// about what they can open. `profiles.notif_seen_at` is when they last
// opened it; anything newer counts towards the red dot.
//
// Every query here is allowed to fail on its own. A space that has not
// run migration v17 has no messages table and no lesson dates, and the
// rest of the bell still works without them.
// ─────────────────────────────────────────────────────────────────

// ── The menu: collapse to icons, and fold a group's sub-pages ─────
// The menu starts open and its groups shut; both are remembered on this device once changed.
try { if (localStorage.getItem('lumen_nav_collapsed') === '1') document.documentElement.classList.add('nav-collapsed'); } catch (_) {}
function toggleNav() {
  const on = document.documentElement.classList.toggle('nav-collapsed');
  try { localStorage.setItem('lumen_nav_collapsed', on ? '1' : '0'); } catch (_) {}
}
const navOpened = () => { try { return JSON.parse(localStorage.getItem('lumen_nav_opened') || '[]'); } catch (_) { return []; } };
function applyNavGroups() {
  const opened = navOpened();
  document.querySelectorAll('.sidebar .nav-group').forEach(g => {
    const name = g.dataset.group;
    const here = !!document.querySelector(`.sidebar .nav-sub.active[data-parent="${name}"]`);
    const open = opened.includes(name);
    g.classList.toggle('open', open);
    g.classList.toggle('has-active', here);
    document.querySelectorAll(`.sidebar .nav-sub[data-parent="${name}"]`).forEach(a => a.hidden = !open);
  });
}
function toggleNavGroup(e, name) {
  // Collapsed to icons on a computer: the icon just opens the page.
  if (document.documentElement.classList.contains('nav-collapsed') && innerWidth > 768) return;
  e.preventDefault();
  const g = e.currentTarget;
  const open = !g.classList.contains('open');
  const opened = navOpened().filter(x => x !== name);
  if (open) opened.push(name);
  try { localStorage.setItem('lumen_nav_opened', JSON.stringify(opened)); } catch (_) {}
  g.classList.toggle('open', open);
  document.querySelectorAll(`.sidebar .nav-sub[data-parent="${name}"]`).forEach(a => a.hidden = !open);
}

// ── Tabs across the top of pages that belong together ─────────────
// Class management (attendance sheet, summary, progress), and inside
// Progress its test results and in-class marks. A page may listen for
// 'lumen:tab' to switch without reloading (teacher/summaries.html).
const PAGE_TABS = [
  [['Attendance sheet', '/teacher/summaries.html?mode=report'], ['Summary', '/teacher/summaries.html?mode=summary'], ['Progress', '/teacher/progress.html', ['/teacher/results', '/teacher/marks']]],
  [['Progress', '/teacher/progress.html'], ['Test results', '/teacher/results.html'], ['In-class marks', '/teacher/marks.html']],
];
function tabIsHere(href, also = []) {
  const u = new URL(href, location.origin);
  const strip = (p) => p.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  const here = strip(location.pathname);
  if (also.includes(here)) return true;
  if (strip(u.pathname) !== here) return false;
  const want = u.searchParams.get('mode');
  return !want || want === (new URLSearchParams(location.search).get('mode') || 'report');
}
function mountPageTabs() {
  const host = document.querySelector('.content');
  if (!host || document.getElementById('page-tabs')) return;
  const strips = PAGE_TABS.filter(g => g.some(([, h, a]) => tabIsHere(h, a)));
  if (!strips.length) return;
  if (!document.getElementById('page-tabs-css')) {
    const st = document.createElement('style'); st.id = 'page-tabs-css';
    st.textContent = `.page-tabs { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin: 0 0 16px; padding-bottom: 2px; }
    .page-tabs::-webkit-scrollbar { display: none; }
    .page-tabs a { flex: none; padding: 8px 16px; border-radius: 999px; border: 1px solid var(--border); background: var(--card); color: var(--text-2); font-weight: 600; font-size: .88rem; text-decoration: none; white-space: nowrap; }
    .page-tabs a.on { background: var(--primary); border-color: var(--primary); color: #fff; }
    .page-tabs.sub a { padding: 6px 13px; font-size: .82rem; background: transparent; }
    .page-tabs.sub a.on { background: var(--primary-soft); border-color: var(--primary-line); color: var(--primary); }`;
    document.head.appendChild(st);
  }
  const wrap = document.createElement('div'); wrap.id = 'page-tabs';
  wrap.innerHTML = strips.map((g, n) => `<nav class="page-tabs${n ? ' sub' : ''}">${g.map(([label, h, a]) =>
    `<a href="${h}" class="${tabIsHere(h, n ? [] : a) ? 'on' : ''}">${escHtml(label)}</a>`).join('')}</nav>`).join('');
  wrap.addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    const u = new URL(a.href);
    if (u.pathname !== location.pathname) return;
    e.preventDefault();
    history.replaceState(null, '', u.pathname + u.search);
    wrap.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a || (x.href === a.href)));
    markActiveNav();
    document.dispatchEvent(new CustomEvent('lumen:tab', { detail: u.searchParams.get('mode') }));
  });
  host.insertBefore(wrap, host.firstChild);
}

// The two icons every page keeps at the far right of the top bar, in the
// same place on every page: View as student (teachers) and the bell.
// They sit in their own box after the page's buttons, so a page with
// more or fewer buttons never pushes them around.
function topbarIcons() {
  const bar = document.querySelector('.topbar');
  if (!bar) return null;
  let box = bar.querySelector('.topbar-icons');
  if (!box) {
    box = document.createElement('div'); box.className = 'topbar-icons';
    bar.appendChild(box);
  }
  topbarStyles();
  return box;
}
function topbarStyles() {
  if (document.getElementById('topbar-css')) return;
  const st = document.createElement('style'); st.id = 'topbar-css';
  st.textContent = `
  .topbar { justify-content: flex-start; }
  .topbar-right { margin-left: auto; }
  .topbar-icons { display: flex; align-items: center; gap: 8px; flex: none; }
  .topbar-left + .topbar-icons { margin-left: auto; }
  .icon-btn { position: relative; width: 38px; height: 38px; border-radius: 12px; border: 1px solid var(--border);
    background: var(--card); color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; text-decoration: none; }
  .icon-btn:hover { color: var(--primary); border-color: var(--primary-line); }
  .icon-btn svg { width: 18px; height: 18px; }
  .act-wrap { position: relative; }
  .act-btn { display: inline-flex; align-items: center; gap: 7px; }
  .act-btn .chev { width: 14px; height: 14px; transition: transform .15s; }
  .act-wrap.open .act-btn .chev { transform: rotate(180deg); }
  .act-menu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 300; min-width: 220px; padding: 6px; background: var(--card);
    border: 1px solid var(--border); border-radius: 14px; box-shadow: var(--shadow-lg, 0 16px 40px rgba(30,20,60,.16)); display: none; }
  .act-wrap.open .act-menu { display: block; }
  .act-menu > .btn { display: flex !important; width: 100%; justify-content: flex-start; gap: 10px; border: 0 !important; background: none !important;
    color: var(--text) !important; box-shadow: none !important; padding: 9px 10px; border-radius: 10px; font-weight: 600; font-size: .88rem; }
  .act-menu > .btn[style*="display: none"], .act-menu > .btn[style*="display:none"], .act-menu > .btn[hidden] { display: none !important; }
  .act-menu > .btn:hover, .act-menu > .btn:focus-visible { background: var(--bg) !important; outline: none; }
  .act-menu > .btn svg { width: 16px; height: 16px; color: var(--primary); }
  @media (max-width: 640px) { .act-btn .act-label { display: none; } }`;
  document.head.appendChild(st);
}

// The page's own buttons (Groups, Invite a batch, Add student…) go into
// one Actions menu when there are two or more of them. The buttons
// themselves are moved, not copied, so everything a page does with them
// (onclick, hiding, disabling by id) keeps working.
function mountActionsMenu() {
  const right = document.querySelector('.topbar .topbar-right');
  if (!right || right.querySelector('.act-wrap')) return;
  const own = [...right.children].filter(el => el.matches('button.btn, a.btn'));
  if (own.length < 2) return;
  topbarStyles();
  const wrap = document.createElement('div'); wrap.className = 'act-wrap';
  wrap.innerHTML = `<button type="button" class="btn btn-primary btn-sm act-btn" aria-haspopup="true" aria-expanded="false">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      <span class="act-label">Actions</span>
      <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>
    </button><div class="act-menu" role="menu"></div>`;
  const menu = wrap.querySelector('.act-menu');
  right.insertBefore(wrap, own[0]);
  own.forEach(el => { el.setAttribute('role', 'menuitem'); menu.appendChild(el); });
  const btn = wrap.querySelector('.act-btn');
  const set = (on) => { wrap.classList.toggle('open', on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); set(!wrap.classList.contains('open')); });
  menu.addEventListener('click', () => set(false));
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
}

// "View as student", an eye beside the bell.
function mountStudentView() {
  mountActionsMenu();
  const box = topbarIcons();
  if (!box || document.getElementById('student-view')) return;
  const a = document.createElement('a');
  a.id = 'student-view'; a.href = '/portal/courses.html?preview=1'; a.className = 'icon-btn';
  a.title = 'View as student'; a.setAttribute('aria-label', 'View as student');
  a.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  box.appendChild(a);
}

const BELL = { which: null, me: null, items: [], unread: 0, open: false, timer: null };
const DAY_MS = 864e5;

function mountBell(which, profile) {
  if (document.getElementById('bell-btn') || typeof sb === 'undefined' || !sb) return;
  const bar = document.querySelector('.topbar');
  if (!bar) return;
  BELL.which = which; BELL.me = profile;
  bellStyles();

  const box = topbarIcons();
  const btn = document.createElement('button');
  btn.id = 'bell-btn'; btn.type = 'button'; btn.className = 'bell-btn'; btn.setAttribute('aria-label', 'Notifications'); btn.title = 'Notifications';
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICON.bell}</svg><span class="bell-dot" hidden></span>`;
  btn.onclick = (e) => { e.stopPropagation(); toggleBell(); };
  box.appendChild(btn);

  const panel = document.createElement('div');
  panel.id = 'bell-panel'; panel.className = 'bell-panel'; panel.hidden = true;
  panel.onclick = (e) => e.stopPropagation();
  document.body.appendChild(panel);
  document.addEventListener('click', () => { if (BELL.open) toggleBell(false); });

  refreshBell();
  // Messages ring the bell straight away over the live connection, and it
  // refreshes on coming back to the tab, so the timer only catches the rest.
  BELL.timer = setInterval(() => { if (!document.hidden) refreshBell(); }, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBell(); });
  listenForMessages();
  ensurePush(false);
}

function bellStyles() {
  if (document.getElementById('bell-css')) return;
  const st = document.createElement('style');
  st.id = 'bell-css';
  st.textContent = `
  .bell-btn { position: relative; width: 38px; height: 38px; border-radius: 12px; border: 1px solid var(--border);
    background: var(--card); color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
  .bell-btn:hover { color: var(--primary); border-color: var(--primary-line); }
  .bell-btn svg { width: 18px; height: 18px; }
  .bell-dot { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
    background: var(--danger); color: #fff; font-size: .68rem; font-weight: 800; line-height: 18px; text-align: center; box-shadow: 0 0 0 2px var(--card); }
  .bell-panel { position: fixed; top: calc(var(--top) + 6px); right: 16px; width: min(380px, calc(100vw - 32px)); max-height: min(560px, calc(100vh - 100px));
    overflow: auto; background: var(--card); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow-lg); z-index: 400; }
  .bell-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px; font-weight: 800; }
  .bell-item { display: flex; gap: 12px; padding: 11px 16px; text-decoration: none; color: var(--text); border-top: 1px solid var(--border); }
  .bell-item:hover { background: var(--bg); }
  .bell-item.new { background: var(--primary-soft); }
  .bell-ico { width: 34px; height: 34px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 1rem; background: var(--bg); }
  .bell-t { font-size: .84rem; font-weight: 700; line-height: 1.35; }
  .bell-s { font-size: .76rem; color: var(--muted); margin-top: 2px; line-height: 1.35; }
  .bell-empty { padding: 26px 16px 30px; text-align: center; color: var(--muted); font-size: .84rem; border-top: 1px solid var(--border); }
  .bell-foot { padding: 12px 16px 14px; border-top: 1px solid var(--border); font-size: .78rem; color: var(--muted); }
  .bell-foot button { margin-top: 2px; }
  .nav-count { margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: var(--danger); color: #fff;
    font-size: .7rem; font-weight: 800; line-height: 20px; text-align: center; }
  .nav-item { position: relative; }
  @media (min-width: 901px) { .sidebar:not(:hover) .nav-count { position: absolute; top: 4px; left: 30px; min-width: 16px; height: 16px; line-height: 16px; padding: 0 4px; font-size: .62rem; } }
  `;
  document.head.appendChild(st);
}

async function refreshBell() {
  try {
    const items = BELL.which === 'student' ? await studentFeed(BELL.me) : await staffFeed(BELL.me);
    const seen = BELL.me.notif_seen_at ? new Date(BELL.me.notif_seen_at).getTime() : 0;
    items.forEach(i => { i.isNew = i.at > seen; });
    items.sort((a, b) => (b.isNew - a.isNew) || (b.at - a.at));
    BELL.items = items.slice(0, 30);
    const dot = document.querySelector('#bell-btn .bell-dot');
    const n = BELL.items.filter(i => i.isNew).length;
    if (dot) { dot.hidden = !n; dot.textContent = n > 9 ? '9+' : String(n); }
    setMessagesCount(BELL.unread);
    if (BELL.open) drawBell();
  } catch (err) { console.warn('bell:', err); }
}

// Each query on its own: a missing table answers with an error, and an
// error here means "nothing to say", not "the bell is broken".
async function q(promise) {
  try { const { data, error } = await promise; return error ? [] : (data || []); } catch (_) { return []; }
}

async function studentFeed(me) {
  const now = Date.now();
  const since = new Date(now - 14 * DAY_MS).toISOString();
  const nowIso = new Date(now).toISOString();
  const in3 = new Date(now + 3 * DAY_MS).toISOString();
  let [ann, tests, lessons, due, hw, msgs, tried, handed, freshUnits] = await Promise.all([
    q(sb.from('announcements').select('id, title, body, priority, created_at').eq('is_active', true)
      .gte('created_at', since).order('created_at', { ascending: false }).limit(15)),
    q(sb.from('practice_tests').select('id, title, is_offline, open_at, close_at, created_at')
      .order('created_at', { ascending: false }).limit(60)),
    // Only lessons that could be news: added lately, or in a unit released
    // or opened lately — not every lesson in the course on every refresh.
    q(sb.from('lessons').select('id, created_at, modules(id, title, released_at, open_at)').gte('created_at', since).limit(300)),
    q(sb.from('test_assignments').select('test_id, due_at, practice_tests(title)').gte('due_at', nowIso).lte('due_at', in3)),
    q(sb.from('assignments').select('id, title, due_at').eq('is_active', true).gte('due_at', nowIso).lte('due_at', in3)),
    q(sb.from('messages').select('id, body, created_at').eq('from_staff', true).is('read_at', null)
      .order('created_at', { ascending: false }).limit(20)),
    q(sb.from('test_attempts').select('test_id').eq('student_id', me.id)),
    q(sb.from('assignment_submissions').select('assignment_id').eq('student_id', me.id)),
    q(sb.from('modules').select('id, title, released_at, open_at, lessons(id, created_at)')
      .or(`released_at.gte.${since},and(open_at.gte.${since},open_at.lte.${nowIso})`).limit(60)),
  ]);
  const seenLesson = new Set(lessons.map(l => l.id));
  freshUnits.forEach(({ lessons: ls, ...m }) => (ls || []).forEach(l => {
    if (!seenLesson.has(l.id)) { seenLesson.add(l.id); lessons.push({ ...l, modules: m }); }
  }));
  const done = new Set(tried.map(r => r.test_id));
  const handedIn = new Set(handed.map(r => r.assignment_id));
  const items = [];
  const t = (iso) => (iso ? new Date(iso).getTime() : 0);

  BELL.unread = msgs.length;
  if (msgs.length) {
    items.push({ ico: '💬', at: t(msgs[0].created_at), url: '/portal/messages.html',
      title: msgs.length === 1 ? 'New message from your teacher' : `${msgs.length} new messages from your teacher`,
      sub: msgs[0].body });
  }

  ann.forEach(a => items.push({ ico: a.priority === 'urgent' ? '📣' : '📌', at: t(a.created_at), url: '/portal/announcements.html',
    title: a.title, sub: a.body }));

  tests = tests.filter(x => !x.is_offline);
  tests.forEach(x => {
    const opened = x.open_at && t(x.open_at) > t(x.created_at) ? t(x.open_at) : t(x.created_at);
    if (opened > now || opened < now - 14 * DAY_MS) return;
    items.push({ ico: '📝', at: opened, url: '/portal/take-test.html?id=' + x.id,
      title: 'New test: ' + x.title, sub: done.has(x.id) ? 'Done ✓' : 'Tap to start it' });
  });

  // Lessons arrive a unit at a time, so they are told a unit at a time.
  const units = new Map();
  lessons.forEach(l => {
    const m = l.modules || {};
    const at = Math.max(t(l.created_at), t(m.released_at), m.open_at && t(m.open_at) <= now ? t(m.open_at) : 0);
    if (!at || at < now - 14 * DAY_MS || at > now) return;
    const u = units.get(m.id) || { title: m.title, at: 0, n: 0 };
    u.n++; u.at = Math.max(u.at, at);
    units.set(m.id, u);
  });
  units.forEach(u => items.push({ ico: '📚', at: u.at, url: '/portal/courses.html',
    title: u.n === 1 ? 'New lesson in ' + u.title : `${u.n} new lessons in ${u.title}`, sub: 'Open your course to start' }));

  // Deadlines in the next three days for work not yet done. They count as
  // "new" from three days before they fall due.
  due.forEach(d => { if (!done.has(d.test_id)) items.push({ ico: '⏰', at: t(d.due_at) - 3 * DAY_MS, url: '/portal/take-test.html?id=' + d.test_id,
    title: 'Due ' + dueText(d.due_at) + ': ' + (d.practice_tests?.title || 'a test'), sub: 'Not done yet' }); });
  tests.forEach(x => { if (x.close_at && t(x.close_at) > now && t(x.close_at) < now + 3 * DAY_MS && !done.has(x.id))
    items.push({ ico: '⏰', at: t(x.close_at) - 3 * DAY_MS, url: '/portal/take-test.html?id=' + x.id,
      title: 'Closes ' + dueText(x.close_at) + ': ' + x.title, sub: 'Not done yet' }); });
  hw.forEach(h => { if (!handedIn.has(h.id)) items.push({ ico: '⏰', at: t(h.due_at) - 3 * DAY_MS, url: '/portal/assignments.html',
    title: 'Homework due ' + dueText(h.due_at) + ': ' + h.title, sub: 'Not handed in yet' }); });

  return items;
}

async function staffFeed(me) {
  const since = new Date(Date.now() - 3 * DAY_MS).toISOString();
  const [msgs, results] = await Promise.all([
    q(sb.from('messages').select('student_id, body, created_at').eq('teacher_id', me.teacher_id)
      .eq('from_staff', false).is('read_at', null).order('created_at', { ascending: false }).limit(200)),
    q(sb.from('test_attempts').select('id, score, max_score, passed, completed_at, profiles(full_name), practice_tests(title)')
      .eq('teacher_id', me.teacher_id).gte('completed_at', since).order('completed_at', { ascending: false }).limit(25)),
  ]);
  const items = [];
  const byStudent = new Map();
  msgs.forEach(m => { if (!byStudent.has(m.student_id)) byStudent.set(m.student_id, []); byStudent.get(m.student_id).push(m); });
  BELL.unread = byStudent.size;
  if (byStudent.size) {
    const names = new Map((await q(sb.from('profiles').select('id, full_name').in('id', [...byStudent.keys()])))
      .map(p => [p.id, p.full_name]));
    byStudent.forEach((list, sid) => items.push({ ico: '💬', at: new Date(list[0].created_at).getTime(),
      url: '/teacher/messages.html?student=' + sid,
      title: (names.get(sid) || 'A student') + (list.length > 1 ? ` · ${list.length} messages` : ''), sub: list[0].body }));
  }
  results.forEach(r => items.push({ ico: r.passed ? '✅' : '📝', at: new Date(r.completed_at).getTime(), url: '/teacher/results.html',
    title: `${r.profiles?.full_name || 'A student'} finished ${r.practice_tests?.title || 'a test'}`,
    sub: `${marks(r.score, r.max_score)}${r.passed ? ' · passed' : ''}` }));
  return items;
}

function dueText(iso) {
  const d = new Date(iso), now = new Date();
  const days = Math.round((new Date(d.toDateString()) - new Date(now.toDateString())) / DAY_MS);
  const time = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' });
  if (days <= 0) return 'today ' + time;
  if (days === 1) return 'tomorrow ' + time;
  return d.toLocaleDateString('en-GB', { weekday: 'long' }) + ' ' + time;
}

function toggleBell(force) {
  BELL.open = force ?? !BELL.open;
  const panel = document.getElementById('bell-panel');
  panel.hidden = !BELL.open;
  if (!BELL.open) return;
  drawBell();
  // Opening the bell is reading it. The highlight stays on what was new
  // until it is closed; the red dot goes now.
  const at = new Date().toISOString();
  BELL.me.notif_seen_at = at;
  const dot = document.querySelector('#bell-btn .bell-dot');
  if (dot) dot.hidden = true;
  sb.from('profiles').update({ notif_seen_at: at }).eq('id', BELL.me.id).then(() => {}, () => {});
}

function drawBell() {
  const panel = document.getElementById('bell-panel');
  const list = BELL.items.length
    ? BELL.items.map(i => `<a class="bell-item ${i.isNew ? 'new' : ''}" href="${escHtml(i.url)}">
        <span class="bell-ico">${i.ico}</span>
        <span style="min-width:0"><div class="bell-t">${escHtml(i.title)}</div>
          ${i.sub ? `<div class="bell-s">${escHtml(String(i.sub).slice(0, 120))}</div>` : ''}
          <div class="bell-s">${i.at > Date.now() - 60000 * 60 * 24 * 365 ? timeAgo(new Date(Math.min(i.at, Date.now())).toISOString()) : ''}</div></span>
      </a>`).join('')
    : `<div class="bell-empty">You're all caught up.</div>`;
  panel.innerHTML = `<div class="bell-head"><span>Notifications</span>
      <a href="${BELL.which === 'student' ? '/portal/messages.html' : '/teacher/messages.html'}" class="small" style="font-weight:700">Messages</a></div>
    ${list}${pushFooter()}`;
  const b = panel.querySelector('[data-push-on]');
  if (b) b.onclick = () => ensurePush(true);
}

// ── Unread count on the Messages menu item ────────────────────────
function setMessagesCount(n) {
  const href = BELL.which === 'student' ? '/portal/messages.html' : '/teacher/messages.html';
  const a = document.querySelector(`.sidebar a.nav-item[href="${href}"]`);
  if (!a) return;
  let c = a.querySelector('.nav-count');
  if (!n) { if (c) c.remove(); return; }
  if (!c) { c = document.createElement('span'); c.className = 'nav-count'; a.appendChild(c); }
  c.textContent = n > 99 ? '99+' : String(n);
}

// A new message lands on any open page straight away, not on the next
// minute's refresh. The Messages pages listen for `lumen:message` too.
function listenForMessages() {
  try {
    const ch = sb.channel('lumen-messages-' + BELL.me.id);
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
      window.dispatchEvent(new CustomEvent('lumen:message', { detail: payload.new }));
      refreshBell();
    }).subscribe();
  } catch (_) { /* polling still covers it */ }
}

// ── Phone pop-ups ─────────────────────────────────────────────────
// Browser push: Chrome on Android (in the browser, or the app added to
// the home screen), desktop browsers, and iPhones with Lumen added to the
// home screen. The Android app downloaded from Lumen runs in a web view
// that has no push, so it is not offered there.
function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function pushFooter() {
  if (!pushSupported()) return '';
  if (Notification.permission === 'granted') return '';
  if (Notification.permission === 'denied') {
    return `<div class="bell-foot">Pop-ups are blocked in this browser's settings.</div>`;
  }
  return `<div class="bell-foot">Get a pop-up on this device for messages, new tests and deadlines.<br>
    <button type="button" class="btn btn-primary btn-sm" data-push-on>Turn on pop-ups</button></div>`;
}

function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

// `ask` is true when the person pressed the button. Otherwise this only
// renews a subscription they already said yes to — it never prompts.
async function ensurePush(ask) {
  if (!pushSupported()) return;
  try {
    if (Notification.permission !== 'granted') {
      if (!ask) return;
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') { if (BELL.open) drawBell(); return; }
    }
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { key } = await apiPost('/api/support', { flow: 'push', action: 'key' });
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    }
    const j = sub.toJSON();
    await sb.from('push_subscriptions').upsert({
      user_id: BELL.me.id, teacher_id: BELL.me.teacher_id || null,
      endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    }, { onConflict: 'endpoint' });
    if (ask) { showToast('Pop-ups are on for this device.', 'success'); if (BELL.open) drawBell(); }
  } catch (err) {
    console.warn('push:', err);
    if (ask) showToast('Could not turn on pop-ups on this device.', 'error');
  }
}

// After a message is saved, tell the other side's phones. Fire and forget.
function pushMessage(messageId) {
  apiPost('/api/support', { flow: 'push', action: 'message', message_id: messageId }).catch(() => {});
}
