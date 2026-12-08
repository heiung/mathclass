import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YoutubeError,
  isValidYoutubeVideoId,
  encodeYoutubeStorageId,
  parseYoutubeStorageId,
  isYoutubeStorageId,
  youtubeEmbedUrl,
  sanitizeYoutubeTitle,
  validateYoutubeResumableSessionUrl,
  createGoogleYoutube,
  hasYoutubeConfig
} from '../worker/youtube.mjs';

test('YouTube storage ID helpers encode, parse, and avoid Drive collisions', () => {
  assert.equal(isValidYoutubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYoutubeVideoId('short'), false);
  assert.equal(isValidYoutubeVideoId('bad/char1234'), false);

  const encoded = encodeYoutubeStorageId('5O-3e5jHMHQ');
  assert.equal(encoded, 'yt__5O-3e5jHMHQ');
  assert.equal(parseYoutubeStorageId(encoded), '5O-3e5jHMHQ');
  assert.equal(isYoutubeStorageId(encoded), true);
  assert.equal(isYoutubeStorageId('yt_pending_0123456789abcdef0123456789abcdef'), true);
  assert.equal(parseYoutubeStorageId('yt_pending_0123456789abcdef0123456789abcdef'), null);
  assert.equal(parseYoutubeStorageId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), null);
  assert.equal(isYoutubeStorageId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), false);

  assert.throws(() => encodeYoutubeStorageId('invalid'), (err) => err instanceof YoutubeError && err.code === 'invalid_id');
  assert.equal(
    youtubeEmbedUrl('5O-3e5jHMHQ'),
    'https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&controls=0&disablekb=1&fs=0&enablejsapi=1&cc_lang_pref=vi&cc_load_policy=0'
  );
});

test('sanitizeYoutubeTitle strips extensions, angle brackets, control chars, and enforces length', () => {
  assert.equal(sanitizeYoutubeTitle('Buoi-1 <Ham so>.mp4'), 'Buoi-1 Ham so');
  assert.equal(sanitizeYoutubeTitle('  .mp4  ', 'Buổi 1: Hàm số.mov'), 'Buổi 1: Hàm số');
  const longTitle = 'A'.repeat(130) + '.mkv';
  assert.equal(sanitizeYoutubeTitle(longTitle).length, 95);
});

test('validateYoutubeResumableSessionUrl only allows official YouTube resumable upload endpoints', () => {
  const valid = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc123';
  assert.equal(validateYoutubeResumableSessionUrl(valid), valid);
  for (const bad of [
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123',
    'http://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc123',
    'https://evil.example/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc123',
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable'
  ]) {
    assert.throws(() => validateYoutubeResumableSessionUrl(bad), (err) => err instanceof YoutubeError && err.code === 'invalid_session');
  }
});

