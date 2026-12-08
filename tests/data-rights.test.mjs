import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DATA_RIGHTS_TYPES,
  DATA_RIGHTS_STATUS_LABELS,
  formatRequestCode,
  buildExportFilename,
  validateDataRightsInput
} from '../shared/data-rights.mjs';
import { handleDataRightsRoutes } from '../worker/data-rights.mjs';
import { business } from '../worker/business.mjs';
import templates from '../server/domain/notification-templates.cjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function createMockDb({ hasPrimaryTable = true, failHardDeleteAccount = false, initial = {} } = {}) {
  const tables = {
    mc_accounts: initial.mc_accounts || [
      {
        uid: 'student-1',
        display_name: 'Nguyễn Minh Quân',
        email: 'quan@student.vn',
        contact_phone: '0912345678',
        student_code: 'MC101',
        status: 'active',
        roles: ['student'],
        created_at: '2026-10-01T00:00:00Z'
      },
      {
        uid: 'parent-1',
        display_name: 'Nguyễn Thị Mai',
        email: 'mai@parent.vn',
        contact_phone: '0987654321',
        student_code: null,
        status: 'active',
        roles: ['parent'],
        created_at: '2026-10-02T00:00:00Z'
      },
      {
        uid: 'admin-1',
        display_name: 'Giáo viên phụ trách',
        email: 'admin@example.com',
        contact_phone: '',
        student_code: null,
        status: 'active',
        roles: ['admin', 'teacher', 'assistant'],
        created_at: '2026-09-01T00:00:00Z'
      },
      {
        uid: 'other-student',
        display_name: 'Học sinh khác',
        email: 'other@student.vn',
        contact_phone: '0900000001',
        student_code: 'MC999',
        status: 'active',
        roles: ['student'],
        created_at: '2026-10-05T00:00:00Z'
      }
    ],
    mc_enrollment_requests: initial.mc_enrollment_requests || [
      {
        id: 'enr-1',
        uid: 'student-1',
        applicant_role: 'student',
        status: 'approved',
        school_year_id: 'year-2026-2027',
        class_id: 'class-12a',
        full_name: 'Nguyễn Minh Quân',
        date_of_birth: '2010-05-15',
        school_name: 'THPT Chu Văn An',
        student_phone: '0912345678',
        parent_name: 'Nguyễn Thị Mai',
        parent_phone: '0987654321',
        parent_relation: 'mother',
        photo_path: 'profiles/student-1/avatar.jpg',
        created_at: '2026-10-01T00:00:00Z',
        updated_at: '2026-10-01T00:00:00Z'
      }
    ],
    mc_enrollment_audit: initial.mc_enrollment_audit || [
      {
        id: 1,
        request_id: 'enr-1',
        actor_uid: 'student-1',
        event: 'consent_privacy:1.2',
        version: 1,
        created_at: '2026-10-01T00:00:00Z'
      }
    ],
    mc_mail_outbox: initial.mc_mail_outbox || [],
    mc_classes: initial.mc_classes || [
      { id: 'class-12a', name: 'Lớp Toán 12A', school_year_id: 'year-2026-2027', schedule: 'Thứ 3, Thứ 6', archived: false }
    ],
    mc_class_memberships: initial.mc_class_memberships || [
      { class_id: 'class-12a', uid: 'student-1', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'class-12a', uid: 'other-student', member_role: 'student', status: 'active', permissions: [] }
    ],
    mc_parent_links: initial.mc_parent_links || [
      { parent_uid: 'parent-1', student_uid: 'student-1', status: 'active' }
    ],
    mc_attendance: initial.mc_attendance || [
      { id: 'att-1', class_id: 'class-12a', student_uid: 'student-1', lesson_date: '2026-11-20', status: 'present', note: 'Đúng giờ', updated_at: 1700000000000 },
      { id: 'att-2', class_id: 'class-12a', student_uid: 'other-student', lesson_date: '2026-11-20', status: 'absent', note: 'Riêng tư học sinh khác', updated_at: 1700000000000 }
    ],
    mc_assignment_reviews: initial.mc_assignment_reviews || [
      { assignment_id: 'asg-1', class_id: 'class-12a', student_uid: 'student-1', completion_status: 'complete', note: 'Trình bày tốt', updated_at: 1700000000000 }
    ],
    mc_submissions: initial.mc_submissions || [
      { id: 'sub-1', assignment_id: 'asg-1', uid: 'student-1', object_path: 'submissions/student-1/hw1.pdf', content_type: 'application/pdf', status: 'stored' }
    ],
    mc_practice_attempts: initial.mc_practice_attempts || [
      { id: 'att_practice_12345678', exam_id: 'exam-1', uid: 'student-1', submitted_at: 1700000001000, score: 9.2, max_score: 10, fullscreen_exit_count: 0, submission_reason: 'manual', responses: { q1: 'A' }, results: [{ secret: true }] }
    ],
    mc_practice_proctor_events: initial.mc_practice_proctor_events || [],
    mc_forum_posts: initial.mc_forum_posts || [
      { id: 'post-1', class_id: 'class-12a', author_uid: 'student-1', title: 'Hỏi bài tích phân', body: 'Nhờ cô giải giúp câu 5', file_path: 'forum/student-1/q5.png', file_name: 'q5.png', created_at: 1700000002000 }
    ],
    mc_forum_comments: initial.mc_forum_comments || [
      { id: 'cmt-1', post_id: 'post-1', author_uid: 'student-1', body: 'Em cảm ơn cô', file_path: null, file_name: null, created_at: 1700000003000 }
    ],
    mc_sessions: initial.mc_sessions || [{ id: 'a'.repeat(64), uid: 'student-1', created_at: 1, expires_at: 9999999999999 }],
    mc_otp_challenges: initial.mc_otp_challenges || [{ uid: 'student-1', version: 1, payload: {} }],
    mc_active_presence: initial.mc_active_presence || [{ session_id: 'a'.repeat(64), uid: 'student-1', last_seen_at: 1700000000000 }],
    mc_notice_reads: initial.mc_notice_reads || [],
    mc_messages: initial.mc_messages || [],
    mc_data_rights_requests: initial.mc_data_rights_requests || [],
    mc_audit_logs: initial.mc_audit_logs || []
  };

  function makeQuery(tableName) {
    let filters = [];
    let orderCol = null;
    let orderAsc = true;
    let maxRows = Infinity;
    let mode = 'select';
    let payload = null;

    const missingErr = () => ({
      code: '42P01',
      message: `relation "public.${tableName}" does not exist`
    });

    const run = () => {
      if (tableName === 'mc_data_rights_requests' && !hasPrimaryTable) {
        return { data: null, error: missingErr() };
      }
      const rows = tables[tableName] || [];
      const matches = row =>
        filters.every(f => {
          if (f.op === 'eq') return row[f.col] === f.val;
          if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
          return true;
        });

      if (mode === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const item of list) rows.push({ ...item });
        return { data: list, error: null };
      }
      if (mode === 'update') {
        const updated = [];
        for (const row of rows) {
          if (matches(row)) {
            Object.assign(row, payload);
            updated.push({ ...row });
          }
        }
        return { data: updated, error: null };
      }
      if (mode === 'delete') {
        if (tableName === 'mc_accounts' && failHardDeleteAccount) {
          return { data: null, error: { code: '23503', message: 'violates foreign key constraint' } };
        }
        const kept = [];
        const removed = [];
        for (const row of rows) {
          if (matches(row)) removed.push(row);
          else kept.push(row);
        }
        tables[tableName] = kept;
        return { data: removed, error: null };
      }

      let out = rows.filter(matches).map(r => ({ ...r }));
      if (orderCol) {
        out.sort((a, b) => {
          const av = a[orderCol] ?? 0;
          const bv = b[orderCol] ?? 0;
          if (av === bv) return 0;
          return orderAsc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
        });
      }
      if (Number.isFinite(maxRows)) out = out.slice(0, maxRows);
      return { data: out, error: null };
    };

    const q = {
      select() { return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val }); return q; },
      order(col, opts = {}) { orderCol = col; orderAsc = opts.ascending !== false; return q; },
      limit(n) { maxRows = n; return q; },
      insert(val) { mode = 'insert'; payload = val; return q; },
      update(val) { mode = 'update'; payload = val; return q; },
      delete() { mode = 'delete'; return q; },
      async maybeSingle() {
        const res = run();
        if (res.error) return res;
        return { data: res.data[0] || null, error: null };
      },
      async single() {
        const res = run();
        if (res.error) return res;
        return { data: res.data[0] || null, error: res.data[0] ? null : { code: 'PGRST116', message: 'not found' } };
      },
      then(resolve, reject) {
        try { resolve(run()); } catch (err) { reject(err); }
      }
    };
    return q;
  }

  return {
    tables,
    from: tableName => makeQuery(tableName)
  };
}

