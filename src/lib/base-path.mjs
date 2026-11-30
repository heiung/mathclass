// Copyright (c) 2026 HeiuNG. All Rights Reserved.

/**
 * Chuẩn hóa tiền tố đường dẫn gốc (base path) cho GitHub Pages hoặc thư mục con.
 * Luôn trả về chuỗi bắt đầu và kết thúc bằng '/', ví dụ '/' hoặc '/mathclass/'.
 */
export function normalizeBasePath(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '/') return '/';
  const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
  return cleaned ? `/${cleaned}/` : '/';
}

function readBuildBasePath() {
  if (typeof __MC_BASE_PATH__ !== 'undefined') return __MC_BASE_PATH__;
  if (typeof globalThis !== 'undefined' && globalThis.process?.env?.VITE_BASE_PATH) {
    return globalThis.process.env.VITE_BASE_PATH;
  }
  return '/';
}

export const BASE_PATH = normalizeBasePath(readBuildBasePath());

/**
 * Ghép đường dẫn nội bộ (ví dụ '/logo.png' hoặc '/app.html') với BASE_PATH.
 */
export function withBasePath(path = '/', base = BASE_PATH) {
  const normBase = normalizeBasePath(base);
  const str = String(path || '');
  if (!str || /^(?:https?:|mailto:|tel:|data:|blob:|#)/i.test(str)) return str;
  const cleanPath = str.replace(/^\/+/, '');
  if (normBase === '/') return '/' + cleanPath;
  if (cleanPath === '') return normBase;
  const baseNoSlash = normBase.slice(0, -1);
  if (('/' + cleanPath) === baseNoSlash || ('/' + cleanPath).startsWith(normBase)) {
    return '/' + cleanPath;
  }
  return normBase + cleanPath;
}

/**
 * Bóc tiền tố BASE_PATH khỏi window.location.pathname trước khi định tuyến SPA.
 */
export function stripBasePath(pathname = '/', base = BASE_PATH) {
  const normBase = normalizeBasePath(base);
  const raw = String(pathname || '/');
  if (normBase === '/') return raw || '/';
  const baseNoSlash = normBase.slice(0, -1);
  if (raw === baseNoSlash || raw === normBase) return '/';
  if (raw.startsWith(normBase)) {
    return '/' + raw.slice(normBase.length);
  }
  return raw || '/';
}
