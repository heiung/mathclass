import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createWorker } from '../worker/index.mjs';
import { clearPracticeDriveCaches } from '../worker/practice-drive.mjs';
import { invalidatePracticeMetadataCache } from '../worker/practice-rooms.mjs';
import { invalidateD1SessionCache, createD1SessionStore } from '../worker/d1-stores.mjs';
import { invalidateSupabaseActorCache } from '../worker/supabase-repository.mjs';
import { flushSubmittedAttemptsToSupabase, resetD1SupabaseSyncState, ensureD1BackfilledFromSupabase } from '../worker/d1-supabase-sync.mjs';
import { createHybridDb } from '../worker/d1-practice-store.mjs';

function createSqliteD1(schemaSql) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schemaSql);
  const makeStmt = (sql, params = []) => ({
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...params);
      return row === undefined ? null : { ...row };
    },
    async all() {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...params).map(r => ({ ...r }));
      return { results: rows, success: true };
    },
    async run() {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...params);
      return { success: true, meta: { changes: Number(info?.changes || 0) } };
    }
  });
  return {
    _sqlite: sqlite,
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.all());
      return out;
    }
  };
}

function createCountingSupabaseMock({ studentCount, examRow, packJson }) {
  const accounts = new Map();
  const memberships = new Map();
  for (let i = 1; i <= studentCount; i++) {
    const uid = `stu_${i}`;
    accounts.set(uid, {
      uid,
      email: `stu${i}@mc.test`,
      display_name: `Học sinh ${i}`,
      status: 'active',
      roles: ['student'],
      student_code: `HS${String(i).padStart(4, '0')}`
    });
    memberships.set(uid, [
      { class_id: 'cls-12a1', uid, member_role: 'student', permissions: [], status: 'active' }
    ]);
  }
  const classes = [
    { id: 'cls-12a1', name: '12A1', grade: 12, school_year_id: 'year-2026-2027', archived: false }
  ];
  const years = [
    { id: 'year-2026-2027', name: '2026 - 2027', starts_on: '2026-08-01', ends_on: '2027-06-30' }
  ];
  const supabaseAttempts = new Map();
  const supabaseReports = [];
  const auditLogs = [];

  const counts = {
    examsReads: 0,
    classesReads: 0,
    yearsReads: 0,
    attemptsWrites: 0,
    attemptsReads: 0,
    auditInserts: 0,
    sessionsTouches: 0,
    presenceTouches: 0
  };

  function makeQuery(table) {
    const filters = [];
    let mode = 'select';
    let payload = null;
    let isMaybeSingle = false;

    const matchRow = row => {
      for (const f of filters) {
        if (f.op === 'eq' && row[f.col] !== f.val) return false;
        if (f.op === 'in' && !f.val.includes(row[f.col])) return false;
      }
      return true;
    };

    const q = {
      select() { return q; },
      insert(rows) { mode = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return q; },
      upsert(rows) { mode = 'upsert'; payload = Array.isArray(rows) ? rows : [rows]; return q; },
      update(patch) { mode = 'update'; payload = patch; return q; },
      delete() { mode = 'delete'; return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val }); return q; },
      gte() { return q; },
      lte() { return q; },
      gt() { return q; },
      lt() { return q; },
      neq() { return q; },
      order() { return q; },
      limit() { return q; },
      maybeSingle() { isMaybeSingle = true; return q; },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      }
    };

    async function exec() {
      if (table === 'mc_sessions') {
        counts.sessionsTouches++;
        return { data: isMaybeSingle ? null : [], error: null };
      }
      if (table === 'mc_active_presence') {
        counts.presenceTouches++;
        return { data: null, error: null };
      }
      if (table === 'mc_audit_logs' && mode === 'insert') {
        counts.auditInserts += payload.length;
        auditLogs.push(...payload);
        return { data: null, error: null };
      }
      if (table === 'mc_accounts') {
        if (mode === 'upsert') return { data: null, error: null };
        const rows = [...accounts.values()].filter(matchRow);
        return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'mc_class_memberships') {
        const allM = [...memberships.values()].flat();
        const rows = allM.filter(matchRow);
        return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'mc_classes') {
        counts.classesReads++;
        const rows = classes.filter(matchRow);
        return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'mc_school_years') {
        counts.yearsReads++;
        const rows = years.filter(matchRow);
        return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'mc_student_grade_history') {
        return { data: [], error: null };
      }
      if (table === 'mc_exam_year_shares') {
        return { data: [], error: null };
      }
      if (table === 'mc_exams') {
        counts.examsReads++;
        const rows = [examRow].filter(matchRow);
        return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'mc_practice_attempts') {
        if (mode === 'select') {
          counts.attemptsReads++;
          const rows = [...supabaseAttempts.values()].filter(matchRow);
          return { data: isMaybeSingle ? (rows[0] || null) : rows, error: null };
        }
        if (mode === 'upsert' || mode === 'insert') {
          counts.attemptsWrites++;
          for (const r of payload) supabaseAttempts.set(r.id, r);
          return { data: null, error: null };
        }
        return { data: null, error: null };
      }
      if (table === 'mc_question_reports') {
        if (mode === 'upsert' || mode === 'insert') {
          for (const r of payload) {
            if (!supabaseAttempts.has(r.attempt_id)) {
              return { data: null, error: { code: '23503', message: 'FK violation: attempt_id missing in Supabase' } };
            }
            supabaseReports.push(r);
          }
          return { data: null, error: null };
        }
        return { data: supabaseReports, error: null };
      }
      return { data: isMaybeSingle ? null : [], error: null };
    }

    return q;
  }

  return {
    counts,
    supabaseAttempts,
    supabaseReports,
    auditLogs,
    packJson,
    from: makeQuery,
    async rpc() { return { data: [], error: null }; }
  };
}