test('shared/data-rights validates request types, impact confirmation, admin guard, and filename formatting', () => {
  assert.equal(formatRequestCode('dr_abcdef123456'), 'DR-ABCDEF');
  assert.equal(buildExportFilename('user_99xyz', Date.UTC(2026, 11, 6)), 'du-lieu-ca-nhan-mc-user99-20261206.json');

  assert.equal(validateDataRightsInput({ requestType: 'invalid', details: '12345' }).valid, false);
  assert.equal(validateDataRightsInput({ requestType: 'profile_correction', details: '123' }).valid, false);
  assert.equal(validateDataRightsInput({ requestType: 'delete_account', details: 'Xin xóa dữ liệu', confirmImpact: false }).valid, false);
  assert.equal(validateDataRightsInput({ requestType: 'delete_account', details: 'Xin xóa dữ liệu', confirmImpact: true, isAdminAccount: true }).valid, false);
  assert.equal(validateDataRightsInput({ requestType: 'delete_account', details: 'Xin xóa dữ liệu học tập', confirmImpact: true, isAdminAccount: false }).valid, true);
  assert.equal(validateDataRightsInput({ requestType: 'profile_correction', details: 'Cập nhật ngày sinh', isAdminAccount: true }).valid, true);
});

test('notification templates render valid Apps Script subjects for data rights emails', () => {
  for (const [type, fields] of [
    ['data_rights_ack', { full_name: 'Nguyễn Minh Quân', request_code: 'DR-123456', type_label: 'Xóa tài khoản', sla_label: '20 ngày', submitted_at: '06/12/2026', details: 'Xin xóa hồ sơ' }],
    ['data_rights_admin_alert', { full_name: 'Nguyễn Minh Quân', user_email: 'quan@student.vn', role_label: 'Học sinh', student_code: 'MC101', request_code: 'DR-123456', type_label: 'Xóa tài khoản', sla_label: '20 ngày', details: 'Xin xóa hồ sơ' }],
    ['data_rights_resolved', { full_name: 'Nguyễn Minh Quân', request_code: 'DR-123456', request_type: 'delete_account', type_label: 'Xóa tài khoản', decision: 'approve', decision_label: 'Đã hoàn tất', resolved_at: '06/12/2026', admin_note: 'Đã xóa sạch dữ liệu' }]
  ]) {
    const mail = templates.renderNotification(type, fields);
    assert.match(mail.subject, /^\[Trung tâm bồi dưỡng năng khiếu\]/, `${type} subject must match Apps Script allowlist`);
    assert.ok(mail.subject.length <= 250);
    assert.ok(mail.body.length > 20 && mail.htmlBody.includes('DR-123456'));
  }
});

