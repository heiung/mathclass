// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { ApiError, classCanRead, demand, id, verifyActiveMediaSession } from './policy.mjs';
import { configuredDrive, clearCachedDriveAuth } from './lesson-storage.mjs';
import { createSupabaseRepository } from './supabase-repository.mjs';

export const VIDEO_TICKET_LIFETIME_MS = 4 * 60 * 60 * 1000;
export const MAX_VIDEO_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 5 * 1024 * 1024 * 1024;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const VIDEO_TICKET_AAD = textEncoder.encode('mc-video-stream-v1');

function b64urlEncode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function b64urlDecode(value) {
  demand(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && value.length <= 4096, 403, 'Liên kết phát video không hợp lệ.');
  try {
    const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
    const s = atob(padded);
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ.');
  }
}

async function videoStreamKey(env) {
  const raw = env?.MAIL_SECRET;
  demand(typeof raw === 'string' && raw.length >= 32, 503, 'Dịch vụ phát video chưa được cấu hình an toàn.');
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(`mc:video-stream-ticket:v1:${raw}`));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealVideoStreamTicket(
  env,
  { uid, driveFileId, mimeType, size, sessionIdHash = null, sessionExpiresAt = null, scope = null },
  now = Date.now()
) {
  const actorUid = id(uid);
  demand(typeof driveFileId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(driveFileId), 400, 'Mã tệp video không hợp lệ.');
  const cleanMime = String(mimeType || '').trim().toLowerCase();
  demand(/^video\/[a-z0-9!#$&^_.+-]+$/i.test(cleanMime) && cleanMime.length <= 127, 400, 'Định dạng video không hợp lệ.');
  const numericSize = Number(size);
  demand(
    Number.isSafeInteger(numericSize) && numericSize >= 1 && numericSize <= MAX_VIDEO_BYTES,
    400,
    'Kích thước video không hợp lệ.'
  );

  let cleanSid = null;
  if (sessionIdHash !== null && sessionIdHash !== undefined) {
    demand(typeof sessionIdHash === 'string' && /^[a-f0-9]{64}$/.test(sessionIdHash), 400, 'Mã phiên không hợp lệ.');
    cleanSid = sessionIdHash;
  }

  let cleanScope = null;
  if (scope && typeof scope === 'object') {
    if (scope.k === 'lesson') {
      cleanScope = { k: 'lesson', c: id(scope.c) };
    } else if (scope.k === 'psol') {
      cleanScope = { k: 'psol', e: id(scope.e) };
    }
  }

  let exp = now + VIDEO_TICKET_LIFETIME_MS;
  if (Number.isSafeInteger(sessionExpiresAt) && sessionExpiresAt > now) {
    exp = Math.min(exp, sessionExpiresAt);
  }

  const key = await videoStreamKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = textEncoder.encode(
    JSON.stringify({
      u: actorUid,
      f: driveFileId,
      m: cleanMime,
      s: numericSize,
      exp,
      ...(cleanSid ? { sid: cleanSid } : {}),
      ...(cleanScope ? { sc: cleanScope } : {})
    })
  );
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: VIDEO_TICKET_AAD },
    key,
    payload
  );
  return `v1.${b64urlEncode(iv)}.${b64urlEncode(new Uint8Array(cipher))}`;
}

export async function openVideoStreamTicket(env, ticket, now = Date.now()) {
  if (typeof ticket !== 'string' || !ticket || ticket.length > 2048) {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }
  const parts = ticket.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }
  const key = await videoStreamKey(env);
  let iv;
  let cipher;
  try {
    iv = b64urlDecode(parts[1]);
    cipher = b64urlDecode(parts[2]);
  } catch {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }
  if (iv.length !== 12 || cipher.length < 16) {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }
  let parsed;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: VIDEO_TICKET_AAD },
      key,
      cipher
    );
    parsed = JSON.parse(textDecoder.decode(plain));
  } catch {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Number.isSafeInteger(parsed.exp) ||
    parsed.exp <= now ||
    parsed.exp > now + VIDEO_TICKET_LIFETIME_MS + 60_000 ||
    typeof parsed.f !== 'string' ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(parsed.f) ||
    typeof parsed.m !== 'string' ||
    !/^video\/[a-z0-9!#$&^_.+-]+$/i.test(parsed.m) ||
    parsed.m.length > 127 ||
    !Number.isSafeInteger(parsed.s) ||
    parsed.s < 1 ||
    parsed.s > MAX_VIDEO_BYTES
  ) {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }

  if (parsed.sid !== undefined) {
    if (typeof parsed.sid !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.sid)) {
      throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
    }
  }

  let parsedScope = null;
  if (parsed.sc !== undefined) {
    if (!parsed.sc || typeof parsed.sc !== 'object') {
      throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
    }
    try {
      if (parsed.sc.k === 'lesson') {
        parsedScope = { k: 'lesson', c: id(parsed.sc.c) };
      } else if (parsed.sc.k === 'psol') {
        parsedScope = { k: 'psol', e: id(parsed.sc.e) };
      } else {
        throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
      }
    } catch {
      throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
    }
  }

  try {
    id(parsed.u);
  } catch {
    throw new ApiError(403, 'Liên kết phát video không hợp lệ hoặc đã hết hạn.');
  }

  return {
    uid: parsed.u,
    driveFileId: parsed.f,
    mimeType: parsed.m,
    size: parsed.s,
    expiresAt: parsed.exp,
    sessionIdHash: parsed.sid || null,
    scope: parsedScope
  };
}

