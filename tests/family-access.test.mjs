import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createSupabaseRepository } from '../worker/supabase-repository.mjs';
import { business } from '../worker/business.mjs';
import { readOverviewDashboard } from '../worker/overview.mjs';
import { createPracticeHandler } from '../worker/practice-handler.mjs';

const require = createRequire(import.meta.url);
const { encodeLegacySubmissionFeedback } = require('../shared/submission-metadata.mjs');

function createFamilyDb() {
  const now = Date.parse('2026-11-20T09:00:00Z');
  const tables = {
    mc_accounts: [
      { uid: 'parent-1', display_name: 'Phụ huynh Lan', email: 'lan@example.test', contact_phone: '0901112233', status: 'active', roles: ['parent'], created_at: '2026-09-01T00:00:00Z' },
      { uid: 'child-1', display_name: 'Con Một', email: 'c1@example.test', status: 'active', roles: ['student'], student_code: 'HS001', created_at: '2026-09-01T00:00:00Z' },
      { uid: 'child-2', display_name: 'Con Hai', email: 'c2@example.test', status: 'active', roles: ['student'], student_code: 'HS002', created_at: '2026-09-01T00:00:00Z' },
      { uid: 'teacher-a', display_name: 'Giáo viên phụ trách', email: 'gv@example.test', status: 'active', roles: ['teacher'] }
    ],
    mc_parent_links: [
      { parent_uid: 'parent-1', student_uid: 'child-1', status: 'active' },
      { parent_uid: 'parent-1', student_uid: 'child-2', status: 'active' }
    ],
    mc_classes: [
      { id: 'class-a', name: 'Lớp 9A', school_year_id: 'y26', archived: false, schedule: '' },
      { id: 'class-b', name: 'Lớp 12A', school_year_id: 'y26', archived: false, schedule: '' },
      { id: 'class-c', name: 'Lớp 9B', school_year_id: 'y26', archived: false, schedule: '' }
    ],
    mc_class_memberships: [
      { class_id: 'class-a', uid: 'child-1', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'class-b', uid: 'child-2', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'class-a', uid: 'teacher-a', member_role: 'teacher', status: 'active', permissions: [] }
    ],
    mc_assignments: [
      { id: 'asg-a', class_id: 'class-a', title: 'BTVN Lớp A', instructions: '', status: 'published', opens_at: now - 10000, closes_at: now + 86400000 },
      { id: 'asg-b', class_id: 'class-b', title: 'BTVN Lớp B', instructions: '', status: 'published', opens_at: now - 10000, closes_at: now + 86400000 }
    ],
    mc_submissions: [
      {
        id: 'sub-c1-a',
        assignment_id: 'asg-a',
        uid: 'child-1',
        status: 'stored',
        created_at: now - 5000,
        stored_at: now - 5000,
        content_type: 'application/pdf',
        file_size: 4,
        object_path: 'drive:drv-c1-a',
        feedback: encodeLegacySubmissionFeedback({ feedback: 'Tốt ở lớp A', note: '', files: [{ name: 'bai.pdf', contentType: 'application/pdf', size: 4, objectPath: 'drive:drv-c1-a' }] })
      },
      {
        id: 'sub-c2-b',
        assignment_id: 'asg-b',
        uid: 'child-2',
        status: 'stored',
        created_at: now - 4000,
        stored_at: now - 4000,
        content_type: 'application/pdf',
        file_size: 4,
        object_path: 'drive:drv-c2-b',
        feedback: encodeLegacySubmissionFeedback({ feedback: 'Tốt ở lớp B', note: '', files: [{ name: 'bai2.pdf', contentType: 'application/pdf', size: 4, objectPath: 'drive:drv-c2-b' }] })
      }
    ],
    mc_exams: [
      { id: 'ex-a', class_id: 'class-a', title: 'Đề lớp A', status: 'published', opens_at: now - 10000, closes_at: now + 10000, results_at: now - 1000, solutions_at: now - 1000, exam_type: 'class', questions: [] }
    ],
    mc_practice_attempts: [
      { id: 'att-c1-aaaaaaaaaaaa', exam_id: 'ex-a', uid: 'child-1', submitted_at: now - 2000, score: 9, max_score: 10, results: [{ id: 'q1', correct: true }], status: 'submitted' },
      { id: 'att-c2-bbbbbbbbbbbb', exam_id: 'ex-a', uid: 'child-2', submitted_at: now - 2000, score: 5, max_score: 10, results: [{ id: 'q1', correct: false }], status: 'submitted' }
    ],
    mc_attendance: [],
    mc_lessons: [],
    mc_lesson_files: [],
    mc_notices: [],
    mc_notice_files: [],
    mc_notice_reads: [],
    mc_messages: [],
    mc_forum_posts: [],
    mc_forum_comments: [],
    mc_enrollment_requests: []
  };

  const db = {
    tables,
    from(table) {
      let rows = [...(tables[table] || [])];
      const filters = [];
      let singleMode = null;
      const q = {
        select() { return q; },
        eq(col, val) { filters.push(r => r?.[col] === val); return q; },
        in(col, vals) { filters.push(r => (vals || []).includes(r?.[col])); return q; },
        contains(col, vals) { filters.push(r => Array.isArray(r?.[col]) && (vals || []).every(v => r[col].includes(v))); return q; },
        gte(col, val) { filters.push(r => r?.[col] != null && r[col] >= val); return q; },
        or() { return q; },
        order() { return q; },
        limit(n) { rows = rows.slice(0, n); return q; },
        maybeSingle() { singleMode = 'maybeSingle'; return q; },
        single() { singleMode = 'single'; return q; },
        then(resolve, reject) {
          const matched = rows.filter(r => filters.every(fn => fn(r)));
          return Promise.resolve({
            data: singleMode ? matched[0] || null : matched,
            error: null
          }).then(resolve, reject);
        }
      };
      return q;
    }
  };

  const openDrive = async () => ({
    async download({ id }) {
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 });
    }
  });

  const practiceRepo = {
    async getExam(examId) {
      const e = tables.mc_exams.find(x => x.id === examId);
      return e ? { id: e.id, classId: e.class_id, status: e.status, opensAt: e.opens_at, closesAt: e.closes_at, resultsAt: e.results_at, solutionsAt: e.solutions_at, questions: e.questions } : null;
    },
    async saveAttemptOnce() { return true; },
    async getAttempt(attemptId) {
      const a = tables.mc_practice_attempts.find(x => x.id === attemptId);
      return a ? { attemptId: a.id, examId: a.exam_id, uid: a.uid, submittedAt: a.submitted_at, score: a.score, max: a.max_score, results: a.results } : null;
    }
  };

  return { now, tables, db, openDrive, practiceRepo };
}