test('GET /api/profile/export returns strictly self-scoped personal data without leaking other users or exam answer keys', async () => {
  const db = createMockDb();
  const actor = { uid: 'student-1', name: 'Nguyễn Minh Quân', email: 'quan@student.vn', status: 'active', roles: ['student'], studentCode: 'MC101' };

  const res = await handleDataRightsRoutes(new Request('https://test/api/profile/export', { method: 'GET' }), '/api/profile/export', { db, actor, env: {} });
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.schema, 'mc.personal-data-export.v1');
  assert.equal(body.account.uid, 'student-1');
  assert.equal(body.enrollmentProfile.dateOfBirth, '2010-05-15');
  assert.equal(body.enrollmentProfile.schoolName, 'THPT Chu Văn An');
  assert.equal(body.enrollmentProfile.parentPhone, '0987654321');
  assert.equal(body.consentHistory.length, 1);
  assert.equal(body.consentHistory[0].policyVersion, '1.2');
  assert.equal(body.attendanceRecords.length, 1);
  assert.equal(body.attendanceRecords[0].status, 'present');
  assert.equal(body.familyLinks.linkedParents.length, 1);
  assert.equal(body.practiceAttempts.length, 1);
  assert.equal(body.practiceAttempts[0].responses, undefined);
  assert.equal(body.practiceAttempts[0].results, undefined);
  assert.equal(body.forumActivity.posts.length, 1);
  assert.equal(body.forumActivity.comments.length, 1);
});

