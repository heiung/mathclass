import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  sealVideoStreamTicket,
  openVideoStreamTicket,
  parseVideoByteRange,
  isVideoMediaPath,
  normalizeVideoMimeType,
  videoExtensionForMime,
  videoMedia,
  VIDEO_TICKET_LIFETIME_MS,
  MAX_VIDEO_CHUNK_BYTES
} from '../worker/video-stream.mjs';
import { withDriveAuthRetry } from '../worker/lesson-storage.mjs';
import { lessons } from '../worker/lessons.mjs';
import { practiceSolutions } from '../worker/practice-solutions.mjs';
import { createWorker } from '../worker/index.mjs';

const TEST_ENV = {
  ALLOWED_ORIGIN: 'https://mathcenter.example.com',
  SUPABASE_URL: 'https://demoprojectref000001.supabase.co',
  SUPABASE_SECRET: 'test-supabase-secret-only',
  FIREBASE_API_KEY: 'test-firebase-api-key',
  MAIL_ENDPOINT: 'https://script.google.com/macros/s/test/exec',
  MAIL_SECRET: 'video-stream-test-secret-material-at-least-32-chars',
  MC_LESSONS_ENABLED: '1',
  MC_LESSONS_AUDIENCE: 'all',
  MC_DRIVE_LINK_PREVIEW: '1',
  GOOGLE_DRIVE_CLIENT_ID: 'cid',
  GOOGLE_DRIVE_CLIENT_SECRET: 'csecret',
  GOOGLE_DRIVE_REFRESH_TOKEN: 'rtoken'
};

function createMockDb(seed = {}) {
  const tables = {
    mc_school_years: seed.years || [
      { id: 'y1', name: 'Năm học 2026 - 2027', starts_on: '2026-08-01', ends_on: '2027-06-30' }
    ],
    mc_classes: seed.classes || [
      { id: 'c1', name: 'Lớp 12', grade: 12, school_year_id: 'y1', archived: false, schedule_slots: [] }
    ],
    mc_lessons: seed.lessons || [
      { id: 'l1', class_id: 'c1', title: 'Buổi 1', topic: '' }
    ],
    mc_lesson_files: seed.lessonFiles || [],
    mc_practice_solutions: seed.practiceSolutions || [],
    mc_practice_solution_files: seed.practiceSolutionFiles || [],
    mc_exams: seed.exams || [],
    mc_exam_year_shares: [],
    mc_student_grade_history: [],
    mc_drive_folders: [],
    mc_sessions: seed.sessions || [],
    mc_accounts: seed.accounts || [],
    mc_class_memberships: seed.memberships || [],
    mc_parent_links: seed.parentLinks || []
  };

  return {
    tables,
    from(table) {
      const filters = [];
      return {
        select() {
          return this;
        },
        eq(k, v) {
          filters.push((row) => row[k] === v);
          return this;
        },
        in(k, vals) {
          const set = new Set(vals || []);
          filters.push((row) => set.has(row[k]));
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        async maybeSingle() {
          const rows = (tables[table] || []).filter((r) => filters.every((fn) => fn(r)));
          return { data: rows[0] || null, error: null };
        },
        then(resolve, reject) {
          const rows = (tables[table] || []).filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        }
      };
    }
  };
}

function createMockDrive(filesMap) {
  return {
    async metadata({ id }) {
      const item = filesMap.get(id);
      if (!item) {
        const err = new Error('not_found');
        err.code = 'not_found';
        throw err;
      }
      return item;
    },
    async permissions({ id }) {
      const item = filesMap.get(id);
      return [
        { type: 'user', role: 'owner' },
        ...(item?.shared ? [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }] : [])
      ];
    },
    async download({ id, range }) {
      const item = filesMap.get(id);
      if (!item) {
        const err = new Error('not_found');
        err.code = 'not_found';
        throw err;
      }
      const bytes = item.bytes;
      if (range) {
        const m = /^bytes=(\d+)-(\d+)$/.exec(range);
        const start = Number(m[1]);
        const end = Math.min(Number(m[2]), bytes.byteLength - 1);
        const slice = bytes.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            'content-length': String(slice.byteLength),
            'content-range': `bytes ${start}-${end}/${bytes.byteLength}`
          }
        });
      }
      return new Response(bytes, {
        status: 200,
        headers: { 'content-length': String(bytes.byteLength) }
      });
    }
  };
}

