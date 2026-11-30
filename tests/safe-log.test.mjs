import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createWorker } from '../worker/index.mjs';
import { business } from '../worker/business.mjs';
import { data } from '../worker/policy.mjs';
import { normalizeLogRoute, safeErrorCode, logSafeError } from '../worker/safe-log.mjs';

const SECRET_SNIPPETS = [
  'phuhuynh.test@example.com',
  '0912345678',
  '654321',
  'Session secret_token_12345',
  'sb_secret_live_12345',
  'v1.secret',
  'AIzaSyFake',
  'cls-secret-999',
  'les-888',
  'fil-777'
];

function makeLeakyError(code = '23505') {
  const err = new Error(
    'Failed query email=phuhuynh.test@example.com phone=0912345678 otp=654321 Session secret_token_12345 sb_secret_live_12345 https://api.example.com/api/video-media?ticket=v1.secret&key=AIzaSyFake cls-secret-999 les-888 fil-777'
  );
  err.code = code;
  return err;
}

function captureConsoleErrors(fn) {
  const calls = [];
  const origError = console.error;
  console.error = (...args) => calls.push(args);
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      console.error = origError;
    })
    .then((res) => ({ calls, res }));
}

test('normalizeLogRoute, safeErrorCode, and logSafeError strip IDs, queries, PII, and credentials', async () => {
  assert.equal(
    normalizeLogRoute('/api/classes/cls-secret-999/lessons/les-888/files/fil-777?ticket=v1.secret&key=AIzaSyFake'),
    '/api/classes/:id/lessons/:id/files/:id'
  );
  assert.equal(
    normalizeLogRoute('/api/exams/123e4567-e89b-12d3-a456-426614174000/attempts/att_0123456789abcdef'),
    '/api/exams/:id/attempts/:id'
  );
  assert.equal(safeErrorCode(makeLeakyError('42P01')), '42P01');
  assert.equal(safeErrorCode(new TypeError('sb_secret_live_12345')), 'TypeError');
  assert.equal(safeErrorCode({ message: 'leak', code: 'invalid code with spaces' }), 'UNEXPECTED_ERROR');

  const { calls } = await captureConsoleErrors(() => {
    logSafeError('MC_TEST_EVENT', {
      path: '/api/classes/cls-secret-999/notices/ntc-123/files?ticket=v1.secret',
      error: makeLeakyError('PGRST204'),
      extra: {
        stage: 'upload',
        leaky: 'phuhuynh.test@example.com',
        phone: '0912345678',
        secret: 'sb_secret_live_12345',
        okNum: 503
      }
    });
  });

  assert.equal(calls.length, 1);
  const serialized = JSON.stringify(calls[0]);
  for (const needle of SECRET_SNIPPETS) {
    assert.equal(serialized.includes(needle), false, `Log must not contain ${needle}`);
  }
  assert.equal(calls[0][0], 'MC_TEST_EVENT');
  assert.match(calls[0][1].errId, /^[a-f0-9-]{12}$/);
  assert.equal(calls[0][1].route, '/api/classes/:id/notices/:id/files');
  assert.equal(calls[0][1].code, 'PGRST204');
  assert.equal(calls[0][1].stage, 'upload');
  assert.equal(calls[0][1].okNum, 503);
  assert.equal(calls[0][1].leaky, undefined);
  assert.equal(calls[0][1].phone, undefined);
  assert.equal(calls[0][1].secret, undefined);
});

