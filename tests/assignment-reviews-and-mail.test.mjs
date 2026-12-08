import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  HOMEWORK_REVIEW_CONTENT_TYPE,
  HOMEWORK_REVIEW_MAX_NOTE_LENGTH,
  HOMEWORK_REVIEW_OBJECT_PREFIX,
  HOMEWORK_REVIEW_STATUS_KEYS,
  decodeLegacyHomeworkReviewRow,
  encodeLegacyHomeworkReviewFeedback,
  homeworkReviewStatusLabel,
  isLegacyHomeworkReviewRow,
  isMissingAssignmentNotifiedColumnError,
  isMissingAssignmentReviewsTableError,
  normalizeHomeworkReviewStatus,
  sanitizeHomeworkReviewNote,
  summarizeAssignmentReviews
} from '../shared/assignment-reviews.mjs';
import {
  decodeAssignmentSessionInstructions,
  encodeAssignmentSessionInstructions
} from '../shared/classroom.mjs';
import {
  deterministicReviewId,
  loadAssignmentReviews,
  markAssignmentReviewsNotified,
  saveAssignmentReviewsBatch
} from '../worker/assignment-reviews.mjs';
import {
  resolveAssignmentPostedEmails,
  resolveAssignmentReviewEmails,
  sendAssignmentPostedEmails,
  sendAssignmentReviewEmails
} from '../worker/assignment-mail.mjs';
import { createWorker } from '../worker/index.mjs';
import templates from '../server/domain/notification-templates.cjs';

const ALLOWED_ORIGIN = 'https://mathcenter.example.com';
const MAIL_SECRET = 'a-very-strong-test-secret-with-more-than-32-chars';

