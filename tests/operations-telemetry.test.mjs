import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createWorker } from '../worker/index.mjs';
import { classifySignalQuality, classifyAuditRequest, extractAuditDetails } from '../worker/ops-telemetry.mjs';
import {
  clearQuotaCache,
  collectInfrastructureQuotas,
  getGcpMonitoringAccessToken,
  recordOpsUsageSample,
  flushOpsUsageBuffer
} from '../worker/ops-quotas.mjs';

const origin = 'https://mathcenter.example.com';
const env = {
  ALLOWED_ORIGIN: origin,
  SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
  SUPABASE_SECRET: 'test-only',
  OTP_SECRET: 'x'.repeat(32),
  MAIL_SECRET: 'x'.repeat(32),
  MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
  FIREBASE_API_KEY: 'public-config'
};

test('classifySignalQuality classifies network conditions accurately', () => {
  assert.equal(classifySignalQuality({ rttMs: 95, effectiveType: '4g', clientErrors: 0 }), 'excellent');
  assert.equal(classifySignalQuality({ rttMs: 280, effectiveType: '4g', clientErrors: 0 }), 'good');
  assert.equal(classifySignalQuality({ rttMs: 520, effectiveType: '4g', clientErrors: 0 }), 'fair');
  assert.equal(classifySignalQuality({ rttMs: 120, effectiveType: '3g', clientErrors: 0 }), 'fair');
  assert.equal(classifySignalQuality({ rttMs: 120, effectiveType: '4g', clientErrors: 3 }), 'fair');
  assert.equal(classifySignalQuality({ rttMs: 1100, effectiveType: '4g', clientErrors: 0 }), 'poor');
  assert.equal(classifySignalQuality({ rttMs: 90, effectiveType: '2g', clientErrors: 0 }), 'poor');
  assert.equal(classifySignalQuality({ rttMs: 90, effectiveType: '4g', clientErrors: 5 }), 'poor');
  assert.equal(classifySignalQuality({}), 'unknown');
});

