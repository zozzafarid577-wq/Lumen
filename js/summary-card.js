// One summary note, drawn the same on the teacher's page and the
// student's (summary_notes, migration v27). Needs escHtml from ui.js.

(function () {
  const css = `
  .sn-card { border: 1px solid var(--border, #E6E1F5); border-radius: 16px; padding: 18px 20px; margin-bottom: 16px; background: var(--card, #fff); }
  .sn-head { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 8px; }
  .sn-title { font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: 1.15rem; flex: 1; min-width: 0; }
  .sn-meta { font-size: .78rem; color: var(--muted, #7A7397); margin-bottom: 12px; }
  .sn-sum { margin: 0 0 14px; line-height: 1.55; }
  .sn-h { font-size: .72rem; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #7B3FE4; margin: 14px 0 6px; }
  .sn-card ul { margin: 0; padding-left: 20px; line-height: 1.55; }
  .sn-card li { margin-bottom: 4px; }
  .sn-terms { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; line-height: 1.45; }
  .sn-terms b { font-weight: 700; }
  .sn-ex { background: var(--primary-soft); border-radius: 10px; padding: 10px 12px; margin-bottom: 6px; white-space: pre-wrap; font-size: .92rem; }
  .sn-hw { background: var(--sun-soft); color: #5B4A00; border-radius: 10px; padding: 10px 12px; }
  .sn-rem { border-left: 4px solid #7B3FE4; padding: 6px 12px; font-weight: 600; margin-top: 14px; }
  [data-theme="dark"] .sn-hw { background: #3A3214; color: #F5E7B0; }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // `n` is a summary_notes row (title, card, created_at, courses, groups),
  // or the draft being edited. `extra` is HTML for the top-right corner.
  window.summaryCardHtml = function (n, { meta = '', extra = '' } = {}) {
    const c = n.card || {};
    const dir = 'dir="auto"';
    const items = (a) => (a || []).map(x => `<li ${dir}>${escHtml(x)}</li>`).join('');
    return `<div class="sn-card">
      <div class="sn-head"><div class="sn-title" ${dir}>${escHtml(n.title || 'Lesson summary')}</div>${extra}</div>
      ${meta ? `<div class="sn-meta">${meta}</div>` : ''}
      ${c.summary ? `<p class="sn-sum" ${dir}>${escHtml(c.summary)}</p>` : ''}
      ${c.key_points?.length ? `<div class="sn-h">Key points</div><ul>${items(c.key_points)}</ul>` : ''}
      ${c.key_terms?.length ? `<div class="sn-h">Key terms</div><div class="sn-terms">${c.key_terms.map(t => `<b ${dir}>${escHtml(t.term)}</b><span ${dir}>${escHtml(t.meaning)}</span>`).join('')}</div>` : ''}
      ${c.examples?.length ? `<div class="sn-h">Examples</div>${c.examples.map(x => `<div class="sn-ex" ${dir}>${escHtml(x)}</div>`).join('')}` : ''}
      ${c.homework ? `<div class="sn-h">Homework</div><div class="sn-hw" ${dir}>${escHtml(c.homework)}</div>` : ''}
      ${c.remember ? `<div class="sn-rem" ${dir}>💡 ${escHtml(c.remember)}</div>` : ''}
    </div>`;
  };
})();