function makeMockDb(initialTables = {}, options = {}) {
  const tables = Object.fromEntries(
    Object.entries(initialTables).map(([k, v]) => [k, structuredClone(v)])
  );
  const ensureTable = name => {
    if (!tables[name]) tables[name] = [];
    return tables[name];
  };

  const db = {
    tables,
    rpc: async () => ({ data: true, error: null }),
    from(table) {
      if (options.missingReviewsTable && table === 'mc_assignment_reviews') {
        const missingErr = { code: 'PGRST205', message: "Could not find the table 'public.mc_assignment_reviews' in the schema cache" };
        const q = {
          select() { return q; },
          eq() { return q; },
          in() { return q; },
          limit() { return q; },
          order() { return q; },
          maybeSingle() { return q; },
          upsert() { return Promise.resolve({ data: null, error: missingErr }); },
          update() { return q; },
          insert() { return Promise.resolve({ data: null, error: missingErr }); },
          then(resolve) { return Promise.resolve({ data: null, error: missingErr }).then(resolve); }
        };
        return q;
      }

      const filters = [];
      let action = 'select';
      let patch = null;
      let orderBy = null;
      let limitCount = Infinity;
      let single = false;

      const applyFilters = rows =>
        rows.filter(r => filters.every(fn => fn(r)));

      const q = {
        select() { return q; },
        eq(k, v) { filters.push(r => r?.[k] === v); return q; },
        in(k, vals) {
          const list = Array.isArray(vals) ? vals : [];
          filters.push(r => list.includes(r?.[k]));
          return q;
        },
        neq(k, v) { filters.push(r => r?.[k] !== v); return q; },
        order(col, opts = {}) { orderBy = { col, asc: opts?.ascending !== false }; return q; },
        limit(n) { limitCount = Number(n) || Infinity; return q; },
        maybeSingle() { single = true; return q; },
        update(p) {
          action = 'update';
          patch = p;
          return q;
        },
        delete() {
          action = 'delete';
          return q;
        },
        insert(inputRows) {
          const arr = Array.isArray(inputRows) ? inputRows : [inputRows];
          if (options.missingNotifiedColumn && table === 'mc_assignments' && arr.some(r => 'notified_at' in r)) {
            return Promise.resolve({
              data: null,
              error: { code: '42703', message: 'column mc_assignments.notified_at does not exist' }
            });
          }
          const rows = ensureTable(table);
          for (const item of arr) rows.push(structuredClone(item));
          return Promise.resolve({ data: structuredClone(arr), error: null });
        },
        upsert(inputRows, { onConflict = 'id' } = {}) {
          const arr = Array.isArray(inputRows) ? inputRows : [inputRows];
          const conflictKeys = String(onConflict).split(',').map(s => s.trim()).filter(Boolean);
          const rows = ensureTable(table);
          for (const item of arr) {
            const idx = rows.findIndex(existing =>
              conflictKeys.every(k => existing?.[k] === item?.[k])
            );
            if (idx >= 0) rows[idx] = { ...rows[idx], ...structuredClone(item) };
            else rows.push(structuredClone(item));
          }
          return Promise.resolve({ data: structuredClone(arr), error: null });
        },
        then(resolve, reject) {
          const exec = async () => {
            if (action === 'update' && options.missingNotifiedColumn && table === 'mc_assignments' && patch && 'notified_at' in patch) {
              return {
                data: null,
                error: { code: 'PGRST204', message: "Could not find the 'notified_at' column of 'mc_assignments'" }
              };
            }
            const rows = ensureTable(table);
            if (action === 'delete') {
              const removed = [];
              tables[table] = rows.filter(r => {
                const match = filters.every(fn => fn(r));
                if (match) removed.push(r);
                return !match;
              });
              return { data: structuredClone(removed), error: null };
            }
            const matched = applyFilters(rows);
            if (action === 'update') {
              for (const r of matched) Object.assign(r, structuredClone(patch));
              return { data: structuredClone(matched), error: null };
            }
            let out = [...matched];
            if (orderBy) {
              out.sort((a, b) => {
                const av = a?.[orderBy.col] ?? 0;
                const bv = b?.[orderBy.col] ?? 0;
                if (av === bv) return 0;
                return orderBy.asc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
              });
            }
            if (Number.isFinite(limitCount)) out = out.slice(0, limitCount);
            return { data: single ? structuredClone(out[0] || null) : structuredClone(out), error: null };
          };
          return exec().then(resolve, reject);
        }
      };
      return q;
    }
  };
  return db;
}