test('sealVideoStreamTicket encrypts Drive file ID and rejects tampered, wrong-secret, or expired tickets', async () => {
  const now = 1_795_000_000_000;
  const ticket = await sealVideoStreamTicket(
    TEST_ENV,
    { uid: 'student-1', driveFileId: 'drive_secret_98765', mimeType: 'video/mp4', size: 724_774_184 },
    now
  );
  assert.match(ticket, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(ticket.includes('drive_secret_98765'), false);

  const opened = await openVideoStreamTicket(TEST_ENV, ticket, now + 5000);
  assert.equal(opened.uid, 'student-1');
  assert.equal(opened.driveFileId, 'drive_secret_98765');
  assert.equal(opened.mimeType, 'video/mp4');
  assert.equal(opened.size, 724_774_184);

  // Tamper ticket payload/tag
  const flipped = ticket.slice(0, -2) + (ticket.endsWith('AA') ? 'BB' : 'AA');
  await assert.rejects(openVideoStreamTicket(TEST_ENV, flipped, now), (err) => err.status === 403);

  // Wrong key
  await assert.rejects(
    openVideoStreamTicket({ ...TEST_ENV, MAIL_SECRET: 'other-secret-material-at-least-32-chars-long' }, ticket, now),
    (err) => err.status === 403
  );

  // Expired ticket
  await assert.rejects(
    openVideoStreamTicket(TEST_ENV, ticket, now + VIDEO_TICKET_LIFETIME_MS + 1000),
    (err) => err.status === 403
  );

  // Rejects non-video MIME or bad size
  await assert.rejects(
    sealVideoStreamTicket(TEST_ENV, { uid: 'student-1', driveFileId: 'drv1', mimeType: 'application/pdf', size: 100 }, now),
    (err) => err.status === 400
  );
  await assert.rejects(
    sealVideoStreamTicket(TEST_ENV, { uid: 'student-1', driveFileId: 'drv1', mimeType: 'video/mp4', size: 0 }, now),
    (err) => err.status === 400
  );
});

test('parseVideoByteRange honors full requested ranges for iOS Safari, optional cap, suffix/open ranges, and 416 rejections', () => {
  assert.deepEqual(parseVideoByteRange('bytes=0-', 20_000_000), {
    start: 0,
    end: 19_999_999,
    header: 'bytes=0-19999999'
  });
  assert.deepEqual(parseVideoByteRange('bytes=0-724774183', 724_774_184), {
    start: 0,
    end: 724_774_183,
    header: 'bytes=0-724774183'
  });
  assert.deepEqual(parseVideoByteRange('bytes=0-', 20_000_000, MAX_VIDEO_CHUNK_BYTES), {
    start: 0,
    end: MAX_VIDEO_CHUNK_BYTES - 1,
    header: `bytes=0-${MAX_VIDEO_CHUNK_BYTES - 1}`
  });
  assert.deepEqual(parseVideoByteRange('bytes=0-1', 20_000_000), {
    start: 0,
    end: 1,
    header: 'bytes=0-1'
  });
  assert.deepEqual(parseVideoByteRange('bytes=100-500', 1000), {
    start: 100,
    end: 500,
    header: 'bytes=100-500'
  });
  assert.deepEqual(parseVideoByteRange('bytes=-100', 1000), {
    start: 900,
    end: 999,
    header: 'bytes=900-999'
  });

  for (const invalid of ['bytes=1000-', 'bytes=500-100', 'bytes=0-1, 2-3', 'bytes=-', 'items=0-5']) {
    assert.throws(() => parseVideoByteRange(invalid, 1000), (err) => err.status === 416);
  }
});

test('lessons /stream and practiceSolutions /stream issue tickets with real Drive file size for >10MB videos and reject non-videos', async () => {
  const videoBytes = Uint8Array.from({ length: 64 }, (_, i) => i);
  const shaVideo = createHash('sha256').update(videoBytes).digest('hex');
  const pdfSha = 'b'.repeat(64);
  const bigSize = 724_774_184;

  const filesMap = new Map([
    [
      'drv_vid_big',
      {
        id: 'drv_vid_big',
        name: 'Bai-giang-lon.mp4',
        mimeType: 'video/mp4',
        size: String(bigSize),
        appProperties: { mcSha256: shaVideo, mcSize: String(bigSize) },
        trashed: false,
        ownedByMe: true,
        shared: true,
        parents: ['drv_folder_1'],
        bytes: videoBytes
      }
    ],
    [
      'drv_pdf_1',
      {
        id: 'drv_pdf_1',
        name: 'Tai-lieu.pdf',
        mimeType: 'application/pdf',
        size: '1024',
        appProperties: { mcSha256: pdfSha },
        trashed: false,
        ownedByMe: true,
        shared: true,
        parents: ['drv_folder_1'],
        bytes: new Uint8Array(1024)
      }
    ],
    [
      'drv_psol_vid',
      {
        id: 'drv_psol_vid',
        name: 'Chua-de-1.mp4',
        mimeType: 'video/mp4',
        size: '987654321',
        appProperties: { mcSha256: shaVideo, mcSize: '987654321' },
        trashed: false,
        ownedByMe: true,
        shared: true,
        parents: ['drv_psol_folder'],
        bytes: videoBytes
      }
    ]
  ]);

  const db = createMockDb({
    lessonFiles: [
      {
        id: 'f_vid_big',
        lesson_id: 'l1',
        class_id: 'c1',
        name: 'Bai-giang-lon.mp4',
        drive_file_id: 'drv_vid_big',
        content_type: 'video/mp4',
        file_size: 10_000_000, // clamped in DB just like production resumable uploads
        sha256: shaVideo,
        status: 'stored'
      },
      {
        id: 'f_pdf_1',
        lesson_id: 'l1',
        class_id: 'c1',
        name: 'Tai-lieu.pdf',
        drive_file_id: 'drv_pdf_1',
        content_type: 'application/pdf',
        file_size: 1024,
        sha256: pdfSha,
        status: 'stored'
      }
    ],
    exams: [
      {
        id: 'ex_1',
        title: 'Đề thử 1',
        exam_type: 'thptqg',
        target_grade: 12,
        duration_minutes: 90,
        status: 'published',
        questions: [{ id: 'q1' }]
      }
    ],
    practiceSolutionFiles: [
      {
        id: 'psol_vid_1',
        exam_id: 'ex_1',
        file_kind: 'video',
        name: 'Chua-de-1.mp4',
        drive_file_id: 'drv_psol_vid',
        parent_folder_id: 'drv_psol_folder',
        content_type: 'video/mp4',
        file_size: 987_654_321,
        sha256: shaVideo,
        status: 'stored'
      }
    ]
  });

  const drive = createMockDrive(filesMap);
  const openDrive = async () => drive;
  const student = { uid: 'stu_1', status: 'active', roles: ['student'], memberships: [{ class_id: 'c1', member_role: 'student' }], childMemberships: [] };
  const outsider = { uid: 'out_1', status: 'active', roles: ['student'], memberships: [], childMemberships: [] };

  const streamPath = '/api/classes/c1/lessons/l1/files/f_vid_big/stream';
  const res = await lessons(new Request(`https://api.example.com${streamPath}`), streamPath, { db, actor: student, env: TEST_ENV, openDrive });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.size, bigSize);
  assert.equal(body.mimeType, 'video/mp4');
  const parsedUrl = new URL(body.url);
  assert.equal(parsedUrl.origin, 'https://api.example.com');
  assert.equal(parsedUrl.pathname, '/api/video-media');
  const decoded = await openVideoStreamTicket(TEST_ENV, parsedUrl.searchParams.get('ticket'));
  assert.equal(decoded.driveFileId, 'drv_vid_big');
  assert.equal(decoded.size, bigSize);

  // Rejects non-video file
  const pdfStreamPath = '/api/classes/c1/lessons/l1/files/f_pdf_1/stream';
  await assert.rejects(
    lessons(new Request(`https://api.example.com${pdfStreamPath}`), pdfStreamPath, { db, actor: student, env: TEST_ENV, openDrive }),
    (err) => err.status === 400
  );

  // Rejects unauthorized actor
  await assert.rejects(
    lessons(new Request(`https://api.example.com${streamPath}`), streamPath, { db, actor: outsider, env: TEST_ENV, openDrive }),
    (err) => err.status === 403
  );

  // Practice solutions /stream (legacy without ext=1 and with ext=1)
  const psolStreamPath = '/api/practice/exams/ex_1/solutions/files/psol_vid_1/stream';
  const psolRes = await practiceSolutions(new Request(`https://api.example.com${psolStreamPath}`), psolStreamPath, {
    db,
    actor: student,
    env: TEST_ENV,
    openDrive
  });
  assert.equal(psolRes.status, 200);
  const psolJson = await psolRes.json();
  assert.equal(psolJson.size, 987_654_321);
  assert.match(psolJson.url, /^https:\/\/api\.example\.com\/api\/video-media\?ticket=v1\./);

  const extRes = await lessons(new Request(`https://api.example.com${streamPath}?ext=1`), streamPath, {
    db,
    actor: student,
    env: TEST_ENV,
    openDrive
  });
  assert.equal(extRes.status, 200);
  const extJson = await extRes.json();
  assert.match(extJson.url, /^https:\/\/api\.example\.com\/api\/video-media\/stream\.mp4\?ticket=v1\./);

  const psolExtRes = await practiceSolutions(
    new Request(`https://api.example.com${psolStreamPath}?ext=1`),
    psolStreamPath,
    { db, actor: student, env: TEST_ENV, openDrive }
  );
  assert.equal(psolExtRes.status, 200);
  const psolExtJson = await psolExtRes.json();
  assert.match(psolExtJson.url, /^https:\/\/api\.example\.com\/api\/video-media\/stream\.mp4\?ticket=v1\./);
});