test('family access preserves history across class transfers and revokes immediately on unlink, disable, or role change', async () => {
  const { now, tables, db, openDrive, practiceRepo } = createFamilyDb();
  const repo = createSupabaseRepository(db);
  const parentTok = 'p'.repeat(43);
  const practiceHandle = createPracticeHandler({
    auth: { authenticate: async tok => (tok === parentTok ? { uid: 'parent-1' } : null) },
    accounts: repo,
    repository: practiceRepo,
    clock: () => now
  });

  // 1. Trạng thái liên kết bình thường với 2 con ở 2 lớp khác nhau
  let parentActor = await repo.actor('parent-1');
  assert.deepEqual(parentActor.linkedStudentIds, ['child-1', 'child-2']);

  const prof1 = await (await business(new Request('https://test/api/profile'), '/api/profile', { db, actor: parentActor, env: {} })).json();
  assert.deepEqual(prof1.linked_students.map(s => s.uid), ['child-1', 'child-2']);

  const wsA1 = await (await business(new Request('https://test/api/classes/class-a/workspace'), '/api/classes/class-a/workspace', { db, actor: parentActor, env: {} })).json();
  assert.deepEqual(wsA1.submissions.map(s => s.uid), ['child-1']);

  const fileRes1 = await business(new Request('https://test/api/submissions/sub-c1-a/file'), '/api/submissions/sub-c1-a/file', { db, actor: parentActor, env: {}, openDrive });
  assert.equal(fileRes1.status, 200);

  const pracRes1 = await practiceHandle(new Request('https://test/api/exams/ex-a/attempts/att-c1-aaaaaaaaaaaa', { headers: { authorization: `Session ${parentTok}` } }), { examId: 'ex-a', attemptId: 'att-c1-aaaaaaaaaaaa', action: 'result' });
  assert.equal(pracRes1.status, 200);
  assert.equal((await pracRes1.json()).score, 9);

  // 2. Con 1 chuyển từ lớp A sang lớp C (A -> inactive, C -> active, liên kết vẫn active): vẫn xem được lịch sử lớp A
  tables.mc_class_memberships.find(m => m.uid === 'child-1' && m.class_id === 'class-a').status = 'inactive';
  tables.mc_class_memberships.push({ class_id: 'class-c', uid: 'child-1', member_role: 'student', status: 'active', permissions: [] });
  parentActor = await repo.actor('parent-1');
  const classesAfterMove = await repo.classesFor(parentActor);
  assert.deepEqual(classesAfterMove.map(c => c.id).sort(), ['class-b', 'class-c']);

  const ovAfterMove = await readOverviewDashboard(db, parentActor, classesAfterMove, { viewRole: 'parent', now });
  assert.ok(ovAfterMove.dashboard.recentFeedback.some(f => f.assignmentId === 'asg-a'));
  assert.ok(ovAfterMove.dashboard.recentPractice.some(p => p.attemptId === 'att-c1-aaaaaaaaaaaa'));

  const fileAfterMove = await business(new Request('https://test/api/submissions/sub-c1-a/file'), '/api/submissions/sub-c1-a/file', { db, actor: parentActor, env: {}, openDrive });
  assert.equal(fileAfterMove.status, 200);

  const pracAfterMove = await practiceHandle(new Request('https://test/api/exams/ex-a/attempts/att-c1-aaaaaaaaaaaa', { headers: { authorization: `Session ${parentTok}` } }), { examId: 'ex-a', attemptId: 'att-c1-aaaaaaaaaaaa', action: 'result' });
  assert.equal(pracAfterMove.status, 200);
  assert.equal((await pracAfterMove.json()).score, 9);

  // 3. Ngắt liên kết với Con 1: mất toàn bộ quyền với Con 1, vẫn giữ quyền với Con 2
  tables.mc_parent_links.find(l => l.student_uid === 'child-1').status = 'inactive';
  parentActor = await repo.actor('parent-1');
  assert.deepEqual(parentActor.linkedStudentIds, ['child-2']);

  const profUnlinked = await (await business(new Request('https://test/api/profile'), '/api/profile', { db, actor: parentActor, env: {} })).json();
  assert.deepEqual(profUnlinked.linked_students.map(s => s.uid), ['child-2']);

  const classesUnlinked = await repo.classesFor(parentActor);
  assert.deepEqual(classesUnlinked.map(c => c.id), ['class-b']);
  const ovUnlinked = await readOverviewDashboard(db, parentActor, classesUnlinked, { viewRole: 'parent', now });
  assert.equal(ovUnlinked.dashboard.children.length, 1);
  assert.equal(ovUnlinked.dashboard.children[0].uid, 'child-2');
  assert.ok(!ovUnlinked.dashboard.recentFeedback.some(f => f.assignmentId === 'asg-a'));
  assert.ok(!ovUnlinked.dashboard.recentPractice.some(p => p.attemptId === 'att-c1-aaaaaaaaaaaa'));

  await assert.rejects(
    business(new Request('https://test/api/classes/class-a/workspace'), '/api/classes/class-a/workspace', { db, actor: parentActor, env: {} }),
    e => e.status === 403
  );
  await assert.rejects(
    business(new Request('https://test/api/submissions/sub-c1-a/file'), '/api/submissions/sub-c1-a/file', { db, actor: parentActor, env: {}, openDrive }),
    e => e.status === 403
  );
  const pracUnlinked = await practiceHandle(new Request('https://test/api/exams/ex-a/attempts/att-c1-aaaaaaaaaaaa', { headers: { authorization: `Session ${parentTok}` } }), { examId: 'ex-a', attemptId: 'att-c1-aaaaaaaaaaaa', action: 'result' });
  assert.equal(pracUnlinked.status, 400);

  // Con 2 vẫn xem được bình thường
  const fileC2 = await business(new Request('https://test/api/submissions/sub-c2-b/file'), '/api/submissions/sub-c2-b/file', { db, actor: parentActor, env: {}, openDrive });
  assert.equal(fileC2.status, 200);

  // 4. Khôi phục liên kết nhưng khóa Con 1 hoặc gỡ vai trò student của Con 1 -> mất quyền xem Con 1 ngay
  tables.mc_parent_links.find(l => l.student_uid === 'child-1').status = 'active';
  tables.mc_accounts.find(a => a.uid === 'child-1').status = 'disabled';
  parentActor = await repo.actor('parent-1');
  assert.deepEqual(parentActor.linkedStudentIds, ['child-2']);

  tables.mc_accounts.find(a => a.uid === 'child-1').status = 'active';
  tables.mc_accounts.find(a => a.uid === 'child-1').roles = [];
  parentActor = await repo.actor('parent-1');
  assert.deepEqual(parentActor.linkedStudentIds, ['child-2']);

  // Khôi phục lại Con 1 cho chiều kiểm tra tiếp theo
  tables.mc_accounts.find(a => a.uid === 'child-1').roles = ['student'];

  // 5. Khóa phụ huynh hoặc gỡ vai trò parent -> /api/profile của Con 1 ngừng trả SĐT/email của phụ huynh
  const child1Actor = await repo.actor('child-1');
  const childProfBefore = await (await business(new Request('https://test/api/profile'), '/api/profile', { db, actor: child1Actor, env: {} })).json();
  assert.equal(childProfBefore.linked_parents.length, 1);
  assert.equal(childProfBefore.linked_parents[0].contact_phone, '0901112233');

  tables.mc_accounts.find(a => a.uid === 'parent-1').roles = [];
  const childProfAfterRoleRemoved = await (await business(new Request('https://test/api/profile'), '/api/profile', { db, actor: child1Actor, env: {} })).json();
  assert.equal(childProfAfterRoleRemoved.linked_parents.length, 0);

  tables.mc_accounts.find(a => a.uid === 'parent-1').roles = ['parent'];
  tables.mc_accounts.find(a => a.uid === 'parent-1').status = 'disabled';
  const childProfAfterDisabled = await (await business(new Request('https://test/api/profile'), '/api/profile', { db, actor: child1Actor, env: {} })).json();
  assert.equal(childProfAfterDisabled.linked_parents.length, 0);
});