test('createGoogleYoutube verifies channel, starts unlisted resumable upload, uploads chunks, inspects and deletes video', async () => {
  const calls = [];
  let startCount = 0;
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (url.includes('/youtube/v3/channels')) {
      return Response.json({
        items: [{ id: 'UCR5IB0Tdr6tbcqoCNE4c6hw', snippet: { title: 'Trung tâm bồi dưỡng năng khiếu' }, status: { longUploadsStatus: 'allowed' } }]
      });
    }
    if (url.includes('/upload/youtube/v3/videos') && init.method === 'POST' && ++startCount === 1) {
      const payload = JSON.parse(init.body);
      assert.equal(payload.status.privacyStatus, 'unlisted');
      assert.equal(payload.status.embeddable, true);
      assert.equal(payload.status.selfDeclaredMadeForKids, false);
      assert.equal(payload.snippet.categoryId, '27');
      assert.equal(payload.snippet.title.includes('<'), false);
      return new Response(null, {
        status: 200,
        headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=yt_sess_1' }
      });
    }
    if (url.includes('upload_id=yt_sess_1') && init.method === 'PUT') {
      if (init.headers['content-range'] === 'bytes 0-8388607/10485760') {
        return new Response(null, { status: 308, headers: { range: 'bytes=0-8388607' } });
      }
      if (init.headers['content-range'] === 'bytes 8388608-10485759/10485760') {
        return Response.json({
          id: '5O-3e5jHMHQ',
          snippet: { channelId: 'UCR5IB0Tdr6tbcqoCNE4c6hw' },
          status: { privacyStatus: 'unlisted', embeddable: true }
        });
      }
    }
    if (url.includes('/youtube/v3/videos?part=id,snippet,status&id=5O-3e5jHMHQ')) {
      return Response.json({
        items: [{
          id: '5O-3e5jHMHQ',
          snippet: { channelId: 'UCR5IB0Tdr6tbcqoCNE4c6hw', title: 'Bai 1' },
          status: { privacyStatus: 'unlisted', embeddable: true, uploadStatus: 'processed' }
        }]
      });
    }
    if (url.includes('/youtube/v3/videos?id=5O-3e5jHMHQ') && init.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    if (url.includes('/youtube/v3/captions?part=snippet&videoId=5O-3e5jHMHQ')) {
      return Response.json({
        items: [
          { snippet: { language: 'vi', name: '', trackKind: 'asr', status: 'serving' } },
          { snippet: { language: 'vi', name: '', trackKind: 'asr', status: 'serving' } },
          { snippet: { language: 'en', name: 'English', trackKind: 'standard', status: 'serving' } },
          { snippet: { language: 'fr', name: '', trackKind: 'standard', status: 'failed' } }
        ]
      });
    }
    return new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 });
  };

  const yt = createGoogleYoutube({
    accessToken: 'fake-access-token',
    expectedChannelId: 'UCR5IB0Tdr6tbcqoCNE4c6hw',
    fetchImpl: fakeFetch
  });
  const ch = await yt.verifyChannel();
  assert.equal(ch.channelId, 'UCR5IB0Tdr6tbcqoCNE4c6hw');

  const sessionUrl = await yt.startResumableUpload({
    title: 'Bai <1>.mp4',
    description: 'Mo ta',
    contentType: 'video/mp4',
    total: 10 * 1024 * 1024,
    origin: 'https://mathcenter.example.com'
  });

  const c1 = await yt.uploadResumableChunk({
    sessionUrl,
    total: 10 * 1024 * 1024,
    offset: 0,
    bytes: new Uint8Array(8 * 1024 * 1024),
    contentType: 'video/mp4'
  });
  assert.deepEqual(c1, { state: 'uploading', offset: 8 * 1024 * 1024 });

  const c2 = await yt.uploadResumableChunk({
    sessionUrl,
    total: 10 * 1024 * 1024,
    offset: 8 * 1024 * 1024,
    bytes: new Uint8Array(2 * 1024 * 1024),
    contentType: 'video/mp4'
  });
  assert.equal(c2.state, 'uploaded');
  assert.equal(c2.videoId, '5O-3e5jHMHQ');
  assert.equal(c2.privacyStatus, 'unlisted');

  const info = await yt.getVideo({ id: '5O-3e5jHMHQ' });
  assert.equal(info.privacyStatus, 'unlisted');
  const captions = await yt.listCaptions({ id: '5O-3e5jHMHQ' });
  assert.deepEqual(captions, [
    { languageCode: 'vi', name: '', kind: 'asr', isTranslatable: true },
    { languageCode: 'en', name: 'English', kind: 'standard', isTranslatable: true }
  ]);
  await yt.deleteVideo({ id: '5O-3e5jHMHQ' });

  // Quota error maps to quota_exceeded
  await assert.rejects(
    yt.startResumableUpload({ title: 'Other', contentType: 'video/mp4', total: 1024 }),
    (err) => err instanceof YoutubeError && err.code === 'quota_exceeded'
  );
  assert.equal(hasYoutubeConfig({ GOOGLE_DRIVE_CLIENT_ID: 'cid', GOOGLE_DRIVE_CLIENT_SECRET: 'sec', GOOGLE_YOUTUBE_REFRESH_TOKEN: 'rt' }), true);
  assert.equal(hasYoutubeConfig({ GOOGLE_DRIVE_CLIENT_ID: 'cid', GOOGLE_DRIVE_CLIENT_SECRET: 'sec' }), false);
});