test('1,000 concurrent students on same school Wi-Fi IP complete login -> start -> draft -> proctor -> submit on D1 hybrid with 1 Drive download and 0 hot Supabase writes', async () => {
  clearPracticeDriveCaches();
  invalidatePracticeMetadataCache();
  invalidateD1SessionCache();
  invalidateSupabaseActorCache();
  resetD1SupabaseSyncState();

  const STUDENT_COUNT = 1000;
  const SCHOOL_WIFI_IP = '203.113.152.10';
  const schemaSql = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8');
  const d1 = createSqliteD1(schemaSql);

  const packObj = {
    version: 1,
    examId: 'exam-thptqg-1000',
    examType: 'thptqg',
    title: 'Đề thi thử THPTQG 2027 - 1000 HS',
    questions: [
      {
        id: 'q1',
        questionCode: '#MC-1001',
        section: 'part_1',
        type: 'single',
        order: 1,
        prompt: 'Tính 2 + 2 = ?',
        options: ['3', '4', '5', '6'],
        answer: 'B',
        points: 5
      },
      {
        id: 'q2',
        questionCode: '#MC-1002',
        section: 'part_1',
        type: 'single',
        order: 2,
        prompt: 'Tính 3 × 3 = ?',
        options: ['6', '9', '12', '15'],
        answer: 'B',
        points: 5
      }
    ]
  };
  const packBytes = new TextEncoder().encode(JSON.stringify(packObj));
  const packSha = createHash('sha256').update(packBytes).digest('hex');

  const examRow = {
    id: 'exam-thptqg-1000',
    title: 'Đề thi thử THPTQG 2027 - 1000 HS',
    exam_type: 'thptqg',
    exam_code: '01',
    target_grade: 12,
    school_year_id: 'year-2026-2027',
    status: 'published',
    duration_minutes: 90,
    sections: [],
    questions: [
      {
        id: 'q1',
        questionCode: '#MC-1001',
        section: 'part_1',
        type: 'single',
        order: 1,
        points: 5,
        _examMeta: {
          storage: 'drive',
          drivePackFileId: 'drive-pack-1000',
          drivePackSha256: packSha
        }
      },
      { id: 'q2', questionCode: '#MC-1002', section: 'part_1', type: 'single', order: 2, points: 5 }
    ]
  };

  let driveDownloads = 0;
  const openDrive = async () => ({
    async download({ id }) {
      assert.equal(id, 'drive-pack-1000');
      driveDownloads++;
      // Simulate realistic network delay so all 1,000 concurrent callers hit in-flight dedup!
      await new Promise(r => setTimeout(r, 20));
      return new Response(packBytes, { status: 200 });
    }
  });

  const supa = createCountingSupabaseMock({ studentCount: STUDENT_COUNT, examRow, packJson: packObj });

  const verify = async token => {
    const m = /^google-token-(\d+)$/.exec(token || '');
    assert.ok(m, `unexpected token: ${token}`);
    const idx = m[1];
    const identity = { uid: `stu_${idx}`, email: `stu${idx}@mc.test`, name: `Học sinh ${idx}` };
    Object.defineProperties(identity, {
      authTimeMs: { value: Date.now() - 1000, enumerable: false },
      validSinceMs: { value: 0, enumerable: false },
      signInProvider: { value: 'google.com', enumerable: false },
      emailVerified: { value: true, enumerable: false }
    });
    return identity;
  };

  const env = {
    ALLOWED_ORIGIN: 'https://mathcenter.example.com',
    SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
    SUPABASE_SECRET: 'test-supabase-secret',
    MAIL_SECRET: '0123456789abcdef0123456789abcdef',
    MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
    FIREBASE_API_KEY: 'test-firebase-key',
    MC_D1: d1
  };

  const waitUntilQueue = [];
  const ctx = { waitUntil(p) { waitUntilQueue.push(Promise.resolve(p).catch(() => {})); } };

  const worker = createWorker({
    db: supa,
    d1,
    verify,
    openDrive,
    enableCache: true
  });

  const apiCall = (path, { method = 'POST', headers = {}, body = null } = {}) =>
    worker.fetch(
      new Request(`https://api.example.com${path}`, {
        method,
        headers: {
          origin: 'https://mathcenter.example.com',
          'cf-connecting-ip': SCHOOL_WIFI_IP,
          ...(body !== null ? { 'content-type': 'application/json' } : {}),
          ...headers
        },
        ...(body !== null ? { body: JSON.stringify(body) } : {})
      }),
      env,
      ctx
    );

  // 0. Health check confirms D1 is ok
  const healthResp = await apiCall('/api/health', { method: 'GET' });
  assert.equal(healthResp.status, 200);
  const healthJson = await healthResp.json();
  assert.equal(healthJson.ready, true);
  assert.equal(healthJson.checks.d1, 'ok');

  // 1. 1,000 students log in concurrently from the SAME school Wi-Fi IP via Google
  const studentIndexes = Array.from({ length: STUDENT_COUNT }, (_, i) => i + 1);
  const sessions = await Promise.all(
    studentIndexes.map(async i => {
      const resp = await apiCall('/api/auth/begin', {
        headers: { authorization: `Bearer google-token-${i}` },
        body: {}
      });
      assert.equal(resp.status, 200, `Login failed for student ${i} with HTTP ${resp.status}`);
      const json = await resp.json();
      assert.equal(json.authenticated, true);
      return { i, firebaseToken: `google-token-${i}`, sessionToken: json.token };
    })
  );
  assert.equal(sessions.length, STUDENT_COUNT);
  assert.equal(supa.counts.sessionsTouches, 0, 'Sessions must live in D1, not Supabase');

  // 2. 1,000 students open the same Drive exam simultaneously
  const started = await Promise.all(
    sessions.map(async s => {
      const resp = await apiCall('/api/exams/exam-thptqg-1000/start', {
        headers: {
          authorization: `Session ${s.sessionToken}`,
          'x-firebase-token': s.firebaseToken
        },
        body: { practiceMode: 'full' }
      });
      assert.equal(resp.status, 201, `Start failed for student ${s.i} with HTTP ${resp.status}`);
      const data = await resp.json();
      return { ...s, attemptId: data.attemptId, activeDeviceToken: data.activeDeviceToken };
    })
  );
  assert.equal(started.length, STUDENT_COUNT);
  assert.equal(driveDownloads, 1, '1,000 simultaneous starts must trigger EXACTLY 1 Google Drive download');
  assert.equal(supa.counts.examsReads, 1, '1,000 simultaneous starts must query Supabase mc_exams EXACTLY ONCE');
  assert.equal(supa.counts.classesReads, 1, '1,000 simultaneous starts must query Supabase mc_classes EXACTLY ONCE');
  assert.equal(supa.counts.attemptsWrites, 0, 'Starting 1,000 exams must perform 0 writes to Supabase');

  // 3. 1,000 students save drafts simultaneously + 200 send proctor events + 1,000 send heartbeats
  const auditBeforeDraft = supa.counts.auditInserts;
  await Promise.all(
    started.map(async s => {
      const resp = await apiCall('/api/exams/exam-thptqg-1000/draft', {
        headers: {
          authorization: `Session ${s.sessionToken}`,
          'x-firebase-token': s.firebaseToken
        },
        body: {
          attemptId: s.attemptId,
          activeDeviceToken: s.activeDeviceToken,
          responses: { q1: 'B', q2: 'B' },
          draftMeta: { flagged: [], currentQuestionId: 'q2' }
        }
      });
      assert.equal(resp.status, 200, `Draft failed for student ${s.i} with HTTP ${resp.status}`);
    })
  );
  await Promise.all(waitUntilQueue.splice(0));
  assert.equal(supa.counts.auditInserts, auditBeforeDraft, 'Draft saves must NOT flood Supabase mc_audit_logs');
  assert.equal(supa.counts.attemptsWrites, 0, '1,000 concurrent drafts must perform 0 writes to Supabase');

  await Promise.all(
    started.slice(0, 200).map(async s => {
      const resp = await apiCall(`/api/practice/attempts/${s.attemptId}/proctor-event`, {
        headers: {
          authorization: `Session ${s.sessionToken}`,
          'x-firebase-token': s.firebaseToken
        },
        body: {
          eventType: 'fullscreen_enter',
          activeDeviceToken: s.activeDeviceToken,
          deviceType: 'desktop'
        }
      });
      assert.equal(resp.status, 200);
    })
  );
  assert.equal(supa.counts.examsReads, 1, 'Proctor events must use cached exam header, not re-read Supabase');

  // 3b. Student #1 reports a question error while still in_progress -> FK parent stub synced cleanly!
  const reportResp = await apiCall('/api/practice/report-error', {
    headers: {
      authorization: `Session ${started[0].sessionToken}`,
      'x-firebase-token': started[0].firebaseToken
    },
    body: {
      attemptId: started[0].attemptId,
      examId: 'exam-thptqg-1000',
      questionId: 'q1',
      questionCode: '#MC-1001',
      note: 'Kiểm tra lại đáp án câu 1 giúp em ạ'
    }
  });
  assert.equal(reportResp.status, 201);
  assert.equal(supa.supabaseReports.length, 1);
  assert.equal(supa.supabaseAttempts.has(started[0].attemptId), true);

  // 4. 1,000 students submit simultaneously
  const submitted = await Promise.all(
    started.map(async s => {
      const resp = await apiCall('/api/exams/exam-thptqg-1000/submit', {
        headers: {
          authorization: `Session ${s.sessionToken}`,
          'x-firebase-token': s.firebaseToken
        },
        body: {
          attemptId: s.attemptId,
          activeDeviceToken: s.activeDeviceToken,
          responses: { q1: 'B', q2: 'B' },
          submissionReason: 'time_expired'
        }
      });
      assert.equal(resp.status, 200, `Submit failed for student ${s.i} with HTTP ${resp.status}`);
      const json = await resp.json();
      assert.equal(json.score, 10);
      assert.equal(json.max, 10);
      return json;
    })
  );
  assert.equal(submitted.length, STUDENT_COUNT);
  await Promise.all(waitUntilQueue.splice(0));

  // Verify batched sync throttle prevented 1,000 individual Supabase writes during submit burst!
  assert.ok(
    supa.counts.attemptsWrites <= 5,
    `Expected throttled compact batch sync (<=5 writes during burst), got ${supa.counts.attemptsWrites}`
  );

  // Drain all remaining compact summaries in batches of 50 -> 1,000 total rows in Supabase (~20 upserts!)
  let totalDrained = 0;
  for (let round = 0; round < 30; round++) {
    const r = await flushSubmittedAttemptsToSupabase(d1, supa, { batchSize: 50, force: true });
    totalDrained += r.synced;
    if (r.synced === 0) break;
  }
  assert.equal(supa.supabaseAttempts.size, STUDENT_COUNT, 'All 1,000 submitted attempts must sync to Supabase');
  assert.ok(supa.counts.attemptsWrites <= 25, `Expected <=25 batched upserts for 1,000 attempts, got ${supa.counts.attemptsWrites}`);
  const sampleCompact = supa.supabaseAttempts.get(started[500].attemptId);
  assert.deepEqual(sampleCompact.attempt_questions, [], 'Compact Supabase row must strip heavy attempt_questions');
  assert.deepEqual(sampleCompact.results, [], 'Compact Supabase row must strip heavy results');
  assert.equal(sampleCompact.score, 10);
  assert.equal(sampleCompact.responses._attemptMeta.compactInD1, true);

  // 5. Verify D1 hybrid query handles >100 items in `.in(...)` chunking and `mc_practice_stats` RPC
  const hybrid = createHybridDb(supa, d1);
  const allIds = started.map(s => s.attemptId);
  const chunkedSelect = await hybrid.from('mc_practice_attempts').select('id,score').in('id', allIds.slice(0, 250));
  assert.equal(chunkedSelect.error, null);
  assert.equal(chunkedSelect.data.length, 250);

  const statsRes = await hybrid.rpc('mc_practice_stats', { p_exam_ids: ['exam-thptqg-1000'] });
  assert.equal(statsRes.error, null);
  assert.equal(statsRes.data[0].total, STUDENT_COUNT);
  assert.equal(statsRes.data[0].b4, STUDENT_COUNT);

  d1._sqlite.close();
});

