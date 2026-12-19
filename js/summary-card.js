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
  };

  const css = `
  .sn-card { border: 1px solid var(--border); border-radius: 18px; margin: 0 0 16px; background: var(--card); overflow: hidden; }
  .sn-card:last-child { margin-bottom: 0; }
  .sn-top { display: flex; gap: 12px; align-items: center; padding: 16px 18px; border-bottom: 1px solid var(--border); }
  .sn-top .btn { flex: none; }
  .sn-badge { flex: none; width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--primary-soft); color: var(--primary); }
  .sn-badge svg { width: 21px; height: 21px; }
  .sn-titles { flex: 1; min-width: 0; }
  .sn-title { font-family: 'Fredoka', 'Manrope', system-ui, sans-serif; font-weight: 600; font-size: 1.18rem; line-height: 1.3; color: var(--text); }
  .sn-meta { font-size: .8rem; color: var(--muted); margin-top: 3px; }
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
    .sn-badge { width: 34px; height: 34px; border-radius: 10px; }
    .sn-body { padding: 14px 14px 16px; }
    .sn-term { grid-template-columns: 1fr; gap: 2px; padding: 9px 12px; }
    .sn-hw, .sn-rem, .sn-ex { padding-left: 12px; padding-right: 12px; }
  }
  [data-theme="dark"] .sn-hw { background: #3A3214; color: #F5E7B0; }
  [data-theme="dark"] .sn-hw svg { color: #F5D36B; }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // Points from older cards may start with an emoji; the icons do that job now.
  const plain = (s) => String(s || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

  // `n` is a posted note (title, card, created_at…) or the draft being
  // edited. `extra` is HTML for the top-right corner (Hide / Delete).
  window.summaryCardHtml = function (n, { meta = '', extra = '' } = {}) {
    const c = n.card || {};
    const dir = 'dir="auto"';
    const head = (icon, label) => `<div class="sn-h">${svg(ICON[icon])}${label}</div>`;
    return `<div class="sn-card">
      <div class="sn-top">
        <div class="sn-badge">${svg(ICON.book)}</div>
        <div class="sn-titles">
          <div class="sn-title" ${dir}>${escHtml(n.title || 'Lesson summary')}</div>
          ${meta ? `<div class="sn-meta">${meta}</div>` : ''}
        </div>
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