test('classifyAuditRequest skips noisy reads and logs mutations, auth and denials', () => {
  assert.equal(classifyAuditRequest('OPTIONS', '/api/me', 204).shouldLog, false);
  assert.equal(classifyAuditRequest('POST', '/api/telemetry/heartbeat', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/admin/operations/dashboard', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/admin/operations/logs', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/health', 200).shouldLog, false);

  const login = classifyAuditRequest('POST', '/api/auth/complete', 200);
  assert.equal(login.shouldLog, true);
  assert.equal(login.category, 'auth');
  assert.equal(login.action, 'auth.login');
  assert.equal(login.outcome, 'success');

  const denied = classifyAuditRequest('GET', '/api/admin/operations/dashboard', 403);
  assert.equal(denied.shouldLog, true);
  assert.equal(denied.outcome, 'denied');

  assert.equal(classifyAuditRequest('GET', '/api/practice/exams/ex1/class-results', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/practice/attempts/att1/proctor-events', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/practice/proctoring-logs', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('GET', '/api/practice/exams/ex1/class-results', 403).outcome, 'denied');

  const att = classifyAuditRequest('POST', '/api/classes/c1/attendance', 200);
  assert.equal(att.shouldLog, true);
  assert.equal(att.category, 'attendance');
  assert.equal(att.targetId, 'c1');

  // Key media & file access GET actions are logged; intermediate upload chunks & autosave drafts are skipped
  assert.equal(classifyAuditRequest('POST', '/api/classes/c1/lessons/les1/files/f1/chunks', 200).shouldLog, false);
  assert.equal(classifyAuditRequest('POST', '/api/classes/c1/lessons/les1/files/f1/chunks', 500).shouldLog, true);
  assert.equal(classifyAuditRequest('POST', '/api/exams/ex1/attempts/att123456789012345/draft', 200).shouldLog, false);

  const lessonDl = classifyAuditRequest('GET', '/api/classes/c1/lessons/les1/files/f1', 200);
  assert.equal(lessonDl.shouldLog, true);
  assert.equal(lessonDl.action, 'lesson.file_download');
  assert.equal(lessonDl.targetType, 'class');
  assert.equal(lessonDl.targetId, 'c1');

  assert.equal(classifyAuditRequest('GET', '/api/classes/c1/lessons/les1/files/f1/stream', 200).action, 'lesson.video_watch');
  assert.equal(classifyAuditRequest('GET', '/api/classes/c1/lessons/les1/files/f1/preview', 200).action, 'lesson.file_preview');
  assert.equal(classifyAuditRequest('GET', '/api/practice/exams/ex1/solutions/files/f1', 200).action, 'practice.solution_download');
  assert.equal(classifyAuditRequest('GET', '/api/practice/exams/ex1/solutions/files/f1/stream', 200).action, 'practice.solution_watch');
  assert.equal(classifyAuditRequest('GET', '/api/practice/exams/ex1/solutions/source/drv1', 200).action, 'practice.source_download');
  assert.equal(classifyAuditRequest('GET', '/api/notices/n1/files/f1', 200).action, 'notice.file_download');
});

test('extractAuditDetails extracts structured safe context and strips sensitive fields', () => {
  const att = extractAuditDetails({
    method: 'POST',
    path: '/api/classes/c1/attendance',
    body: {
      date: '2026-11-28',
      sessionNumber: 7,
      records: [
        { uid: 's1', status: 'present' },
        { uid: 's2', status: 'absent' },
        { uid: 's3', status: 'late' }
      ],
      secret: 'should-strip',
      token: 'should-strip'
    },
    classified: { category: 'attendance', targetId: 'c1' }
  });
  assert.equal(att.meta.date, '2026-11-28');
  assert.equal(att.meta.sessionNumber, 7);
  assert.equal(att.meta.recordsCount, 3);
  assert.equal(att.meta.presentCount, 2);
  assert.equal(att.meta.absentCount, 1);
  assert.equal(att.meta.secret, undefined);
  assert.equal(att.meta.token, undefined);
  assert.ok(att.summarySuffix.includes('Ngày 2026-11-28'));

  const acc = extractAuditDetails({
    method: 'POST',
    path: '/api/admin/accounts',
    body: { uid: 'teacher-1', status: 'active', roles: ['teacher'], email: 'leak@test.com', password: '123' },
    classified: { category: 'admin' }
  });
  assert.equal(acc.targetId, 'teacher-1');
  assert.equal(acc.meta.targetUid, 'teacher-1');
  assert.equal(acc.meta.roles, 'teacher');
  assert.equal(acc.meta.email, undefined);
  assert.equal(acc.meta.password, undefined);

  const prof = extractAuditDetails({
    method: 'POST',
    path: '/api/profile',
    body: { displayName: 'Tên Mới', phone: '0912345678', otp: '999999' },
    classified: { category: 'auth' }
  });
  assert.equal(prof.meta.updatedFields, 'displayName');

  const staffReq = extractAuditDetails({
    method: 'POST',
    path: '/api/enrollment/staff-request',
    body: { role: 'teacher', consentPrivacy: true, policyVersion: '1.1', email: 'hidden@test.com' },
    classified: { category: 'enrollment' }
  });
  assert.equal(staffReq.meta.requestedRole, 'teacher');
  assert.equal(staffReq.meta.consentPrivacy, true);
  assert.equal(staffReq.meta.policyVersion, '1.1');
  assert.equal(staffReq.meta.email, undefined);
});

function createOpsMockDb(seed = {}) {
  const now = Date.now();
  const tables = {
    mc_sessions: [...(seed.mc_sessions || [])],
    mc_accounts: [...(seed.mc_accounts || [])],
    mc_class_memberships: [...(seed.mc_class_memberships || [])],
    mc_parent_links: [...(seed.mc_parent_links || [])],
    mc_active_presence: [...(seed.mc_active_presence || [])],
    mc_audit_logs: [...(seed.mc_audit_logs || [])],
    mc_otp_challenges: [],
    mc_rate_limits: [],
    mc_mail_outbox: [],
    mc_enrollment_requests: [],
    mc_question_reports: [],
    mc_classes: [...(seed.mc_classes || [])],
    mc_exams: [...(seed.mc_exams || [])],
    mc_practice_attempts: [...(seed.mc_practice_attempts || [])],
    mc_practice_proctor_events: [...(seed.mc_practice_proctor_events || [])],
    mc_lessons: [],
    mc_attendance: [],
    mc_ops_usage_daily: []
  };
  let nextLogId = 1;

  const db = {
    tables,
    rpc: async (fn, params = {}) => {
      if (fn === 'mc_cleanup_expired_auth') {
        const before = tables.mc_sessions.length;
        tables.mc_sessions = tables.mc_sessions.filter(s => s.expires_at >= now);
        return { data: before - tables.mc_sessions.length, error: null };
      }
      if (fn === 'mc_increment_ops_usage') {
        const d = String(params?.p_date || '').slice(0, 10);
        if (d) {
          let row = tables.mc_ops_usage_daily.find(r => r.usage_date === d);
          if (!row) {
            row = { usage_date: d, worker_requests: 0, api_egress_bytes: 0, hosting_transfer_bytes: 0, updated_at: 0 };
            tables.mc_ops_usage_daily.push(row);
          }
          row.worker_requests += Number(params?.p_requests || 0);
          row.api_egress_bytes += Number(params?.p_api_bytes || 0);
          row.hosting_transfer_bytes += Number(params?.p_hosting_bytes || 0);
          row.updated_at = now;
        }
        return { data: null, error: null };
      }
      if (fn === 'mc_get_db_quota_metrics') {
        return {
          data: { db_size_bytes: 12_500_000, mc_tables_bytes: 4_200_000, monthly_active_users: 42 },
          error: null
        };
      }
      if (fn === 'mc_practice_stats' || fn === 'mc_list_room_exams') {
        return { data: null, error: { code: 'PGRST202', message: 'missing mock rpc' } };
      }
      return { data: true, error: null };
    },
    from(name) {
      let rows = tables[name] || [];
      const filters = [];
      let action = 'select';
      let payload = null;
      let single = false;
      let limitVal = null;
      let rangeBounds = null;
      let wantCount = false;

      const q = {
        select(_cols, opts) {
          if (opts?.count) wantCount = true;
          return q;
        },
        eq(k, v) {
          filters.push(r => r[k] === v);
          return q;
        },
        neq(k, v) {
          filters.push(r => r[k] !== v);
          return q;
        },
        in(k, vals) {
          filters.push(r => vals.includes(r[k]));
          return q;
        },
        gte(k, v) {
          filters.push(r => r[k] >= v);
          return q;
        },
        gt(k, v) {
          filters.push(r => r[k] > v);
          return q;
        },
        not(k, op, v) {
          if (op === 'is' && v === null) filters.push(r => r[k] !== null && r[k] !== undefined);
          return q;
        },
        or() {
          return q;
        },
        order() {
          return q;
        },
        limit(n) {
          limitVal = n;
          return q;
        },
        range(from, to) {
          rangeBounds = [from, to];
          return q;
        },
        insert(row) {
          action = 'insert';
          payload = row;
          return q;
        },
        upsert(row) {
          action = 'upsert';
          payload = row;
          return q;
        },
        update(patch) {
          action = 'update';
          payload = patch;
          return q;
        },
        delete() {
          action = 'delete';
          return q;
        },
        maybeSingle() {
          single = true;
          return q;
        },
        then(resolve) {
          if (action === 'insert') {
            const list = Array.isArray(payload) ? payload : [payload];
            for (const item of list) {
              const rec = name === 'mc_audit_logs' ? { id: nextLogId++, ...item } : { ...item };
              tables[name].push(rec);
            }
            return Promise.resolve({ data: list, error: null }).then(resolve);
          }
          if (action === 'upsert') {
            const rec = { ...payload };
            if (name === 'mc_active_presence') {
              const idx = tables[name].findIndex(r => r.session_id === rec.session_id);
              if (idx >= 0) tables[name][idx] = rec;
              else tables[name].push(rec);
            } else {
              tables[name].push(rec);
            }
            return Promise.resolve({ data: [rec], error: null }).then(resolve);
          }
          if (action === 'update') {
            const updated = [];
            for (const r of rows) {
              if (filters.every(fn => fn(r))) {
                Object.assign(r, payload);
                updated.push(r);
              }
            }
            return Promise.resolve({ data: updated, error: null }).then(resolve);
          }
          if (action === 'delete') {
            const removed = [];
            tables[name] = rows.filter(r => {
              const match = filters.every(fn => fn(r));
              if (match) removed.push(r);
              return !match;
            });
            return Promise.resolve({ data: removed, error: null }).then(resolve);
          }
          const matched = rows.filter(r => filters.every(fn => fn(r)));
          let sliced = matched;
          if (rangeBounds) sliced = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
          else if (limitVal !== null) sliced = matched.slice(0, limitVal);
          return Promise.resolve({
            data: single ? (sliced[0] || null) : sliced,
            count: wantCount ? matched.length : undefined,
            error: null
          }).then(resolve);
        }
      };
      return q;
    }
  };
  return db;
}

test('admin-only operations endpoints enforce authorization, record heartbeat, audit logs and session revocation', async () => {
  const now = Date.now();
  const adminTok = 'a'.repeat(43);
  const teacherTok = 't'.repeat(43);
  const studentTok = 's'.repeat(43);
  const adminHash = createHash('sha256').update(adminTok).digest('hex');
  const teacherHash = createHash('sha256').update(teacherTok).digest('hex');
  const studentHash = createHash('sha256').update(studentTok).digest('hex');

  const db = createOpsMockDb({
    mc_sessions: [
      { id: adminHash, uid: 'admin-1', created_at: now - 5000, expires_at: now + 3600000 },
      { id: teacherHash, uid: 'teacher-1', created_at: now - 5000, expires_at: now + 3600000 },
      { id: studentHash, uid: 'student-1', created_at: now - 5000, expires_at: now + 3600000 }
    ],
    mc_accounts: [
      { uid: 'admin-1', display_name: 'Giáo viên phụ trách', email: 'admin@example.test', status: 'active', roles: ['admin', 'teacher'] },
      { uid: 'teacher-1', display_name: 'Thầy A', email: 'teacher@example.test', status: 'active', roles: ['teacher'] },
      { uid: 'student-1', display_name: 'Em B', email: 'student@example.test', status: 'active', roles: ['student'] }
    ],
    mc_classes: [{ id: 'c1', name: '12A1 · Nâng cao', school_year_id: '2026', archived: false }],
    mc_class_memberships: [
      { class_id: 'c1', uid: 'teacher-1', member_role: 'teacher', status: 'active', permissions: ['attendance.write'] },
      { class_id: 'c1', uid: 'student-1', member_role: 'student', status: 'active', permissions: [] }
    ],
    mc_audit_logs: [
      {
        id: 9001,
        created_at: now - 10000,
        actor_uid: 'admin-1',
        actor_name: 'Giáo viên phụ trách',
        actor_email: 'admin@example.test',
        actor_role: 'admin',
        category: 'auth',
        action: 'auth.login',
        summary: 'Đăng nhập trực tiếp bằng Google thành công',
        target_type: '',
        target_id: '',
        http_method: 'POST',
        route: '/api/auth/begin',
        status_code: 200,
        outcome: 'success',
        duration_ms: 42,
        cf_colo: 'HAN',
        ip_hash: 'aa11bb22cc33',
        meta: {}
      }
    ]
  });

  const app = createWorker({
    db,
    verify: async t => ({ uid: t })
  });

  const call = (path, token, uid, method = 'GET', body = undefined) =>
    app.fetch(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          origin,
          authorization: `Session ${token}`,
          'x-firebase-token': uid,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      }),
      env
    );

  // Non-admin roles must be rejected on all operations endpoints
  for (const [tok, uid] of [[teacherTok, 'teacher-1'], [studentTok, 'student-1']]) {
    assert.equal((await call('/api/admin/operations/dashboard', tok, uid)).status, 403);
    assert.equal((await call('/api/admin/operations/logs', tok, uid)).status, 403);
    assert.equal((await call('/api/admin/operations/cleanup', tok, uid, 'POST', {})).status, 403);
    assert.equal((await call('/api/admin/operations/revoke-session', tok, uid, 'POST', { sessionId: studentHash })).status, 403);
  }

  // Heartbeat works for active learner without writing noisy audit log and rolls session forward to 30 days
  const logCountBeforeHb = db.tables.mc_audit_logs.length;
  const studentSessionBefore = db.tables.mc_sessions.find(s => s.id === studentHash)?.expires_at || 0;
  const hbRes = await call('/api/telemetry/heartbeat', studentTok, 'student-1', 'POST', {
    currentPath: '/class/2020/practice',
    activeRole: 'student',
    rttMs: 140,
    apiLatencyMs: 95,
    downlinkMbps: 12.5,
    effectiveType: '4g',
    clientErrorCount: 0,
    requestCount: 4,
    deviceType: 'desktop',
    browserLabel: 'Chrome 131',
    visibilityState: 'visible'
  });
  assert.equal(hbRes.status, 200);
  const hbBody = await hbRes.json();
  assert.equal(hbBody.ok, true);
  assert.ok(
    Number.isSafeInteger(hbBody.sessionExpiresAt) &&
    hbBody.sessionExpiresAt > studentSessionBefore + 12 * 24 * 60 * 60 * 1000 &&
    hbBody.sessionExpiresAt <= Date.now() + 14 * 24 * 60 * 60 * 1000 + 5000
  );
  const studentSessionAfter = db.tables.mc_sessions.find(s => s.id === studentHash)?.expires_at || 0;
  assert.equal(studentSessionAfter, hbBody.sessionExpiresAt);
  assert.equal(db.tables.mc_active_presence.length, 1);
  assert.equal(db.tables.mc_active_presence[0].signal_quality, 'excellent');
  assert.equal(db.tables.mc_audit_logs.length, logCountBeforeHb);

  // Business POST captures structured operation details in audit logs
  const attRes = await call('/api/classes/c1/attendance', teacherTok, 'teacher-1', 'POST', {
    date: '2026-11-28',
    studentUid: 'student-1',
    status: 'present',
    note: ''
  });
  assert.equal(attRes.status, 200);
  const attLog = db.tables.mc_audit_logs.find(l => l.action === 'attendance.save');
  assert.ok(attLog);
  assert.ok(attLog.summary.includes('Ngày 2026-11-28'));
  assert.equal(attLog.meta.studentUid, 'student-1');
  assert.equal(attLog.meta.status, 'present');
  assert.equal(attLog.target_id, 'c1');

  // Filtering by category=operations excludes login (auth) rows and enriches target_label & target_account_name
  const opsLogsRes = await call('/api/admin/operations/logs?category=operations', adminTok, 'admin-1');
  assert.equal(opsLogsRes.status, 200);
  const opsLogs = await opsLogsRes.json();
  assert.equal(opsLogs.items.some(i => i.category === 'auth'), false);
  const enrichedAtt = opsLogs.items.find(i => i.action === 'attendance.save');
  assert.equal(enrichedAtt?.target_label, '12A1 · Nâng cao');
  assert.equal(enrichedAtt?.target_account_name, 'Em B');

  // Hours filter supports full 365-day window (not capped at 180 days / 4320 hours)
  db.tables.mc_audit_logs.push({
    id: 99999,
    created_at: Date.now() - 200 * 86400000,
    actor_uid: 'admin-1',
    actor_name: 'Admin',
    actor_email: 'admin@example.invalid',
    actor_role: 'admin',
    category: 'system',
    action: 'system.retention_check',
    summary: 'Nhật ký 200 ngày trước',
    target_type: '',
    target_id: '',
    http_method: 'POST',
    route: '/api/admin/operations/cleanup',
    status_code: 200,
    outcome: 'success',
    duration_ms: 10,
    cf_colo: 'SGN',
    ip_hash: '',
    meta: {}
  });
  const logs180 = await (await call('/api/admin/operations/logs?hours=4320', adminTok, 'admin-1')).json();
  assert.equal(logs180.items.some(i => i.action === 'system.retention_check'), false);
  const logs365 = await (await call('/api/admin/operations/logs?hours=8760', adminTok, 'admin-1')).json();
  assert.equal(logs365.items.some(i => i.action === 'system.retention_check'), true);

  // Admin dashboard returns presence, traffic, health and audit logs (including prior 403 denials & operations24h)
  const dashRes = await call('/api/admin/operations/dashboard', adminTok, 'admin-1');
  assert.equal(dashRes.status, 200);
  const dash = await dashRes.json();
  assert.equal(dash.currentSessionId, adminHash);
  assert.equal(dash.traffic.onlineUsers2m, 1);
  assert.equal(dash.signal.avgRttMs, 140);
  assert.equal(dash.presence[0].uid, 'student-1');
  assert.ok(dash.audit.stats24h.denied24h >= 8);
  assert.ok(dash.audit.stats24h.operations24h >= 9);
  assert.ok(Array.isArray(dash.quotas?.items) && dash.quotas.items.length === 6);
  assert.equal(dash.quotas.items.find(i => i.id === 'supabase_db')?.used, 12_500_000);

  // Admin cannot revoke their own active session
  const selfRevoke = await call('/api/admin/operations/revoke-session', adminTok, 'admin-1', 'POST', {
    sessionId: adminHash
  });
  assert.equal(selfRevoke.status, 400);

  // Admin can revoke student session and presence is cleared
  const revokeRes = await call('/api/admin/operations/revoke-session', adminTok, 'admin-1', 'POST', {
    sessionId: studentHash
  });
  assert.equal(revokeRes.status, 200);
  assert.equal(db.tables.mc_sessions.some(s => s.id === studentHash), false);
  assert.equal(db.tables.mc_active_presence.some(p => p.session_id === studentHash), false);
});

test('PostgreSQL migration creates RLS-protected presence & audit tables and updated cleanup RPC', async () => {
  const pg = new PGlite();
  try {
    await pg.exec('create role anon; create role authenticated; create role service_role;');
    for (const name of (await readdir('supabase/migrations')).filter(n => n.endsWith('.sql')).sort()) {
      await pg.exec(await readFile(`supabase/migrations/${name}`, 'utf8'));
    }
    const exposed = (
      await pg.query(
        "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('mc_active_presence','mc_audit_logs','mc_ops_usage_daily') and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT') or has_table_privilege('authenticated',c.oid,'INSERT'))"
      )
    ).rows;
    assert.deepEqual(exposed, []);

    const now = Date.now();
    await pg.exec(`
      insert into public.mc_accounts(uid,display_name,email,status,roles)
      values('qa_user','QA','qa@example.invalid','active',array['student']);
    `);
    await pg.query(
      'insert into public.mc_active_presence(session_id,uid,last_seen_at,started_at) values($1,$2,$3,$3),($4,$2,$5,$5)',
      ['a'.repeat(64), 'qa_user', now - 1000, 'b'.repeat(64), now - 90000000]
    );
    await pg.query(
      'insert into public.mc_audit_logs(created_at,actor_uid,category,action,summary,outcome,target_type) values($1,$2,$3,$4,$5,$6,$7),($8,$2,$3,$4,$9,$6,$7),($10,$2,$3,$4,$11,$6,$7),($10,$2,$3,$4,$12,$6,$13)',
      [
        now - 1000,
        'qa_user',
        'auth',
        'auth.login',
        'Recent',
        'success',
        '',
        now - 16000000000,
        'SixMonthsOld',
        now - 33000000000,
        'Beyond12Months',
        'OldConsent',
        'consent_evidence'
      ]
    );

    const removed = (await pg.query('select public.mc_cleanup_expired_auth() as removed')).rows[0].removed;
    assert.equal(removed, 2);
    assert.equal((await pg.query('select count(*)::int as n from public.mc_active_presence')).rows[0].n, 1);
    const remainingSummaries = (
      await pg.query('select summary from public.mc_audit_logs order by id asc')
    ).rows.map(r => r.summary);
    assert.deepEqual(remainingSummaries, ['Recent', 'SixMonthsOld', 'OldConsent']);

    await pg.query('select public.mc_increment_ops_usage($1::date, $2, $3, $4)', ['2026-11-28', 15, 2048, 4096]);
    await pg.query('select public.mc_increment_ops_usage($1::date, $2, $3, $4)', ['2026-11-28', 5, 1024, 512]);
    const usageRow = (
      await pg.query("select worker_requests::int, api_egress_bytes::int, hosting_transfer_bytes::int from public.mc_ops_usage_daily where usage_date = '2026-11-28'")
    ).rows[0];
    assert.deepEqual(usageRow, { worker_requests: 20, api_egress_bytes: 3072, hosting_transfer_bytes: 4608 });

    const quotaJson = (await pg.query('select public.mc_get_db_quota_metrics() as m')).rows[0].m;
    assert.ok(Number(quotaJson.db_size_bytes) > 0);
    assert.ok(Number(quotaJson.mc_tables_bytes) >= 0);
    assert.equal(Number(quotaJson.monthly_active_users), 1);
  } finally {
    await pg.close();
  }
});

test('collectInfrastructureQuotas integrates Drive, Cloudflare, GCP Monitoring RS256, and falls back cleanly', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  clearQuotaCache();
  const db = createOpsMockDb();
  const now = Date.parse('2026-11-28T05:00:00Z');
  db.tables.mc_ops_usage_daily.push({
    usage_date: '2026-11-28',
    worker_requests: 1200,
    api_egress_bytes: 150 * 1024 ** 2,
    hosting_transfer_bytes: 25 * 1024 ** 2
  });

  let oauthCalls = 0;
  let cfCalls = 0;
  let gcpTokenAssertion = '';
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/token') {
      oauthCalls++;
      const bodyStr = String(init.body || '');
      if (bodyStr.includes('jwt-bearer')) {
        gcpTokenAssertion = new URLSearchParams(bodyStr).get('assertion') || '';
        return new Response(JSON.stringify({ access_token: 'gcp_tok_123', token_type: 'Bearer', expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ access_token: 'drive_tok_123', token_type: 'Bearer', expires_in: 3600 }), { status: 200 });
    }
    if (u.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: { emailAddress: 'admin@example.com' },
          storageQuota: { limit: String(15 * 1024 ** 3), usage: String(3 * 1024 ** 3), usageInDrive: String(2.5 * 1024 ** 3), usageInDriveTrash: String(500 * 1024 ** 2) }
        }),
        { status: 200 }
      );
    }
    if (u === 'https://api.cloudflare.com/client/v4/graphql') {
      cfCalls++;
      return new Response(
        JSON.stringify({
          data: {
            viewer: {
              accounts: [
                {
                  today: [{ sum: { requests: 18500, errors: 2, subrequests: 0 } }],
                  month: [{ sum: { requests: 210000, errors: 12, subrequests: 0 } }]
                }
              ]
            }
          }
        }),
        { status: 200 }
      );
    }
    if (u.startsWith('https://monitoring.googleapis.com/v3/projects/mathcenter/timeSeries')) {
      if (u.includes('sent_bytes_count')) {
        return new Response(
          JSON.stringify({
            timeSeries: [
              { points: [{ value: { int64Value: String(2 * 1024 ** 3) } }, { value: { int64Value: String(512 * 1024 ** 2) } }] }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          timeSeries: [{ points: [{ interval: { endTime: '2026-11-28T04:00:00Z' }, value: { doubleValue: 15_000_000 } }] }]
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected URL ${u}`);
  };

  const fullEnv = {
    GOOGLE_DRIVE_CLIENT_ID: 'drive-client',
    GOOGLE_DRIVE_CLIENT_SECRET: 'drive-secret',
    GOOGLE_DRIVE_REFRESH_TOKEN: 'drive-refresh',
    CLOUDFLARE_ANALYTICS_TOKEN: 'cf-tok',
    CLOUDFLARE_ACCOUNT_ID: '00000000000000000000000000000000',
    GCP_MONITORING_SA_JSON: JSON.stringify({
      project_id: 'mathcenter',
      client_email: 'mc-ops-monitor@mathcenter.iam.gserviceaccount.com',
      private_key: privateKey
    })
  };

  const official = await collectInfrastructureQuotas({ db, env: fullEnv, now, fetchImpl: mockFetch });
  assert.equal(gcpTokenAssertion.split('.').length, 3);
  assert.equal(cfCalls, 1);
  assert.equal(oauthCalls, 2);

  const byId = Object.fromEntries(official.items.map(i => [i.id, i]));
  assert.equal(byId.firebase_hosting.source, 'official');
  assert.equal(byId.firebase_hosting.used, Math.round(2.5 * 1024 ** 3));
  assert.equal(byId.firebase_hosting.pct, 25);
  assert.equal(byId.firebase_hosting.status, 'ok');
  assert.equal(byId.cloudflare_worker.source, 'official');
  assert.equal(byId.cloudflare_worker.used, 18500);
  assert.equal(byId.cloudflare_worker.pct, 18.5);
  assert.equal(byId.google_drive.source, 'official');
  assert.equal(byId.google_drive.pct, 20);
  assert.equal(byId.supabase_db.source, 'official');
  assert.equal(byId.supabase_db.used, 12_500_000);
  assert.equal(byId.firebase_auth.used, 42);
  assert.equal(byId.supabase_egress.used, 150 * 1024 ** 2);

  // Cache hit within 10 minutes skips network calls
  await collectInfrastructureQuotas({ db, env: fullEnv, now: now + 60_000, fetchImpl: mockFetch });
  assert.equal(cfCalls, 1);

  // forceRefresh bypasses cache
  await collectInfrastructureQuotas({ db, env: fullEnv, forceRefresh: true, now: now + 60_000, fetchImpl: mockFetch });
  assert.equal(cfCalls, 2);

  // Fallback mode without CF/GCP/Drive secrets
  clearQuotaCache();
  const fallback = await collectInfrastructureQuotas({ db, env: {}, now, fetchImpl: mockFetch });
  const fbMap = Object.fromEntries(fallback.items.map(i => [i.id, i]));
  assert.equal(fbMap.firebase_hosting.source, 'estimated');
  assert.equal(fbMap.firebase_hosting.used, 25 * 1024 ** 2);
  assert.equal(fbMap.cloudflare_worker.source, 'estimated');
  assert.equal(fbMap.cloudflare_worker.used, 1200);
  assert.equal(fbMap.google_drive.source, 'unconfigured');

  // Verify PGlite migration creates RLS-protected mc_practice_proctor_events & attempt columns
  // (also extend below in dedicated test)
  // Record & flush buffer test
  recordOpsUsageSample(db, null, { requests: 2, apiEgressBytes: 4000, hostingTransferBytes: 8000, now });
  await flushOpsUsageBuffer(db, { force: true, now });
  const todayRow = db.tables.mc_ops_usage_daily.find(r => r.usage_date === '2026-11-28');
  assert.equal(todayRow.worker_requests, 1202);
  assert.equal(todayRow.api_egress_bytes, 150 * 1024 ** 2 + 4000);
  assert.equal(todayRow.hosting_transfer_bytes, 25 * 1024 ** 2 + 8000);

  // Verify getGcpMonitoringAccessToken handles escaped \\n in PEM
  const { accessToken } = await getGcpMonitoringAccessToken(
    { client_email: 'mc-ops-monitor@mathcenter.iam.gserviceaccount.com', private_key: privateKey.replace(/\n/g, '\\n') },
    { fetchImpl: mockFetch, now: now + 1000 }
  );
  assert.equal(accessToken, 'gcp_tok_123');
});

test('practice fullscreen proctoring enforces 3-warning limit, logs events, and powers admin operations monitoring & history', async () => {
  const now = Date.now();
  const adminTok = 'm'.repeat(43);
  const studentTok = 'n'.repeat(43);
  const teacherTok = 'o'.repeat(43);
  const adminHash = createHash('sha256').update(adminTok).digest('hex');
  const studentHash = createHash('sha256').update(studentTok).digest('hex');
  const teacherHash = createHash('sha256').update(teacherTok).digest('hex');

  const db = createOpsMockDb({
    mc_sessions: [
      { id: adminHash, uid: 'admin-1', created_at: now - 5000, expires_at: now + 3600000 },
      { id: studentHash, uid: 'student-1', created_at: now - 5000, expires_at: now + 3600000 },
      { id: teacherHash, uid: 'teacher-1', created_at: now - 5000, expires_at: now + 3600000 }
    ],
    mc_accounts: [
      { uid: 'admin-1', display_name: 'Giáo viên phụ trách', email: 'admin@example.test', status: 'active', roles: ['admin', 'teacher'] },
      { uid: 'teacher-1', display_name: 'Thầy A', email: 'teacher@example.test', status: 'active', roles: ['teacher'] },
      { uid: 'student-1', display_name: 'Nguyễn Văn An', email: 'an@example.test', status: 'active', roles: ['student'], student_code: 'MC099' }
    ],
    mc_classes: [{ id: 'class-12a', name: 'Lớp 12A', archived: false, school_year_id: 'y1' }],
    mc_class_memberships: [{ class_id: 'class-12a', uid: 'student-1', member_role: 'student', status: 'active' }],
    mc_exams: [
      {
        id: 'exam_thptqg_01',
        title: '[MC] Đề thi thử THPTQG 01',
        exam_type: 'thptqg',
        exam_code: '01',
        target_grade: 12,
        status: 'published',
        opens_at: now - 10000,
        closes_at: now + 86400000,
        questions: [
          { id: 'q1', section: 'part_1', type: 'single', prompt: '1+1=?', options: ['2', '3', '4', '5'], answer: 'A', points: 1 }
        ]
      }
    ],
    mc_practice_attempts: [
      {
        id: 'att_proctor_test_01',
        exam_id: 'exam_thptqg_01',
        uid: 'student-1',
        status: 'in_progress',
        is_preview: false,
        practice_mode: 'full',
        selected_section: null,
        started_at: now - 30000,
        deadline_at: now + 3600000,
        active_device_token: 'dev-1',
        section_states: { all: { status: 'in_progress', startedAt: now - 30000, expiresAt: now + 3600000 } },
        attempt_questions: [{ id: 'q1', section: 'part_1', type: 'single', prompt: '1+1=?', options: ['2', '3', '4', '5'], answer: 'A', points: 1 }],
        responses: {},
        draft_meta: { flagged: [], currentQuestionId: null },
        fullscreen_exit_count: 0,
        submission_reason: 'manual',
        revision: 1
      }
    ]
  });

  const app = createWorker({ db, verify: async t => ({ uid: t }) });
  const call = (p, tok, uid, method = 'GET', body = undefined) =>
    app.fetch(
      new Request(`https://example.test${p}`, {
        method,
        headers: {
          origin,
          authorization: `Session ${tok}`,
          'x-firebase-token': uid,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      }),
      env
    );

  // Non-admin rejected from practice proctoring & history endpoints
  for (const [tok, uid] of [[teacherTok, 'teacher-1'], [studentTok, 'student-1']]) {
    assert.equal((await call('/api/admin/operations/practice-proctoring', tok, uid)).status, 403);
    assert.equal((await call('/api/admin/operations/practice-history', tok, uid)).status, 403);
  }

  // Student enters fullscreen
  const enterRes = await call('/api/practice/attempts/att_proctor_test_01/proctor-event', studentTok, 'student-1', 'POST', {
    eventType: 'fullscreen_enter',
    activeDeviceToken: 'dev-1',
    sectionKey: 'all',
    questionNumber: 1,
    deviceType: 'desktop',
    viewport: '1280x900'
  });
  assert.equal(enterRes.status, 200);
  const enterData = await enterRes.json();
  assert.equal(enterData.warningCount, 0);
  assert.equal(enterData.shouldAutoSubmit, false);

  // Exits 1, 2, 3 trigger warnings without auto-submit; draft save preserves count
  for (let i = 1; i <= 3; i++) {
    const exitRes = await call('/api/practice/attempts/att_proctor_test_01/proctor-event', studentTok, 'student-1', 'POST', {
      eventType: 'fullscreen_exit_warning',
      activeDeviceToken: 'dev-1',
      sectionKey: 'all',
      questionNumber: 1,
      deviceType: 'desktop',
      viewport: '1280x900'
    });
    assert.equal(exitRes.status, 200);
    const exitBody = await exitRes.json();
    assert.equal(exitBody.eventType, 'fullscreen_exit_warning');
    assert.equal(exitBody.warningCount, i);
    assert.equal(exitBody.shouldAutoSubmit, false);

    const draftRes = await call('/api/exams/exam_thptqg_01/draft', studentTok, 'student-1', 'POST', {
      attemptId: 'att_proctor_test_01',
      activeDeviceToken: 'dev-1',
      responses: { q1: 'A' },
      draftMeta: { flagged: ['q1'], currentQuestionId: 'q1' }
    });
    assert.equal(draftRes.status, 200);
    assert.equal(db.tables.mc_practice_attempts[0].fullscreen_exit_count, i);
  }

  // 4th exit (>3 warnings) upgrades to fullscreen_auto_submit with shouldAutoSubmit: true
  const fourthRes = await call('/api/practice/attempts/att_proctor_test_01/proctor-event', studentTok, 'student-1', 'POST', {
    eventType: 'fullscreen_exit_warning',
    activeDeviceToken: 'dev-1',
    sectionKey: 'all',
    questionNumber: 1,
    deviceType: 'desktop',
    viewport: '1280x900'
  });
  assert.equal(fourthRes.status, 200);
  const fourthBody = await fourthRes.json();
  assert.equal(fourthBody.eventType, 'fullscreen_auto_submit');
  assert.equal(fourthBody.warningCount, 4);
  assert.equal(fourthBody.shouldAutoSubmit, true);

  // Auto-submit attempt records fullscreen_violation_limit
  const subRes = await call('/api/exams/exam_thptqg_01/submit', studentTok, 'student-1', 'POST', {
    attemptId: 'att_proctor_test_01',
    activeDeviceToken: 'dev-1',
    responses: { q1: 'A' },
    submissionReason: 'fullscreen_violation_limit'
  });
  assert.equal(subRes.status, 200);
  const subBody = await subRes.json();
  assert.equal(subBody.submissionReason, 'fullscreen_violation_limit');
  assert.equal(subBody.fullscreenExitCount, 4);
  assert.equal(subBody.score, 1);

  // Admin Operations proctoring endpoint shows detailed events and stats
  const procRes = await call('/api/admin/operations/practice-proctoring?hours=24', adminTok, 'admin-1');
  assert.equal(procRes.status, 200);
  const procBody = await procRes.json();
  assert.equal(procBody.stats.totalWarnings, 4);
  assert.equal(procBody.stats.autoSubmittedCount, 1);
  assert.equal(procBody.stats.flaggedStudentsCount, 1);
  assert.equal(procBody.items[0].studentName, 'Nguyễn Văn An');
  assert.equal(procBody.items[0].className, 'Lớp 12A');

  // Admin Operations history endpoint lists attempt results with monitoring summary
  const histRes = await call('/api/admin/operations/practice-history', adminTok, 'admin-1');
  assert.equal(histRes.status, 200);
  const histBody = await histRes.json();
  assert.equal(histBody.total, 1);
  assert.equal(histBody.stats.autoSubmittedAttempts, 1);
  assert.equal(histBody.items[0].studentName, 'Nguyễn Văn An');
  assert.equal(histBody.items[0].fullscreenExitCount, 4);
  assert.equal(histBody.items[0].submissionReason, 'fullscreen_violation_limit');
  assert.equal(histBody.items[0].score, 1);
});

test('PostgreSQL migration creates RLS-protected mc_practice_proctor_events and attempt monitoring columns', async () => {
  const pg = new PGlite();
  try {
    await pg.exec('create role anon; create role authenticated; create role service_role;');
    for (const name of (await readdir('supabase/migrations')).filter(n => n.endsWith('.sql')).sort()) {
      await pg.exec(await readFile(`supabase/migrations/${name}`, 'utf8'));
    }
    const exposed = (
      await pg.query(
        "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('mc_practice_proctor_events') and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT') or has_table_privilege('authenticated',c.oid,'INSERT'))"
      )
    ).rows;
    assert.deepEqual(exposed, []);
    const cols = (
      await pg.query(
        "select column_name from information_schema.columns where table_schema='public' and table_name='mc_practice_attempts' and column_name in ('fullscreen_exit_count','submission_reason')"
      )
    ).rows.map(r => r.column_name).sort();
    assert.deepEqual(cols, ['fullscreen_exit_count', 'submission_reason']);
  } finally {
    await pg.close();
  }
});

test('Per-exam class results and proctor-events endpoints enforce staff class authorization and partition students', async () => {
  const now = Date.now();
  const makeTok = tag => `${tag}${'z'.repeat(42)}`.slice(0, 43);
  const hashOf = t => createHash('sha256').update(t).digest('hex');

  const adminTok = makeTok('ad');
  const teacherTok = makeTok('tc');
  const assistantPermTok = makeTok('ap');
  const assistantNoPermTok = makeTok('an');
  const studentTok = makeTok('st');
  const parentTok = makeTok('pr');

  const db = createOpsMockDb({
    mc_sessions: [
      { id: hashOf(adminTok), uid: 'admin-1', created_at: now - 5000, expires_at: now + 600_000 },
      { id: hashOf(teacherTok), uid: 'teacher-1', created_at: now - 5000, expires_at: now + 600_000 },
      { id: hashOf(assistantPermTok), uid: 'asst-perm', created_at: now - 5000, expires_at: now + 600_000 },
      { id: hashOf(assistantNoPermTok), uid: 'asst-noperm', created_at: now - 5000, expires_at: now + 600_000 },
      { id: hashOf(studentTok), uid: 'student-1', created_at: now - 5000, expires_at: now + 600_000 },
      { id: hashOf(parentTok), uid: 'parent-1', created_at: now - 5000, expires_at: now + 600_000 }
    ],
    mc_accounts: [
      { uid: 'admin-1', display_name: 'Admin', roles: ['admin'], status: 'active' },
      { uid: 'teacher-1', display_name: 'Giáo viên phụ trách', roles: ['teacher'], status: 'active' },
      { uid: 'asst-perm', display_name: 'Trợ giảng có quyền', roles: ['assistant'], status: 'active' },
      { uid: 'asst-noperm', display_name: 'Trợ giảng điểm danh', roles: ['assistant'], status: 'active' },
      { uid: 'student-1', display_name: 'Nguyễn Minh Quân', student_code: 'MC001', roles: ['student'], status: 'active' },
      { uid: 'student-2', display_name: 'Trần Thảo Linh', student_code: 'MC002', roles: ['student'], status: 'active' },
      { uid: 'student-3', display_name: 'Lê Bảo Ngọc', student_code: 'MC003', roles: ['student'], status: 'active' },
      { uid: 'parent-1', display_name: 'Phụ huynh', roles: ['parent'], status: 'active' }
    ],
    mc_classes: [
      { id: 'c12a1', name: '12A1', grade: 12, archived: false, school_year_id: 'sy-1' },
      { id: 'c12b1', name: '12B1', grade: 12, archived: false, school_year_id: 'sy-1' }
    ],
    mc_class_memberships: [
      { class_id: 'c12a1', uid: 'teacher-1', member_role: 'teacher', status: 'active', permissions: [] },
      { class_id: 'c12a1', uid: 'asst-perm', member_role: 'assistant', status: 'active', permissions: ['practice.manage'] },
      { class_id: 'c12a1', uid: 'asst-noperm', member_role: 'assistant', status: 'active', permissions: ['attendance.write'] },
      { class_id: 'c12a1', uid: 'student-1', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'c12a1', uid: 'student-2', member_role: 'student', status: 'active', permissions: [] },
      { class_id: 'c12a1', uid: 'student-3', member_role: 'student', status: 'active', permissions: [] }
    ],
    mc_exams: [
      {
        id: 'exam_12_thpt_01',
        title: '[MC] Đề thi thử THPTQG 01',
        exam_type: 'thptqg',
        exam_code: '01',
        target_grade: 12,
        status: 'published',
        duration_minutes: 90,
        opens_at: now - 10_000,
        closes_at: now + 86_400_000,
        questions: [{ id: 'q1', section: 'part_1', type: 'single', prompt: '1+1=?', options: ['2', '3', '4', '5'], answer: 'A', points: 10 }]
      }
    ],
    mc_practice_attempts: [
      {
        id: 'att_s1_sub',
        exam_id: 'exam_12_thpt_01',
        uid: 'student-1',
        status: 'submitted',
        is_preview: false,
        practice_mode: 'full',
        started_at: now - 2400_000,
        submitted_at: now - 600_000,
        score: 8.5,
        max_score: 10,
        fullscreen_exit_count: 1,
        submission_reason: 'manual'
      },
      {
        id: 'att_s2_prog',
        exam_id: 'exam_12_thpt_01',
        uid: 'student-2',
        status: 'in_progress',
        is_preview: false,
        practice_mode: 'full',
        started_at: now - 300_000,
        deadline_at: now + 3000_000
      },
      {
        id: 'att_preview_ignore',
        exam_id: 'exam_12_thpt_01',
        uid: 'student-3',
        status: 'submitted',
        is_preview: true,
        started_at: now - 200_000,
        submitted_at: now - 100_000,
        score: 10,
        max_score: 10
      }
    ],
    mc_practice_proctor_events: [
      {
        id: 1,
        created_at: now - 2000_000,
        attempt_id: 'att_s1_sub',
        exam_id: 'exam_12_thpt_01',
        uid: 'student-1',
        exam_type: 'thptqg',
        event_type: 'fullscreen_enter',
        warning_count: 0,
        max_warnings: 3,
        detail: 'Bắt đầu toàn màn hình'
      },
      {
        id: 2,
        created_at: now - 1500_000,
        attempt_id: 'att_s1_sub',
        exam_id: 'exam_12_thpt_01',
        uid: 'student-1',
        exam_type: 'thptqg',
        event_type: 'fullscreen_exit_warning',
        warning_count: 1,
        max_warnings: 3,
        question_number: 4,
        detail: 'Thoát toàn màn hình lần 1/3'
      }
    ]
  });

  const app = createWorker({ db, verify: async t => ({ uid: t }) });
  const call = (p, tok, uid) =>
    app.fetch(
      new Request(`https://example.test${p}`, {
        method: 'GET',
        headers: { origin, authorization: `Session ${tok}`, 'x-firebase-token': uid }
      }),
      env
    );

  // Authorized staff on c12a1 succeed
  for (const [tok, uid] of [[adminTok, 'admin-1'], [teacherTok, 'teacher-1'], [assistantPermTok, 'asst-perm']]) {
    const roomsRes = await call('/api/practice/rooms?grade=12&classId=c12a1', tok, uid);
    assert.equal(roomsRes.status, 200);
    const roomsBody = await roomsRes.json();
    assert.equal(roomsBody.access.canViewClassResults, true);
    assert.equal(roomsBody.exams[0].classTotalStudents, 3);
    assert.equal(roomsBody.exams[0].classSubmittedStudents, 1);

    const res = await call('/api/practice/exams/exam_12_thpt_01/class-results?classId=c12a1', tok, uid);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.stats.totalStudents, 3);
    assert.equal(body.stats.submittedStudents, 1);
    assert.equal(body.stats.missingStudents, 2);
    assert.equal(body.stats.inProgressStudents, 1);
    assert.equal(body.submitted[0].uid, 'student-1');
    assert.equal(body.submitted[0].score, 8.5);
    assert.equal(body.submitted[0].fullscreenExitCount, 1);
    assert.equal(body.missing.length, 2);
    const s2 = body.missing.find(m => m.uid === 'student-2');
    const s3 = body.missing.find(m => m.uid === 'student-3');
    assert.equal(s2?.inProgress, true);
    assert.equal(s3?.inProgress, false);

    const evRes = await call('/api/practice/attempts/att_s1_sub/proctor-events', tok, uid);
    assert.equal(evRes.status, 200);
    const evBody = await evRes.json();
    assert.equal(evBody.events.length, 2);
    assert.equal(evBody.events[1].questionNumber, 4);
  }

  // Unauthorized roles receive 403
  assert.equal((await call('/api/practice/exams/exam_12_thpt_01/class-results?classId=c12b1', teacherTok, 'teacher-1')).status, 403);
  for (const [tok, uid] of [[assistantNoPermTok, 'asst-noperm'], [studentTok, 'student-1'], [parentTok, 'parent-1']]) {
    assert.equal((await call('/api/practice/exams/exam_12_thpt_01/class-results?classId=c12a1', tok, uid)).status, 403);
    assert.equal((await call('/api/practice/attempts/att_s1_sub/proctor-events', tok, uid)).status, 403);
    assert.equal((await call('/api/practice/proctoring-logs?classId=c12a1', tok, uid)).status, 403);
  }

  // Unified /api/practice/proctoring-logs scopes strictly by staff role & class permission
  for (const [tok, uid] of [[adminTok, 'admin-1'], [teacherTok, 'teacher-1'], [assistantPermTok, 'asst-perm']]) {
    const pLogs = await call('/api/practice/proctoring-logs?classId=c12a1&hours=all', tok, uid);
    assert.equal(pLogs.status, 200);
    const pBody = await pLogs.json();
    assert.equal(pBody.total, 2);
    assert.equal(pBody.stats.totalWarnings, 1);
    assert.equal(pBody.items[0].studentName, 'Nguyễn Minh Quân');
  }
  assert.equal((await call('/api/practice/proctoring-logs?classId=c12b1', teacherTok, 'teacher-1')).status, 403);
});
