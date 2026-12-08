// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { backupChunk, backupConfirmedOffset, backupMaxBytes } from './backup-drive-ranges.mjs';
import { refreshGoogleAccessToken } from './google-oauth.mjs';

const apiOrigin = 'https://www.googleapis.com';
const maxVideoBytes = 5 * 1024 * 1024 * 1024;

export const YOUTUBE_STORAGE_PREFIX = 'yt__';
export const YOUTUBE_PENDING_PREFIX = 'yt_pending_';

export class YoutubeError extends Error {
  constructor(code) {
    super('YouTube request failed');
    this.name = 'YoutubeError';
    this.code = code;
  }
}

export function isValidYoutubeVideoId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{11}$/.test(value);
}

export function encodeYoutubeStorageId(videoId) {
  if (!isValidYoutubeVideoId(videoId)) throw new YoutubeError('invalid_id');
  return `${YOUTUBE_STORAGE_PREFIX}${videoId}`;
}

export function parseYoutubeStorageId(storageId) {
  if (typeof storageId !== 'string') return null;
  const m = /^yt__([A-Za-z0-9_-]{11})$/.exec(storageId);
  return m ? m[1] : null;
}

export function isYoutubeStorageId(storageId) {
  if (typeof storageId !== 'string') return false;
  return Boolean(parseYoutubeStorageId(storageId)) || /^yt_pending_[A-Za-z0-9_-]{16,120}$/.test(storageId);
}

