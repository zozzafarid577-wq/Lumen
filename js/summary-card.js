// One summary note, drawn the same on the teacher's page and the
// student's (kept on Cloudflare: cloudflare/meetings/src/extras.js).
// Needs escHtml from ui.js.
//
// Built to be skimmed: every part is short points under an emoji heading,
// each point in its own coloured bubble, the terms as chips and the one
// thing to remember on a sticky note.

(function () {
  const css = `
  .sn-card { border: 1px solid var(--border, #E6E1F5); border-radius: 20px; margin-bottom: 18px; background: var(--card, #fff); overflow: hidden; box-shadow: 0 6px 18px rgba(123, 63, 228, .07); }
  .sn-top { background: linear-gradient(120deg, #F3EBFF 0%, #FFEAF4 55%, #FFF6DD 100%); padding: 16px 20px 14px; }
  .sn-head { display: flex; align-items: flex-start; gap: 10px; }
  .sn-title { font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: 1.2rem; flex: 1; min-width: 0; color: #2A1F45; }
  .sn-title::before { content: '📒 '; }
  .sn-meta { font-size: .78rem; color: #6E6590; margin-top: 4px; }
  .sn-body { padding: 6px 20px 18px; }
  .sn-h { display: flex; align-items: center; gap: 6px; font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: .95rem; color: #5B2DB8; margin: 16px 0 8px; }
  .sn-sum { margin: 0; padding: 10px 14px; border-radius: 14px; background: #F7F3FF; line-height: 1.6; }
  .sn-pts { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; counter-reset: sn; }
  .sn-pts li { counter-increment: sn; display: flex; gap: 10px; align-items: flex-start; padding: 8px 12px; border-radius: 14px; background: var(--sn-bg); line-height: 1.5; }
  .sn-pts li::before { content: counter(sn); flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: .78rem; font-weight: 800; color: #fff; background: var(--sn-dot); margin-top: 1px; }
  .sn-pts li:nth-child(5n+1) { --sn-bg: #F3EBFF; --sn-dot: #8B5CF6; }
  .sn-pts li:nth-child(5n+2) { --sn-bg: #FFEAF4; --sn-dot: #EC4899; }
  .sn-pts li:nth-child(5n+3) { --sn-bg: #E6F7F1; --sn-dot: #10B981; }
  .sn-pts li:nth-child(5n+4) { --sn-bg: #FFF4DB; --sn-dot: #F59E0B; }
  .sn-pts li:nth-child(5n+5) { --sn-bg: #E7F1FF; --sn-dot: #3B82F6; }
  .sn-terms { display: grid; gap: 7px; }
  .sn-term { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; line-height: 1.5; }
  .sn-term b { background: #EDE4FF; color: #4C1D95; border-radius: 999px; padding: 2px 11px; font-weight: 700; font-size: .9rem; }
  .sn-ex { background: #F4FBF8; border: 1px dashed #9ADBC3; border-radius: 12px; padding: 9px 12px; margin-bottom: 7px; white-space: pre-wrap; font-size: .92rem; }
  .sn-hw { background: #FFF4DB; color: #6B4E00; border-radius: 14px; padding: 10px 14px; line-height: 1.5; }
  .sn-rem { background: #FFF3A8; color: #4A3B00; border-radius: 4px 14px 14px 14px; padding: 12px 14px; font-weight: 600; margin-top: 18px; box-shadow: 0 3px 8px rgba(160, 130, 0, .15); transform: rotate(-.6deg); }
  .sn-rem::before { content: '💡 '; }
  [data-theme="dark"] .sn-card { box-shadow: none; }
  [data-theme="dark"] .sn-top { background: linear-gradient(120deg, #2C2147 0%, #3A2036 55%, #3A3220 100%); }
  [data-theme="dark"] .sn-title { color: #F1ECFF; }
  [data-theme="dark"] .sn-meta { color: #B7AED6; }
  [data-theme="dark"] .sn-h { color: #C4B5FD; }
  [data-theme="dark"] .sn-sum { background: #241D38; }
  [data-theme="dark"] .sn-pts li { background: #241D38; }
  [data-theme="dark"] .sn-term b { background: #3B2A66; color: #E9E0FF; }
  [data-theme="dark"] .sn-ex { background: #18302A; border-color: #2F6B57; }
  [data-theme="dark"] .sn-hw { background: #3A3214; color: #F5E7B0; }
  [data-theme="dark"] .sn-rem { background: #4A4214; color: #FFF6C7; }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // `n` is a posted note (title, card, created_at…) or the draft being
  // edited. `extra` is HTML for the top-right corner (Hide / Delete).
  window.summaryCardHtml = function (n, { meta = '', extra = '' } = {}) {
    const c = n.card || {};
    const dir = 'dir="auto"';
    const pts = (a) => `<ul class="sn-pts">${(a || []).map(x => `<li ${dir}><span>${escHtml(x)}</span></li>`).join('')}</ul>`;
    // A summary written as several sentences reads as points too.
    const sumPoints = String(c.summary || '').split(/(?<=[.!؟?])\s+/).map(s => s.trim()).filter(Boolean);
    return `<div class="sn-card">
      <div class="sn-top">
        <div class="sn-head"><div class="sn-title" ${dir}>${escHtml(n.title || 'Lesson summary')}</div>${extra}</div>
        ${meta ? `<div class="sn-meta">${meta}</div>` : ''}
      </div>
      <div class="sn-body">
        ${sumPoints.length > 1 ? `<div class="sn-h">✨ In short</div>${pts(sumPoints)}`
          : sumPoints.length ? `<div class="sn-h">✨ In short</div><p class="sn-sum" ${dir}>${escHtml(sumPoints[0])}</p>` : ''}
        ${c.key_points?.length ? `<div class="sn-h">📌 Key points</div>${pts(c.key_points)}` : ''}
        ${c.key_terms?.length ? `<div class="sn-h">📖 Key terms</div><div class="sn-terms">${c.key_terms.map(t => `<div class="sn-term" ${dir}><b>${escHtml(t.term)}</b><span>${escHtml(t.meaning)}</span></div>`).join('')}</div>` : ''}
        ${c.examples?.length ? `<div class="sn-h">✏️ Examples</div>${c.examples.map(x => `<div class="sn-ex" ${dir}>${escHtml(x)}</div>`).join('')}` : ''}
        ${c.homework ? `<div class="sn-h">📝 Homework</div><div class="sn-hw" ${dir}>${escHtml(c.homework)}</div>` : ''}
        ${c.remember ? `<div class="sn-rem" ${dir}>${escHtml(c.remember)}</div>` : ''}
      </div>
    </div>`;
  };
})();
