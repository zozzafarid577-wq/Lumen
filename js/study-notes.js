// The Student notes tab, shared by the student's page (portal/notes.html)
// and the teacher's (teacher/notes.html): a note's card, the form that
// writes one, and sending its files. Kept on Cloudflare
// (cloudflare/meetings/src/study-notes.js).

const NOTE_MAX_MB = 120;
const noteSize = (n) => n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

(() => {
  const s = document.createElement('style');
  s.textContent = `
  .content [hidden] { display: none !important; }
  .nt-card { margin-bottom: 14px; }
  .nt-head { display: flex; gap: 10px; align-items: flex-start; }
  .nt-title { font-weight: 800; font-size: 1.02rem; overflow-wrap: anywhere; flex: 1; min-width: 0; }
  .nt-body { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 10px; line-height: 1.55; }
  .nt-files { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .nt-file { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--primary-soft); color: inherit; font-size: .86rem; font-weight: 600; text-decoration: none; }
  .nt-file span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-file span + span { flex-shrink: 0; }
  .nt-file button { border: 0; background: none; color: inherit; cursor: pointer; font-size: 1.1rem; line-height: 1; padding: 2px 4px; }
  .nt-foot { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
  .nt-groups { display: flex; flex-direction: column; gap: 4px; }
  .nt-groups .crs { font-size: .74rem; font-weight: 800; color: var(--muted); margin: 8px 0 2px; }
  .nt-groups label { display: flex; align-items: center; gap: 8px; font-size: .9rem; cursor: pointer; }
  .nt-groups input { accent-color: var(--primary); width: 16px; height: 16px; }`;
  document.head.appendChild(s);
})();

// meta is HTML the page has already escaped; actions too.
function noteCardHtml(n, { meta = '', actions = '' } = {}) {
  return `<article class="card nt-card"><div class="card-body">
    <div class="nt-head"><div class="nt-title" dir="auto">${escHtml(n.title)}</div></div>
    ${meta ? `<div class="small muted" style="margin-top:3px">${meta}</div>` : ''}
    ${n.body ? `<div class="nt-body" dir="auto">${escHtml(n.body)}</div>` : ''}
    <div class="nt-files">
      ${n.files.map(f => `<a class="nt-file" href="/portal/file.html?n=${encodeURIComponent(f.id)}"><span dir="auto">${escHtml(f.name)}</span><span class="muted">${noteSize(f.size)}</span></a>`).join('')}
      ${n.link ? `<a class="nt-file" href="${escHtml(n.link)}" target="_blank" rel="noopener noreferrer"><span>${escHtml(n.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span><span class="muted">Link</span></a>` : ''}
    </div>
    ${actions ? `<div class="nt-foot">${actions}</div>` : ''}
  </div></article>`;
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
  throw last instanceof TypeError ? new Error('The connection dropped while sending the file. Press Save to try again.') : last;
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
// onDone runs after a save.
function noteForm(host, { groups = null, hint = '', onDone }) {
  let note = null, kept = [], added = [], gone = [], busy = false;
  const q = (s) => host.querySelector(s);

  function draw() {
    const ticked = new Set((note?.targets || []).map(t => `${t.course_id}|${t.group_id || ''}`));
    const box = (c, g, label) => `<label><input type="checkbox" data-c="${c}" data-g="${g}"${ticked.has(`${c}|${g}`) ? ' checked' : ''}>${escHtml(label)}</label>`;
    host.innerHTML = `<div class="card" style="margin-bottom:18px"><div class="card-body">
      <div class="alert alert-error nf-alert" style="display:none;margin-bottom:12px"></div>
      <div class="form-group"><label class="form-label" for="nf-title">Title</label>
        <input class="form-input" id="nf-title" dir="auto" maxlength="160" placeholder="Cell division revision" value="${escHtml(note?.title || '')}"></div>
      ${groups ? `<div class="form-group"><label class="form-label" for="nf-author">Whose notes are they? <span class="muted">(optional)</span></label>
        <input class="form-input" id="nf-author" dir="auto" maxlength="80" value="${escHtml(note?.by || '')}"></div>` : ''}
      <div class="form-group"><label class="form-label">Files <span class="muted">(pictures or PDFs, up to ${NOTE_MAX_MB} MB each)</span></label>
        <div><button class="btn btn-ghost btn-sm" type="button" data-do="pick">Add files</button></div>
        <input type="file" accept="image/*,application/pdf" multiple hidden>
        <div class="nt-files nf-files"></div></div>
      <div class="form-group"><label class="form-label" for="nf-body">Text <span class="muted">(optional)</span></label>
        <textarea class="form-textarea" id="nf-body" dir="auto" maxlength="20000" style="min-height:90px">${escHtml(note?.body || '')}</textarea></div>
      <div class="form-group"><label class="form-label" for="nf-link">Link <span class="muted">(optional)</span></label>
        <input class="form-input" id="nf-link" inputmode="url" maxlength="1000" placeholder="https://" value="${escHtml(note?.link || '')}"></div>
      ${groups ? `<div class="form-group"><label class="form-label">Who sees it?</label><div class="nt-groups">${groups.map(c =>
        `<div class="crs">${escHtml(c.title)}</div>${c.groups.map(g => box(c.course_id, g.id, g.name)).join('')}${box(c.course_id, '', c.groups.length ? 'Everyone in this course' : 'Everyone in ' + c.title)}`).join('')
        || '<div class="small muted">Make a course first.</div>'}</div></div>` : ''}
      ${hint ? `<p class="small muted" style="margin:0 0 12px">${escHtml(hint)}</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" type="button" data-do="save">Save</button>
        <button class="btn btn-ghost" type="button" data-do="cancel">Cancel</button></div>
    </div></div>`;
    drawFiles();
    q('input[type=file]').onchange = (e) => { const list = [...e.target.files]; e.target.value = ''; add(list); };
  }
  function drawFiles() {
    const chip = (name, size, k) => `<span class="nt-file"><span dir="auto">${escHtml(name)}</span><span class="muted">${noteSize(size)}</span><button type="button" data-drop="${k}" aria-label="Remove ${escHtml(name)}">×</button></span>`;
    q('.nf-files').innerHTML = kept.map((f, i) => chip(f.name, f.size, 'k' + i)).join('') + added.map((f, i) => chip(f.name, f.size, 'a' + i)).join('');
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
      showToast('Note saved', 'success');
      close(); onDone();
    } catch (e) {
      // What was saved stays saved: pressing Save again carries on from here.
      say(e.message);
      if (note) onDone();
    } finally {
      window.removeEventListener('beforeunload', leave);
      busy = false;
      host.querySelectorAll('button, input, textarea').forEach(b => { b.disabled = false; });
      const b = q('[data-do=save]'); if (b) b.textContent = 'Save';
    }
  }

  function open(n = null) {
    if (busy) return;
    note = n; kept = [...(n?.files || [])]; added = []; gone = [];
    draw(); host.hidden = false;
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function close() { host.hidden = true; host.innerHTML = ''; note = null; }

  host.addEventListener('click', (e) => {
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
