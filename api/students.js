import { admin } from './_lib/supabase.js';
import { handler, HttpError, authenticate, requireRoles, requirePerm, tenantFor, logActivity } from './_lib/auth.js';
import { cleanEmail, cleanName, cleanText, generatePassword, findUserByEmail, phoneKey } from './_lib/util.js';
import { assertCanAddStudent } from './_lib/subscription.js';
import { createStudentAccount } from './_lib/students.js';
import { lookOf, LOOK_COLS } from './_lib/space-look.js';
import { sendEmail, signInEmailChanged, progressReport, loginUrlFor } from './_lib/email.js';
import { sendPasswordInvite } from './_lib/invite.js';

// Everything a teacher does to a student account. Creating an auth user,
// setting a password and deleting an account all need the service-role
// key, which ignores row-level security — so every branch here starts
// from `tenantFor` and checks the student really is theirs.
export default handler(async (req, res) => {
  const { profile } = await authenticate(req);
  requireRoles(profile, ['teacher', 'assistant', 'owner']);
  requirePerm(profile, 'students');

  const body = req.body || {};
  const teacherId = tenantFor(profile, body.teacher_id);
  const action = body.action || 'create';

  switch (action) {
    case 'create':         return createStudent(res, profile, teacherId, body, req);
    case 'update':         return updateStudent(res, profile, teacherId, body, req);
    case 'reset_password': return resetPassword(res, profile, teacherId, body, req);
    // Named for what it does now rather than what it did. The old name
    // still answers, because a teacher with the page open in another tab
    // should not meet "unknown action" mid-class.
    case 'send_invite':
    case 'remind_password': return remindPassword(res, profile, teacherId, body, req);
    case 'email_progress': return emailProgress(res, profile, teacherId, body, req);
    case 'set_active':     return setActive(res, profile, teacherId, body);
    case 'delete':         return deleteStudent(res, profile, teacherId, body);
    default: throw new HttpError(400, 'Unknown action.');
  }
});

// ── Create ────────────────────────────────────────────────────────
async function createStudent(res, actor, teacherId, body, req) {
  const fullName = cleanName(body.full_name, 'Student name');
  const email    = cleanEmail(body.email);
  const phone    = cleanText(body.phone, { max: 40 });
  const parentPhone = cleanText(body.parent_phone, { max: 40 });

  // A parent's details are required on a student a teacher types in, the
  // same as on one who registers themselves. A finished test's mark goes
  // to that address (api/result-email.js), and a teacher chasing
  // attendance cannot do it through a teenager's phone.
  //
  // Required here rather than inside createStudentAccount(), which the
  // batch-invite approval also calls: registrations taken before this
  // was asked for have no parent details, and refusing them would strand
  // a queue the teacher cannot empty any other way.
  if (!parentPhone) throw new HttpError(400, 'A parent’s phone number is required.');
  if (!body.parent_email) throw new HttpError(400, 'A parent’s email address is required.');
  const parentEmail = cleanEmail(body.parent_email);

  const courseIds = Array.isArray(body.course_ids) ? body.course_ids.filter(Boolean) : [];
  // { course_id: group_id } for the courses where a group was chosen.
  const groupIds = (body.group_ids && typeof body.group_ids === 'object') ? body.group_ids : {};

  // The plan check, the tenant checks on the courses named, the account,
  // the enrolments, the rollback and the welcome email all live in
  // _lib/students.js, because approving a registration from a batch
  // invite link has to do exactly the same things.
  let made;
  try {
    made = await createStudentAccount({
      teacherId, fullName, email, phone, parentPhone, parentEmail, courseIds, groupIds,
      createdBy: actor.id, req,
    });
  } catch (err) {
    // Already a student in another of this teacher's subjects (same
    // group): one account, so this subject is added to it.
    const attached = err?.status === 409 ? await attachExisting(teacherId, email, courseIds, groupIds) : null;
    if (!attached) throw err;
    await logActivity(teacherId, actor, 'student_added', `${attached.full_name} <${email}> (already in another subject)`);
    return res.status(200).json({ student_id: attached.id, email, added_to_existing: true, email_sent: false });
  }

  await logActivity(teacherId, actor, 'student_created', `${fullName} <${email}>`);

  // A link to set a password, not a password. There is nothing here for
  // the teacher to read out, write down or forget to delete.
  return res.status(200).json({
    student_id: made.studentId, email: made.email, invite_url: made.inviteUrl,
    email_sent: made.emailSent, email_error: made.emailError,
  });
}