test('D1 session store throttles frequent extend writes and updates cache in-place', async () => {
  invalidateD1SessionCache();
  const schemaSql = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8');
  const d1 = createSqliteD1(schemaSql);
  let sqlUpdates = 0;
  const wrappedD1 = {
    prepare(sql) {
      if (sql.startsWith('UPDATE sessions')) sqlUpdates++;
      return d1.prepare(sql);
    }
  };
  let now = 1_800_000_000_000;
  const sid = 'a'.repeat(64);
  const store = createD1SessionStore(wrappedD1, { cache: true, clock: () => now });

  await store.create(sid, { uid: 'u1', createdAt: now, expiresAt: now + 3_600_000 });
  // Small delta (< 15 min) should be skipped without hitting D1 UPDATE
  await store.extend(sid, now + 3_600_000 + 60_000);
  assert.equal(sqlUpdates, 0);

  // Large delta (>= 15 min) writes once and updates RAM cache in-place
  await store.extend(sid, now + 3_600_000 + 20 * 60_000);
  assert.equal(sqlUpdates, 1);
  const got = await store.get(sid);
  assert.equal(got.expiresAt, now + 3_600_000 + 20 * 60_000);

  await store.deleteByUid('u1');
  assert.equal(await store.get(sid), null);
  d1._sqlite.close();
});