test('POST /api/profile/data-requests persists to primary table, blocks duplicates, sends ack + admin alert mails, and supports user cancellation', async () => {
  const db = createMockDb({ hasPrimaryTable: true });
  const sentMails = [];
  const fetchImpl = async (url, init) => {
    const outer = JSON.parse(init.body);
    sentMails.push(JSON.parse(outer.payload));
    return { ok: true, async json() { return { ok: true }; } };
  };
  const env = { MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec', MAIL_SECRET: 's'.repeat(40) };
  const actor = { uid: 'student-1', name: 'Nguyễn Minh Quân', email: 'quan@student.vn', status: 'active', roles: ['student'], studentCode: 'MC101' };

  const createRes = await handleDataRightsRoutes(
    new Request('https://test/api/profile/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'profile_correction', details: 'Cập nhật lại tên trường THPT Chu Văn An' })
    }),
    '/api/profile/data-requests',
    { db, actor, env, fetchImpl }
  );
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.item.status, 'pending');
  assert.equal(created.notifications.userNotified, true);
  assert.equal(created.notifications.adminNotified, true);
  assert.equal(sentMails.length, 2);
  assert.ok(sentMails.some(m => m.email === 'quan@student.vn'));
  assert.ok(sentMails.some(m => m.email === 'admin@example.com'));

  // Duplicate pending request of same type is rejected with 409
  await assert.rejects(
    () =>
      handleDataRightsRoutes(
        new Request('https://test/api/profile/data-requests', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ requestType: 'profile_correction', details: 'Gửi trùng lần hai' })
        }),
        '/api/profile/data-requests',
        { db, actor, env, fetchImpl }
      ),
    err => err?.status === 409
  );

  // User cancels their own pending request
  const cancelRes = await handleDataRightsRoutes(
    new Request('https://test/api/profile/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', requestId: created.item.id })
    }),
    '/api/profile/data-requests',
    { db, actor, env, fetchImpl }
  );
  assert.equal(cancelRes.status, 200);
  const cancelled = await cancelRes.json();
  assert.equal(cancelled.item.status, 'cancelled');
});

test('Data rights storage transparently falls back to mc_audit_logs when mc_data_rights_requests table is missing', async () => {
  const db = createMockDb({ hasPrimaryTable: false });
  const studentActor = { uid: 'student-1', name: 'Nguyễn Minh Quân', email: 'quan@student.vn', status: 'active', roles: ['student'], studentCode: 'MC101' };
  const adminActor = { uid: 'admin-1', name: 'Giáo viên phụ trách', email: 'admin@example.com', status: 'active', roles: ['admin'] };

  const res = await handleDataRightsRoutes(
    new Request('https://test/api/profile/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'withdraw_consent', details: 'Tạm nghỉ học kỳ này', confirmImpact: true })
    }),
    '/api/profile/data-requests',
    { db, actor: studentActor, env: {}, now: 1700000100000 }
  );
  assert.equal(res.status, 201);
  const { item } = await res.json();
  assert.equal(db.tables.mc_audit_logs.length, 1);

  const listRes = await handleDataRightsRoutes(
    new Request('https://test/api/admin/data-requests', { method: 'GET' }),
    '/api/admin/data-requests',
    { db, actor: adminActor, env: {} }
  );
  const listBody = await listRes.json();
  assert.equal(listBody.items.length, 1);
  assert.equal(listBody.items[0].id, item.id);
  assert.equal(listBody.items[0].status, 'pending');

  // Admin approves withdraw_consent -> disables account, deactivates memberships & links, deletes sessions
  const resolveRes = await handleDataRightsRoutes(
    new Request('https://test/api/admin/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: item.id, decision: 'approve', adminNote: 'Đã ngừng xử lý theo yêu cầu gia đình.' })
    }),
    '/api/admin/data-requests',
    { db, actor: adminActor, env: {}, now: 1700000200000 }
  );
  assert.equal(resolveRes.status, 200);
  const resolved = await resolveRes.json();
  assert.equal(resolved.item.status, 'approved');
  assert.equal(resolved.execution.mode, 'disabled');
  assert.equal(db.tables.mc_accounts.find(a => a.uid === 'student-1').status, 'disabled');
  assert.equal(db.tables.mc_sessions.filter(s => s.uid === 'student-1').length, 0);
  assert.equal(db.tables.mc_class_memberships.find(m => m.uid === 'student-1').status, 'inactive');
  assert.equal(db.tables.mc_parent_links.find(l => l.student_uid === 'student-1').status, 'inactive');
});