test('worker/index.mjs, worker/policy.mjs, and worker/business.mjs emit safe logs without leaking PII/secrets', async () => {
  const origin = 'https://mathcenter.example.com';
  const env = {
    ALLOWED_ORIGIN: origin,
    SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
    SUPABASE_SECRET: 'test-only',
    MAIL_SECRET: 'x'.repeat(32),
    MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
    FIREBASE_API_KEY: 'public-config',
    GOOGLE_DRIVE_CLIENT_ID: 'cid',
    GOOGLE_DRIVE_CLIENT_SECRET: 'csec',
    GOOGLE_DRIVE_REFRESH_TOKEN: 'rtok'
  };

  // 1. policy.mjs data({ error })
  const dbPolicyCapture = await captureConsoleErrors(() => {
    assert.throws(() => data({ error: makeLeakyError('22P02') }), (e) => e.status === 503);
  });
  const policyLog = JSON.stringify(dbPolicyCapture.calls);
  for (const needle of SECRET_SNIPPETS) {
    assert.equal(policyLog.includes(needle), false, `policy log leaked ${needle}`);
  }
  assert.equal(dbPolicyCapture.calls[0][0], 'MC_DB_ERROR');
  assert.equal(dbPolicyCapture.calls[0][1].code, '22P02');
  assert.ok(dbPolicyCapture.calls[0][1].errId);

  // 2. worker/index.mjs MC_UNEXPECTED_ERROR
  const token = 's'.repeat(43);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const dbForWorker = {
    rpc: async () => ({ data: true, error: null }),
    from(name) {
      const filters = [];
      const q = {
        select() { return q; },
        eq(k, v) { filters.push((r) => r[k] === v); return q; },
        in() { return q; },
        maybeSingle: async () => {
          if (name === 'mc_sessions') {
            return { data: { id: tokenHash, uid: 'admin-1', created_at: Date.now() - 1000, expires_at: Date.now() + 60000 }, error: null };
          }
          if (name === 'mc_accounts') {
            return { data: { uid: 'admin-1', display_name: 'Admin', email: 'adm@example.test', status: 'active', roles: ['admin'] }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); }
      };
      return q;
    }
  };
  const worker = createWorker({
    db: dbForWorker,
    verify: async () => ({ uid: 'admin-1' }),
    business: async () => {
      throw makeLeakyError('WORKER_BOOM');
    }
  });
  const workerCapture = await captureConsoleErrors(() =>
    worker.fetch(
      new Request('https://example.test/api/classes/cls-secret-999/lessons/les-888/files/fil-777?ticket=v1.secret&key=AIzaSyFake', {
        method: 'GET',
        headers: {
          origin,
          authorization: `Session ${token}`,
          'x-firebase-token': 'fb'
        }
      }),
      env
    )
  );
  assert.equal(workerCapture.res.status, 500);
  const workerBody = await workerCapture.res.text();
  const workerLog = JSON.stringify(workerCapture.calls);
  for (const needle of SECRET_SNIPPETS) {
    assert.equal(workerLog.includes(needle), false, `worker log leaked ${needle}`);
    assert.equal(workerBody.includes(needle), false, `worker response leaked ${needle}`);
  }
  assert.equal(workerCapture.calls[0][0], 'MC_UNEXPECTED_ERROR');
  assert.equal(workerCapture.calls[0][1].route, '/api/classes/:id/lessons/:id/files/:id');
  assert.equal(workerCapture.calls[0][1].code, 'WORKER_BOOM');
  assert.ok(workerCapture.calls[0][1].errId);

  // 3. worker/business.mjs MC_ASSIGNMENT_FOLDER_INIT_FAILED
  const adminActor = { uid: 'admin-1', status: 'active', roles: ['admin'], memberships: [], childMemberships: [] };
  const bizDb = {
    from() {
      return {
        insert: async () => ({ data: [{ id: 'a1' }], error: null }),
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: null, error: null })
      };
    }
  };
  const bizCapture = await captureConsoleErrors(() =>
    business(
      new Request('https://example.test/api/classes/cls-secret-999/assignments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'BT', instructions: 'Làm bài', opensAt: 1000, closesAt: 2000 })
      }),
      '/api/classes/cls-secret-999/assignments',
      {
        db: bizDb,
        actor: adminActor,
        env,
        openDrive: async () => {
          throw makeLeakyError('DRIVE_INIT_ERR');
        }
      }
    )
  );
  assert.equal(bizCapture.res.status, 201);
  const bizLog = JSON.stringify(bizCapture.calls);
  for (const needle of SECRET_SNIPPETS) {
    assert.equal(bizLog.includes(needle), false, `business log leaked ${needle}`);
  }
  assert.equal(bizCapture.calls[0][0], 'MC_ASSIGNMENT_FOLDER_INIT_FAILED');
  assert.equal(bizCapture.calls[0][1].route, '/api/classes/:id/assignments');
  assert.equal(bizCapture.calls[0][1].code, 'DRIVE_INIT_ERR');
  assert.ok(bizCapture.calls[0][1].errId);
});
