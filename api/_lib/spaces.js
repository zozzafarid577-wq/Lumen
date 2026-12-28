import { admin } from './supabase.js';
import { HttpError } from './auth.js';

// One teacher, several subjects. Each subject is its own space — its own
// students, courses, tests and brand — but they hang off one main space
// (teachers.group_id, supabase-migration-v25.sql):
//
//   - one plan: the main space's subscription covers them all, and its
//     student places are shared across every subject;
//   - one sign-in: the teacher's account sits in whichever subject they
//     are working in (profiles.teacher_id and the token's teacher_id),
//     and switching moves it. Everything that reads "this space's data"
//     keeps reading one space, so nothing about the tenant line changes.
//
// A space with no group_id is a main space, alone or with subjects under it.

export const mainOf = (space) => space?.group_id || space?.id || null;

export async function getSpace(id) {
  const { data } = await admin.from('teachers').select('id, group_id, slug, display_name, subject, is_active, logo_url, branding').eq('id', id).maybeSingle();
  return data || null;
}

// Every space in the group `teacherId` belongs to, main space first.
export async function groupSpaces(teacherId) {
  const space = await getSpace(teacherId);
  if (!space) return [];
  const mainId = mainOf(space);
  const main = mainId === space.id ? space : await getSpace(mainId);
  // Two plain reads rather than one .or(): a filter string built from ids
  // is one more thing to get wrong.
  const { data, error } = await admin.from('teachers')
    .select('id, group_id, slug, display_name, subject, is_active, logo_url, branding').eq('group_id', mainId);
  if (error) throw new HttpError(500, 'Could not load the subjects in this space.');
  const subjects = (Array.isArray(data) ? data : []).filter(x => x.id !== mainId)
    .sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
  return [main || space, ...subjects];
}

export async function groupIds(teacherId) {
  const spaces = await groupSpaces(teacherId);
  return spaces.length ? spaces.map(s => s.id) : [teacherId];
}

// The teacher account of a group, wherever it is sitting at the moment.
export async function groupTeacher(teacherId) {
  const ids = await groupIds(teacherId);
  const { data } = await admin.from('profiles').select('id, full_name, email, phone, role, teacher_id')
    .in('teacher_id', ids).eq('role', 'teacher').limit(1);
  return (Array.isArray(data) ? data[0] : data) || null;
}

// Moves the teacher's sign-in to another subject of the same group. The
// profile and the token are written together; the browser refreshes its
// session afterwards so the new teacher_id is in the token it sends.
export async function switchSpace(profile, targetId) {
  if (profile.role === 'student') return switchStudentSpace(profile, targetId);
  if (profile.role !== 'teacher') throw new HttpError(403, 'Only the teacher can switch subjects.');
  if (!targetId) throw new HttpError(400, 'Choose a subject to switch to.');
  if (targetId === profile.teacher_id) return { teacher_id: targetId, unchanged: true };
  const ids = await groupIds(profile.teacher_id);
  if (!ids.includes(targetId)) throw new HttpError(403, 'That subject is not one of yours.');
  const target = await getSpace(targetId);
  if (!target?.is_active) throw new HttpError(403, 'That subject is paused. Contact Lumen to switch it back on.');

  const { error: aErr } = await admin.auth.admin.updateUserById(profile.id, {
    app_metadata: { role: 'teacher', teacher_id: targetId },
  });
  if (aErr) throw new HttpError(500, 'Could not switch subject. Please try again.');
  // profiles.teacher_id is guarded by a trigger; this function is the one
  // way past it, and only within the teacher's own group (migration v26).
  const { error: pErr } = await admin.rpc('move_teacher_within_group', { p_user: profile.id, p_target: targetId });
  if (pErr) {
    await admin.auth.admin.updateUserById(profile.id, { app_metadata: { role: 'teacher', teacher_id: profile.teacher_id } });
    throw new HttpError(500, 'Could not switch subject. Please try again.');
  }
  return { teacher_id: targetId };
}

// ── Students in more than one subject ──────────────────────────────
// A student account sits in one space at a time, like the teacher's
// (profiles.teacher_id and the token's teacher_id), so every student page
// keeps reading one space. student_spaces (supabase-migration-v29.sql)
// lists every space the account belongs to; the student picks one after
// signing in and can switch from the sidebar. Their enrolments, marks and
// homework already carry each space's own teacher_id, so nothing moves
// when they switch. A space's staff see the student in their lists
// whichever space the account is sitting in.

