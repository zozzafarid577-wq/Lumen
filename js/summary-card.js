// One summary note, drawn the same on the teacher's page and the
// student's (kept on Cloudflare: cloudflare/meetings/src/extras.js).
// Needs escHtml from ui.js.
//
// Calm and easy to skim: one lead paragraph, then short points under
// headings with line icons in the site's own purple — the same drawing
// style as the menu icons (js/shell.js). Uses the portal's colour
// variables, so it follows light and dark mode by itself.

(function () {
  const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    book:  '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M9 7h6"/>',
    sum:   '<path d="M4 6h16"/><path d="M4 11h16"/><path d="M4 16h10"/>',
    pts:   '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    terms: '<path d="M7 4h10a2 2 0 0 1 2 2v14l-7-3-7 3V6a2 2 0 0 1 2-2z"/>',
    ex:    '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    hw:    '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6"/><path d="M9 15h4"/>',
    bulb:  '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
    tick:  '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  };

  let css = `
  .sn-card { border: 1px solid var(--border); border-radius: 18px; margin: 0 0 16px; background: var(--card); overflow: hidden; }
  .sn-card:last-child { margin-bottom: 0; }
  .sn-top { display: flex; gap: 12px; align-items: center; padding: 16px 18px; border-bottom: 1px solid var(--border); }
  .sn-top .btn { flex: none; }
  .sn-badge { flex: none; width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--primary-soft); color: var(--primary); }
  .sn-badge svg { width: 21px; height: 21px; }
  .sn-titles { flex: 1; min-width: 0; }
  .sn-title { font-family: 'Bricolage Grotesque', 'Manrope', system-ui, sans-serif; font-weight: 600; font-size: 1.18rem; line-height: 1.3; color: var(--text); }
  .sn-meta { font-size: .8rem; color: var(--muted); margin-top: 3px; }
  .sn-when { display: inline-flex; align-items: center; gap: 5px; font-size: .78rem; font-weight: 600; color: var(--primary); background: var(--primary-soft); border-radius: 999px; padding: 3px 10px 3px 8px; margin-top: 7px; }
  .sn-when svg { width: 13px; height: 13px; stroke-width: 2.2; }
  .sn-print { flex: none; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); background: var(--card); color: var(--text); border-radius: 999px; padding: 6px 12px; font: inherit; font-size: .82rem; font-weight: 600; cursor: pointer; }
  .sn-print:hover { border-color: var(--primary-line); color: var(--primary); }
  .sn-print svg { width: 15px; height: 15px; }
  .sn-body { padding: 16px 18px 18px; }
  .sn-body > :first-child { margin-top: 0; }
  .sn-lead { margin: 0; font-size: 1rem; line-height: 1.65; color: var(--text-2); }
  .sn-h { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: .92rem; color: var(--text); margin: 20px 0 10px; }
  .sn-h svg { color: var(--primary); flex: none; }
  .sn-pts { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
  .sn-pts li { display: flex; gap: 10px; align-items: flex-start; line-height: 1.55; color: var(--text); }
  .sn-tick { flex: none; width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center; background: var(--primary-soft); color: var(--primary); margin-top: 1px; }
  .sn-tick svg { width: 13px; height: 13px; stroke-width: 2.6; }
  .sn-terms { border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  .sn-term { display: grid; grid-template-columns: minmax(90px, 32%) 1fr; gap: 12px; padding: 10px 14px; line-height: 1.5; }
  .sn-term + .sn-term { border-top: 1px solid var(--border); }
  .sn-term b { color: var(--primary); font-weight: 700; }
  .sn-term span { color: var(--text-2); }
  .sn-ex { background: var(--bg); border-inline-start: 3px solid var(--primary-line); border-radius: 10px; padding: 10px 14px; margin-bottom: 8px; white-space: pre-wrap; line-height: 1.55; color: var(--text); }
  .sn-hw { display: flex; gap: 10px; align-items: flex-start; background: var(--sun-soft); border-radius: 12px; padding: 12px 14px; line-height: 1.55; color: #5B4A00; }
  .sn-hw svg { flex: none; color: #B58900; margin-top: 1px; }
  .sn-rem { display: flex; gap: 12px; align-items: flex-start; margin-top: 20px; padding: 14px 16px; border-radius: 14px; background: var(--primary-soft); border: 1px solid var(--primary-line); }
  .sn-rem svg { flex: none; color: var(--primary); width: 22px; height: 22px; }
  .sn-rem small { display: block; font-size: .72rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--primary); margin-bottom: 2px; }
  .sn-rem div { font-weight: 600; line-height: 1.5; color: var(--text); }
  @media (max-width: 520px) {
    .sn-top { padding: 14px; gap: 10px; flex-wrap: wrap; }
    .sn-print span { display: none; }
    .sn-badge { width: 34px; height: 34px; border-radius: 10px; }
    .sn-body { padding: 14px 14px 16px; }
    .sn-term { grid-template-columns: 1fr; gap: 2px; padding: 9px 12px; }
    .sn-hw, .sn-rem, .sn-ex { padding-left: 12px; padding-right: 12px; }
  }
  [data-theme="dark"] .sn-hw { background: #3A3214; color: #F5E7B0; }
  [data-theme="dark"] .sn-hw svg { color: #F5D36B; }`;
  // ── Class report: C.W, Homework, Exam, Absent under a purple band ──
  const rcss = `
  .rp-card { border: 1px solid var(--border); border-radius: 18px; margin: 0 0 16px; background: var(--card); overflow: hidden; }
  .rp-card:last-child { margin-bottom: 0; }
  .rp-band { position: relative; background: #6B3FA0; color: #fff; text-align: center; padding: 22px 18px 20px; }
  .rp-band h3 { margin: 0; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 800; font-size: 1.75rem; letter-spacing: -.01em; line-height: 1.15; color: #fff; }
  .rp-band .rp-when { margin-top: 6px; font-weight: 700; font-size: 1.15rem; opacity: .97; }
  .rp-band .rp-meta { margin-top: 6px; font-size: .78rem; opacity: .8; }
  .rp-tools { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; padding: 10px 14px 0; }
  .rp-tools:empty { display: none; }
  .rp-body { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
  .rp-box { border: 2px solid #6B3FA0; border-radius: 12px; padding: 12px 16px 12px; background: var(--card); }
  .rp-box.rp-hi { background: #F1EAFA; }
  .rp-box h4 { margin: 0 0 6px; color: #6B3FA0; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: .92rem; font-weight: 700; letter-spacing: .02em; }
  .rp-box ol { margin: 0; padding-left: 1.6em; }
  .rp-box li, .rp-box p { font-size: 1.02rem; line-height: 1.5; margin: 2px 0; color: var(--text); }
  .rp-box p { margin: 0; }
  [data-theme="dark"] .rp-box { border-color: #A77BE0; }
  [data-theme="dark"] .rp-box h4 { color: #C9A9F2; }
  [data-theme="dark"] .rp-box.rp-hi { background: #2C2140; }
  @media (max-width: 520px) { .rp-band h3 { font-size: 1.4rem; } .rp-band .rp-when { font-size: 1rem; } .rp-body { padding: 12px; } }
  @media print { .rp-tools { display: none; } }`;
  css += rcss;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // When the card was written, in full, so a printed copy still says it:
  // «Sunday 20 December 2026 · 3:45 pm».
  const whenOf = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    return `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  };

  // Print / Save as PDF: the card alone on a clean A4 page, in a hidden
  // frame, so the browser's print window (which also offers "Save as
  // PDF") shows nothing else of the site.
  const cards = new Map();
  const VARS = ':root{--card:#fff;--bg:#F8F7FC;--border:#E6E3F0;--text:#1B1240;--text-2:#4A4466;--muted:#7E7896;--primary:#7C5CD6;--primary-soft:#F2ECFC;--primary-line:#DAC9F7;--sun-soft:#FFF6D6}';
  window.printSummaryCard = function (key) {
    const n = cards.get(key); if (!n) return;
    const html = window.summaryCardHtml(n, { meta: n.__meta || '', print: false });
    const doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(n.title || 'Summary')}</title>
      <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
      <style>${VARS}${css}
      body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;color:var(--text);-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .sn-card,.rp-card{border:none;margin:0}.sn-print,.rp-tools{display:none}
      .sn-brand{display:flex;justify-content:space-between;align-items:center;font-size:.8rem;color:var(--muted);padding:0 20px 10px;border-bottom:2px solid var(--primary)}
      .sn-brand b{font-family:Bricolage Grotesque,sans-serif;font-size:1.3rem;color:var(--primary)}
      @page{size:A4;margin:14mm}
      .sn-h,.sn-term,.sn-pts li,.sn-ex,.sn-hw,.sn-rem{break-inside:avoid}</style></head>
      <body><div class="sn-brand"><b>lumen</b><span>Summary notes</span></div>${html}</body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(doc); f.contentDocument.close();
    const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (_) {} setTimeout(() => f.remove(), 60_000); };
    // Fonts first, so the printed title is not in a stand-in font.
    (f.contentDocument.fonts?.ready || Promise.resolve()).then(() => setTimeout(go, 150));
  };

  // Points from older cards may start with an emoji; the icons do that job now.
  const plain = (s) => String(s || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

  // `n` is a posted note (title, card, created_at…) or the draft being
  // edited. `extra` is HTML for the top-right corner (Hide / Delete).
  // «Saturday 11:00, 19 December», as the class report shows it.
  const classWhen = (iso) => {
    const d = new Date(iso); if (isNaN(d)) return '';
    return `${d.toLocaleDateString('en-GB', { weekday: 'long' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}, ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  };
  function reportHtml(n, { meta, extra, print, key }) {
    const c = n.card || {};
    const dir = 'dir="auto"';
    const box = (label, items, hi) => items?.length ? `<div class="rp-box${hi ? ' rp-hi' : ''}"><h4>${label}</h4><ol>${items.map(x => `<li ${dir}>${escHtml(x)}</li>`).join('')}</ol></div>` : '';
    const tools = `${print ? `<button type="button" class="sn-print" onclick="printSummaryCard('${escHtml(key)}')" title="Print, or save as PDF">${svg(ICON.print)}<span>Print / PDF</span></button>` : ''}${extra}`;
    return `<div class="rp-card">
      <div class="rp-band">
        <h3 ${dir}>${escHtml(n.title || 'Class report')}</h3>
        ${c.class_at ? `<div class="rp-when">${escHtml(classWhen(c.class_at))}</div>` : ''}
        ${meta ? `<div class="rp-meta">${meta}</div>` : ''}
      </div>
      ${tools.trim() ? `<div class="rp-tools">${tools}</div>` : ''}
      <div class="rp-body">
        ${box('C.W', c.classwork)}
        ${box('Homework', c.homework_list)}
        ${box('Exam', c.exam, true)}
        ${c.absent?.length ? `<div class="rp-box"><h4>Absent</h4><p ${dir}>${c.absent.map(escHtml).join(', ')}</p></div>` : ''}
        ${c.notes ? `<div class="rp-box"><h4>Notes</h4><p ${dir}>${escHtml(c.notes)}</p></div>` : ''}
      </div>
    </div>`;
  }

  window.summaryCardHtml = function (n, { meta = '', extra = '', print = true } = {}) {
    const c = n.card || {};
    const key = n.id || 'draft';
    cards.set(key, { ...n, __meta: meta });
    if (c.kind === 'report') return reportHtml(n, { meta, extra, print, key });
    const dir = 'dir="auto"';
    const head = (icon, label) => `<div class="sn-h">${svg(ICON[icon])}${label}</div>`;
    return `<div class="sn-card">
      <div class="sn-top">
        <div class="sn-badge">${svg(ICON.book)}</div>
        <div class="sn-titles">
          <div class="sn-title" ${dir}>${escHtml(n.title || 'Lesson summary')}</div>
          ${meta ? `<div class="sn-meta">${meta}</div>` : ''}
          <div class="sn-when">${svg(ICON.clock)}${escHtml(whenOf(n.created_at))}</div>
        </div>
        ${print ? `<button type="button" class="sn-print" onclick="printSummaryCard('${escHtml(key)}')" title="Print, or save as PDF">${svg(ICON.print)}<span>Print / PDF</span></button>` : ''}
        ${extra}
      </div>
      <div class="sn-body">
        ${c.summary ? `<p class="sn-lead" ${dir}>${escHtml(c.summary)}</p>` : ''}
        ${c.key_points?.length ? `${head('pts', 'Key points')}<ul class="sn-pts">${c.key_points.map(x =>
          `<li ${dir}><span class="sn-tick">${svg(ICON.tick)}</span><span>${escHtml(plain(x))}</span></li>`).join('')}</ul>` : ''}
        ${c.key_terms?.length ? `${head('terms', 'Key terms')}<div class="sn-terms">${c.key_terms.map(t =>
          `<div class="sn-term" ${dir}><b>${escHtml(t.term)}</b><span>${escHtml(t.meaning)}</span></div>`).join('')}</div>` : ''}
        ${c.examples?.length ? `${head('ex', 'Examples')}${c.examples.map(x => `<div class="sn-ex" ${dir}>${escHtml(x)}</div>`).join('')}` : ''}
        ${c.homework ? `${head('hw', 'Homework')}<div class="sn-hw" ${dir}>${svg(ICON.hw)}<span>${escHtml(c.homework)}</span></div>` : ''}
        ${c.remember ? `<div class="sn-rem" ${dir}>${svg(ICON.bulb)}<div><small>Remember</small>${escHtml(c.remember)}</div></div>` : ''}
      </div>
    </div>`;
  };
})();