async function attachExisting(teacherId, email, courseIds, groupIds) {
  const user = await findUserByEmail(admin, email);
  if (!user) return null;
  const { data: prof } = await admin.from('profiles').select('id, full_name, role, teacher_id').eq('id', user.id).maybeSingle();
  if (!prof || prof.role !== 'student' || !prof.teacher_id) return null;
  const { groupIds: sameGroup, addStudentSpace } = await import('./_lib/spaces.js');
  if (prof.teacher_id !== teacherId && !(await sameGroup(teacherId)).includes(prof.teacher_id)) return null;
  const { assertCoursesAndGroups } = await import('./_lib/students.js');
  await assertCoursesAndGroups(teacherId, courseIds, groupIds);
  if (prof.teacher_id !== teacherId) await addStudentSpace(prof.id, prof.teacher_id, teacherId);
  const rows = courseIds.map(course_id => ({ teacher_id: teacherId, student_id: prof.id, course_id, group_id: groupIds[course_id] || null }));
  const { error } = await admin.from('enrollments').upsert(rows, { onConflict: 'student_id,course_id', ignoreDuplicates: true });
  if (error) throw new HttpError(500, 'Could not enrol them. Please try again.');
  return prof;
}

// ── Update ────────────────────────────────────────────────────────
// Everything about a student that a teacher can correct. The details
// on the profile go through plainly; the sign-in email is the one that
// has to move in two places at once, so it is written first and put
// back if the profile write then fails.
async function updateStudent(res, actor, teacherId, body, req) {
  const student = await getStudent(body.student_id, teacherId);

  const patch = {};
  const changed = [];

  if (body.full_name !== undefined) {
    const name = cleanName(body.full_name, 'Student name');
    if (name !== student.full_name) { patch.full_name = name; changed.push('name'); }
  }

  // Both of these are "or clear it": a phone number that was typed wrong
  // has to be removable, not only replaceable. cleanText returns null for
  // an empty string, which is exactly that.
  for (const [field, label, max] of [['phone', 'phone', 40], ['parent_phone', 'parent phone', 40]]) {
    if (body[field] === undefined) continue;
    const value = cleanText(body[field], { max });
    if (value !== (student[field] || null)) { patch[field] = value; changed.push(label); }
  }

  if (body.parent_email !== undefined) {
    const raw = String(body.parent_email || '').trim();
    const value = raw ? cleanEmail(raw) : null;
    if (value !== (student.parent_email || null)) { patch.parent_email = value; changed.push('parent email'); }
  }

  let emailChange = null;
  if (body.email !== undefined) {
    const email = cleanEmail(body.email);
    if (email !== (student.email || '').toLowerCase()) {
      const existing = await findUserByEmail(admin, email);
      if (existing && existing.id !== student.id) {
        throw new HttpError(409, 'An account already exists for that email address.');
      }
      emailChange = { from: student.email, to: email };
      patch.email = email;
      changed.push('sign-in email');
    }
  }

  if (!changed.length) return res.status(200).json({ ok: true, changed: [] });

  // The sign-in is the write that can be refused for a reason no check
  // here can see, so it goes first and nothing else happens if it fails.
  if (emailChange) {
    const { error } = await admin.auth.admin.updateUserById(student.id, {
      email: emailChange.to,
      email_confirm: true,
    });
    if (error) throw new HttpError(400, error.message || 'Could not change that sign-in email.');
  }

  const { error } = await admin.from('profiles').update(patch).eq('id', student.id);
  if (error) {
    // A sign-in that has moved on without the profile is the worst of
    // the states to be left in: the student would be told to use an
    // address their teacher cannot see. Put it back.
    if (emailChange) {
      try {
        await admin.auth.admin.updateUserById(student.id, { email: emailChange.from, email_confirm: true });
      } catch (_) { /* reported either way */ }
    }
    throw new HttpError(500, 'Could not update that student. Nothing was changed.');
  }

  await logActivity(teacherId, actor, 'student_updated', `${patch.full_name || student.full_name} · ${changed.join(', ')}`);

  // Only a changed sign-in address is worth a message — the student has
  // to know what to type next time. A corrected phone number is not news.
  let mail = { sent: false };
  if (emailChange) {
    const { data: space } = await admin.from('teachers').select(`slug, ${LOOK_COLS}`).eq('id', teacherId).maybeSingle();
    mail = await sendEmail({
      to: emailChange.to,
      toName: patch.full_name || student.full_name,
      ...signInEmailChanged({
        name: patch.full_name || student.full_name,
        oldEmail: emailChange.from,
        newEmail: emailChange.to,
        spaceName: space?.display_name || null,
        look: await lookOf(admin, space || {}),
        loginUrl: loginUrlFor(req, space?.slug),
      }),
    });
  }

  return res.status(200).json({ ok: true, changed, email_sent: mail.sent });
}

