import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createSubmissionHandler } from '../worker/submission-handler.mjs';
const require = createRequire(import.meta.url);
const { createSupabaseStorage } = require('../server/integrations/supabase-storage.cjs');

const pdfBytes = new Uint8Array([37, 80, 68, 70, 45]);
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const jpgBytes = new Uint8Array([255, 216, 255, 224, 0, 16]);
const webpBytes = new Uint8Array([82, 73, 70, 70, 12, 0, 0, 0, 87, 69, 66, 80]);

function setup({ session = true, member = true, uploadFails = false, failOnCall = 0 } = {}) {
  const uploads = [];
  const trashed = [];
  let storedPayload = null;
  let failedId = null;

  const actor = {
    uid: 'student',
    name: 'Học sinh Test',
    roles: ['student'],
    memberships: member ? [{ class_id: 'class1', member_role: 'student' }] : []
  };
  const repository = {
    actor: async () => actor,
    getAssignment: async () => ({ classId: 'class1', status: 'published', opensAt: 1, closesAt: 200 }),
    reserve: async () => true,
    markStored: async (_id, data) => {
      storedPayload = data;
    },
    markFailed: async id => {
      failedId = id;
    }
  };
  const handle = createSubmissionHandler({
    auth: { authenticate: async () => (session ? { uid: 'student' } : null) },
    repository,
    storage: {
      upload: async params => {
        if (uploadFails || (failOnCall && uploads.length + 1 >= failOnCall)) {
          throw new Error('storage error');
        }
        const objectPath = `drive:drv-${uploads.length + 1}`;
        uploads.push({
          contentType: params.contentType,
          fileName: params.fileName,
          fileIndex: params.fileIndex,
          fileCount: params.fileCount,
          size: params.bytes.byteLength,
          objectPath
        });
        return { size: params.bytes.byteLength, objectPath };
      },
      trash: async ({ objectPaths }) => {
        trashed.push(...objectPaths);
      }
    },
    clock: () => 100
  });
  const request = () =>
    new Request('https://example.test', {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: pdfBytes
    });
  return {
    handle,
    request,
    getUploads: () => uploads.length,
    getUploadRecords: () => uploads,
    getTrashed: () => trashed,
    getStoredPayload: () => storedPayload,
    getFailedId: () => failedId
  };
}

test('upload requires an OTP session and student membership in the assigned class', async () => {
  const a = setup({ session: false });
  assert.equal((await a.handle(a.request(), 'a1')).status, 401);
  assert.equal(a.getUploads(), 0);
  const b = setup({ member: false });
  assert.equal((await b.handle(b.request(), 'a1')).status, 403);
  assert.equal(b.getUploads(), 0);
  const c = setup();
  assert.equal((await c.handle(c.request(), 'a1')).status, 201);
  assert.equal(c.getUploads(), 1);
  const d = setup({ uploadFails: true });
  assert.equal((await d.handle(d.request(), 'a1')).status, 400);
});

test('multipart submission supports multiple small images, note, validation, and rollback', async () => {
  const ctx = setup();
  const fd = new FormData();
  fd.append('files', new Blob([jpgBytes], { type: 'image/jpeg' }), 'trang-1.jpg');
  fd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'trang-2.png');
  fd.append('files', new Blob([webpBytes], { type: 'image/webp' }), 'trang-3.webp');
  fd.append('note', 'Em nộp 3 ảnh bài giải câu 20-35.');

  const res = await ctx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: fd }),
    'a1'
  );
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.status, 'submitted');
  assert.equal(body.fileCount, 3);
  assert.equal(body.note, 'Em nộp 3 ảnh bài giải câu 20-35.');
  assert.deepEqual(
    body.files.map(f => f.name),
    ['trang-1.jpg', 'trang-2.png', 'trang-3.webp']
  );

  const records = ctx.getUploadRecords();
  assert.equal(records.length, 3);
  assert.equal(records[0].fileIndex, 0);
  assert.equal(records[1].fileIndex, 1);
  assert.equal(records[2].fileIndex, 2);
  assert.equal(records[2].fileCount, 3);

  const stored = ctx.getStoredPayload();
  assert.equal(stored.note, 'Em nộp 3 ảnh bài giải câu 20-35.');
  assert.equal(stored.files.length, 3);

  // Empty multipart submission -> 400
  const emptyFd = new FormData();
  emptyFd.append('note', 'Không có file');
  const emptyRes = await ctx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: emptyFd }),
    'a1'
  );
  assert.equal(emptyRes.status, 400);

  // Unsupported extension/mime -> 400
  const badFd = new FormData();
  badFd.append('files', new Blob([new Uint8Array([1, 2, 3])], { type: 'application/x-msdownload' }), 'bad.exe');
  const badRes = await ctx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: badFd }),
    'a1'
  );
  assert.equal(badRes.status, 400);

  // Too many files (>12) -> 400
  const manyFd = new FormData();
  for (let i = 0; i < 13; i++) {
    manyFd.append('files', new Blob([pngBytes], { type: 'image/png' }), `img-${i}.png`);
  }
  const manyRes = await ctx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: manyFd }),
    'a1'
  );
  assert.equal(manyRes.status, 400);

  // Partial upload failure trashes earlier files and marks submission failed
  const partialCtx = setup({ failOnCall: 2 });
  const partialFd = new FormData();
  partialFd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'ok-1.png');
  partialFd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'fail-2.png');
  const partialRes = await partialCtx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: partialFd }),
    'a1'
  );
  assert.equal(partialRes.status, 400);
  assert.ok(partialCtx.getFailedId(), 'expected markFailed to be called');
  assert.deepEqual(partialCtx.getTrashed(), ['drive:drv-1']);
});