const VIDEO_EXTENSIONS_BY_MIME = {
  'video/mp4': '.mp4',
  'video/x-m4v': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
  'video/mpeg': '.mpg'
};

export function videoExtensionForMime(mimeType) {
  const normalized = String(mimeType || '').trim().toLowerCase().split(';')[0];
  return VIDEO_EXTENSIONS_BY_MIME[normalized] || '.mp4';
}

export function normalizeVideoMimeType(mimeType) {
  const clean = String(mimeType || '').trim().toLowerCase();
  if (clean === 'video/x-m4v') return 'video/mp4';
  return clean || 'video/mp4';
}

export function isVideoMediaPath(pathname) {
  return (
    pathname === '/api/video-media' ||
    /^\/api\/video-media\/[A-Za-z0-9_-]{1,64}\.(?:mp4|mov|webm|mkv|m4v|avi|mpeg|mpg)$/i.test(pathname)
  );
}

export async function computeVideoEtag(driveFileId, size) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`mc-video-etag:v1:${driveFileId}:${size}`)
  );
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `"${hex.slice(0, 24)}"`;
}

export function buildVideoStreamUrl(env, requestUrl, ticket, { mimeType = '', includeExt = false } = {}) {
  const baseOrigin =
    env?.ALLOWED_ORIGIN === 'https://mathcenter.example.com'
      ? 'https://api.example.com'
      : requestUrl
        ? new URL(requestUrl).origin
        : '';
  const path = includeExt
    ? `/api/video-media/stream${videoExtensionForMime(mimeType)}`
    : '/api/video-media';
  return `${baseOrigin}${path}?ticket=${encodeURIComponent(ticket)}`;
}

export function parseVideoByteRange(rangeHeader, totalSize, maxChunkBytes = null) {
  const raw = String(rangeHeader || '').trim();
  const match = /^bytes=(\d*)-(\d*)$/.exec(raw);
  demand(match && (match[1] !== '' || match[2] !== ''), 416, 'Phạm vi video không hợp lệ.');
  demand(Number.isSafeInteger(totalSize) && totalSize > 0, 416, 'Phạm vi video không hợp lệ.');

  let start;
  let requestedEnd;
  if (!match[1] && match[2]) {
    const suffix = Number(match[2]);
    demand(Number.isSafeInteger(suffix) && suffix > 0, 416, 'Phạm vi video không hợp lệ.');
    start = Math.max(0, totalSize - suffix);
    requestedEnd = totalSize - 1;
  } else {
    start = Number(match[1]);
    demand(Number.isSafeInteger(start) && start >= 0 && start < totalSize, 416, 'Phạm vi video không hợp lệ.');
    if (match[2] !== '') {
      const parsedEnd = Number(match[2]);
      demand(Number.isSafeInteger(parsedEnd) && parsedEnd >= start, 416, 'Phạm vi video không hợp lệ.');
      requestedEnd = Math.min(parsedEnd, totalSize - 1);
    } else {
      requestedEnd = totalSize - 1;
    }
  }

  let effectiveEnd = requestedEnd;
  if (maxChunkBytes !== null && maxChunkBytes !== undefined) {
    const numericCap = Number(maxChunkBytes);
    if (Number.isFinite(numericCap) && numericCap > 0) {
      const maxEnd = Math.min(totalSize - 1, start + Math.max(1, numericCap) - 1);
      effectiveEnd = Math.min(requestedEnd, maxEnd);
    }
  }
  return {
    start,
    end: effectiveEnd,
    header: `bytes=${start}-${effectiveEnd}`
  };
}