export function youtubeEmbedUrl(videoId) {
  if (!isValidYoutubeVideoId(videoId)) throw new YoutubeError('invalid_id');
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&controls=0&disablekb=1&fs=0&enablejsapi=1&cc_lang_pref=vi&cc_load_policy=0`;
}

export function sanitizeYoutubeTitle(rawTitle, fallback = 'Bài giảng Trung tâm bồi dưỡng năng khiếu') {
  const cleanFallback = String(fallback || 'Bài giảng Trung tâm bồi dưỡng năng khiếu')
    .replace(/\.(?:mp4|mov|webm|mkv|avi|m4v|mpg|mpeg)$/i, '')
    .replace(/[<>]/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 95) || 'Bài giảng Trung tâm bồi dưỡng năng khiếu';

  const cleaned = String(rawTitle || '')
    .trim()
    .replace(/\.(?:mp4|mov|webm|mkv|avi|m4v|mpg|mpeg)$/i, '')
    .replace(/[<>]/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 95)
    .trim();

  return cleaned || cleanFallback;
}

export function validateYoutubeResumableSessionUrl(value) {
  let url;
  try {
    if (typeof value !== 'string' || value.length > 4096) throw Error();
    url = new URL(value);
  } catch {
    throw new YoutubeError('invalid_session');
  }
  if (
    url.origin !== apiOrigin ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== '/upload/youtube/v3/videos' ||
    url.searchParams.getAll('uploadType').length !== 1 ||
    url.searchParams.get('uploadType') !== 'resumable' ||
    url.searchParams.getAll('upload_id').length !== 1 ||
    !url.searchParams.get('upload_id')
  ) {
    throw new YoutubeError('invalid_session');
  }
  return url.href;
}

function mapYoutubeErrorCode(status, rawBody = '') {
  if (status === 401) return 'authorization';
  if (status === 404 || status === 410) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 403) {
    const lower = String(rawBody || '').toLowerCase();
    if (lower.includes('quotaexceeded') || lower.includes('dailylimitexceeded') || lower.includes('ratelimitexceeded')) {
      return 'quota_exceeded';
    }
    return 'forbidden';
  }
  if (status === 400) return 'invalid_request';
  return 'upstream';
}

export function createGoogleYoutube({ accessToken, expectedChannelId = '', fetchImpl = fetch }) {
  if (typeof accessToken !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(accessToken)) {
    throw new YoutubeError('invalid_token');
  }
  const cleanExpectedChannelId = typeof expectedChannelId === 'string' ? expectedChannelId.trim() : '';
  let verifiedChannel = null;

  async function request(path, options = {}) {
    let response;
    try {
      response = await fetchImpl(apiOrigin + path, {
        ...options,
        headers: { ...options.headers, authorization: `Bearer ${accessToken}` },
        redirect: 'manual'
      });
    } catch {
      throw new YoutubeError('network');
    }
    if (!response.ok) {
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {}
      throw new YoutubeError(mapYoutubeErrorCode(response.status, bodyText));
    }
    return response;
  }

  async function jsonRequest(path, options) {
    const response = await request(path, options);
    try {
      return await response.json();
    } catch {
      throw new YoutubeError('invalid_response');
    }
  }

  return {
    async verifyChannel() {
      verifiedChannel = null;
      const result = await jsonRequest('/youtube/v3/channels?part=id,snippet,status&mine=true');
      const items = Array.isArray(result?.items) ? result.items : [];
      if (!items.length || typeof items[0]?.id !== 'string' || !items[0].id) {
        throw new YoutubeError('no_channel');
      }
      const ch = items[0];
      if (cleanExpectedChannelId && ch.id !== cleanExpectedChannelId) {
        throw new YoutubeError('wrong_channel');
      }
      verifiedChannel = {
        channelId: ch.id,
        title: String(ch?.snippet?.title || ''),
        longUploadsStatus: String(ch?.status?.longUploadsStatus || '')
      };
      return verifiedChannel;
    },

    async startResumableUpload({ title, description = '', contentType = 'video/mp4', total, origin }) {
      if (!verifiedChannel) throw new YoutubeError('channel_unverified');
      if (!Number.isSafeInteger(total) || total < 1 || total > maxVideoBytes || total > backupMaxBytes) {
        throw new YoutubeError('invalid_size');
      }
      if (
        typeof contentType !== 'string' ||
        !/^video\/[a-z0-9!#$&^_.+-]+$/i.test(contentType) ||
        contentType.length > 127
      ) {
        throw new YoutubeError('invalid_type');
      }
      const cleanTitle = sanitizeYoutubeTitle(title);
      const cleanDesc = String(description || '')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 4000);
      const body = JSON.stringify({
        snippet: {
          title: cleanTitle,
          description: cleanDesc,
          categoryId: '27'
        },
        status: {
          privacyStatus: 'unlisted',
          embeddable: true,
          selfDeclaredMadeForKids: false
        }
      });
      const headers = {
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-type': contentType,
        'x-upload-content-length': String(total)
      };
      if (typeof origin === 'string' && /^https:\/\/[a-z0-9.-]+$/i.test(origin)) {
        headers.origin = origin;
      }
      const response = await request('/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
        method: 'POST',
        headers,
        body
      });
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {}
      return validateYoutubeResumableSessionUrl(location);
    },

    async uploadResumableChunk({ sessionUrl, total, offset = 0, bytes = null, contentType = 'video/mp4' }) {
      if (!Number.isSafeInteger(total) || total < 1 || total > maxVideoBytes || total > backupMaxBytes) {
        throw new YoutubeError('invalid_size');
      }
      const validUrl = validateYoutubeResumableSessionUrl(sessionUrl);
      let response;
      let maxOffset = total;
      if (bytes === null || bytes === undefined) {
        try {
          response = await fetchImpl(validUrl, {
            method: 'PUT',
            headers: {
              authorization: `Bearer ${accessToken}`,
              'content-range': `bytes */${total}`,
              'content-length': '0'
            },
            redirect: 'manual'
          });
        } catch {
          throw new YoutubeError('network');
        }
      } else {
        let chunk;
        try {
          chunk = backupChunk(total, offset);
        } catch {
          throw new YoutubeError('invalid_offset');
        }
        if (!(bytes instanceof Uint8Array) || bytes.byteLength !== chunk.length) {
          throw new YoutubeError('invalid_size');
        }
        maxOffset = offset + chunk.length;
        try {
          response = await fetchImpl(validUrl, {
            method: 'PUT',
            headers: {
              authorization: `Bearer ${accessToken}`,
              'content-type': contentType,
              'content-length': String(chunk.length),
              'content-range': chunk.contentRange
            },
            body: bytes,
            redirect: 'manual'
          });
        } catch {
          throw new YoutubeError('network');
        }
      }

      if (response.status === 308) {
        const rangeHeader = response.headers.get('range');
        try {
          await response.body?.cancel();
        } catch {}
        let confirmed;
        try {
          confirmed = backupConfirmedOffset(total, rangeHeader);
        } catch {
          throw new YoutubeError('invalid_response');
        }
        if (confirmed > maxOffset) throw new YoutubeError('invalid_response');
        return { state: 'uploading', offset: confirmed };
      }

      if (response.status === 200 || response.status === 201) {
        if (maxOffset !== total) {
          try {
            await response.body?.cancel();
          } catch {}
          throw new YoutubeError('invalid_response');
        }
        let result;
        try {
          result = await response.json();
        } catch {
          throw new YoutubeError('invalid_response');
        }
        if (!isValidYoutubeVideoId(result?.id)) throw new YoutubeError('invalid_response');
        if (verifiedChannel && result?.snippet?.channelId && result.snippet.channelId !== verifiedChannel.channelId) {
          throw new YoutubeError('wrong_channel');
        }
        return {
          state: 'uploaded',
          videoId: result.id,
          privacyStatus: result?.status?.privacyStatus || 'unlisted',
          embeddable: result?.status?.embeddable !== false,
          offset: total
        };
      }

      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {}
      throw new YoutubeError(mapYoutubeErrorCode(response.status, bodyText));
    },

    async getVideo({ id }) {
      if (!verifiedChannel) throw new YoutubeError('channel_unverified');
      if (!isValidYoutubeVideoId(id)) throw new YoutubeError('invalid_id');
      const result = await jsonRequest(`/youtube/v3/videos?part=id,snippet,status&id=${encodeURIComponent(id)}`);
      const items = Array.isArray(result?.items) ? result.items : [];
      if (!items.length) throw new YoutubeError('not_found');
      const item = items[0];
      if (!isValidYoutubeVideoId(item?.id) || item.id !== id) throw new YoutubeError('invalid_response');
      if (item?.snippet?.channelId && item.snippet.channelId !== verifiedChannel.channelId) {
        throw new YoutubeError('wrong_channel');
      }
      return {
        id: item.id,
        channelId: String(item?.snippet?.channelId || verifiedChannel.channelId),
        title: String(item?.snippet?.title || ''),
        privacyStatus: String(item?.status?.privacyStatus || ''),
        embeddable: item?.status?.embeddable !== false,
        uploadStatus: String(item?.status?.uploadStatus || '')
      };
    },

    async deleteVideo({ id }) {
      if (!verifiedChannel) throw new YoutubeError('channel_unverified');
      if (!isValidYoutubeVideoId(id)) throw new YoutubeError('invalid_id');
      const response = await request(`/youtube/v3/videos?id=${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      try {
        await response.body?.cancel();
      } catch {}
    },

    async listCaptions({ id }) {
      if (!verifiedChannel) throw new YoutubeError('channel_unverified');
      if (!isValidYoutubeVideoId(id)) throw new YoutubeError('invalid_id');
      const result = await jsonRequest(`/youtube/v3/captions?part=snippet&videoId=${encodeURIComponent(id)}`);
      const rawItems = Array.isArray(result?.items) ? result.items : [];
      const tracks = [];
      const seen = new Set();
      for (const item of rawItems) {
        const snippet = item?.snippet;
        if (!snippet || typeof snippet !== 'object') continue;
        if (String(snippet.status || 'serving').trim().toLowerCase() === 'failed') continue;
        const lang = String(snippet.language || '').trim();
        if (!lang) continue;
        const name = String(snippet.name || '').trim();
        const kind = String(snippet.trackKind || '').trim().toLowerCase() === 'asr' ? 'asr' : 'standard';
        const dedupKey = `${lang.toLowerCase()}:${kind}:${name}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        tracks.push({
          languageCode: lang,
          name,
          kind,
          isTranslatable: true
        });
      }
      return tracks;
    }
  };
}

const YT_CAPTION_CACHE_TTL_MS = 120_000;
const YT_CAPTION_CACHE_MAX = 200;
const ytCaptionCache = new Map();
export function clearYoutubeCaptionCache() {
  ytCaptionCache.clear();
}

export async function listYoutubeCaptionsSafe({ env, videoId, openYoutube = configuredYoutube } = {}) {
  if (!isValidYoutubeVideoId(videoId) || !hasYoutubeConfig(env, openYoutube)) {
    return { tracks: [], fetched: false };
  }
  const now = Date.now();
  const useCache = openYoutube === configuredYoutube;
  if (useCache) {
    const cached = ytCaptionCache.get(videoId);
    if (cached && cached.expiresAt > now) {
      return { tracks: cached.tracks, fetched: true };
    }
    if (cached) ytCaptionCache.delete(videoId);
  }
  try {
    const tracks = await withYoutubeAuthRetry(env, openYoutube, yt => {
      if (typeof yt?.listCaptions !== 'function') return null;
      return yt.listCaptions({ id: videoId });
    });
    if (!Array.isArray(tracks)) return { tracks: [], fetched: false };
    if (useCache) {
      if (ytCaptionCache.size >= YT_CAPTION_CACHE_MAX) {
        const oldestKey = ytCaptionCache.keys().next().value;
        if (oldestKey !== undefined) ytCaptionCache.delete(oldestKey);
      }
      ytCaptionCache.set(videoId, { tracks, expiresAt: now + YT_CAPTION_CACHE_TTL_MS });
    }
    return { tracks, fetched: true };
  } catch {
    return { tracks: [], fetched: false };
  }
}

let cachedYoutubeAuth = null;
export function clearCachedYoutubeAuth() {
  cachedYoutubeAuth = null;
}

export function hasYoutubeConfig(env, openYoutube = configuredYoutube) {
  if (openYoutube !== configuredYoutube) return true;
  const clientId = env?.GOOGLE_YOUTUBE_CLIENT_ID || env?.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = env?.GOOGLE_YOUTUBE_CLIENT_SECRET || env?.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = env?.GOOGLE_YOUTUBE_REFRESH_TOKEN;
  return Boolean(clientId && clientSecret && refreshToken);
}

export async function configuredYoutube(env) {
  const clientId = env?.GOOGLE_YOUTUBE_CLIENT_ID || env?.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = env?.GOOGLE_YOUTUBE_CLIENT_SECRET || env?.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = env?.GOOGLE_YOUTUBE_REFRESH_TOKEN;
  const expectedChannelId = env?.GOOGLE_YOUTUBE_CHANNEL_ID || '';
  const cacheKey = `${clientId || ''}:${expectedChannelId}:${String(refreshToken || '').slice(-16)}`;
  const now = Date.now();
  if (cachedYoutubeAuth && cachedYoutubeAuth.key === cacheKey && cachedYoutubeAuth.expiresAt > now) {
    return cachedYoutubeAuth.youtube;
  }
  const token = await refreshGoogleAccessToken({
    clientId,
    clientSecret,
    refreshToken
  });
  const youtube = createGoogleYoutube({
    accessToken: token.accessToken,
    expectedChannelId
  });
  await youtube.verifyChannel();
  cachedYoutubeAuth = {
    key: cacheKey,
    youtube,
    expiresAt: now + Math.max(60_000, (Number(token.expiresIn || 3600) - 300) * 1000)
  };
  return youtube;
}

export async function withYoutubeAuthRetry(env, openYoutube, task) {
  try {
    return await task(await openYoutube(env));
  } catch (error) {
    if (error?.code !== 'authorization') throw error;
    if (openYoutube === configuredYoutube) clearCachedYoutubeAuth();
    return await task(await openYoutube(env));
  }
}

export async function processYoutubeResumableChunk({
  env,
  openYoutube = configuredYoutube,
  payload,
  isStatusQuery = false,
  offset = 0,
  bytes = null,
  youtubeVideoId = ''
}) {
  if (isStatusQuery) {
    try {
      return await withYoutubeAuthRetry(env, openYoutube, (yt) =>
        yt.uploadResumableChunk({
          sessionUrl: payload.sessionUrl,
          total: payload.total,
          offset: 0,
          bytes: null,
          contentType: payload.contentType
        })
      );
    } catch (err) {
      if (err?.code === 'not_found' && isValidYoutubeVideoId(youtubeVideoId)) {
        const verified = await withYoutubeAuthRetry(env, openYoutube, (yt) => yt.getVideo({ id: youtubeVideoId }));
        return { state: 'uploaded', videoId: verified.id, offset: payload.total };
      }
      throw err;
    }
  }
  return withYoutubeAuthRetry(env, openYoutube, (yt) =>
    yt.uploadResumableChunk({
      sessionUrl: payload.sessionUrl,
      total: payload.total,
      offset,
      bytes,
      contentType: payload.contentType
    })
  );
}

export async function deleteYoutubeVideosSafe({ env, youtubeIds = [], openYoutube = configuredYoutube }) {
  const uniqueIds = [...new Set((youtubeIds || []).filter(isValidYoutubeVideoId))];
  if (!uniqueIds.length || !hasYoutubeConfig(env, openYoutube)) return { deleted: 0 };
  let deleted = 0;
  let firstError = null;
  for (const targetId of uniqueIds) {
    try {
      await withYoutubeAuthRetry(env, openYoutube, async (yt) => {
        if (typeof yt?.deleteVideo !== 'function') return;
        await yt.deleteVideo({ id: targetId });
      });
      deleted++;
    } catch (err) {
      if (err?.code !== 'not_found' && !firstError) firstError = err;
    }
  }
  if (firstError) throw firstError;
  return { deleted };
}
