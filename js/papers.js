// ─────────────────────────────────────────────────────────────────
// Mock tests and FRQs: one page each, the same layout. Every paper of
// that kind on the student's courses, grouped by unit (a paper on the
// whole course is a "Full exam"), as cards: what it is, where they
// stand on it, and one button.
// ─────────────────────────────────────────────────────────────────
const PAPER_PAGES = {
  mock: { word: 'Mock tests', lead: 'Full papers under exam conditions. Sit one, then sit it again for a better mark.', none: 'No mock tests yet. When your teacher sets one, it appears here.' },
  frq:  { word: 'FRQs', lead: 'Free-response questions, marked point by point against the official scoring guidelines.', none: 'No FRQs yet. When your teacher sets one, it appears here.' },
};

async function drawPapers(kind) {
  const page = PAPER_PAGES[kind];
  const host = document.getElementById('papers');
  host.innerHTML = '<div class="skel" style="height:140px"></div>';

  const [{ data: tests, error }, { data: attempts }, { data: setForMe }] = await Promise.all([
    sb.from('practice_tests')
      .select('*, courses(title), modules(title, order_index, is_done, open_at), lessons(title)')
      .eq('kind', kind).eq('is_active', true).order('order_index').order('created_at'),
    sb.from('test_attempts').select('test_id, percentage, score, max_score, passed, marking:grading->>status, completed_at')
      .eq('student_id', me.id).not('completed_at', 'is', null),
    sb.from('test_assignments').select('test_id, due_at'),
  ]);

  const course = (tests || [])[0]?.courses?.title || '';
  document.getElementById('hero').innerHTML = `
    <div class="crumbs"><a href="/portal/courses.html">My courses</a>${course ? `<span class="sep">›</span><span>${escHtml(course)}</span>` : ''}<span class="sep">›</span><span>${page.word}</span></div>
    <h1>${course ? `<span class="soft">${escHtml(course)}</span> ` : ''}${page.word}</h1>
    <p>${page.lead}</p>`;

  // Before the teacher's database has been updated for mock tests, the
  // kind column does not exist: that is "none yet", not an error.
  if (error || !(tests || []).length) {
    host.innerHTML = `<div class="card"><div class="card-body">${emptyState('Nothing here yet', page.none)}</div></div>`;
    return;
  }

  const best = new Map();
  (attempts || []).forEach(a => {
    // A mark, even 0, beats a paper still waiting for one.
    const worth = (x) => !x ? -2 : notMarkedYet(x) ? -1 : parseFloat(x.percentage) || 0;
    if (worth(a) > worth(best.get(a.test_id))) best.set(a.test_id, a);
  });
  const due = new Map();
  (setForMe || []).forEach(a => {
    if (a.due_at && (!due.get(a.test_id) || a.due_at < due.get(a.test_id))) due.set(a.test_id, a.due_at);
  });

  const groups = new Map();
  // A paper on a unit the teacher has closed is closed with it: closing
  // "Chapter 7" must take its FRQs and mock off this page too, not only
  // off the course page.
  const now = new Date();
  const unitOpen = (m) => !m || (m.is_done && (!m.open_at || new Date(m.open_at) <= now));
  for (const t of tests.filter(t => !t.is_offline && unitOpen(t.modules))) {
    const key = t.module_id ? 'm' + t.module_id : 'full';
    if (!groups.has(key)) groups.set(key, { key, title: t.modules?.title || 'Full exams', order: t.modules ? t.modules.order_index : 1e9, tests: [] });
    groups.get(key).tests.push(t);
  }

  if (!groups.size) {
    host.innerHTML = `<div class="card"><div class="card-body">${emptyState('Nothing here yet', page.none)}</div></div>`;
    return;
  }

  host.innerHTML = [...groups.values()].sort((a, b) => a.order - b.order).map(g => {
    const mins = g.tests.reduce((n, t) => n + (t.time_limit_min || 0), 0);
    const doneCount = g.tests.filter(t => best.has(t.id)).length;
    // Each unit folds to its heading, and stays the way the student left it.
    const open = localStorage.getItem(`lumen_fold_${kind}_${g.key}`) === '1';   // closed unless opened
    return `<details class="study-group" data-fold="${g.key}"${open ? ' open' : ''}>
      <summary class="group-head"><h2>${escHtml(g.title)}</h2>
        <span class="chip">${g.tests.length} paper${g.tests.length === 1 ? '' : 's'}</span>
        ${mins ? `<span class="chip">${mins >= 60 ? (mins / 60).toFixed(mins % 60 ? 1 : 0) + ' hours' : mins + ' min'}</span>` : ''}
        ${doneCount ? `<span class="chip sun">${doneCount} done</span>` : ''}
        <span class="chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg></span></summary>
      <div class="card" style="overflow:hidden">${groupRows(g.tests, best, due)}</div>
    </details>`;
  }).join('');
  host.querySelectorAll('details.study-group').forEach(d =>
    d.addEventListener('toggle', () => localStorage.setItem(`lumen_fold_${kind}_${d.dataset.fold}`, d.open ? '1' : '0')));
}

// A paper named "Extra …" is optional practice; the rest are homework.
// Only told apart where a unit has both, so a unit of homework alone, or
// a page of mock tests, reads as it always did.
const isExtraPaper = (t) => /\bextra\b/i.test(t.title || '');

function groupRows(tests, best, due) {
  const hw = tests.filter(t => !isExtraPaper(t));
  const extra = tests.filter(isExtraPaper);
  if (!hw.length || !extra.length) return tests.map(t => paperCard(t, best.get(t.id), due.get(t.id))).join('');
  return `<div class="paper-sub">Homework</div>`
    + hw.map(t => paperCard(t, best.get(t.id), due.get(t.id))).join('')
    + `<div class="paper-sub extra">Extra practice <span>Optional · not homework</span></div>`
    + extra.map(t => paperCard(t, best.get(t.id), due.get(t.id), true)).join('');
}

// soft: an optional paper, so its button steps back behind the homework's.
function paperCard(t, best, dueAt, soft = false) {
  const w = testWindow(t, new Date());
  const late = dueAt && new Date(dueAt) < new Date();
  const meta = [
    t.lessons?.title || null,
    t.time_limit_min ? t.time_limit_min + ' min' : null,
    `pass at ${t.passing_score_pct}%`,
    dueAt ? `${late ? 'was due' : 'due'} ${fmtDateTime(dueAt)}` : null,
  ].filter(Boolean).join(' · ');
  // One row: the paper, its deadline while it is still to do, the best
  // mark, one button. An optional paper is never late.
  const overdue = late && !soft;
  const action = w.open
    ? `<a class="row-btn${best || soft ? ' again' : ''}" href="/portal/take-test.html?id=${t.id}">${best ? 'Retake' : 'Solve'}</a>`
    : `<span class="badge b-yellow">${escHtml(w.label)}</span>`;
  return `<div class="list-row slim" title="${escHtml(meta)}">
    <div style="flex:1;min-width:0">
      <div class="lr-title">${escHtml(t.title)}</div>
      ${dueAt && !best && !(soft && late) ? `<div class="lr-sub">${escHtml(dueLabel(dueAt))}</div>` : ''}
    </div>
    ${notMarkedYet(best) ? '<span class="badge b-brand">Handed in</span>'
      : best ? `<span class="badge ${best.passed ? 'b-green' : 'b-red'}">${mark(best)}</span>`
      : overdue ? '<span class="badge b-red">Late</span>' : ''}
    ${action}
  </div>`;
}