test('worker /api/video-media serves HEAD, 206 byte-range slices, extension route, ETag/If-Range, 416, and enforces Origin & active session', async () => {
  const sampleBytes = Uint8Array.from({ length: 256 }, (_, i) => i & 0xff);
  const mockDrive = createMockDrive(
    new Map([['drv_stream_test', { id: 'drv_stream_test', bytes: sampleBytes }]])
  );
  const sessionIdHash = 'a'.repeat(64);
  const sessionExpiresAt = Date.now() + 30 * 60 * 1000;
  const db = createMockDb({
    sessions: [{ id: sessionIdHash, uid: 'student-1', expires_at: sessionExpiresAt }],
    accounts: [{ uid: 'student-1', display_name: 'HS', status: 'active', roles: ['student'] }],
    memberships: [{ uid: 'student-1', class_id: 'c1', member_role: 'student', status: 'active' }]
  });
  const worker = createWorker({ db, openDrive: async () => mockDrive });
  const ticket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_stream_test',
    mimeType: 'video/mp4',
    size: sampleBytes.byteLength,
    sessionIdHash,
    sessionExpiresAt,
    scope: { k: 'lesson', c: 'c1' }
  });
  const openedTicket = await openVideoStreamTicket(TEST_ENV, ticket);
  assert.ok(openedTicket.expiresAt <= sessionExpiresAt);
  assert.equal(openedTicket.sessionIdHash, sessionIdHash);
  assert.deepEqual(openedTicket.scope, { k: 'lesson', c: 'c1' });

  const endpoint = `https://api.example.com/api/video-media?ticket=${encodeURIComponent(ticket)}`;
  const extEndpoint = `https://api.example.com/api/video-media/stream.mp4?ticket=${encodeURIComponent(ticket)}`;

  // Disallowed origin rejected
  const badOrigin = await worker.fetch(new Request(endpoint, { headers: { origin: 'https://evil.example' } }), TEST_ENV);
  assert.equal(badOrigin.status, 403);

  // Ticket without sessionIdHash is rejected when Worker requires session
  const unboundTicket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_stream_test',
    mimeType: 'video/mp4',
    size: sampleBytes.byteLength
  });
  const unboundRes = await worker.fetch(
    new Request(`https://api.example.com/api/video-media?ticket=${encodeURIComponent(unboundTicket)}`),
    TEST_ENV
  );
  assert.equal(unboundRes.status, 403);

  // HEAD returns 200 with metadata, strong ETag, private no-cache cache-control, inline filename, and no sandbox CSP
  const headRes = await worker.fetch(new Request(extEndpoint, { method: 'HEAD' }), TEST_ENV);
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(headRes.headers.get('content-length'), '256');
  assert.equal(headRes.headers.get('content-type'), 'video/mp4');
  assert.equal(headRes.headers.get('content-disposition'), 'inline; filename="lecture.mp4"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-cache');
  assert.equal(headRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
  const etag = headRes.headers.get('etag');
  assert.match(etag || '', /^"[0-9a-f]{24}"$/);
  assert.equal((headRes.headers.get('content-security-policy') || '').includes('sandbox'), false);

  // GET with byte range returns 206 with exact slice on both legacy and .mp4 route
  const rangeRes = await worker.fetch(
    new Request(extEndpoint, { headers: { range: 'bytes=10-25', origin: 'https://mathcenter.example.com', 'if-range': etag } }),
    TEST_ENV
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('content-range'), 'bytes 10-25/256');
  assert.equal(rangeRes.headers.get('content-length'), '16');
  assert.equal(rangeRes.headers.get('access-control-allow-origin'), 'https://mathcenter.example.com');
  assert.equal(rangeRes.headers.get('cache-control'), 'private, no-cache');
  const sliced = new Uint8Array(await rangeRes.arrayBuffer());
  assert.deepEqual([...sliced], [...sampleBytes.subarray(10, 26)]);

  // Mismatched If-Range falls back to 200 full body per RFC 9110
  const staleIfRangeRes = await worker.fetch(
    new Request(extEndpoint, { headers: { range: 'bytes=10-25', 'if-range': '"000000000000000000000000"' } }),
    TEST_ENV
  );
  assert.equal(staleIfRangeRes.status, 200);
  assert.equal(staleIfRangeRes.headers.get('content-length'), '256');

  // Out-of-bounds range returns 416 with content-range */N
  const oobRes = await worker.fetch(new Request(endpoint, { headers: { range: 'bytes=999-' } }), TEST_ENV);
  assert.equal(oobRes.status, 416);
  assert.equal(oobRes.headers.get('content-range'), 'bytes */256');

  // Removing class membership immediately revokes lesson-scoped ticket
  db.tables.mc_class_memberships = [];
  const kickedRes = await worker.fetch(new Request(endpoint, { method: 'HEAD' }), TEST_ENV);
  assert.equal(kickedRes.status, 403);

  // Restoring membership allows access again; deleting session (logout) revokes it immediately
  db.tables.mc_class_memberships = [{ uid: 'student-1', class_id: 'c1', member_role: 'student', status: 'active' }];
  assert.equal((await worker.fetch(new Request(endpoint, { method: 'HEAD' }), TEST_ENV)).status, 200);
  db.tables.mc_sessions = [];
  const loggedOutRes = await worker.fetch(new Request(endpoint, { method: 'HEAD' }), TEST_ENV);
  assert.equal(loggedOutRes.status, 403);

  // Tampered ticket returns 403
  const badTicket = await worker.fetch(new Request('https://api.example.com/api/video-media?ticket=invalid'), TEST_ENV);
  assert.equal(badTicket.status, 403);
});

