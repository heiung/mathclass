// Copyright (c) 2026 HeiuNG. All Rights Reserved.
function nextErrId() {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().slice(0, 12)
    : Math.random().toString(16).slice(2, 14).padEnd(12, '0');
}

const RESOURCE_PARENTS = new Set([
  'classes',
  'lessons',
  'files',
  'assignments',
  'submissions',
  'exams',
  'attempts',
  'notices',
  'posts',
  'comments',
  'photo',
  'solutions',
  'video-media',
  'notice-media',
  'enrollments',
  'accounts',
  'members',
  'source',
  'students',
  'parents',
  'years',
  'threads'
]);

const STATIC_SEGMENTS = new Set([
  'api',
  'files',
  'chunks',
  'stream',
  'preview',
  'ticket',
  'drafts',
  'publish',
  'edit',
  'read',
  'reads',
  'workspace',
  'attendance',
  'forum',
  'roster',
  'archive',
  'restore',
  'delete',
  'submit',
  'start',
  'sync',
  'cohorts',
  'my-status',
  'staff-request',
  'review',
  'classes',
  'lessons',
  'assignments',
  'submissions',
  'exams',
  'attempts',
  'notices',
  'posts',
  'comments',
  'photo',
  'members',
  'students',
  'parents',
  'threads',
  'years',
  'accounts',
  'enrollments',
  'solutions',
  'source'
]);

const SAFE_ERROR_NAMES = new Set([
  'TypeError',
  'RangeError',
  'SyntaxError',
  'AbortError',
  'TimeoutError',
  'ApiError',
  'AuthError',
  'DriveError',
  'GoogleAuthorizationError',
  'Error'
]);

const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeLogRoute(pathname) {
  const raw = String(pathname || '').split('?')[0].split('#')[0].trim();
  if (!raw) return '/';
  const segments = raw.split('/').filter(Boolean);
  if (!segments.length) return '/';

  const normalized = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const prev = i > 0 ? segments[i - 1] : '';
    const isAfterResource = RESOURCE_PARENTS.has(prev) && !STATIC_SEGMENTS.has(seg);
    const isLongDynamicId = seg.length >= 16 && /\d/.test(seg) && !STATIC_SEGMENTS.has(seg);
    if (isAfterResource || UUID_SEGMENT_RE.test(seg) || isLongDynamicId) {
      normalized.push(':id');
    } else {
      normalized.push(seg.slice(0, 40));
    }
  }
  return (`/${normalized.join('/')}`).slice(0, 120);
}

export function safeErrorCode(error) {
  const code = error?.code;
  if (typeof code === 'string' && /^[A-Za-z0-9_]{2,40}$/.test(code)) {
    return code;
  }
  const name = error?.name;
  if (typeof name === 'string' && SAFE_ERROR_NAMES.has(name)) {
    return name;
  }
  return 'UNEXPECTED_ERROR';
}

function sanitizeExtra(extra) {
  if (!extra || typeof extra !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(extra)) {
    if (!/^[A-Za-z0-9_]{1,32}$/.test(k)) continue;
    if (typeof v === 'boolean') {
      clean[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      clean[k] = v;
    } else if (
      typeof v === 'string' &&
      /^[A-Za-z0-9_.:-]{1,48}$/.test(v) &&
      !v.includes('@') &&
      !v.startsWith('sb_') &&
      !/\d{9,}/.test(v)
    ) {
      clean[k] = v;
    }
  }
  return clean;
}

export function logSafeError(event, { path = '', error = null, extra = {} } = {}) {
  const payload = {
    errId: nextErrId(),
    ...(path ? { route: normalizeLogRoute(path) } : {}),
    code: safeErrorCode(error),
    ...sanitizeExtra(extra)
  };
  console.error(event, payload);
  return payload;
}