test('ensureD1BackfilledFromSupabase migrates active sessions, attempts, and proctor events idempotently once', async () => {
  resetD1SupabaseSyncState();
  const schemaSql = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8');
  const d1 = createSqliteD1(schemaSql);
  const now = 1_900_000_000_000;
  let queryCount = 0;

  const mockSupa = {
    from(table) {
      queryCount++;
      const rowsByTable = {
        mc_sessions: [{ id: 'b'.repeat(64), uid: 'u1', created_at: now - 1000, expires_at: now + 60_000 }],
        mc_ops_usage_daily: [{ usage_date: '2026-12-04', worker_requests: 42, api_egress_bytes: 1024, hosting_transfer_bytes: 2048 }],
        mc_practice_attempts: [{
          id: 'att_old_1',
          exam_id: 'ex_1',
          uid: 'u1',
          status: 'submitted',
          is_preview: false,
          started_at: now - 5000,
          submitted_at: now - 1000,
          score: 8.5,
          max_score: 10,
          attempt_questions: [{ id: 'q1', section: 'part_1' }],
          responses: { q1: 'A' },
          results: [{ id: 'q1', correct: true }]
        }],
        mc_practice_proctor_events: [{
          created_at: now - 2000,
          attempt_id: 'att_old_1',
          exam_id: 'ex_1',
          uid: 'u1',
          event_type: 'fullscreen_enter',
          warning_count: 0,
          max_warnings: 3
        }]
      };
      const q = {
        select() { return q; },
        gt() { return q; },
        limit() { return q; },
        range(from) { q._from = from; return q; },
        then(resolve, reject) {
          const rows = q._from > 0 ? [] : (rowsByTable[table] || []);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        }
      };
      return q;
    }
  };

  const first = await ensureD1BackfilledFromSupabase(d1, mockSupa, { now });
  assert.equal(first.migrated, true);
  assert.equal(first.sessionsCopied, 1);
  assert.equal(first.attemptsCopied, 1);
  assert.equal(first.proctorCopied, 1);
  assert.equal(first.usageCopied, 1);

  const countAfterFirst = queryCount;
  const second = await ensureD1BackfilledFromSupabase(d1, mockSupa, { now });
  assert.equal(second.alreadyDone, true);
  assert.equal(queryCount, countAfterFirst, 'Second call must short-circuit without touching Supabase');

  // Even on a fresh isolate (after resetting RAM flag), D1 marker prevents re-running Supabase queries!
  resetD1SupabaseSyncState();
  const third = await ensureD1BackfilledFromSupabase(d1, mockSupa, { now });
  assert.equal(third.alreadyDone, true);
  assert.equal(queryCount, countAfterFirst, 'Fresh isolate must detect D1 marker without querying Supabase');

  d1._sqlite.close();
});