// ── Let them back in ──────────────────────────────────────────────
// What used to be "reset password" and hand over a new one. It sends a
// link instead, because a password a teacher can read out is a password
// somebody else knows — and because the student choosing it themselves
// is the only version of this where nobody but them ever has it.
//
// The old password stops working the moment this is done, not when the
// link is used. A teacher pressing this is usually doing it because
// somebody should not be getting in.
async function resetPassword(res, actor, teacherId, body, req) {
  const student = await getStudent(body.student_id, teacherId);

  const { error } = await admin.auth.admin.updateUserById(student.id, { password: generatePassword(32) });
  if (error) throw new HttpError(500, 'Could not reset that password. Please try again.');

  await admin.from('profiles').update({ must_change_pw: true }).eq('id', student.id);
  await logActivity(teacherId, actor, 'student_password_reset', student.full_name);

  const { data: space } = await admin
    .from('teachers').select(LOOK_COLS).eq('id', teacherId).maybeSingle();

  const invite = await sendPasswordInvite({
    student, teacherId, createdBy: actor.id,
    spaceName: space?.display_name || null, look: await lookOf(admin, space), req, kind: 'reset',
  });

  return res.status(200).json({
    email: student.email, invite_url: invite.url, expires_at: invite.expiresAt,
    email_sent: invite.emailSent, email_error: invite.emailError,
    sent_to: invite.sentTo || null, via_parent: !!invite.viaParent,
  });
}

// ── Send them a link to set their own password ────────────────────
// For everybody who has not got round to it: the students created
// before links existed, still signing in with what they were handed,
// and anyone whose first link went unopened.
//
// Takes one student or a whole list, because the question a teacher
// actually asks is "who still has not done this?" and the answer is
// usually several names at once. One student who cannot be sent one —
// already done, no address, a mail provider refusing — does not stop
// the rest.
async function remindPassword(res, actor, teacherId, body, req) {
  // One named student is answered strictly: a student who is not theirs
  // is a 403, exactly as it is everywhere else in this file. A list is
  // answered leniently, because one bad id in sixty must not throw the
  // other fifty-nine away.
  const bulk = Array.isArray(body.student_ids);
  const ids = bulk
    ? body.student_ids.filter(Boolean).slice(0, 200)
    : [body.student_id].filter(Boolean);
  if (!ids.length) throw new HttpError(400, 'No student was named.');

  const { data: space } = await admin
    .from('teachers').select(LOOK_COLS).eq('id', teacherId).maybeSingle();
  const spaceName = space?.display_name || null;
  const look = await lookOf(admin, space);

  const sent = [];
  const skipped = [];
  // Only meaningful when one student was named, where it is the link the
  // teacher will hand over themselves.
  let lastUrl = null;
  // Whose inbox it reached, when it was not the student's own.
  const viaParent = [];

  for (const id of ids) {
    let student;
    try {
      student = await getStudent(id, teacherId);
    } catch (err) {
      if (!bulk) throw err;
      skipped.push({ name: 'A student', why: err.message });
      continue;
    }

    if (!student.must_change_pw) {
      skipped.push({ name: student.full_name, why: 'has already chosen their own password' });
      continue;
    }
    if (!student.email) {
      skipped.push({ name: student.full_name, why: 'has no email address on file' });
      continue;
    }

    // Issued whether or not the email lands: a link that could not be
    // emailed is still a link the teacher can send on WhatsApp, and the
    // single-student caller gets it back to do exactly that.
    const invite = await sendPasswordInvite({
      student, teacherId, createdBy: actor.id, spaceName, look, req, kind: 'welcome',
    });
    lastUrl = invite.url;

    if (invite.emailSent) {
      sent.push(student.full_name);
      if (invite.viaParent) viaParent.push(student.full_name);
    } else {
      skipped.push({ name: student.full_name, why: invite.emailError || 'the email could not be sent' });
    }
  }

  if (sent.length) {
    await logActivity(teacherId, actor, 'student_invite_sent',
      sent.length === 1 ? sent[0] : `${sent.length} students`);
  }

  return res.status(200).json({
    sent: sent.length, skipped,
    via_parent: viaParent.length,
    invite_url: bulk ? null : lastUrl,
  });
}