export function matchesIfNoneMatch(headerVal, etag) {
  if (!headerVal || !etag) return false;
  const raw = String(headerVal).trim();
  if (!raw) return false;
  if (raw === '*') return true;
  const norm = (val) => String(val).trim().replace(/^W\//i, '');
  const target = norm(etag);
  return raw.split(',').some((part) => norm(part) === target);
}

export async function videoMedia(
  request,
  {
    db = null,
    env,
    openDrive = configuredDrive,
    clearDriveCache = clearCachedDriveAuth,
    requireSession = false,
    cache = false,
    edgeCache = typeof caches !== 'undefined' ? caches.default : null,
    ctx = null
  } = {}
) {
  demand(request.method === 'GET' || request.method === 'HEAD', 405);
  const ticketRaw = new URL(request.url).searchParams.get('ticket');
  const ticket = await openVideoStreamTicket(env, ticketRaw);
  if (requireSession || ticket.sessionIdHash) {
    demand(db && ticket.sessionIdHash, 403, 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
    await verifyActiveMediaSession(db, { uid: ticket.uid, sessionIdHash: ticket.sessionIdHash, cache });
    const actor = await createSupabaseRepository(db, { cache }).actor(ticket.uid);
    demand(actor, 403, 'Tài khoản không còn quyền xem video.');
    if (ticket.scope?.k === 'lesson' && ticket.scope?.c) {
      demand(classCanRead(actor, ticket.scope.c), 403, 'Bạn không còn quyền xem video bài giảng của lớp này.');
    }
  }
  const etag = await computeVideoEtag(ticket.driveFileId, ticket.size);
  const contentType = normalizeVideoMimeType(ticket.mimeType);
  const ext = videoExtensionForMime(contentType);

  const headers = new Headers({
    'content-type': contentType,
    'content-disposition': `inline; filename="lecture${ext}"`,
    'accept-ranges': 'bytes',
    etag,
    'cache-control': 'private, no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'cross-origin',
    'content-security-policy': "default-src 'none'; media-src 'self'"
  });

  if (request.method === 'HEAD') {
    headers.set('content-length', String(ticket.size));
    return new Response(null, { status: 200, headers });
  }

  const rawRange = request.headers.get('range');
  if (!rawRange && matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const ifRange = String(request.headers.get('if-range') || '').trim();
  const ifRangeMismatch = Boolean(
    rawRange && ifRange && (ifRange.startsWith('"') || ifRange.startsWith('W/"')) && ifRange !== etag
  );
  let parsedRange = null;
  if (rawRange && !ifRangeMismatch) {
    try {
      parsedRange = parseVideoByteRange(rawRange, ticket.size);
    } catch (err) {
      if (err instanceof ApiError && err.status === 416) {
        headers.set('content-type', 'application/json; charset=utf-8');
        headers.set('content-range', `bytes */${ticket.size}`);
        return new Response(JSON.stringify({ error: err.message }), { status: 416, headers });
      }
      throw err;
    }
  }

  const sliceBytes = parsedRange ? parsedRange.end - parsedRange.start + 1 : ticket.size;
  const cacheable = Boolean(edgeCache && sliceBytes > 0 && sliceBytes <= MAX_VIDEO_CHUNK_BYTES);
  const edgeUrl = cacheable
    ? `https://video-media.mc.internal/${encodeURIComponent(ticket.driveFileId)}/${ticket.size}/${parsedRange ? `bytes=${parsedRange.start}-${parsedRange.end}` : 'full'}`
    : null;

  if (edgeUrl) {
    try {
      const cached = await edgeCache.match(edgeUrl);
      if (cached && cached.ok) {
        const hitHeaders = new Headers(headers);
        const len = cached.headers.get('content-length') || String(sliceBytes);
        hitHeaders.set('content-length', len);
        if (parsedRange) {
          hitHeaders.set('content-range', `bytes ${parsedRange.start}-${parsedRange.end}/${ticket.size}`);
        }
        return new Response(cached.body, { status: parsedRange ? 206 : 200, headers: hitHeaders });
      }
    } catch {}
  }

  const fetchUpstream = async () => {
    const drive = await openDrive(env);
    return drive.download({ id: ticket.driveFileId, range: parsedRange?.header });
  };

  let upstream;
  try {
    try {
      upstream = await fetchUpstream();
    } catch (err) {
      if (openDrive === configuredDrive && err?.code === 'authorization' && typeof clearDriveCache === 'function') {
        clearDriveCache();
        upstream = await fetchUpstream();
      } else {
        throw err;
      }
    }

    let crMatch = null;
    if (parsedRange) {
      crMatch = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(upstream.headers.get('content-range') || '');
      demand(
        upstream.status === 206 &&
          crMatch &&
          Number(crMatch[1]) === parsedRange.start &&
          Number(crMatch[2]) >= parsedRange.start &&
          Number(crMatch[2]) < ticket.size &&
          Number(crMatch[3]) === ticket.size,
        503,
        'Không thể phát đoạn video từ Google Drive.'
      );
    }

    for (const key of ['content-length', 'content-range']) {
      const val = upstream.headers.get(key);
      if (val) headers.set(key, val);
    }
    if (parsedRange && crMatch && !headers.has('content-length')) {
      headers.set('content-length', String(Number(crMatch[2]) - Number(crMatch[1]) + 1));
    }
    if (!parsedRange && !headers.has('content-length')) {
      headers.set('content-length', String(ticket.size));
    }

    if (edgeUrl && (upstream.status === 200 || upstream.status === 206)) {
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      headers.set('content-length', String(bytes.byteLength));
      try {
        const putPromise = edgeCache.put(
          edgeUrl,
          new Response(bytes, {
            status: 200,
            headers: {
              'content-type': contentType,
              'content-length': String(bytes.byteLength),
              'cache-control': 'public, max-age=86400'
            }
          })
        );
        if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(putPromise.catch(() => {}));
        else await putPromise;
      } catch {}
      return new Response(bytes, { status: upstream.status, headers });
    }

    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, 'Không thể phát video từ Google Drive.');
  }
}
