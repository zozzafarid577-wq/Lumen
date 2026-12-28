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
  .nt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 18px; }
  .nt-grid > :not(.nt-card) { grid-column: 1 / -1; }
  .nt-card { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); }
  .nt-cover { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 138px; padding: 0; border: 0; border-bottom: 1px solid var(--border); font: inherit; color: var(--text); text-align: start; text-decoration: none; cursor: pointer; overflow: hidden;
    background: repeating-linear-gradient(transparent 0 22px, color-mix(in srgb, var(--primary) 16%, transparent) 22px 23px) 0 14px, color-mix(in srgb, var(--primary) 5%, var(--surface)); }
  .nt-cover > span:first-child { transition: transform .2s; }
  .nt-cover:hover > span:first-child { transform: rotate(-3deg) scale(1.05); }
  .nt-cover:focus-visible { outline: 2px solid var(--primary); outline-offset: -3px; }
  .nt-words { align-self: flex-start; width: 100%; max-height: 129px; padding: 14px 18px 0; font-size: .86rem; line-height: 23px; white-space: pre-wrap; overflow: hidden; overflow-wrap: anywhere; }
  .nt-kind { position: absolute; right: 10px; bottom: 10px; padding: 2px 9px; border-radius: 99px; background: var(--surface); border: 1px solid var(--border); color: var(--text-2); font-size: .74rem; font-weight: 500; }
  .nt-info { display: flex; flex-direction: column; flex: 1; gap: 4px; padding: 14px 16px 12px; }
  .nt-title { font-family: 'Bricolage Grotesque', system-ui, sans-serif; font-weight: 600; font-size: 1.05rem; line-height: 1.3; overflow-wrap: anywhere; }
  .nt-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  .nt-files { display: flex; flex-wrap: wrap; gap: 8px; }
  .nt-file { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 9px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--primary-soft); color: inherit; font-size: .86rem; font-weight: 500; text-decoration: none; }
  html[data-theme="dark"] .nt-file { background: color-mix(in srgb, var(--primary) 20%, transparent); }
  .nt-file > span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-file img { width: 34px; height: 34px; object-fit: cover; border-radius: 6px; flex: none; }
  .nt-file button { border: 0; background: none; color: inherit; cursor: pointer; font-size: 1.1rem; line-height: 1; padding: 6px 8px; margin: -4px -6px -4px 0; }
  .nt-foot { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 10px; }
  .nt-foot > .btn-ghost:first-child { margin-left: -12px; }
  .nt-groups { display: flex; flex-direction: column; gap: 4px; }
  .nt-groups .crs { font-size: .74rem; font-weight: 600; color: var(--muted); margin: 8px 0 2px; }
  .nt-groups label { display: flex; align-items: center; gap: 8px; font-size: .9rem; cursor: pointer; }
  .nt-groups input { accent-color: var(--primary); width: 16px; height: 16px; }
  .nt-sheet { position: fixed; inset: 0; z-index: 1000; display: flex; padding: 20px; overflow-y: auto; background: rgba(27, 18, 64, .38); }
  .nt-panel { position: relative; width: 100%; max-width: 560px; margin: auto; padding: 26px 28px; border-radius: 20px; background: var(--surface); color: var(--text); }
  .nt-panel h2 { margin: 0 40px 16px 0; font-size: 1.35rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
  .nt-x { position: absolute; top: 18px; right: 18px; width: 38px; height: 38px; border: 0; border-radius: 50%; background: none; color: var(--text-2); font-size: 1.5rem; line-height: 1; cursor: pointer; }
  .nt-x:hover { background: var(--bg); }
  .nt-drop { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; margin-bottom: 10px; padding: 20px 16px; border: 1.5px dashed color-mix(in srgb, var(--primary) 45%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--primary) 4%, var(--surface)); color: var(--text); font: inherit; font-weight: 600; cursor: pointer; }
  .nt-drop:hover, .nt-drop.over { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 9%, var(--surface)); }
  .nt-drop small { font-weight: 400; color: var(--muted); font-size: .82rem; }
  @media (max-width: 600px) { .nt-sheet { padding: 10px; } .nt-panel { padding: 22px 18px; } .nt-cover { height: 118px; } .nt-words { max-height: 108px; } }
  @media (prefers-reduced-motion: reduce) { .nt-cover > span:first-child { transition: none; } }`;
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

// A page out of a notebook: the note's own words on the cover, or a doodle.
// A note that is only one file opens straight onto it; any other opens in a
// panel. meta is HTML the page has already escaped; actions too.
const NOTES_DRAWN = new Map();
function noteCardHtml(n, { meta = '', actions = '' } = {}) {
  NOTES_DRAWN.set(n.id, n);
  const words = (n.body || '').trim(), kind = noteKind(n);
  const cover = (words ? `<span class="nt-words" dir="auto">${escHtml(words.slice(0, 320))}</span>` : avatarHtml(noteDoodle(n.title), { size: 92 }))
    + (kind ? `<span class="nt-kind">${kind}</span>` : '');
  const label = `aria-label="Open ${escHtml(n.title)}"`;
  return `<article class="nt-card">
    ${n.files.length === 1 && !words && !n.link ? `<a class="nt-cover" ${label} href="${noteFileHref(n.files[0])}">${cover}</a>`
      : `<button type="button" class="nt-cover" ${label} onclick="openStudyNote('${escHtml(n.id)}')">${cover}</button>`}
    <div class="nt-info">
      <div class="nt-title" dir="auto">${escHtml(n.title)}</div>
      ${meta ? `<div class="small muted">${meta}</div>` : ''}
      ${actions ? `<div class="nt-foot">${actions}</div>` : ''}
    </div>
  </article>`;
}

// The whole note: its words, its files and its link.
function openStudyNote(id) {
  const n = NOTES_DRAWN.get(id); if (!n) return;
  const from = document.activeElement, box = document.createElement('div');
  box.className = 'nt-sheet';
  box.innerHTML = `<div class="nt-panel" role="dialog" aria-modal="true" aria-label="${escHtml(n.title)}">
    <button type="button" class="nt-x" aria-label="Close">×</button>
    <h2 dir="auto">${escHtml(n.title)}</h2>
    ${n.body ? `<div class="nt-body" dir="auto" style="margin-bottom:16px">${escHtml(n.body)}</div>` : ''}
    <div class="nt-files">
      ${n.files.map(f => `<a class="nt-file" href="${noteFileHref(f)}"><span dir="auto">${escHtml(f.name)}</span><span class="muted">${noteSize(f.size)}</span></a>`).join('')}
      ${n.link ? `<a class="nt-file" href="${escHtml(n.link)}" target="_blank" rel="noopener noreferrer"><span>${escHtml(n.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span><span class="muted">Link</span></a>` : ''}
    </div></div>`;
  const key = (e) => { if (e.key === 'Escape') shut(); };
  const shut = () => { box.remove(); document.removeEventListener('keydown', key); from?.focus?.(); };
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('.nt-x')) shut(); });
  document.addEventListener('keydown', key);
  document.body.appendChild(box);
  box.querySelector('.nt-x').focus();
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

// ── The form ──────────────────────────────────────────────────────
// groups: null for a student, or [{ course_id, title, groups: [{ id, name }] }].
// onDone runs after a save. tryOut: a teacher looking at the student's page
// may open the form, and is told nothing is sent.
function noteForm(host, { groups = null, hint = '', tryOut = false, onDone }) {
  host.className = 'nt-sheet';
  document.body.appendChild(host);              // over the whole page, menu included
  const goLabel = () => groups || note ? 'Save' : 'Share my notes';
  let note = null, kept = [], added = [], gone = [], busy = false, back = null;
  const q = (s) => host.querySelector(s);

  function draw() {
    const ticked = new Set((note?.targets || []).map(t => `${t.course_id}|${t.group_id || ''}`));
    const box = (c, g, label) => `<label><input type="checkbox" data-c="${c}" data-g="${g}"${ticked.has(`${c}|${g}`) ? ' checked' : ''}>${escHtml(label)}</label>`;
    host.innerHTML = `<div class="nt-panel" role="dialog" aria-modal="true" aria-label="Notes">
      <button type="button" class="nt-x" data-do="cancel" aria-label="Close">×</button>
      <h2>${note ? 'Edit notes' : groups ? 'Add notes' : 'Share your notes'}</h2>
      <div class="alert alert-error nf-alert" style="display:none;margin-bottom:12px"></div>
      <div class="form-group"><button class="nt-drop" type="button" data-do="pick">${avatarHtml('pen', { size: 54 })}Add photos or PDFs<small>Up to ${NOTE_MAX_MB} MB each</small></button>
        <input type="file" accept="image/*,application/pdf" multiple hidden>
        <div class="nt-files nf-files"></div></div>
      <div class="form-group"><label class="form-label" for="nf-title">Title</label>
        <input class="form-input" id="nf-title" dir="auto" maxlength="160" placeholder="Cell division revision" value="${escHtml(note?.title || '')}"></div>
      ${groups ? `<div class="form-group"><label class="form-label" for="nf-author">Whose notes are they? <span class="muted">(optional)</span></label>
        <input class="form-input" id="nf-author" dir="auto" maxlength="80" value="${escHtml(note?.by || '')}"></div>` : ''}
      <div class="form-group"><label class="form-label" for="nf-body">Write your notes <span class="muted">(optional)</span></label>
        <textarea class="form-textarea" id="nf-body" dir="auto" maxlength="20000" style="min-height:90px">${escHtml(note?.body || '')}</textarea></div>
      <div class="form-group"><label class="form-label" for="nf-link">Link <span class="muted">(optional)</span></label>
        <input class="form-input" id="nf-link" inputmode="url" maxlength="1000" placeholder="https://" value="${escHtml(note?.link || '')}"></div>
      ${groups ? `<div class="form-group"><label class="form-label">Who sees it?</label><div class="nt-groups">${groups.map(c =>
        `<div class="crs">${escHtml(c.title)}</div>${c.groups.map(g => box(c.course_id, g.id, g.name)).join('')}${box(c.course_id, '', c.groups.length ? 'Everyone in this course' : 'Everyone in ' + c.title)}`).join('')
        || '<div class="small muted">Make a course first.</div>'}</div></div>` : ''}
      ${hint ? `<p class="small muted" style="margin:0 0 12px">${escHtml(hint)}</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" type="button" data-do="save">${goLabel()}</button>
        <button class="btn btn-ghost" type="button" data-do="cancel">Cancel</button></div>
    </div>`;
    drawFiles();
    q('input[type=file]').onchange = (e) => { const list = [...e.target.files]; e.target.value = ''; add(list); };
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
    const t = q('#nf-title');
    if (!t.value.trim() && added.length) t.value = added[0].name.replace(/\.\w+$/, '').replace(/_/g, ' ').trim();
  }

  async function save() {
    if (busy) return;
    if (tryOut) return say('You are looking at the student page, so nothing is sent. Your students press this to share theirs.');
    say('');
    const body = { title: q('#nf-title').value.trim(), body: q('#nf-body').value.trim(), link: q('#nf-link').value.trim() };
    if (!body.title) return say('Give the note a title.');
    if (!body.body && !body.link && !kept.length && !added.length) return say('Add a file, some text or a link.');
    if (groups) {
      body.author = q('#nf-author').value.trim();
      body.targets = [...host.querySelectorAll('.nt-groups input:checked')].map(i => ({ course_id: i.dataset.c, group_id: i.dataset.g || null }));
      if (!body.targets.length) return say('Choose who sees it.');
    }
    const btn = q('[data-do=save]');
    const sent = groups || note ? 'Note saved' : 'Your notes are in. Thank you for sharing!';
    busy = true; host.querySelectorAll('button, input, textarea').forEach(b => { b.disabled = true; });
    btn.textContent = 'Saving…';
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
      showToast(sent, 'success');
      close(); onDone();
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

  function open(n = null) {
    if (busy) return;
    note = n; kept = [...(n?.files || [])]; added = []; gone = [];
    back = document.activeElement;
    draw(); host.hidden = false; host.scrollTop = 0;
    q('.nt-drop').focus({ preventScroll: true });
  }
  function close() { host.hidden = true; host.innerHTML = ''; note = null; back?.focus?.(); }
  // Escape, or a tap beside the form, leaves only when nothing would be lost.
  const untouched = () => !added.length && !gone.length && [...host.querySelectorAll('input:not([type=file]), textarea')].every(i => i.type === 'checkbox' ? i.checked === i.defaultChecked : i.value === i.defaultValue);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !host.hidden && !busy && untouched()) close(); });
  for (const t of ['dragenter', 'dragover', 'dragleave', 'drop']) host.addEventListener(t, (e) => {
    e.preventDefault();
    q('.nt-drop')?.classList.toggle('over', t === 'dragenter' || t === 'dragover');
    if (t === 'drop' && !busy && e.dataTransfer?.files.length) add([...e.dataTransfer.files]);
  });

  host.addEventListener('click', (e) => {
    if (e.target === host && !busy && untouched()) return close();
    const b = e.target.closest('button'); if (!b || busy) return;
    if (b.dataset.do === 'pick') q('input[type=file]').click();
    else if (b.dataset.do === 'save') save();
    else if (b.dataset.do === 'cancel') close();
    else if (b.dataset.drop) {
      const i = Number(b.dataset.drop.slice(1));
      if (b.dataset.drop[0] === 'a') added.splice(i, 1);
      else { const [f] = kept.splice(i, 1); if (f.id) gone.push(f.id); }
      drawFiles();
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