// ── Send a parent where their child stands ────────────────────────
// The numbers are read here, not taken from the page that asked. A
// report is the one email a parent will act on, and "the browser said
// so" is not good enough for a mark somebody will be asked about at
// home.
//
// A retake replaces an earlier try, the same rule the portals score
// by: a student is credited with their best mark on each test, so one
// bad first attempt never becomes the story a parent is told.
async function emailProgress(res, actor, teacherId, body, req) {
  const student = await getStudent(body.student_id, teacherId);

  const to = (student.parent_email || '').trim();
  if (!to) {
    throw new HttpError(400,
      `There is no parent email on ${student.full_name}'s account. Add one and try again.`);
  }

  const [attempts, tests, completions, enrolments, space] = await Promise.all([
    admin.from('test_attempts').select('test_id, percentage, score, max_score, passed, completed_at')
      .eq('teacher_id', teacherId).eq('student_id', student.id).not('completed_at', 'is', null),
    admin.from('practice_tests').select('id, title').eq('teacher_id', teacherId),
    admin.from('lesson_completions').select('lesson_id')
      .eq('teacher_id', teacherId).eq('student_id', student.id),
    admin.from('enrollments').select('course_id').eq('teacher_id', teacherId).eq('student_id', student.id),
    admin.from('teachers').select(`contact_email, ${LOOK_COLS}`).eq('id', teacherId).maybeSingle(),
  ]);

  const titles = new Map((tests.data || []).map(t => [t.id, t.title]));

  // Best per test, then averaged across tests.
  const best = new Map();
  (attempts.data || []).forEach(a => {
    const p = parseFloat(a.percentage);
    if (Number.isNaN(p)) return;
    const cur = best.get(a.test_id);
    if (!cur || p > parseFloat(cur.percentage)) best.set(a.test_id, a);
  });
  const bests = [...best.values()];
  // Shown as marks, not percentages: the best attempts added up, and the
  // single best one as its own 18/20.
  const counted = bests.filter(a => a.score != null && a.max_score != null);
  const top = bests.reduce((a, b) => (!a || parseFloat(b.percentage) > parseFloat(a.percentage) ? b : a), null);

  // Only what a student could actually have watched: a unit their
  // teacher has not released yet is not something they are behind on.
  const courseIds = (enrolments.data || []).map(e => e.course_id).filter(Boolean);
  let lessonsTotal = 0;
  if (courseIds.length) {
    const { data: open } = await admin
      .from('lessons').select('id, modules!inner(id, course_id, is_done, open_at)')
      .eq('teacher_id', teacherId).in('modules.course_id', courseIds);
    const now = Date.now();
    lessonsTotal = (open || []).filter(l =>
      l.modules?.is_done && (!l.modules.open_at || new Date(l.modules.open_at).getTime() <= now)).length;
  }

  const recent = (attempts.data || [])
    .slice().sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at))
    .slice(0, 5)
    .map(a => ({
      title: titles.get(a.test_id) || 'A test',
      score: a.score,
      maxScore: a.max_score,
      passed: !!a.passed,
    }));

  const mail = await sendEmail({
    to,
    ...progressReport({
      studentName: student.full_name,
      spaceName: space.data?.display_name || null,
      look: await lookOf(admin, space.data),
      teacherEmail: space.data?.contact_email || null,
      stats: {
        testsTaken: bests.length,
        totalScore: counted.length ? counted.reduce((s, a) => s + Number(a.score), 0) : null,
        totalMax: counted.length ? counted.reduce((s, a) => s + Number(a.max_score), 0) : null,
        bestScore: top?.score ?? null,
        bestMax: top?.max_score ?? null,
        lessonsDone: (completions.data || []).length,
        lessonsTotal,
      },
      recent,
    }),
  });

  if (mail.sent) await logActivity(teacherId, actor, 'progress_emailed', `${student.full_name} → ${to}`);

  return res.status(200).json({ sent: mail.sent, to, error: mail.error || null });
}