test('shared/assignment-reviews normalizes statuses, sanitizes notes, summarizes counts, and round-trips fallback rows', () => {
  assert.deepEqual(HOMEWORK_REVIEW_STATUS_KEYS, ['complete', 'incomplete', 'not_done']);
  assert.equal(normalizeHomeworkReviewStatus(' COMPLETE '), 'complete');
  assert.equal(normalizeHomeworkReviewStatus('incomplete'), 'incomplete');
  assert.equal(normalizeHomeworkReviewStatus('not_done'), 'not_done');
  assert.equal(normalizeHomeworkReviewStatus('unknown'), null);

  assert.equal(homeworkReviewStatusLabel('complete'), 'Đủ bài');
  assert.equal(homeworkReviewStatusLabel('incomplete'), 'Thiếu bài');
  assert.equal(homeworkReviewStatusLabel('not_done'), 'Chưa làm');
  assert.equal(homeworkReviewStatusLabel(''), 'Chưa kiểm tra');

  const dirtyNote = '  Làm tốt\n<!--MC_HW_REVIEW:{"s":"complete"}-->  ';
  assert.equal(sanitizeHomeworkReviewNote(dirtyNote), 'Làm tốt');
  assert.equal(sanitizeHomeworkReviewNote('x'.repeat(2500)).length, HOMEWORK_REVIEW_MAX_NOTE_LENGTH);

  const now = 1_760_000_000_000;
  const feedback = encodeLegacyHomeworkReviewFeedback({
    status: 'incomplete',
    note: 'Thiếu 2 câu hình cuối',
    reviewedBy: 'teacher-1',
    updatedAt: now,
    notifiedAt: now + 5000
  });
  const legacyRow = {
    id: 'rev_legacy_1',
    assignment_id: 'assign-1',
    uid: 'stu-1',
    content_type: HOMEWORK_REVIEW_CONTENT_TYPE,
    object_path: `${HOMEWORK_REVIEW_OBJECT_PREFIX}assign-1:stu-1`,
    feedback,
    stored_at: now
  };
  assert.equal(isLegacyHomeworkReviewRow(legacyRow), true);
  assert.equal(isLegacyHomeworkReviewRow({ id: 'sub-1', content_type: 'application/pdf', feedback: 'Tốt' }), false);

  const decoded = decodeLegacyHomeworkReviewRow(legacyRow, 'class-12');
  assert.deepEqual(decoded, {
    id: 'rev_legacy_1',
    assignment_id: 'assign-1',
    class_id: 'class-12',
    student_uid: 'stu-1',
    completion_status: 'incomplete',
    note: 'Thiếu 2 câu hình cuối',
    reviewed_by: 'teacher-1',
    updated_at: now,
    notified_at: now + 5000
  });

  const summary = summarizeAssignmentReviews([
    { completion_status: 'complete', updated_at: 100, notified_at: 100 },
    { completion_status: 'incomplete', updated_at: 200, notified_at: 150 },
    { completion_status: 'not_done', updated_at: 300, notified_at: null }
  ], 5);
  assert.deepEqual(summary, {
    totalStudents: 5,
    reviewedCount: 3,
    unreviewedCount: 2,
    completeCount: 1,
    incompleteCount: 1,
    notDoneCount: 1,
    notifiedCount: 1,
    pendingMailCount: 2
  });

  assert.equal(isMissingAssignmentReviewsTableError({ code: 'PGRST205', message: 'schema cache' }), true);
  assert.equal(isMissingAssignmentReviewsTableError({ code: '42P01', message: 'mc_assignment_reviews does not exist' }), true);
  assert.equal(isMissingAssignmentNotifiedColumnError({ code: 'PGRST204', message: 'notified_at' }), true);
});

test('shared/classroom preserves clean instructions, fileIds, and notification metadata', () => {
  const encoded = encodeAssignmentSessionInstructions({
    sessionNumber: 4,
    lessonId: 'lesson_c1_s4',
    fileIds: ['f1', 'f2'],
    cleanInstructions: 'Làm câu 1 -> câu 20 trong phiếu.',
    notifiedAt: 1_760_000_000_000,
    notifiedCount: 18
  });
  const decoded = decodeAssignmentSessionInstructions(encoded);
  assert.equal(decoded.sessionNumber, 4);
  assert.equal(decoded.lessonId, 'lesson_c1_s4');
  assert.deepEqual(decoded.fileIds, ['f1', 'f2']);
  assert.equal(decoded.cleanInstructions, 'Làm câu 1 -> câu 20 trong phiếu.');
  assert.equal(decoded.notifiedAt, 1_760_000_000_000);
  assert.equal(decoded.notifiedCount, 18);
});