test('Admin approving delete_account deletes storage files and personal records, anonymizes safely on FK constraint, and rejects non-admin callers', async t => {
  const db = createMockDb({ hasPrimaryTable: true, failHardDeleteAccount: true });
  const removedPaths = [];
  const sentMails = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const strUrl = String(url);
    if (strUrl.includes('/storage/v1/object/')) {
      removedPaths.push(strUrl);
      return { ok: true };
    }
    const outer = JSON.parse(init.body);
    sentMails.push(JSON.parse(outer.payload));
    return { ok: true, async json() { return { ok: true }; } };
  });

  const env = {
    SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
    SUPABASE_SECRET: 'test-secret',
    MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
    MAIL_SECRET: 'k'.repeat(40)
  };
  const studentActor = { uid: 'student-1', name: 'Nguyễn Minh Quân', email: 'quan@student.vn', status: 'active', roles: ['student'], studentCode: 'MC101' };
  const adminActor = { uid: 'admin-1', name: 'Giáo viên phụ trách', email: 'admin@example.com', status: 'active', roles: ['admin'] };

  // Non-admin cannot access /api/admin/data-requests
  await assert.rejects(
    () => business(new Request('https://test/api/admin/data-requests', { method: 'GET' }), '/api/admin/data-requests', { db, actor: studentActor, env }),
    err => err?.status === 403
  );

  const subRes = await handleDataRightsRoutes(
    new Request('https://test/api/profile/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'delete_account', details: 'Gia đình đề nghị xóa toàn bộ dữ liệu học sinh đã nghỉ học', confirmImpact: true })
    }),
    '/api/profile/data-requests',
    { db, actor: studentActor, env }
  );
  const { item } = await subRes.json();

  // Rejecting without reason fails with 400
  await assert.rejects(
    () =>
      handleDataRightsRoutes(
        new Request('https://test/api/admin/data-requests', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ requestId: item.id, decision: 'reject', adminNote: '' })
        }),
        '/api/admin/data-requests',
        { db, actor: adminActor, env }
      ),
    err => err?.status === 400
  );

  // Approve deletion
  const delRes = await handleDataRightsRoutes(
    new Request('https://test/api/admin/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: item.id, decision: 'approve', adminNote: 'Đã xác nhận với phụ huynh và xóa dữ liệu.' })
    }),
    '/api/admin/data-requests',
    { db, actor: adminActor, env }
  );
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.execution.mode, 'anonymized');
  assert.equal(delBody.userNotified, true);
  assert.ok(removedPaths.some(u => u.includes('profiles/student-1/avatar.jpg')));
  assert.ok(removedPaths.some(u => u.includes('submissions/student-1/hw1.pdf')));
  assert.ok(removedPaths.some(u => u.includes('forum/student-1/q5.png')));
  assert.equal(db.tables.mc_enrollment_requests.length, 0);
  assert.equal(db.tables.mc_attendance.filter(a => a.student_uid === 'student-1').length, 0);
  assert.equal(db.tables.mc_practice_attempts.filter(a => a.uid === 'student-1').length, 0);
  assert.equal(db.tables.mc_forum_posts.filter(p => p.author_uid === 'student-1').length, 0);
  const anonAccount = db.tables.mc_accounts.find(a => a.uid === 'student-1');
  assert.equal(anonAccount.display_name, 'Tài khoản đã xóa');
  assert.equal(anonAccount.email, null);
  assert.equal(anonAccount.status, 'disabled');
  assert.ok(sentMails.some(m => m.email === 'quan@student.vn' && m.subject.includes('Kết quả xử lý')));
});

test('Data rights modules strictly obey CSP (zero inline style attributes)', async () => {
  for (const relPath of ['shared/data-rights.mjs', 'worker/data-rights.mjs']) {
    const src = await fs.readFile(path.join(ROOT_DIR, relPath), 'utf8');
    assert.doesNotMatch(src, /\bstyle\s*=/i, `${relPath} must not contain inline style attributes`);
  }
});
