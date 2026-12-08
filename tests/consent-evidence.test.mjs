import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createWorker } from '../worker/index.mjs';
import { enrollment } from '../worker/enrollment-handler.mjs';
import { exportPersonalData, handleDataRightsRoutes } from '../worker/data-rights.mjs';
import {
  recordDurableConsent,
  listUserConsentHistory,
  hashConsentEmail,
  normalizePolicyVersion
} from '../worker/consent-evidence.mjs';

const ORIGIN = 'https://mathcenter.example.com';
const ENV = {
  ALLOWED_ORIGIN: ORIGIN,
  SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
  SUPABASE_SECRET: 'service-secret-test-value-1234567890',
  MAIL_SECRET: 'm'.repeat(40),
  MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
  FIREBASE_API_KEY: 'fake-firebase-key'
};

function createFakeD1() {
  const tables = {
    otp_challenges: new Map(),
    sessions: new Map(),
    rate_limits: new Map(),
    consent_logs: new Map(),
    practice_attempts: new Map(),
    practice_proctor_events: []
  };

  return {
    tables,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...params) {
          return {
            async run() {
              if (/^INSERT OR IGNORE INTO consent_logs/i.test(normalized)) {
                const [id, uid, consent_scope, policy_version, consented_at, auth_provider, email_hash, ip_hash, meta] = params;
                if (!tables.consent_logs.has(id)) {
                  tables.consent_logs.set(id, { id, uid, consent_scope, policy_version, consented_at, auth_provider, email_hash, ip_hash, meta });
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (/^INSERT OR IGNORE INTO otp_challenges/i.test(normalized)) {
                const [uid, payload] = params;
                if (!tables.otp_challenges.has(uid)) {
                  tables.otp_challenges.set(uid, { uid, version: 1, payload });
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (/^UPDATE otp_challenges SET version = version \+ 1, payload = \? WHERE uid = \? AND version = \?/i.test(normalized)) {
                const [payload, uid, version] = params;
                const cur = tables.otp_challenges.get(uid);
                if (cur && cur.version === version) {
                  tables.otp_challenges.set(uid, { uid, version: version + 1, payload });
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (/^DELETE FROM otp_challenges WHERE uid = \? AND version = \?/i.test(normalized)) {
                const [uid, version] = params;
                const cur = tables.otp_challenges.get(uid);
                if (cur && cur.version === version) {
                  tables.otp_challenges.delete(uid);
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (/^DELETE FROM otp_challenges WHERE uid = \?/i.test(normalized)) {
                const [uid] = params;
                const had = tables.otp_challenges.delete(uid);
                return { meta: { changes: had ? 1 : 0 } };
              }
              if (/^INSERT INTO sessions/i.test(normalized)) {
                const [id, uid, created_at, expires_at] = params;
                tables.sessions.set(id, { id, uid, created_at, expires_at });
                return { meta: { changes: 1 } };
              }
              if (/^DELETE FROM sessions WHERE uid = \?/i.test(normalized)) {
                const [uid] = params;
                let changes = 0;
                for (const [id, row] of tables.sessions.entries()) {
                  if (row.uid === uid) {
                    tables.sessions.delete(id);
                    changes++;
                  }
                }
                return { meta: { changes } };
              }
              if (/^DELETE FROM sessions WHERE id = \?/i.test(normalized)) {
                const [id] = params;
                return { meta: { changes: tables.sessions.delete(id) ? 1 : 0 } };
              }
              if (/^DELETE FROM consent_logs WHERE uid = \?/i.test(normalized)) {
                const [uid] = params;
                let changes = 0;
                for (const [id, row] of tables.consent_logs.entries()) {
                  if (row.uid === uid) {
                    tables.consent_logs.delete(id);
                    changes++;
                  }
                }
                return { meta: { changes } };
              }
              if (/^DELETE FROM practice_attempts WHERE uid = \?/i.test(normalized)) {
                const [uid] = params;
                let changes = 0;
                for (const [id, row] of tables.practice_attempts.entries()) {
                  if (row.uid === uid) {
                    tables.practice_attempts.delete(id);
                    changes++;
                  }
                }
                return { meta: { changes } };
              }
              if (/^DELETE FROM practice_proctor_events WHERE uid = \?/i.test(normalized)) {
                const [uid] = params;
                const before = tables.practice_proctor_events.length;
                tables.practice_proctor_events = tables.practice_proctor_events.filter(e => e.uid !== uid);
                return { meta: { changes: before - tables.practice_proctor_events.length } };
              }
              if (/^INSERT INTO rate_limits/i.test(normalized)) {
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
            async first() {
              if (/^SELECT 1 AS ok/i.test(normalized)) return { ok: 1 };
              if (/^SELECT version, payload FROM otp_challenges WHERE uid = \?/i.test(normalized)) {
                return tables.otp_challenges.get(params[0]) || null;
              }
              if (/^SELECT uid, created_at, expires_at FROM sessions WHERE id = \?/i.test(normalized)) {
                return tables.sessions.get(params[0]) || null;
              }
              if (/^SELECT .* FROM consent_logs WHERE uid = \? AND consent_scope = 'account_signup'/i.test(normalized)) {
                const uid = params[0];
                const rows = [...tables.consent_logs.values()]
                  .filter(r => r.uid === uid && r.consent_scope === 'account_signup')
                  .sort((a, b) => a.consented_at - b.consented_at);
                return rows[0] || null;
              }
              if (/rate_limits/i.test(normalized)) {
                return { count: 1 };
              }
              return null;
            },
            async all() {
              if (/^SELECT .* FROM consent_logs WHERE uid = \?/i.test(normalized)) {
                const uid = params[0];
                const rows = [...tables.consent_logs.values()]
                  .filter(r => r.uid === uid)
                  .sort((a, b) => b.consented_at - a.consented_at);
                return { results: rows };
              }
              return { results: [] };
            }
          };
        }
      };
    }
  };
}

function createFakeSupabaseDb({ missingConsentSchema = false, initialAccounts = [] } = {}) {
  const tables = {
    mc_accounts: initialAccounts.map(a => ({ ...a })),
    mc_consent_logs: [],
    mc_audit_logs: [],
    mc_enrollment_audit: [],
    mc_enrollment_requests: [],
    mc_class_memberships: [],
    mc_classes: [],
    mc_parent_links: [],
    mc_attendance: [],
    mc_assignment_reviews: [],
    mc_practice_attempts: [],
    mc_practice_proctor_events: [],
    mc_forum_posts: [],
    mc_forum_comments: [],
    mc_data_rights_requests: [],
    mc_sessions: [],
    mc_otp_challenges: [],
    mc_rate_limits: [],
    mc_active_presence: [],
    mc_submissions: [],
    mc_notice_reads: [],
    mc_messages: [],
    mc_mail_outbox: []
  };

  function matchFilters(row, filters) {
    return filters.every(([op, col, val]) => {
      if (op === 'eq') return row[col] === val;
      if (op === 'in') return Array.isArray(val) && val.includes(row[col]);
      return true;
    });
  }

  return {
    tables,
    async rpc(name, args = {}) {
      if (name === 'mc_consume_rate') return { data: true, error: null };
      if (name === 'mc_request_staff_role') {
        const acc = tables.mc_accounts.find(a => a.uid === args.p_uid);
        if (!acc) return { data: null, error: { message: 'missing account' } };
        acc.pending_staff_role = args.p_role;
        return { data: args.p_role, error: null };
      }
      if (name === 'mc_record_consent') {
        if (missingConsentSchema) {
          return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.mc_record_consent' } };
        }
        if (!tables.mc_consent_logs.some(r => r.id === args.p_id)) {
          tables.mc_consent_logs.push({
            id: args.p_id,
            uid: args.p_uid,
            consent_scope: args.p_scope,
            policy_version: args.p_policy,
            consented_at: args.p_consented_at,
            auth_provider: args.p_provider || '',
            email_hash: args.p_email_hash || '',
            ip_hash: args.p_ip_hash || '',
            meta: args.p_meta || {}
          });
        }
        const acc = tables.mc_accounts.find(a => a.uid === args.p_uid);
        if (acc) {
          const iso = new Date(args.p_consented_at).toISOString();
          if (!acc.consented_at) acc.consented_at = iso;
          if (!acc.consented_policy_version) acc.consented_policy_version = args.p_policy;
          if (args.p_scope === 'staff_request') {
            if (!acc.staff_consented_at) acc.staff_consented_at = iso;
            acc.staff_consented_policy_version = args.p_policy;
          }
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      const state = { filters: [], orderCol: null, orderAsc: true, limitCount: null, mode: 'select', payload: null, selectCols: '*' };
      const execute = async (singleMode = null) => {
        if (missingConsentSchema && table === 'mc_consent_logs') {
          return { data: null, error: { code: 'PGRST205', message: 'Could not find the table public.mc_consent_logs' } };
        }
        if (missingConsentSchema && table === 'mc_accounts' && typeof state.selectCols === 'string' && state.selectCols.includes('consented_at')) {
          return { data: null, error: { code: '42703', message: 'column mc_accounts.consented_at does not exist' } };
        }
        const list = tables[table] || [];
        if (state.mode === 'insert') {
          const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
          for (const row of rows) {
            if (table === 'mc_consent_logs' && list.some(r => r.id === row.id)) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
            list.push({ ...row });
          }
          return { data: rows, error: null };
        }
        if (state.mode === 'upsert') {
          const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
          for (const row of rows) {
            const exists = list.some(r => r.uid && r.uid === row.uid);
            if (!exists) list.push({ created_at: new Date().toISOString(), ...row });
          }
          return { data: rows, error: null };
        }
        if (state.mode === 'update') {
          const matched = list.filter(r => matchFilters(r, state.filters));
          for (const r of matched) Object.assign(r, state.payload);
          return { data: matched, error: null };
        }
        if (state.mode === 'delete') {
          const remaining = [];
          const removed = [];
          for (const r of list) {
            if (matchFilters(r, state.filters)) removed.push(r);
            else remaining.push(r);
          }
          tables[table] = remaining;
          return { data: removed, error: null };
        }
        let rows = list.filter(r => matchFilters(r, state.filters)).map(r => ({ ...r }));
        if (state.orderCol) {
          rows.sort((a, b) => {
            const av = a[state.orderCol] ?? 0;
            const bv = b[state.orderCol] ?? 0;
            return state.orderAsc ? (av > bv ? 1 : av < bv ? -1 : 0) : (av < bv ? 1 : av > bv ? -1 : 0);
          });
        }
        if (Number.isInteger(state.limitCount)) rows = rows.slice(0, state.limitCount);
        if (singleMode === 'maybeSingle') return { data: rows[0] || null, error: null };
        if (singleMode === 'single') return { data: rows[0] || null, error: rows[0] ? null : { code: 'PGRST116', message: 'not found' } };
        return { data: rows, error: null };
      };
      const q = {
        select(cols = '*') {
          state.selectCols = cols;
          return q;
        },
        eq(col, val) {
          state.filters.push(['eq', col, val]);
          return q;
        },
        in(col, val) {
          state.filters.push(['in', col, val]);
          return q;
        },
        order(col, opts = {}) {
          state.orderCol = col;
          state.orderAsc = opts.ascending !== false;
          return q;
        },
        limit(n) {
          state.limitCount = n;
          return q;
        },
        insert(payload) {
          state.mode = 'insert';
          state.payload = payload;
          return q;
        },
        upsert(payload) {
          state.mode = 'upsert';
          state.payload = payload;
          return q;
        },
        update(payload) {
          state.mode = 'update';
          state.payload = payload;
          return q;
        },
        delete() {
          state.mode = 'delete';
          return q;
        },
        maybeSingle() {
          return execute('maybeSingle');
        },
        single() {
          return execute('single');
        },
        then(resolve, reject) {
          return execute(null).then(resolve, reject);
        }
      };
      return q;
    }
  };
}

test('initial signup (/api/auth/begin -> /api/auth/complete) persists durable consent beyond 180-day mc_audit_logs purge', async () => {
  const db = createFakeSupabaseDb();
  const d1 = createFakeD1();
  let lastOtpCode = '';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === ENV.MAIL_ENDPOINT) {
      const outer = JSON.parse(init.body);
      lastOtpCode = outer.code || (outer.payload ? JSON.parse(outer.payload).code : '');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const app = createWorker({
      db,
      d1,
      verify: async token => {
        if (token === 'tok-new-google') {
          return {
            uid: 'u-google-new',
            email: 'hs-moi@gmail.com',
            name: 'Học Sinh Mới',
            signInProvider: 'google.com',
            emailVerified: true
          };
        }
        throw new Error('bad token');
      }
    });

    const beginRes = await app.fetch(
      new Request('https://api.example.com/api/auth/begin', {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          authorization: 'Bearer tok-new-google',
          'content-type': 'application/json',
          'CF-Connecting-IP': '203.0.113.25'
        },
        body: JSON.stringify({ consentPrivacy: true, policyVersion: '1.2' })
      }),
      ENV
    );
    assert.equal(beginRes.status, 200);
    const beginJson = await beginRes.json();
    assert.match(beginJson.challengeId, /^[a-f0-9]{32}$/);
    assert.match(lastOtpCode, /^\d{6}$/);

    // Durable consent recorded in D1 and Supabase mc_consent_logs immediately at /api/auth/begin
    assert.equal(d1.tables.consent_logs.size, 1);
    assert.equal(db.tables.mc_consent_logs.length, 1);
    assert.equal(db.tables.mc_consent_logs[0].consent_scope, 'account_signup');
    assert.equal(db.tables.mc_consent_logs[0].policy_version, '1.2');
    assert.equal(db.tables.mc_consent_logs[0].email_hash, hashConsentEmail('hs-moi@gmail.com', ENV.MAIL_SECRET));

    // Complete OTP -> creates mc_accounts and stamps consented_at & consented_policy_version onto mc_accounts
    const completeRes = await app.fetch(
      new Request('https://api.example.com/api/auth/complete', {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          authorization: 'Bearer tok-new-google',
          'content-type': 'application/json',
          'CF-Connecting-IP': '203.0.113.25'
        },
        body: JSON.stringify({ challengeId: beginJson.challengeId, code: lastOtpCode })
      }),
      ENV
    );
    assert.equal(completeRes.status, 200);

    const createdAcc = db.tables.mc_accounts.find(a => a.uid === 'u-google-new');
    assert.ok(createdAcc, 'account should be created on auth.complete');
    assert.ok(createdAcc.consented_at, 'mc_accounts.consented_at must be stamped');
    assert.equal(createdAcc.consented_policy_version, '1.2');

    // Simulate 180-day audit log purge wiping mc_audit_logs completely
    db.tables.mc_audit_logs = [];

    // Export personal data -> durable account_signup consent MUST still be present
    const exported = await exportPersonalData(db, {
      actor: { uid: 'u-google-new', name: 'Học Sinh Mới', email: 'hs-moi@gmail.com', roles: ['student'], status: 'active' },
      d1
    });
    assert.equal(exported.consentHistory.length, 1);
    assert.equal(exported.consentHistory[0].scope, 'account_signup');
    assert.equal(exported.consentHistory[0].policyVersion, '1.2');
    assert.equal(exported.consentHistory[0].authProvider, 'google.com');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('staff-request persists durable consent in both primary Supabase mode and D1 fallback mode', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });

  try {
    // Case A: Primary Supabase schema applied
    const dbPrimary = createFakeSupabaseDb({
      missingConsentSchema: false,
      initialAccounts: [{ uid: 'staff-1', display_name: 'Cô Giáo Mới', email: 'gv@example.com', status: 'pending', roles: [], pending_staff_role: null }]
    });
    const d1Primary = createFakeD1();
    const res1 = await enrollment(
      new Request('https://api.example.com/api/enrollment/staff-request', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '198.51.100.7' },
        body: JSON.stringify({ role: 'teacher', consentPrivacy: true, policyVersion: '1.2' })
      }),
      '/api/enrollment/staff-request',
      { db: dbPrimary, d1: d1Primary, actor: { uid: 'staff-1', email: 'gv@example.com', status: 'pending', roles: [], pendingStaffRole: null }, env: ENV, limit: async () => true }
    );
    assert.equal(res1.status, 200);
    assert.equal(dbPrimary.tables.mc_consent_logs.length, 1);
    assert.equal(dbPrimary.tables.mc_consent_logs[0].consent_scope, 'staff_request');
    assert.ok(dbPrimary.tables.mc_accounts[0].staff_consented_at);
    assert.equal(dbPrimary.tables.mc_accounts[0].staff_consented_policy_version, '1.2');
    assert.equal(d1Primary.tables.consent_logs.size, 1);

    // Case B: Supabase migration NOT yet applied -> D1 consent_logs still stores durable consent and surfaces in export!
    const dbPreMig = createFakeSupabaseDb({
      missingConsentSchema: true,
      initialAccounts: [{ uid: 'staff-2', display_name: 'Trợ Giảng Mới', email: 'tg@example.com', status: 'pending', roles: [], pending_staff_role: null }]
    });
    const d1Fallback = createFakeD1();
    const res2 = await enrollment(
      new Request('https://api.example.com/api/enrollment/staff-request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'assistant', consentPrivacy: true, policyVersion: '1.2' })
      }),
      '/api/enrollment/staff-request',
      { db: dbPreMig, d1: d1Fallback, actor: { uid: 'staff-2', email: 'tg@example.com', status: 'pending', roles: [], pendingStaffRole: null }, env: ENV, limit: async () => true }
    );
    assert.equal(res2.status, 200);
    assert.equal(d1Fallback.tables.consent_logs.size, 1);

    // Purge mc_audit_logs -> D1 durable consent still surfaces in exportPersonalData
    dbPreMig.tables.mc_audit_logs = [];
    const exp2 = await exportPersonalData(dbPreMig, {
      actor: { uid: 'staff-2', name: 'Trợ Giảng Mới', email: 'tg@example.com', roles: ['assistant'], status: 'active' },
      d1: d1Fallback
    });
    assert.equal(exp2.consentHistory.length, 1);
    assert.equal(exp2.consentHistory[0].scope, 'staff_request');
    assert.equal(exp2.consentHistory[0].policyVersion, '1.2');
    assert.equal(exp2.consentHistory[0].role, 'assistant');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('listUserConsentHistory deduplicates identical consent across D1, Supabase, mc_accounts, and mc_enrollment_audit', async () => {
  const ts = Date.parse('2026-12-06T03:00:00.000Z');
  const db = createFakeSupabaseDb({
    initialAccounts: [{
      uid: 'u-dedup',
      display_name: 'HS',
      consented_at: new Date(ts).toISOString(),
      consented_policy_version: '1.2'
    }]
  });
  const d1 = createFakeD1();
  await recordDurableConsent({
    db,
    d1,
    env: ENV,
    uid: 'u-dedup',
    email: 'hs@example.com',
    scope: 'account_signup',
    policyVersion: '1.2',
    consentedAt: ts,
    authProvider: 'google.com',
    idempotencyKey: 'account_signup:u-dedup:1.2'
  });
  await recordDurableConsent({
    db,
    d1,
    env: ENV,
    uid: 'u-dedup',
    email: 'hs@example.com',
    scope: 'enrollment_submit',
    policyVersion: '1.2',
    consentedAt: ts + 120000,
    meta: { version: 1 },
    idempotencyKey: 'enrollment_submit:u-dedup:v1:1.2'
  });

  const history = await listUserConsentHistory({
    db,
    d1,
    uid: 'u-dedup',
    accountRow: db.tables.mc_accounts[0],
    enrollmentAuditRows: [{ request_id: 'enr-1', event: 'consent_privacy:1.2', version: 1, created_at: new Date(ts + 120000).toISOString() }]
  });
  assert.equal(history.length, 2);
  assert.equal(history[0].scope, 'enrollment_submit');
  assert.equal(history[0].requestId, 'enr-1');
  assert.equal(history[1].scope, 'account_signup');
  assert.equal(history[1].authProvider, 'google.com');
  assert.equal(normalizePolicyVersion('  1.2 '), '1.2');
  assert.equal(normalizePolicyVersion(''), '1.2');
});

test('withdraw_consent preserves D1 consent_logs and practice_attempts while delete_account removes them', async () => {
  const db = createFakeSupabaseDb({
    initialAccounts: [
      { uid: 'adm', display_name: 'Admin', email: 'admin@example.com', roles: ['admin'], status: 'active' },
      { uid: 'stu-w', display_name: 'HS Rút', email: 'w@example.com', roles: ['student'], status: 'active' },
      { uid: 'stu-d', display_name: 'HS Xóa', email: 'd@example.com', roles: ['student'], status: 'active' }
    ]
  });
  const d1 = createFakeD1();
  const now = Date.now();
  await recordDurableConsent({ db, d1, env: ENV, uid: 'stu-w', scope: 'account_signup', policyVersion: '1.2', consentedAt: now });
  await recordDurableConsent({ db, d1, env: ENV, uid: 'stu-d', scope: 'account_signup', policyVersion: '1.2', consentedAt: now });
  d1.tables.practice_attempts.set('att-w', { id: 'att-w', uid: 'stu-w' });
  d1.tables.practice_attempts.set('att-d', { id: 'att-d', uid: 'stu-d' });
  d1.tables.sessions.set('s'.repeat(64), { id: 's'.repeat(64), uid: 'stu-w', created_at: now, expires_at: now + 60000 });

  db.tables.mc_data_rights_requests.push(
    {
      id: 'req-w',
      uid: 'stu-w',
      requester_name: 'HS Rút',
      requester_email: 'w@example.com',
      requester_role: 'Học sinh',
      request_type: 'withdraw_consent',
      details: 'Xin tạm ngừng xử lý',
      status: 'pending',
      created_at: now,
      updated_at: now
    },
    {
      id: 'req-d',
      uid: 'stu-d',
      requester_name: 'HS Xóa',
      requester_email: 'd@example.com',
      requester_role: 'Học sinh',
      request_type: 'delete_account',
      details: 'Xin xóa dữ liệu cá nhân',
      status: 'pending',
      created_at: now,
      updated_at: now
    }
  );

  const adminActor = { uid: 'adm', name: 'Admin', email: 'admin@example.com', roles: ['admin'], status: 'active' };
  const fakeFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });

  // Approve withdraw_consent -> sessions cleared, but consent_logs and practice_attempts preserved!
  const resW = await handleDataRightsRoutes(
    new Request('https://api.example.com/api/admin/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'req-w', decision: 'approve', adminNote: 'Đã ngừng xử lý.' })
    }),
    '/api/admin/data-requests',
    { db, actor: adminActor, env: ENV, d1, fetchImpl: fakeFetch }
  );
  assert.equal(resW.status, 200);
  assert.equal(d1.tables.sessions.size, 0);
  assert.equal([...d1.tables.consent_logs.values()].filter(r => r.uid === 'stu-w').length, 1);
  assert.ok(d1.tables.practice_attempts.has('att-w'));

  // Approve delete_account -> consent_logs (D1 & Supabase) and practice_attempts removed!
  const resD = await handleDataRightsRoutes(
    new Request('https://api.example.com/api/admin/data-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'req-d', decision: 'approve', adminNote: 'Đã xóa toàn bộ dữ liệu.' })
    }),
    '/api/admin/data-requests',
    { db, actor: adminActor, env: ENV, d1, fetchImpl: fakeFetch }
  );
  assert.equal(resD.status, 200);
  assert.equal([...d1.tables.consent_logs.values()].filter(r => r.uid === 'stu-d').length, 0);
  assert.equal(db.tables.mc_consent_logs.filter(r => r.uid === 'stu-d').length, 0);
  assert.equal(d1.tables.practice_attempts.has('att-d'), false);
});

test('SQL schemas enforce durable consent storage, RLS, and 12-month / 365-day audit log retention with consent exclusion', async () => {
  const migrationSql = await fs.readFile(path.resolve('supabase/migrations/202612060038_durable_consent_evidence.sql'), 'utf8');
  const retentionMigrationSql = await fs.readFile(path.resolve('supabase/migrations/202612060040_audit_log_retention_365d.sql'), 'utf8');
  const d1SchemaSql = await fs.readFile(path.resolve('worker/schema.sql'), 'utf8');

  assert.match(migrationSql, /add column if not exists consented_at timestamptz/i);
  assert.match(migrationSql, /add column if not exists consented_policy_version text/i);
  assert.match(migrationSql, /create table if not exists public\.mc_consent_logs/i);
  assert.match(migrationSql, /alter table public\.mc_consent_logs enable row level security/i);
  assert.match(migrationSql, /revoke all on public\.mc_consent_logs from public, anon, authenticated/i);
  assert.match(migrationSql, /create or replace function public\.mc_record_consent/i);
  assert.match(migrationSql, /target_type not in \('data_rights_request', 'consent_evidence'\)/i);
  assert.match(migrationSql, /coalesce\(meta->>'consentPrivacy', ''\) <> 'true'/i);

  assert.match(retentionMigrationSql, /31536000000/);
  assert.match(retentionMigrationSql, /interval '12 months'/i);
  assert.match(retentionMigrationSql, /target_type not in \('data_rights_request', 'consent_evidence'\)/i);
  assert.match(retentionMigrationSql, /coalesce\(meta->>'consentPrivacy', ''\) <> 'true'/i);

  assert.match(d1SchemaSql, /CREATE TABLE IF NOT EXISTS consent_logs/i);
  assert.match(d1SchemaSql, /CREATE INDEX IF NOT EXISTS consent_logs_uid_time ON consent_logs\(uid, consented_at DESC\)/i);
});
