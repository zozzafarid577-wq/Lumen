import { admin } from './_lib/supabase.js';
import { handler, HttpError, authenticate, requireRoles } from './_lib/auth.js';
import { sendEmail } from './_lib/email.js';
import { lookOf, spaceLook, LOOK_COLS } from './_lib/space-look.js';
import { emailFrame, reportBits } from './_lib/email-frame.js';
import { telegramSend, resultText, ownLink } from './_lib/telegram.js';

// Telling a parent how their child did, on the day.
//
// The attempt itself is written by the browser under row-level security,
// so this is asked for by the browser too — but nothing here is taken on
// the browser's word. The caller names a test; the server finds THEIR
// newest finished attempt at it, reads the mark out of the database, and
// sends that. A student cannot email their parent a score they did not
// get, or a score belonging to somebody else.
//
// parent_emailed_at is what stops it going twice. A refreshed results
// page, or the retry that follows a dropped connection, asks again — and
// gets a quiet "already sent".

export default handler(async (req, res) => {
  const { profile } = await authenticate(req);
  requireRoles(profile, ['student']);

  const testId = String(req.body?.test_id || '');
  if (!testId) throw new HttpError(400, 'Which test?');

  // Their own attempt, chosen by the server. `student_id` comes from the
  // session, never from the request.
  const { data: attempt, error } = await admin.from('test_attempts')
    .select('id, test_id, percentage, score, max_score, passed, completed_at')
    .eq('student_id', profile.id)
    .eq('test_id', testId)
    .not('completed_at', 'is', null)
    .is('parent_emailed_at', null)
    .order('completed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // No such column means migration v9 has not been run. That is a
  // missing feature, not a failed test — the mark itself is safe.
  if (error) {
    console.warn('result-email lookup failed:', error.message);
    return res.status(200).json({ sent: false, why: 'unavailable' });
  }
  if (!attempt) return res.status(200).json({ sent: false, why: 'already-sent-or-none' });

  const [{ data: student }, { data: test }, { data: teacher }] = await Promise.all([
    admin.from('profiles').select('full_name, parent_email').eq('id', profile.id).single(),
    admin.from('practice_tests').select('title, passing_score_pct').eq('id', testId).single(),
    admin.from('teachers').select(LOOK_COLS).eq('id', profile.teacher_id).maybeSingle(),
  ]);

  // The mark as marks — 18/20 — which is how Lumen shows every score.
  const shown = attempt.score != null && attempt.max_score != null
    ? `${attempt.score}/${attempt.max_score}`
    : `${Math.round(parseFloat(attempt.percentage) || 0)}%`;

  // Parents linked on Telegram hear too, email or not (the bot is on
  // Cloudflare: api/_lib/telegram.js). The key makes it go once only.
  const telegram = await telegramSend([{ student_id: profile.id, key: `tg-result:${attempt.id}`, html: resultText({
    student: student.full_name, test: test?.title || 'a test', shown,
    passed: attempt.passed, passMark: test?.passing_score_pct, space: teacher?.display_name || '',
  }) }]);
  const tgOut = () => (telegram ? { telegram } : {});

  const to = (student?.parent_email || '').trim();
  if (!to) return res.status(200).json({ sent: false, ...tgOut(), why: 'no-parent-email' });
  const telegramLink = await ownLink((req.headers?.authorization || '').replace(/^Bearer\s+/i, ''));
  const look = await lookOf(admin, teacher) || spaceLook({});
  const mail = await sendEmail({
    to, fromName: look.name,
    subject: `${student.full_name} — ${test?.title || 'test'} — ${shown}`,
    html: resultEmail({
      student: student.full_name,
      test: test?.title || 'a test',
      shown,
      score: attempt.score,
      maxScore: attempt.max_score,
      passed: attempt.passed,
      passMark: test?.passing_score_pct,
      look,
      when: attempt.completed_at,
      telegramLink,
    }),
  });

  // Stamped only on a send that worked, so a provider having a bad
  // afternoon does not cost the parent the result altogether — the next
  // attempt at this test will carry it.
  if (mail.sent) {
    await admin.from('test_attempts')
      .update({ parent_emailed_at: new Date().toISOString() }).eq('id', attempt.id);
  } else {
    console.warn('result email not sent:', mail.error);
  }

  return res.status(200).json({ sent: mail.sent, ...tgOut() });
});

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function resultEmail({ student, test, shown, score, maxScore, passed, passMark, look, when, telegramLink = null }) {
  const colour = passed ? '#147A57' : '#C62F45';
  const date = when ? new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const { INK_2, MUTED, SOFT, LINE, HEAD_FONT } = reportBits;
  return emailFrame({
    space: look,
    heading: `${student}'s result`,
    body: `
          <p style="margin:0 0 20px;color:${MUTED};font-size:14px;line-height:1.5">${esc(test)}${date ? ` · ${esc(date)}` : ''}</p>
          <div style="text-align:center;background:${SOFT};border:1px solid ${LINE};border-radius:14px;padding:22px">
            <div style="font-family:${HEAD_FONT};font-size:42px;font-weight:600;line-height:1;color:${colour}">${esc(shown)}</div>
            <div style="margin-top:8px;font-size:14px;line-height:1.5;color:${INK_2}">
              ${passed ? 'Passed' : 'Did not pass'}${passMark != null ? ` (pass mark ${esc(passMark)}%)` : ''}
            </div>
          </div>
          <p style="margin:22px 0 0;color:${INK_2};font-size:14px;line-height:1.6">
            This is an automatic message sent when a test is finished. Please reply to your
            teacher directly if you would like to talk about it.
          </p>${telegramLink ? `
          <p style="margin:14px 0 0;font-size:14px;line-height:1.6">
            <a href="${esc(telegramLink)}" style="color:#6A4BC2;font-weight:600">Get ${esc(student)}'s results on Telegram</a> — free, press Start once.
          </p>` : ''}`,
  });
}
