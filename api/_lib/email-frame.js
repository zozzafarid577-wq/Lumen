// How every Lumen email looks: the colours, the one button, and the frame
// round the words. What each email says is in email.js, and in the files
// that send the reports.

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// One layout behind every message, so a Lumen email is recognisable
// before a word of it is read.
//
// Written the way email has to be written rather than the way the site
// is: tables for structure and styles inline. The web fonts are a bonus
// for the mail programs that load them; the rest fall back to their own.
const BRAND = '#7C5CD6';
const INK = '#2A2344';
const INK_2 = '#4A4466';
const MUTED = '#6F6888';
const LINE = '#E9E5F2';
const SOFT = '#F8F6FE';
const FONT = 'Inter,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif';
const HEAD_FONT = "'Bricolage Grotesque',-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif";
const HEADER_IMG = 'https://lumenlearn.site/assets/email/header.png';

// The one button an email has: the website's yellow, with dark words.
export const buttonHtml = (url, label) => `<a href="${esc(url)}" style="display:inline-block;background-color:#FFD23F;color:${INK};font-family:${HEAD_FONT};font-size:16px;font-weight:600;text-decoration:none;padding:14px 28px;border-radius:10px">${esc(label)}</a>`;

// The frame round every Lumen email: the pencil line with the logo on it,
// then a white card. The header is a picture; a mail program that blocks
// pictures shows the word "lumen" on flat lilac instead, never a gap.
// `eyebrow` is the small line over the heading; `body` and `footer` are
// HTML, already escaped.
//
// With `space` (space-look.js) it is a teacher's email to a student or a
// parent: their picture and name at the top, and no Lumen anywhere.
const AVATAR_IMG = (key) => `https://lumenlearn.site/assets/email/avatars/${key}.png`;
const tint = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k).toString(16).padStart(2, '0')).join('');
function spaceHeader(space) {
  const pic = space.logo
    ? `<img src="${esc(space.logo)}" height="48" alt="" style="display:block;border:0;height:48px;width:auto;max-width:150px;border-radius:12px">`
    : `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${space.color}" style="background-color:${space.color};border-radius:14px;width:48px;height:48px;line-height:0"><img src="${AVATAR_IMG(space.avatar)}" width="48" height="48" alt="" style="display:block;border:0;width:48px;height:48px"></td></tr></table>`;
  return `<tr><td bgcolor="${tint(space.color, 0.14)}" style="background-color:${tint(space.color, 0.14)};padding:20px 30px">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-right:14px">${pic}</td>
            <td style="font-family:${HEAD_FONT};font-size:19px;line-height:1.25;font-weight:600;color:${INK}">${esc(space.name)}${space.subject ? `<div style="font-family:${FONT};font-size:13px;font-weight:400;color:${INK_2}">${esc(space.subject)}</div>` : ''}</td>
          </tr></table>
        </td></tr>`;
}

export function emailFrame({ width = 520, eyebrow = '', heading, body, footer = '', space = null }) {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600&amp;family=Inter:wght@400;600;700&amp;display=swap">
</head>
<body style="margin:0;padding:0;background:${SOFT}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SOFT};padding:28px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${width}px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;overflow:hidden;font-family:${FONT}">
        ${space ? spaceHeader(space) : `<tr><td bgcolor="#E4D8FF" style="background-color:#E4D8FF;padding:0;line-height:0">
          <img src="${HEADER_IMG}" width="${width}" alt="lumen" style="display:block;border:0;width:100%;height:auto;font-family:${HEAD_FONT};font-size:28px;line-height:80px;font-weight:700;color:${INK};text-align:center">
        </td></tr>`}
        <tr><td style="padding:28px 30px 32px">
          ${eyebrow ? `<div style="margin:0 0 6px;font-size:13px;line-height:1.4;font-weight:600;color:${BRAND}">${esc(eyebrow)}</div>` : ''}
          <h1 style="margin:0 0 10px;font-family:${HEAD_FONT};font-size:23px;line-height:1.25;font-weight:600;color:${INK}">${esc(heading)}</h1>
${body}
        </td></tr>
      </table>
      <p style="max-width:${width}px;margin:16px auto 0;font-size:12px;line-height:1.6;color:${MUTED};font-family:${FONT};text-align:center">${footer ? footer + '<br>' : ''}${space ? esc([space.name, space.subject].filter(Boolean).join(' · ')) : 'Lumen · Educate with Excellence'}</p>
    </td></tr>
  </table>
</body></html>`;
}

// Small pieces the two reports share.
export const reportBits = {
  esc, BRAND, INK, INK_2, MUTED, LINE, SOFT, HEAD_FONT,
  pill: (text, tone) => {
    const c = tone === 'bad' ? ['#FDECEA', '#B42318'] : tone === 'good' ? ['#E7F4EF', '#1F7A4D'] : ['#F1ECFD', '#4A4466'];
    return `<span style="display:inline-block;background:${c[0]};color:${c[1]};font-size:12px;font-weight:700;padding:3px 9px;border-radius:9999px;white-space:nowrap">${esc(text)}</span>`;
  },
};