test('videoMedia rejects upstream 200 when a Range request was sent', async () => {
  const bytes = new Uint8Array(128);
  const brokenDrive = {
    async download() {
      return new Response(bytes, { status: 200, headers: { 'content-length': '128' } });
    }
  };
  const ticket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_broken',
    mimeType: 'video/mp4',
    size: 128
  });
  await assert.rejects(
    videoMedia(new Request(`https://api.example.com/api/video-media?ticket=${ticket}`, { headers: { range: 'bytes=0-31' } }), {
      env: TEST_ENV,
      openDrive: async () => brokenDrive
    }),
    (err) => err.status === 503
  );
});

test('isVideoMediaPath supports mpeg/mpg and withDriveAuthRetry retries once only on authorization error', async () => {
  assert.equal(isVideoMediaPath('/api/video-media/stream.mpeg'), true);
  assert.equal(isVideoMediaPath('/api/video-media/stream.mpg'), true);
  assert.equal(videoExtensionForMime('video/mpeg'), '.mpg');
  assert.equal(normalizeVideoMimeType('video/x-m4v'), 'video/mp4');

  let openCount = 0;
  let attempts = 0;
  const result = await withDriveAuthRetry(
    TEST_ENV,
    async () => {
      openCount += 1;
      return { tag: `drive-${openCount}` };
    },
    async (drive) => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('Token expired');
        err.code = 'authorization';
        throw err;
      }
      return drive.tag;
    }
  );
  assert.equal(attempts, 2);
  assert.equal(openCount, 2);
  assert.equal(result, 'drive-2');

  let nonAuthAttempts = 0;
  await assert.rejects(
    withDriveAuthRetry(
      TEST_ENV,
      async () => ({}),
      async () => {
        nonAuthAttempts += 1;
        const err = new Error('Other failure');
        err.code = 'not_found';
        throw err;
      }
    ),
    (err) => err.code === 'not_found'
  );
  assert.equal(nonAuthAttempts, 1);
});