// ── Activate / deactivate ─────────────────────────────────────────
async function setActive(res, actor, teacherId, body) {
  const student = await getStudent(body.student_id, teacherId);
  const active = body.is_active !== false;

  // Switching someone back on takes up a place on the plan again, so it
  // goes through the same check as creating them.
  if (active && !student.is_active) await assertCanAddStudent(teacherId);

  const { error } = await admin.from('profiles').update({ is_active: active }).eq('id', student.id);
  if (error) throw new HttpError(500, 'Could not update that student.');

  // Supabase keeps issuing tokens to a banned user until the current one
  // expires; the portal's own is_active check is what closes the gap.
  await logActivity(teacherId, actor, active ? 'student_activated' : 'student_deactivated', student.full_name);
  return res.status(200).json({ ok: true, is_active: active });
}

// ── Delete ────────────────────────────────────────────────────────
async function deleteStudent(res, actor, teacherId, body) {
  const student = await getStudent(body.student_id, teacherId);

  // A student in other subjects too keeps their account: only this
  // space's enrolments go, and they leave this space's lists.
  const { removeStudentFromSpace } = await import('./_lib/spaces.js');
  if (await removeStudentFromSpace(student, teacherId)) {
    await logActivity(teacherId, actor, 'student_removed', `${student.full_name} <${student.email}> (kept their other subjects)`);
    return res.status(200).json({ ok: true, removed_from_space: true });
  }

  // Everything that would refuse them if they came back.
  //
  // Found BEFORE the account goes, because deleting it nulls the
  // registration's student_id and the link back is lost — and matched
  // on all three things the door checks, not just the address: a
  // student who registered with one email and a number, then had the
  // email corrected, is held by the number alone.
  //
  // Their registration row survives the account by design (SET NULL,
  // not CASCADE), and while it stands at anything but 'rejected' it
  // holds that email and that number inside the register-once indexes.
  // 'rejected' is the status both indexes exclude, which is what
  // releases them. The row itself is kept: it is the record that they
  // came in through a link at all.
  // One `.eq()` per thing rather than one `.or()` built by hand: an
  // address with a comma in it turns a filter string into two more
  // conditions, and the values here come out of a row somebody typed.
  // Same reason api/join.js compares in JavaScript rather than in a
  // filter.
  const emailKey = (student.email || '').trim().toLowerCase();
  const keys = [phoneKey(student.phone), phoneKey(student.parent_phone)].filter(Boolean);

  const base = () => admin.from('student_registrations').select('id')
    .eq('teacher_id', teacherId).neq('status', 'rejected');

  const found = await Promise.all([
    base().eq('student_id', student.id),
    ...(emailKey ? [base().eq('email_key', emailKey)] : []),
    ...keys.map(k => base().eq('phone_key', k)),
  ]);

  const held = [...new Set(found.flatMap(r => (r.data || []).map(x => x.id)))]
    .map(id => ({ id }));

  // Deleting the auth user cascades to the profile and everything hanging
  // off it — results included. Teachers reach for this expecting
  // "remove from my list", so the portal asks for the student's name to be
  // typed first, and offers deactivating instead.
  const { error } = await admin.auth.admin.deleteUser(student.id);
  if (error) throw new HttpError(500, 'Could not delete that account.');

  if (held.length) {
    await admin.from('student_registrations')
      .update({
        status: 'rejected',
        review_note: 'Their account was deleted, so this registration was released.',
        reviewed_by: actor.id,
        reviewed_at: new Date().toISOString(),
      })
      .in('id', held.map(r => r.id));
  }

  await logActivity(teacherId, actor, 'student_deleted', `${student.full_name} <${student.email}>`);
  return res.status(200).json({ ok: true, released: held.length });
}

// ── Shared ────────────────────────────────────────────────────────
// The tenant check that makes a service-role write safe: a student id
// from another teacher's space is a 403, not a silent edit.
async function getStudent(studentId, teacherId) {
  if (!studentId) throw new HttpError(400, 'No student was named.');
  const { data, error } = await admin
    .from('profiles').select('id, full_name, email, role, teacher_id, is_active, phone, parent_phone, parent_email, must_change_pw')
    .eq('id', studentId).single();
  if (error || !data) throw new HttpError(404, 'That student no longer exists.');
  if (data.teacher_id !== teacherId) {
    // In this space as well as another (student_spaces), and the account
    // happens to be sitting in the other one right now.
    const { studentInSpace } = await import('./_lib/spaces.js');
    if (!(await studentInSpace(data, teacherId))) throw new HttpError(403, 'That student is not in your space.');
  }
  if (data.role !== 'student') throw new HttpError(400, 'That account is not a student.');
  return data;
}