// Every space this student belongs to that is open, the one they are in
// first. Missing table (migration not run yet) = just the current one.
export async function studentSpaces(profile) {
  const ids = [profile.teacher_id];
  const { data, error } = await admin.from('student_spaces').select('teacher_id').eq('student_id', profile.id);
  if (!error) (data || []).forEach(r => { if (r.teacher_id && !ids.includes(r.teacher_id)) ids.push(r.teacher_id); });
  const { data: rows } = await admin.from('teachers')
    .select('id, display_name, subject, is_active, logo_url, branding').in('id', ids);
  const byId = new Map((rows || []).map(r => [r.id, r]));
  return ids.map(id => byId.get(id)).filter(t => t && t.is_active);
}

// Puts a student into another space as well as the one they are in. Both
// rows are written, so the space they started in keeps them after they
// switch away from it.
export async function addStudentSpace(studentId, currentTeacherId, newTeacherId) {
  const rows = [...new Set([currentTeacherId, newTeacherId].filter(Boolean))]
    .map(teacher_id => ({ student_id: studentId, teacher_id }));
  const { error } = await admin.from('student_spaces').upsert(rows, { onConflict: 'student_id,teacher_id', ignoreDuplicates: true });
  if (error) {
    console.error('student_spaces write failed:', error);
    throw new HttpError(500, 'Could not add this course to your account. Please try again.');
  }
}

// Is this student one of this space's, wherever the account is sitting?
export async function studentInSpace(student, teacherId) {
  if (!student || !teacherId) return false;
  if (student.teacher_id === teacherId) return true;
  const { data } = await admin.from('student_spaces').select('student_id')
    .eq('student_id', student.id).eq('teacher_id', teacherId).limit(1);
  return !!(data && data.length);
}

// The ids of students who belong to this space but whose account is
// sitting in another one right now. Lists of "this space's students"
// add these to the rows whose teacher_id is the space.
export async function awayStudentIds(teacherId) {
  const { data, error } = await admin.from('student_spaces').select('student_id').eq('teacher_id', teacherId);
  if (error || !data?.length) return [];
  const ids = [...new Set(data.map(r => r.student_id))];
  const { data: here } = await admin.from('profiles').select('id').in('id', ids).eq('teacher_id', teacherId);
  const home = new Set((here || []).map(r => r.id));
  return ids.filter(id => !home.has(id));
}

// Moves the student's sign-in to another of their spaces.
export async function moveStudent(studentId, fromId, targetId) {
  const { error: aErr } = await admin.auth.admin.updateUserById(studentId, {
    app_metadata: { role: 'student', teacher_id: targetId },
  });
  if (aErr) throw new HttpError(500, 'Could not switch subject. Please try again.');
  const { error: pErr } = await admin.rpc('move_student_between_spaces', { p_user: studentId, p_target: targetId });
  if (pErr) {
    await admin.auth.admin.updateUserById(studentId, { app_metadata: { role: 'student', teacher_id: fromId } });
    throw new HttpError(500, 'Could not switch subject. Please try again.');
  }
}

async function switchStudentSpace(profile, targetId) {
  if (!targetId) throw new HttpError(400, 'Choose a subject to switch to.');
  if (targetId === profile.teacher_id) return { teacher_id: targetId, unchanged: true };
  const spaces = await studentSpaces(profile);
  if (!spaces.some(s => s.id === targetId)) throw new HttpError(403, 'That subject is not one of yours.');
  await moveStudent(profile.id, profile.teacher_id, targetId);
  return { teacher_id: targetId };
}

// Takes a student out of one space only, when they are in others too.
// Their enrolments there go; their account, marks elsewhere and sign-in
// stay. If the account is sitting in that space it moves to another.
// Returns false when this is the student's only space (the caller then
// deletes the account as before).
export async function removeStudentFromSpace(student, teacherId) {
  const spaces = (await studentSpaces(student)).map(s => s.id);
  const { data: all } = await admin.from('student_spaces').select('teacher_id').eq('student_id', student.id);
  const ids = [...new Set([student.teacher_id, ...(all || []).map(r => r.teacher_id)])];
  const others = ids.filter(id => id !== teacherId);
  if (!others.length) return false;
  if (student.teacher_id === teacherId) {
    const to = others.find(id => spaces.includes(id)) || others[0];
    await moveStudent(student.id, teacherId, to);
  }
  await admin.from('enrollments').delete().eq('student_id', student.id).eq('teacher_id', teacherId);
  await admin.from('student_spaces').delete().eq('student_id', student.id).eq('teacher_id', teacherId);
  return true;
}