function makeSizedBytes(header, totalBytes) {
  const buf = new Uint8Array(totalBytes);
  buf.set(header, 0);
  return buf;
}

test('submission handler enforces byte-signature validation, exact size limits, and uniform Supabase/Drive cleanup', async () => {
  const makeSupabaseCtx = ({ failUploadOnCall = 0, failMarkStored = false } = {}) => {
    const fetchCalls = [];
    let uploadCount = 0;
    let markFailedCalled = false;
    let recordedFiles = null;
    const storage = createSupabaseStorage({
      projectUrl: 'https://abcdefghijklmnopqrst.supabase.co',
      secretKey: 'sb_secret_test-only',
      fetchImpl: async (url, options) => {
        fetchCalls.push({ url, method: options.method });
        if (options.method === 'POST') {
          uploadCount++;
          if (failUploadOnCall && uploadCount >= failUploadOnCall) {
            return new Response(null, { status: 500 });
          }
        }
        return new Response(null, { status: 200 });
      }
    });
    const repository = {
      actor: async () => ({
        uid: 'student',
        name: 'Học sinh Test',
        roles: ['student'],
        memberships: [{ class_id: 'class1', member_role: 'student' }]
      }),
      getAssignment: async () => ({ classId: 'class1', status: 'published', opensAt: 1, closesAt: 200 }),
      reserve: async () => true,
      recordUploaded: async (_id, data) => {
        recordedFiles = data.files;
      },
      markStored: async () => {
        if (failMarkStored) throw new Error('db markStored error');
      },
      markFailed: async () => {
        markFailedCalled = true;
      }
    };
    const handle = createSubmissionHandler({
      auth: { authenticate: async () => ({ uid: 'student' }) },
      repository,
      storage,
      clock: () => 100
    });
    return {
      handle,
      fetchCalls,
      getMarkFailed: () => markFailedCalled,
      getRecordedFiles: () => recordedFiles
    };
  };

  // 1. Cả 4 loại hợp lệ (PDF, JPG, PNG, WebP) qua được cả multipart lẫn raw khi dùng createSupabaseStorage thật
  const okCtx = makeSupabaseCtx();
  const okFd = new FormData();
  okFd.append('files', new Blob([pdfBytes], { type: 'application/pdf' }), 'bai.pdf');
  okFd.append('files', new Blob([jpgBytes], { type: 'image/jpeg' }), 'bai.jpg');
  okFd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'bai.png');
  okFd.append('files', new Blob([webpBytes], { type: 'image/webp' }), 'bai.webp');
  const okMultiRes = await okCtx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: okFd }),
    'a1'
  );
  assert.equal(okMultiRes.status, 201);
  assert.equal((await okMultiRes.json()).fileCount, 4);

  for (const [mime, bytes] of [
    ['application/pdf', pdfBytes],
    ['image/jpeg', jpgBytes],
    ['image/png', pngBytes],
    ['image/webp', webpBytes]
  ]) {
    const rawRes = await okCtx.handle(
      new Request('https://example.test/api/assignments/a1/submissions', {
        method: 'POST',
        headers: { 'content-type': mime },
        body: bytes
      }),
      'a1'
    );
    assert.equal(rawRes.status, 201, `raw ${mime} should succeed`);
  }

  // 2. Nội dung sai loại bị chặn trước khi gọi storage (0 request tới storage)
  const spoofCtx = makeSupabaseCtx();
  const htmlBytes = new TextEncoder().encode('<html><body>spoof</body></html>');
  for (const [declaredMime, spoofBytes, fileName] of [
    ['image/jpeg', htmlBytes, 'spoof.jpg'],
    ['image/png', pdfBytes, 'pdf-as.png'],
    ['image/webp', jpgBytes, 'jpg-as.webp']
  ]) {
    const fd = new FormData();
    fd.append('files', new Blob([spoofBytes], { type: declaredMime }), fileName);
    const multiSpoofRes = await spoofCtx.handle(
      new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: fd }),
      'a1'
    );
    assert.equal(multiSpoofRes.status, 400);

    const rawSpoofRes = await spoofCtx.handle(
      new Request('https://example.test/api/assignments/a1/submissions', {
        method: 'POST',
        headers: { 'content-type': declaredMime },
        body: spoofBytes
      }),
      'a1'
    );
    assert.equal(rawSpoofRes.status, 400);
  }
  assert.equal(spoofCtx.fetchCalls.length, 0);

  // 3. Kích thước đúng ngưỡng 10.000.000 byte đạt (201) và vượt 1 byte bị 413 (raw & multipart)
  const sizeCtx = makeSupabaseCtx();
  const exact10M = makeSizedBytes(pdfBytes, 10_000_000);
  const over10M = makeSizedBytes(pdfBytes, 10_000_001);

  assert.equal(
    (
      await sizeCtx.handle(
        new Request('https://example.test/api/assignments/a1/submissions', {
          method: 'POST',
          headers: { 'content-type': 'application/pdf', 'content-length': String(exact10M.byteLength) },
          body: exact10M
        }),
        'a1'
      )
    ).status,
    201
  );
  assert.equal(
    (
      await sizeCtx.handle(
        new Request('https://example.test/api/assignments/a1/submissions', {
          method: 'POST',
          headers: { 'content-type': 'application/pdf', 'content-length': String(over10M.byteLength) },
          body: over10M
        }),
        'a1'
      )
    ).status,
    413
  );

  const exactSingleFd = new FormData();
  exactSingleFd.append('files', new Blob([exact10M], { type: 'application/pdf' }), 'exact.pdf');
  assert.equal(
    (await sizeCtx.handle(new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: exactSingleFd }), 'a1')).status,
    201
  );

  const overSingleFd = new FormData();
  overSingleFd.append('files', new Blob([over10M], { type: 'application/pdf' }), 'over.pdf');
  assert.equal(
    (await sizeCtx.handle(new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: overSingleFd }), 'a1')).status,
    413
  );

  const exactTotalFd = new FormData();
  exactTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 9_000_000)], { type: 'image/png' }), 'p1.png');
  exactTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 9_000_000)], { type: 'image/png' }), 'p2.png');
  exactTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 7_000_000)], { type: 'image/png' }), 'p3.png');
  assert.equal(
    (await sizeCtx.handle(new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: exactTotalFd }), 'a1')).status,
    201
  );

  const overTotalFd = new FormData();
  overTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 9_000_000)], { type: 'image/png' }), 'p1.png');
  overTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 9_000_000)], { type: 'image/png' }), 'p2.png');
  overTotalFd.append('files', new Blob([makeSizedBytes(pngBytes, 7_000_001)], { type: 'image/png' }), 'p3.png');
  assert.equal(
    (await sizeCtx.handle(new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: overTotalFd }), 'a1')).status,
    413
  );

  // 4. Lỗi tệp thứ 2 và lỗi markStored qua createSupabaseStorage thật -> gọi DELETE dọn tệp đã upload
  const partialSupCtx = makeSupabaseCtx({ failUploadOnCall: 2 });
  const partialSupFd = new FormData();
  partialSupFd.append('files', new Blob([pngBytes], { type: 'image/png' }), '1.png');
  partialSupFd.append('files', new Blob([webpBytes], { type: 'image/webp' }), '2.webp');
  const partialSupRes = await partialSupCtx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: partialSupFd }),
    'a1'
  );
  assert.equal(partialSupRes.status, 400);
  assert.equal(partialSupCtx.getMarkFailed(), true);
  assert.equal(partialSupCtx.fetchCalls.filter(c => c.method === 'DELETE').length, 1);

  const markFailCtx = makeSupabaseCtx({ failMarkStored: true });
  const markFailFd = new FormData();
  markFailFd.append('files', new Blob([pngBytes], { type: 'image/png' }), '1.png');
  markFailFd.append('files', new Blob([webpBytes], { type: 'image/webp' }), '2.webp');
  const markFailRes = await markFailCtx.handle(
    new Request('https://example.test/api/assignments/a1/submissions', { method: 'POST', body: markFailFd }),
    'a1'
  );
  assert.equal(markFailRes.status, 400);
  assert.equal(markFailCtx.getMarkFailed(), true);
  assert.equal(markFailCtx.getRecordedFiles()?.length, 2);
  assert.equal(markFailCtx.fetchCalls.filter(c => c.method === 'DELETE').length, 2);
});