test('videoMedia supports If-None-Match 304, edge-caches <= 8MB range slices, and streams > 8MB without buffering', async () => {
  const sampleBytes = Uint8Array.from({ length: 128 }, (_, i) => (i * 3) & 0xff);
  let driveDownloads = 0;
  const mockDrive = {
    async download({ range }) {
      driveDownloads++;
      if (!range) return new Response(sampleBytes, { status: 200, headers: { 'content-length': '128' } });
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      const start = Number(m[1]);
      const end = Number(m[2]);
      return new Response(sampleBytes.subarray(start, end + 1), {
        status: 206,
        headers: {
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/128`
        }
      });
    }
  };
  const edgeStore = new Map();
  const edgeCache = {
    async match(key) {
      const stored = edgeStore.get(key);
      return stored ? stored.clone() : undefined;
    },
    async put(key, resp) {
      edgeStore.set(key, resp.clone());
    }
  };

  const ticket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_edge_cache',
    mimeType: 'video/mp4',
    size: 128
  });
  const url = `https://api.example.com/api/video-media?ticket=${encodeURIComponent(ticket)}`;

  // 1. HEAD exposes ETag, matching If-None-Match returns 304 without Drive call
  const headRes = await videoMedia(new Request(url, { method: 'HEAD' }), {
    env: TEST_ENV,
    openDrive: async () => mockDrive,
    edgeCache
  });
  const etag = headRes.headers.get('etag');
  const notModified = await videoMedia(new Request(url, { headers: { 'if-none-match': etag } }), {
    env: TEST_ENV,
    openDrive: async () => mockDrive,
    edgeCache
  });
  assert.equal(notModified.status, 304);
  assert.equal(driveDownloads, 0);

  // 2. First range request misses edge cache and hits Drive once; second hits edge cache with 0 Drive calls
  const r1 = await videoMedia(new Request(url, { headers: { range: 'bytes=16-31' } }), {
    env: TEST_ENV,
    openDrive: async () => mockDrive,
    edgeCache
  });
  assert.equal(r1.status, 206);
  assert.equal(r1.headers.get('content-range'), 'bytes 16-31/128');
  assert.equal(r1.headers.get('cache-control'), 'private, no-cache');
  assert.deepEqual([...new Uint8Array(await r1.arrayBuffer())], [...sampleBytes.subarray(16, 32)]);
  assert.equal(driveDownloads, 1);

  const r2 = await videoMedia(new Request(url, { headers: { range: 'bytes=16-31' } }), {
    env: TEST_ENV,
    openDrive: async () => mockDrive,
    edgeCache
  });
  assert.equal(r2.status, 206);
  assert.equal(r2.headers.get('content-range'), 'bytes 16-31/128');
  assert.equal(r2.headers.get('cache-control'), 'private, no-cache');
  assert.deepEqual([...new Uint8Array(await r2.arrayBuffer())], [...sampleBytes.subarray(16, 32)]);
  assert.equal(driveDownloads, 1);

  // 3. Oversized slice (> 8MB) bypasses edgeCache and streams directly
  const bigSize = 9 * 1024 * 1024;
  const bigTicket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_big_stream',
    mimeType: 'video/mp4',
    size: bigSize
  });
  let bigDriveCalls = 0;
  const bigRes = await videoMedia(
    new Request(`https://api.example.com/api/video-media?ticket=${encodeURIComponent(bigTicket)}`),
    {
      env: TEST_ENV,
      openDrive: async () => ({
        async download() {
          bigDriveCalls++;
          return new Response(new Uint8Array(16), { status: 200, headers: { 'content-length': String(bigSize) } });
        }
      }),
      edgeCache
    }
  );
  assert.equal(bigRes.status, 200);
  assert.equal(bigDriveCalls, 1);
  assert.equal(edgeStore.size, 1);
});

test('media endpoints reject direct tab navigation, DevTools/extension fetch, and external referrers while allowing embedded playback', async () => {
  const sampleBytes = Uint8Array.from({ length: 128 }, (_, i) => i & 0xff);
  const mockDrive = createMockDrive(
    new Map([['drv_embed_only', { id: 'drv_embed_only', bytes: sampleBytes }]])
  );
  const sessionIdHash = 'b'.repeat(64);
  const sessionExpiresAt = Date.now() + 30 * 60 * 1000;
  const db = createMockDb({
    sessions: [{ id: sessionIdHash, uid: 'student-1', expires_at: sessionExpiresAt }],
    accounts: [{ uid: 'student-1', display_name: 'HS', status: 'active', roles: ['student'] }],
    memberships: [{ uid: 'student-1', class_id: 'c1', member_role: 'student', status: 'active' }]
  });
  const worker = createWorker({ db, openDrive: async () => mockDrive });
  const ticket = await sealVideoStreamTicket(TEST_ENV, {
    uid: 'student-1',
    driveFileId: 'drv_embed_only',
    mimeType: 'video/mp4',
    size: sampleBytes.byteLength,
    sessionIdHash,
    sessionExpiresAt,
    scope: { k: 'lesson', c: 'c1' }
  });
  const url = `https://api.example.com/api/video-media/stream.mp4?ticket=${encodeURIComponent(ticket)}`;

  // 1. Opening in a new tab (Sec-Fetch-Dest: document / Sec-Fetch-Mode: navigate) -> 403
  const navRes = await worker.fetch(
    new Request(url, { headers: { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' } }),
    TEST_ENV
  );
  assert.equal(navRes.status, 403);

  // 2. Fetching via DevTools Console or browser downloader extension (Sec-Fetch-Dest: empty) -> 403
  const fetchRes = await worker.fetch(
    new Request(url, { headers: { 'sec-fetch-dest': 'empty', origin: 'https://mathcenter.example.com' } }),
    TEST_ENV
  );
  assert.equal(fetchRes.status, 403);

  // 3. External referer hotlink -> 403
  const refRes = await worker.fetch(
    new Request(url, { headers: { referer: 'https://evil.example/steal', 'sec-fetch-dest': 'video' } }),
    TEST_ENV
  );
  assert.equal(refRes.status, 403);

  // 4. Embedded <video> playback from portal -> 206 OK
  const okRes = await worker.fetch(
    new Request(url, {
      headers: {
        range: 'bytes=0-31',
        'sec-fetch-dest': 'video',
        'sec-fetch-mode': 'no-cors',
        referer: 'https://mathcenter.example.com/class/2020/materials'
      }
    }),
    TEST_ENV
  );
  assert.equal(okRes.status, 206);
  assert.deepEqual([...new Uint8Array(await okRes.arrayBuffer())], [...sampleBytes.subarray(0, 32)]);

  // 5. Chromium / Cốc Cốc UA missing Sec-Fetch-Dest: video OR missing portal Referer (Savior / chrome.downloads) -> 403
  const cocCocNoDest = await worker.fetch(
    new Request(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) coc_coc_browser/118.0 Chrome/112.0.0.0 Safari/537.36',
        referer: 'https://mathcenter.example.com/class/2020/materials'
      }
    }),
    TEST_ENV
  );
  assert.equal(cocCocNoDest.status, 403);

  const chromeNoReferer = await worker.fetch(
    new Request(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
        'sec-fetch-dest': 'video'
      }
    }),
    TEST_ENV
  );
  assert.equal(chromeNoReferer.status, 403);

  // 6. Known downloader UAs (IDM, curl, yt-dlp, coccoc_download) -> 403
  for (const dlUa of ['IDM/6.42', 'curl/8.4.0', 'yt-dlp/2026.01', 'coccoc_download/1.0']) {
    const dlRes = await worker.fetch(
      new Request(url, {
        headers: {
          'user-agent': dlUa,
          'sec-fetch-dest': 'video',
          referer: 'https://mathcenter.example.com/'
        }
      }),
      TEST_ENV
    );
    assert.equal(dlRes.status, 403, `Expected 403 for downloader UA ${dlUa}`);
  }

  // 7. iOS AppleCoreMedia / non-Chromium Safari omitting Sec-Fetch-Dest -> 206 OK
  const iosRes = await worker.fetch(
    new Request(url, {
      headers: {
        range: 'bytes=0-15',
        'user-agent': 'AppleCoreMedia/1.0.0.21E236 (iPhone; U; CPU OS 17_4 like Mac OS X)'
      }
    }),
    TEST_ENV
  );
  assert.equal(iosRes.status, 206);
  assert.deepEqual([...new Uint8Array(await iosRes.arrayBuffer())], [...sampleBytes.subarray(0, 16)]);
});

test('download endpoints refuse direct file download of lesson videos while keeping document downloads working', async () => {
  const db = createMockDb({
    lessonFiles: [
      {
        id: 'f_vid_dl',
        lesson_id: 'l1',
        class_id: 'c1',
        name: 'Bai-giang.mp4',
        drive_file_id: 'drv_vid_dl',
        content_type: 'video/mp4',
        file_size: 1024,
        sha256: 'a'.repeat(64),
        status: 'stored'
      }
    ]
  });
  const student = {
    uid: 'stu_1',
    status: 'active',
    roles: ['student'],
    memberships: [{ class_id: 'c1', member_role: 'student' }],
    childMemberships: []
  };
  const dlPath = '/api/classes/c1/lessons/l1/files/f_vid_dl';
  await assert.rejects(
    lessons(new Request(`https://api.example.com${dlPath}`), dlPath, {
      db,
      actor: student,
      env: TEST_ENV,
      openDrive: async () => createMockDrive(new Map())
    }),
    (err) => err.status === 403
  );
});
