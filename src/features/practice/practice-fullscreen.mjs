// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Trợ lý kiểm soát toàn màn hình chống tra cứu trong Phòng luyện (MC)
export const MAX_FULLSCREEN_WARNINGS = 3;

export function getFullscreenElement(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;
  return doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement || null;
}

export function isFullscreenApiSupported(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.documentElement) return false;
  const el = doc.documentElement;
  const hasRequest = Boolean(
    el.requestFullscreen ||
      el.webkitRequestFullscreen ||
      el.mozRequestFullScreen ||
      el.msRequestFullscreen
  );
  const enabledFlag =
    doc.fullscreenEnabled !== undefined
      ? Boolean(doc.fullscreenEnabled)
      : doc.webkitFullscreenEnabled !== undefined
        ? Boolean(doc.webkitFullscreenEnabled)
        : true;
  return hasRequest && enabledFlag;
}

export async function requestPracticeFullscreen(el = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!el) return false;
  const doc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (doc && getFullscreenElement(doc)) return true;
  const fn =
    el.requestFullscreen ||
    el.webkitRequestFullscreen ||
    el.mozRequestFullScreen ||
    el.msRequestFullscreen;
  if (typeof fn !== 'function') return false;
  try {
    const res = fn.call(el);
    if (res && typeof res.then === 'function') {
      await res;
    }
    return Boolean(doc ? getFullscreenElement(doc) : true);
  } catch {
    return false;
  }
}

export async function exitPracticeFullscreen(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !getFullscreenElement(doc)) return false;
  const fn =
    doc.exitFullscreen ||
    doc.webkitExitFullscreen ||
    doc.mozCancelFullScreen ||
    doc.msExitFullscreen;
  if (typeof fn !== 'function') return false;
  try {
    const res = fn.call(doc);
    if (res && typeof res.then === 'function') {
      await res;
    }
    return true;
  } catch {
    return false;
  }
}

export function detectPracticeDeviceType() {
  if (typeof window === 'undefined') return 'unknown';
  const w = window.innerWidth || 0;
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  const isTouchTablet = /iPad|Tablet/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  if (isTouchTablet || (w > 640 && w <= 1024 && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)) {
    return 'tablet';
  }
  if (/Mobi|Android|iPhone|iPod/i.test(ua) || (w > 0 && w <= 640)) {
    return 'mobile';
  }
  return 'desktop';
}

export function getPracticeViewportLabel() {
  if (typeof window === 'undefined') return '';
  return `${window.innerWidth || 0}x${window.innerHeight || 0}`;
}