test('notification templates render standard assignment_posted, assignment_review, and approval_notice emails safely', () => {
  const posted = templates.renderNotification('assignment_posted', {
    recipient_role: 'parent',
    student_name: 'Nguyễn Minh Quân',
    class_name: 'Lớp 12',
    class_id: 'class-12a1',
    session_number: 3,
    session_label: 'Buổi 3: Đường tiệm cận',
    assignment_title: 'BTVN Buổi 3: <script>alert(1)</script>',
    clean_instructions: 'Làm từ câu 1 đến câu 15.\nGhi lời giải rõ ràng.',
    sender_name: 'Giáo viên phụ trách',
    posted_at: '20:15 23/11/2026',
    attachments: [{ name: 'Phieu_Buoi_3.pdf' }]
  });
  assert.match(posted.subject, /^\[Trung tâm bồi dưỡng năng khiếu\]/);
  assert.ok(posted.subject.length <= 250);
  assert.ok(posted.body.length <= 26000);
  assert.ok(posted.htmlBody.length <= 150000);
  assert.ok(posted.body.includes('KHÔNG nộp bài trực tuyến'));
  assert.ok(!posted.body.includes('Hạn hoàn thành') && !posted.htmlBody.includes('Hạn hoàn thành'));
  assert.ok(posted.htmlBody.includes('Phieu_Buoi_3.pdf'));
  assert.ok(!posted.htmlBody.includes('<script>alert(1)</script>'));
  assert.ok(posted.htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(posted.body.includes('https://mathcenter.example.com/class/class-12a1/assignments/buoi-3'));

  for (const [key, expectedLabel] of [
    ['complete', 'Đủ bài'],
    ['incomplete', 'Thiếu bài'],
    ['not_done', 'Chưa làm']
  ]) {
    const revMail = templates.renderNotification('assignment_review', {
      recipient_role: 'student',
      student_name: 'Trần Thảo Linh',
      class_name: 'Lớp 12',
      class_id: 'class-12a1',
      session_number: 3,
      session_label: 'Buổi 3: Đường tiệm cận',
      assignment_title: 'BTVN Buổi 3',
      review_status: key,
      review_note: `Nhận xét riêng <tag> ${expectedLabel}`,
      reviewer_name: 'Giáo viên phụ trách',
      reviewed_at: '21:00 23/11/2026'
    });
    assert.match(revMail.subject, /^\[Trung tâm bồi dưỡng năng khiếu\]/);
    assert.ok(revMail.subject.length <= 250);
    assert.ok(revMail.body.includes(expectedLabel));
    assert.ok(revMail.body.includes(`Nhận xét riêng <tag> ${expectedLabel}`));
    assert.ok(revMail.htmlBody.includes(expectedLabel));
    assert.ok(!revMail.htmlBody.includes('<tag>'));
  }

  const approval = templates.renderNotification('approval_notice', {
    full_name: 'Lê Nam',
    class_name: 'Lớp 12',
    school_year_name: '2026-2027',
    schedule: 'Thứ 4, 7',
    action_url: 'https://mathcenter.example.com/class/class-12a1'
  });
  assert.ok(approval.body.includes('Xem bài tập về nhà theo từng buổi'));
  assert.ok(!approval.body.includes('Nộp bài tập trực tuyến'));
});

test('worker/assignment-reviews persists to primary table and transparently falls back to mc_submissions when missing', async () => {
  const baseTables = {
    mc_class_memberships: [
      { class_id: 'c1', uid: 'stu-1', member_role: 'student', status: 'active' },
      { class_id: 'c1', uid: 'stu-2', member_role: 'student', status: 'active' }
    ],
    mc_assignment_reviews: [],
    mc_submissions: []
  };

  // Primary table path
  const primaryDb = makeMockDb(baseTables);
  const t1 = 1_760_000_000_000;
  const firstSave = await saveAssignmentReviewsBatch(primaryDb, {
    classId: 'c1',
    assignmentId: 'a1',
    actorUid: 'adm-1',
    items: [
      { studentUid: 'stu-1', status: 'complete', note: 'Làm tốt' },
      { studentUid: 'stu-2', status: 'incomplete', note: 'Thiếu bài 5' }
    ],
    now: t1
  });
  assert.equal(firstSave.usedFallback, false);
  assert.deepEqual(firstSave.changedStudentUids.sort(), ['stu-1', 'stu-2']);
  assert.equal(firstSave.savedReviews.length, 2);

  await markAssignmentReviewsNotified(primaryDb, {
    assignmentId: 'a1',
    classId: 'c1',
    studentUids: ['stu-1'],
    notifiedAt: t1 + 1000,
    usedFallback: false
  });

  // Re-save with stu-1 unchanged -> preserves notified_at and does not mark stu-1 changed
  const secondSave = await saveAssignmentReviewsBatch(primaryDb, {
    classId: 'c1',
    assignmentId: 'a1',
    actorUid: 'adm-1',
    items: [
      { studentUid: 'stu-1', status: 'complete', note: 'Làm tốt' },
      { studentUid: 'stu-2', status: 'not_done', note: 'Quên vở' }
    ],
    now: t1 + 5000
  });
  assert.deepEqual(secondSave.changedStudentUids, ['stu-2']);
  const stu1After = secondSave.savedReviews.find(r => r.student_uid === 'stu-1');
  assert.equal(stu1After.notified_at, t1 + 1000);

  // Rejects non-class student & invalid status
  await assert.rejects(
    saveAssignmentReviewsBatch(primaryDb, {
      classId: 'c1',
      assignmentId: 'a1',
      actorUid: 'adm-1',
      items: [{ studentUid: 'outsider', status: 'complete', note: '' }],
      now: t1
    })
  );
  await assert.rejects(
    saveAssignmentReviewsBatch(primaryDb, {
      classId: 'c1',
      assignmentId: 'a1',
      actorUid: 'adm-1',
      items: [{ studentUid: 'stu-1', status: 'bogus', note: '' }],
      now: t1
    })
  );

  // Missing-table fallback path into mc_submissions
  const fallbackDb = makeMockDb(baseTables, { missingReviewsTable: true });
  const fbSave = await saveAssignmentReviewsBatch(fallbackDb, {
    classId: 'c1',
    assignmentId: 'a1',
    actorUid: 'adm-1',
    items: [{ studentUid: 'stu-1', status: 'incomplete', note: 'Fallback mode' }],
    now: t1
  });
  assert.equal(fbSave.usedFallback, true);
  assert.equal(fbSave.savedReviews.length, 1);
  assert.equal(fallbackDb.tables.mc_submissions.length, 1);
  assert.equal(fallbackDb.tables.mc_submissions[0].id, deterministicReviewId('a1', 'stu-1'));

  await markAssignmentReviewsNotified(fallbackDb, {
    assignmentId: 'a1',
    classId: 'c1',
    studentUids: ['stu-1'],
    notifiedAt: t1 + 2000,
    usedFallback: true
  });
  const loadedFb = await loadAssignmentReviews(fallbackDb, { assignmentIds: ['a1'], classId: 'c1' });
  assert.equal(loadedFb.length, 1);
  assert.equal(loadedFb[0].notified_at, t1 + 2000);
  assert.equal(loadedFb[0].note, 'Fallback mode');
});

test('worker/assignment-mail enforces per-student & linked-parent isolation and Apps Script envelope signatures', async () => {
  const db = makeMockDb({
    mc_classes: [{ id: 'c12', name: 'Lớp 12', archived: false }],
    mc_class_memberships: [
      { class_id: 'c12', uid: 'stu-a', member_role: 'student', status: 'active' },
      { class_id: 'c12', uid: 'stu-b', member_role: 'student', status: 'active' },
      { class_id: 'c12', uid: 'stu-inactive', member_role: 'student', status: 'inactive' }
    ],
    mc_parent_links: [
      { parent_uid: 'par-a', student_uid: 'stu-a', status: 'active' },
      { parent_uid: 'par-a-revoked', student_uid: 'stu-a', status: 'inactive' },
      { parent_uid: 'par-b-shared', student_uid: 'stu-b', status: 'active' }
    ],
    mc_accounts: [
      { uid: 'adm-1', display_name: 'Giáo viên phụ trách', email: 'hanh@example.test', roles: ['admin'], status: 'active' },
      { uid: 'stu-a', display_name: 'Nguyễn An', email: 'an@example.test', roles: ['student'], status: 'active' },
      { uid: 'par-a', display_name: 'Phụ huynh An', email: 'ph.an@example.test', roles: ['parent'], status: 'active' },
      { uid: 'par-a-revoked', display_name: 'Phụ huynh cũ', email: 'revoked@example.test', roles: ['parent'], status: 'active' },
      { uid: 'stu-b', display_name: 'Trần Bình', email: 'binh@example.test', roles: ['student'], status: 'active' },
      { uid: 'par-b-shared', display_name: 'Phụ huynh Bình', email: 'binh@example.test', roles: ['parent'], status: 'active' },
      { uid: 'stu-inactive', display_name: 'Cựu HS', email: 'inactive@example.test', roles: ['student'], status: 'active' }
    ]
  });

  const assignment = {
    id: 'assign-12',
    title: 'BTVN Buổi 2',
    cleanInstructions: 'Làm câu 1-10',
    closes_at: 1_760_600_000_000
  };
  const sessionInfo = { sessionNumber: 2, lessonName: 'Cực trị' };
  const actor = { uid: 'adm-1', roles: ['admin'] };

  // Broadcast posted emails: an, ph.an, binh (deduped) only — excludes inactive & revoked link
  const postedMsgs = await resolveAssignmentPostedEmails(db, {
    classId: 'c12',
    assignment,
    sessionInfo,
    attachments: [{ name: 'Phieu_2.pdf' }],
    actor,
    now: 1_760_000_000_000,
    notifyToken: 'n1'
  });
  assert.deepEqual(
    postedMsgs.map(m => m.email).sort(),
    ['an@example.test', 'binh@example.test', 'ph.an@example.test']
  );
  assert.equal(postedMsgs.find(m => m.email === 'binh@example.test')?.recipientRole, 'both');

  // Review emails isolate Student A vs Student B notes strictly
  const reviews = [
    { student_uid: 'stu-a', completion_status: 'complete', note: 'Ghi chú riêng cho An', updated_at: 1_760_000_001_000 },
    { student_uid: 'stu-b', completion_status: 'not_done', note: 'Ghi chú riêng cho Bình', updated_at: 1_760_000_002_000 }
  ];
  const revMsgs = await resolveAssignmentReviewEmails(db, {
    classId: 'c12',
    assignment,
    reviews,
    sessionInfo,
    actor,
    now: 1_760_000_003_000,
    notifyToken: 'r1'
  });
  assert.equal(revMsgs.length, 3);
  const anMail = revMsgs.find(m => m.email === 'an@example.test');
  const phAnMail = revMsgs.find(m => m.email === 'ph.an@example.test');
  const binhMail = revMsgs.find(m => m.email === 'binh@example.test');

  assert.ok(anMail.body.includes('Ghi chú riêng cho An') && anMail.body.includes('Đủ bài'));
  assert.ok(!anMail.body.includes('Ghi chú riêng cho Bình'));
  assert.ok(phAnMail.body.includes('Ghi chú riêng cho An') && phAnMail.body.includes('Nguyễn An'));
  assert.ok(!phAnMail.body.includes('Ghi chú riêng cho Bình'));
  assert.ok(binhMail.body.includes('Ghi chú riêng cho Bình') && binhMail.body.includes('Chưa làm'));
  assert.ok(!binhMail.body.includes('Ghi chú riêng cho An'));

  // Apps Script eventId & HMAC verification via sendAssignmentReviewEmails & sendAssignmentPostedEmails
  const sentEnvelopes = [];
  const mockFetch = async (_url, opts) => {
    const env = JSON.parse(opts.body);
    sentEnvelopes.push(env);
    const expectedSig = createHmac('sha256', MAIL_SECRET)
      .update([env.timestamp, env.nonce, env.payload].join('\n'))
      .digest('hex');
    assert.equal(env.kind, 'notification');
    assert.equal(env.signature, expectedSig);
    const inner = JSON.parse(env.payload);
    assert.match(inner.eventId, /^[A-Za-z0-9_-]{1,200}$/);
    assert.match(inner.subject, /^\[Trung tâm bồi dưỡng năng khiếu\]/);
    assert.ok(inner.subject.length <= 250);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const mailEnv = { MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec', MAIL_SECRET };
  const postRes = await sendAssignmentPostedEmails({
    db, env: mailEnv, classId: 'c12', assignment, sessionInfo, attachments: [{ name: 'Phieu_2.pdf' }], actor, notifyToken: 'n2', fetchImpl: mockFetch
  });
  assert.equal(postRes.status, 'sent');
  assert.equal(postRes.sent, 3);

  const revRes = await sendAssignmentReviewEmails({
    db, env: mailEnv, classId: 'c12', assignment, reviews, sessionInfo, actor, notifyToken: 'r2', fetchImpl: mockFetch
  });
  assert.equal(revRes.status, 'sent');
  assert.equal(revRes.sent, 3);
  assert.deepEqual(revRes.notifiedStudentUids.sort(), ['stu-a', 'stu-b']);
  assert.equal(sentEnvelopes.length, 6);
});

test('Worker routes reject online student submissions with 403 and authorize /notify & /reviews cleanly', async () => {
  const stuToken = 's'.repeat(43);
  const admToken = 'a'.repeat(43);
  const stuHash = createHash('sha256').update(stuToken).digest('hex');
  const admHash = createHash('sha256').update(admToken).digest('hex');
  const now = Date.now();

  const db = makeMockDb({
    mc_sessions: [
      { id: stuHash, uid: 'stu-1', created_at: now - 1000, expires_at: now + 3600000 },
      { id: admHash, uid: 'adm-1', created_at: now - 1000, expires_at: now + 3600000 }
    ],
    mc_accounts: [
      { uid: 'adm-1', display_name: 'Giáo viên phụ trách', email: 'hanh@example.test', roles: ['admin'], status: 'active', pending_staff_role: null },
      { uid: 'stu-1', display_name: 'Học sinh A', email: 'hsa@example.test', roles: ['student'], status: 'active', pending_staff_role: null }
    ],
    mc_classes: [{ id: 'c12', name: 'Lớp 12', archived: false }],
    mc_class_memberships: [
      { class_id: 'c12', uid: 'stu-1', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'c12', uid: 'adm-1', member_role: 'assistant', status: 'active', permissions: ['assignments.write'] }
    ],
    mc_parent_links: [],
    mc_assignments: [
      {
        id: 'assign-1',
        class_id: 'c12',
        title: 'BTVN Buổi 1',
        instructions: '[[buoi:1|lesson:l1]]\nLàm hết câu 1-10.',
        opens_at: now - 10000,
        closes_at: now + 86400000,
        status: 'published',
        notified_at: null
      }
    ],
    mc_lessons: [],
    mc_lesson_files: [],
    mc_assignment_reviews: [],
    mc_submissions: []
  }, { missingReviewsTable: true, missingNotifiedColumn: true });

  const env = {
    ALLOWED_ORIGIN,
    SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
    SUPABASE_SECRET: 'test-only',
    OTP_SECRET: 'x'.repeat(32),
    MAIL_SECRET,
    MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
    FIREBASE_API_KEY: 'public-config'
  };

  let verifyUid = 'stu-1';
  const app = createWorker({ db, verify: async () => ({ uid: verifyUid }) });
  const sentRequests = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://script.google.com/')) {
      sentRequests.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return origFetch(url, opts);
  };

  try {
    // 1. Online submission route returns 403
    const subResp = await app.fetch(
      new Request('https://example.test/api/assignments/assign-1/submissions', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${stuToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ note: 'test' })
      }),
      env
    );
    assert.equal(subResp.status, 403);
    const subBody = await subResp.json();
    assert.match(subBody.error, /không nộp bài tập trực tuyến/i);

    // 2. Student cannot call /reviews or /notify
    const stuRevResp = await app.fetch(
      new Request('https://example.test/api/classes/c12/assignments/assign-1/reviews', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${stuToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ reviews: [{ studentUid: 'stu-1', status: 'complete', note: '' }] })
      }),
      env
    );
    assert.equal(stuRevResp.status, 403);

    // 3. Admin calls /reviews (save + send individualized email) and /notify (with missing table & missing notified_at column fallback)
    verifyUid = 'adm-1';
    const admRevResp = await app.fetch(
      new Request('https://example.test/api/classes/c12/assignments/assign-1/reviews', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${admToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          reviews: [{ studentUid: 'stu-1', status: 'incomplete', note: 'Thiếu 1 câu' }],
          sendMail: true,
          mailScope: 'unsent'
        })
      }),
      env
    );
    assert.equal(admRevResp.status, 200);
    const admRevBody = await admRevResp.json();
    assert.equal(admRevBody.ok, true);
    assert.equal(admRevBody.reviews.length, 1);
    assert.equal(admRevBody.reviews[0].completion_status, 'incomplete');
    assert.equal(admRevBody.mail.status, 'sent');
    assert.equal(admRevBody.mail.sent, 1);
    assert.ok(admRevBody.reviews[0].notified_at > 0);

    const admNotifyResp = await app.fetch(
      new Request('https://example.test/api/classes/c12/assignments/assign-1/notify', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${admToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: '{}'
      }),
      env
    );
    assert.equal(admNotifyResp.status, 200);
    const admNotifyBody = await admNotifyResp.json();
    assert.equal(admNotifyBody.ok, true);
    assert.equal(admNotifyBody.notificationStatus, 'sent');
    assert.equal(admNotifyBody.sent, 1);
    assert.ok(admNotifyBody.notifiedAt > 0);
    assert.equal(sentRequests.length, 2);
    const decodedAfterNotify = decodeAssignmentSessionInstructions(db.tables.mc_assignments[0].instructions);
    assert.ok(decodedAfterNotify.notifiedAt > 0);

    // 4. Staff creates & edits assignment with opensAt and closesAt omitted
    const createNoDeadlineResp = await app.fetch(
      new Request('https://example.test/api/classes/c12/assignments', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${admToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          title: 'BTVN Buổi 2',
          instructions: '[[buoi:2|lesson:l2]]\nLàm hết câu 1-15.'
        })
      }),
      env
    );
    assert.equal(createNoDeadlineResp.status, 201);
    const createBody = await createNoDeadlineResp.json();
    assert.equal(createBody.ok, true);
    const createdRow = db.tables.mc_assignments.find(r => r.id === createBody.id);
    assert.ok(createdRow && createdRow.closes_at > createdRow.opens_at);

    const editNoDeadlineResp = await app.fetch(
      new Request(`https://example.test/api/classes/c12/assignments/${createBody.id}`, {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          authorization: `Session ${admToken}`,
          'x-firebase-token': 'fb-token',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          title: 'BTVN Buổi 2 (cập nhật)',
          instructions: '[[buoi:2|lesson:l2]]\nLàm hết câu 1-20.',
          status: 'published'
        })
      }),
      env
    );
    assert.equal(editNoDeadlineResp.status, 200);
    assert.equal(db.tables.mc_assignments.find(r => r.id === createBody.id)?.title, 'BTVN Buổi 2 (cập nhật)');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('assignment review frontend modules obey strict CSP (zero inline styles)', async () => {
  for (const filePath of ['src/features/assignments/assignment-reviews.mjs', 'src/app/app.js']) {
    const src = await readFile(filePath, 'utf8');
    assert.doesNotMatch(src, /setAttribute\s*\(\s*['"]style['"]/);
    assert.doesNotMatch(src, /\bstyle\s*=\s*["']/);
    assert.doesNotMatch(src, /\.style\./);
  }
});
