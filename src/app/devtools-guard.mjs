// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { installCustomContextMenu } from '../components/context-menu.mjs';

const INSTALLED_WINDOWS = new WeakSet();
const GUARD_STATES = new WeakMap();
const ALLOWED_FRAME_HOSTS = new Set([
  'mathcenter.example.com',
  'accounts.google.com',
  'apis.google.com',
  'drive.google.com',
  'docs.google.com',
  'www.youtube-nocookie.com',
  'www.youtube.com'
]);
const PROTECTED_ROOT_TAGS = new Set(['html', 'body', 'main']);

export const DEVTOOLS_BLOCKED_ERROR_CODE = 'DEVTOOLS_BLOCKED';
const COVER_ID = 'mc-devtools-guard';
const LOCK_CLASS = 'mc-devtools-locked';
const COVER_CLASS = 'mc-devtools-cover';

export function createDevToolsBlockedError() {
  const err = new Error(
    'Đã tạm dừng truy xuất dữ liệu hệ thống do Công cụ dành cho nhà phát triển (DevTools) đang mở. Vui lòng đóng DevTools để tiếp tục.'
  );
  err.code = DEVTOOLS_BLOCKED_ERROR_CODE;
  return err;
}

function ensureGuardState(win) {
  if (!win || typeof win !== 'object') return null;
  let state = GUARD_STATES.get(win);
  if (!state) {
    state = {
      blocked: false,
      listeners: new Set()
    };
    GUARD_STATES.set(win, state);
  }
  return state;
}

export function isDevToolsBlocked(win = globalThis.window) {
  return Boolean(win && GUARD_STATES.get(win)?.blocked);
}

export function onDevToolsBlockChange(listener, win = globalThis.window) {
  if (typeof listener !== 'function') return () => {};
  const state = ensureGuardState(win);
  if (!state) return () => {};
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

export function isLocalDevHost(hostname = '', protocol = '') {
  if (String(protocol).toLowerCase() === 'file:') return true;
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.localhost')
  );
}

export function isMobileOrTouchViewport(win = globalThis.window) {
  if (!win) return false;
  const ua = String(win.navigator?.userAgent || '');
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return true;
  const coarse = Boolean(win.matchMedia?.('(pointer: coarse)')?.matches);
  const screenW = Number(win.screen?.width || win.innerWidth || 0);
  return coarse && screenW > 0 && screenW <= 1024;
}

export function isEmbeddedBrowser(win = globalThis.window) {
  if (!win) return false;
  try {
    if (win.self && win.top && win.self !== win.top) return true;
  } catch {
    return true;
  }
  if (win.navigator?.webdriver === true) return true;

  const ua = String(win.navigator?.userAgent || '');
  const brands = Array.isArray(win.navigator?.userAgentData?.brands) ? win.navigator.userAgentData.brands : [];
  if (
    /Electron|Antigravity|VSCode|Code\/|Cursor\/|HeadlessChrome|WebView|;\s*wv\)/i.test(ua) ||
    brands.some((b) => /Electron|Antigravity|VSCode|Cursor|HeadlessChrome|WebView/i.test(String(b?.brand || '')))
  ) {
    return true;
  }

  const isDesktopChromiumUa = /\bChrome\/\d+/i.test(ua) && !/Firefox|FxiOS/i.test(ua) && !isMobileOrTouchViewport(win);
  if (isDesktopChromiumUa && typeof win.chrome === 'undefined') {
    return true;
  }

  return false;
}

export function isBlockedDevToolsShortcut(event) {
  if (!event || typeof event !== 'object') return false;
  const key = String(event.key || '');
  const code = String(event.code || '');
  const keyLower = key.toLowerCase();
  if (key === 'F12' || code === 'F12' || event.keyCode === 123) {
    return true;
  }
  const ctrlOrMeta = Boolean(event.ctrlKey || event.metaKey);
  if (ctrlOrMeta && event.shiftKey && ['i', 'j', 'c'].includes(keyLower)) {
    return true;
  }
  if (event.metaKey && event.altKey && ['i', 'j', 'c', 'u'].includes(keyLower)) {
    return true;
  }
  if (ctrlOrMeta && !event.altKey && !event.shiftKey && keyLower === 'u') {
    return true;
  }
  return false;
}

export function measureDockedViewport(
  win = globalThis.window,
  { doc = null } = {}
) {
  if (!win) return null;
  const outerW = Number(win.outerWidth || 0);
  const innerW = Number(win.innerWidth || 0);
  const outerH = Number(win.outerHeight || 0);
  const innerH = Number(win.innerHeight || 0);
  if (outerW < 200 || outerH < 200 || innerW <= 0 || innerH <= 0) return null;
  if (isMobileOrTouchViewport(win)) return null;
  if (isEmbeddedBrowser(win)) return null;
  const vvScale = Number(win.visualViewport?.scale);
  if (Number.isFinite(vvScale) && vvScale > 1.05) return null;

  const isDisplayFullscreen =
    Boolean(doc?.fullscreenElement) ||
    Boolean(win.matchMedia?.('(display-mode: fullscreen)')?.matches);
  const screenW = Number(win.screen?.width || 0);
  const screenH = Number(win.screen?.height || 0);
  const exactScreenSize =
    screenW > 0 &&
    screenH > 0 &&
    Math.abs(outerW - screenW) <= 2 &&
    Math.abs(outerH - screenH) <= 2;
  const zFromW = outerW / innerW;
  const aspectRatioMatch = Math.abs(zFromW - outerH / innerH) < 0.005;
  if (isDisplayFullscreen || (exactScreenSize && aspectRatioMatch)) {
    return { effectiveWidthGap: 0, effectiveHeightGap: 0, outerW, innerW, isFullscreen: true };
  }

  const effectiveHeightGap = outerH - innerH * zFromW;
  const chromeEst = outerH > innerH ? Math.min(115, outerH - innerH) : 0;
  const zFromH = (outerH - chromeEst) / innerH;
  const effectiveWidthGap = outerW - innerW * zFromH;

  return { effectiveWidthGap, effectiveHeightGap, outerW, innerW, isFullscreen: false };
}

export function evaluateDockedDevTools(
  win = globalThis.window,
  tracker = null,
  {
    doc = null,
    widthThreshold = 160,
    heightThreshold = 220,
    splitPaneGapRatio = 0.45
  } = {}
) {
  const metrics = measureDockedViewport(win, { doc });
  if (!metrics || metrics.isFullscreen) {
    return { blocked: false, axis: null };
  }

  if (tracker && typeof tracker === 'object' && !tracker.viewportInitialized) {
    tracker.viewportInitialized = true;
    tracker.splitHostPane =
      metrics.outerW > 0 &&
      metrics.effectiveWidthGap >= widthThreshold &&
      metrics.effectiveWidthGap / metrics.outerW >= splitPaneGapRatio;
  }

  const widthTriggered = !tracker?.splitHostPane && metrics.effectiveWidthGap >= widthThreshold;
  const heightTriggered = metrics.effectiveHeightGap >= heightThreshold;
  const axis = widthTriggered && heightTriggered ? 'both' : widthTriggered ? 'width' : heightTriggered ? 'height' : null;

  return {
    blocked: widthTriggered || heightTriggered,
    axis,
    ...metrics
  };
}

export function isDockedDevToolsOpen(win = globalThis.window, opts = {}) {
  return evaluateDockedDevTools(win, null, opts).blocked;
}

export function isAllowedScriptSrc(src, pageOrigin = '') {
  const raw = String(src || '').trim();
  if (!raw) return false;
  try {
    const resolved = new URL(raw, pageOrigin || 'https://mathcenter.example.com');
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return false;
    if (pageOrigin && resolved.origin === pageOrigin) return true;
    return resolved.origin === 'https://apis.google.com';
  } catch {
    return false;
  }
}

export function isDocumentPreviewFrame(src, pageOrigin = '') {
  const raw = String(src || '').trim();
  if (!raw || raw.toLowerCase() === 'about:blank') return false;
  if (/^blob:/i.test(raw)) return true;
  try {
    const resolved = new URL(raw, pageOrigin || 'https://mathcenter.example.com');
    const host = resolved.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') return true;
    if (resolved.pathname.startsWith('/api/')) return true;
    return false;
  } catch {
    return false;
  }
}

export function isAllowedFrameSrc(src, pageOrigin = '') {
  const raw = String(src || '').trim();
  if (!raw || raw.toLowerCase() === 'about:blank') return true;
  try {
    const resolved = new URL(raw, pageOrigin || 'https://mathcenter.example.com');
    if (pageOrigin && resolved.origin === pageOrigin) return true;
    if (resolved.protocol !== 'https:') return false;
    const host = resolved.hostname.toLowerCase();
    if (ALLOWED_FRAME_HOSTS.has(host)) return true;
    return host.endsWith('.googleusercontent.com') || host.endsWith('.googlevideo.com');
  } catch {
    return false;
  }
}

const DOWNLOADER_EXT_PATTERN =
  /(?:^|[\s_-])(?:coccoc[-_]?savior|savior[-_](?:bar|btn|button|download|wrapper|overlay|popup|panel|container)|cc[-_]?savior|idm[-_](?:download|panel|btn|overlay|bar|float)|idmmzcc|vdh[-_](?:overlay|button|panel)|cococut[-_]|fetchv[-_]|video[-_]downloader[-_](?:btn|overlay|panel))/i;

export function isDownloaderExtensionNode(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.nodeType !== undefined && node.nodeType !== 1) return false;
  const tag = String(node.tagName || '').toLowerCase();
  if (!tag) return false;

  if (tag === 'link') {
    const href = String(node.getAttribute?.('href') ?? node.href ?? '').trim().toLowerCase();
    if (
      href.startsWith('chrome-extension:') ||
      href.startsWith('moz-extension:') ||
      href.startsWith('safari-extension:') ||
      href.startsWith('edge:') ||
      href.startsWith('coccoc:')
    ) {
      return true;
    }
  }

  if (tag.startsWith('coccoc-savior') || tag.startsWith('savior-')) {
    return true;
  }
  if (node.hasAttribute?.('data-savior')) {
    return true;
  }
  const idStr = String(node.getAttribute?.('id') ?? node.id ?? '');
  const classStr =
    typeof node.className === 'string' ? node.className : String(node.getAttribute?.('class') ?? '');
  return DOWNLOADER_EXT_PATTERN.test(idStr) || DOWNLOADER_EXT_PATTERN.test(classStr);
}

export function sanitizeTamperedNode(node, pageOrigin = '') {
  if (!node || typeof node !== 'object') return false;
  if (node.nodeType !== undefined && node.nodeType !== 1) return false;
  const tag = String(node.tagName || '').toLowerCase();
  if (!tag) return false;

  if (isDownloaderExtensionNode(node)) {
    node.remove?.();
    return true;
  }

  if (PROTECTED_ROOT_TAGS.has(tag)) {
    const hasAttr =
      typeof node.hasAttribute === 'function'
        ? node.hasAttribute('contenteditable')
        : node.getAttribute?.('contenteditable') != null;
    if (hasAttr) {
      node.removeAttribute?.('contenteditable');
      try {
        if (typeof node.contentEditable === 'string') node.contentEditable = 'inherit';
      } catch {}
      return true;
    }
    return false;
  }

  if (tag === 'script') {
    const src = node.getAttribute?.('src') ?? node.src ?? '';
    if (!isAllowedScriptSrc(src, pageOrigin)) {
      node.remove?.();
      return true;
    }
    return false;
  }

  if (tag === 'iframe') {
    const src = node.getAttribute?.('src') ?? node.src ?? '';
    if (!isAllowedFrameSrc(src, pageOrigin)) {
      node.remove?.();
      return true;
    }
    return false;
  }

  if (tag === 'object' || tag === 'embed') {
    node.remove?.();
    return true;
  }

  if (tag === 'base') {
    const href = String(node.getAttribute?.('href') ?? node.href ?? '').trim();
    try {
      const resolved = new URL(href, pageOrigin || 'https://mathcenter.example.com');
      if (!pageOrigin || resolved.origin !== pageOrigin) {
        node.remove?.();
        return true;
      }
    } catch {
      node.remove?.();
      return true;
    }
  }

  return false;
}

function createShieldIcon(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const wrap = doc.createElement('div');
  wrap.className = 'mc-devtools-icon';
  wrap.setAttribute?.('aria-hidden', 'true');
  if (typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '26');
    svg.setAttribute('height', '26');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const shield = doc.createElementNS(ns, 'path');
    shield.setAttribute('d', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z');
    const lockRect = doc.createElementNS(ns, 'rect');
    lockRect.setAttribute('x', '9');
    lockRect.setAttribute('y', '11');
    lockRect.setAttribute('width', '6');
    lockRect.setAttribute('height', '5');
    lockRect.setAttribute('rx', '1');
    const lockArch = doc.createElementNS(ns, 'path');
    lockArch.setAttribute('d', 'M10 11V9a2 2 0 1 1 4 0v2');
    svg.append?.(shield, lockRect, lockArch);
    wrap.append?.(svg);
  }
  return wrap;
}

function buildCoverElement(doc, onRecheck) {
  const cover = doc.createElement('div');
  cover.id = COVER_ID;
  cover.className = COVER_CLASS;
  cover.setAttribute?.('role', 'alertdialog');
  cover.setAttribute?.('aria-modal', 'true');
  cover.setAttribute?.('aria-labelledby', 'mc-devtools-title');
  cover.setAttribute?.('aria-describedby', 'mc-devtools-desc');

  const card = doc.createElement('div');
  card.className = 'mc-devtools-card';

  const icon = createShieldIcon(doc);

  const title = doc.createElement('h2');
  title.id = 'mc-devtools-title';
  title.textContent = 'Đã tạm khóa truy xuất dữ liệu';

  const desc = doc.createElement('p');
  desc.id = 'mc-devtools-desc';
  desc.textContent =
    'Hệ thống phát hiện Công cụ dành cho nhà phát triển (DevTools) đang mở. Toàn bộ nội dung và kết nối dữ liệu đã được tạm dừng để bảo vệ học liệu và phiên làm việc.';

  const hint = doc.createElement('p');
  hint.className = 'mc-devtools-hint';
  hint.textContent =
    'Hãy đóng cửa sổ DevTools — giao diện và bài làm của bạn sẽ tự động khôi phục ngay lập tức.';

  const recheckBtn = doc.createElement('button');
  recheckBtn.type = 'button';
  recheckBtn.className = 'mc-devtools-recheck-btn';
  recheckBtn.textContent = 'Kiểm tra lại';
  recheckBtn.addEventListener?.('click', () => onRecheck());

  card.append?.(icon, title, desc, hint, recheckBtn);
  cover.append?.(card);
  return cover;
}

export function installDevToolsGuard({
  win = globalThis.window,
  doc = globalThis.document,
  force = false,
  checkMs = 700,
  widthThreshold = 160,
  heightThreshold = 220
} = {}) {
  if (!win || !doc) return () => {};
  if (!force && isLocalDevHost(win.location?.hostname, win.location?.protocol)) {
    return () => {};
  }
  if (INSTALLED_WINDOWS.has(win)) {
    return () => {};
  }
  INSTALLED_WINDOWS.add(win);

  const state = ensureGuardState(win);
  state.blocked = false;
  state.viewportInitialized = false;
  state.splitHostPane = false;

  try {
    console.warn(
      'Cảnh báo bảo mật MC: Không dán hoặc chạy mã lạ tại đây (nguy cơ mất tài khoản). Mọi thay đổi giao diện cục bộ không làm thay đổi điểm số hay dữ liệu trên máy chủ.'
    );
  } catch {}

  const pageOrigin = win.location?.origin || '';
  const activeFetchControllers = new Set();
  const activeXhrs = new Set();
  const priorInert = new WeakMap();
  let observer = null;
  let intervalId = null;
  let coverEl = null;
  let syncingUi = false;

  // Intercept win.fetch
  const hasOrigFetch = typeof win.fetch === 'function';
  const origFetch = hasOrigFetch ? win.fetch : null;
  if (hasOrigFetch) {
    win.fetch = async (input, init = undefined) => {
      if (state.blocked) {
        throw createDevToolsBlockedError();
      }
      const localController = new AbortController();
      const upstreamSignals = [];
      const linkSignal = sig => {
        if (!sig) return;
        if (sig.aborted) {
          localController.abort(sig.reason);
          return;
        }
        const onAbort = () => localController.abort(sig.reason);
        sig.addEventListener?.('abort', onAbort, { once: true });
        upstreamSignals.push({ sig, onAbort });
      };
      if (init?.signal) linkSignal(init.signal);
      else if (input && typeof input === 'object' && input.signal) linkSignal(input.signal);

      activeFetchControllers.add(localController);
      const nextInit = init ? { ...init, signal: localController.signal } : { signal: localController.signal };
      try {
        return await origFetch.call(win, input, nextInit);
      } catch (err) {
        if (state.blocked || localController.signal.reason?.code === DEVTOOLS_BLOCKED_ERROR_CODE) {
          throw createDevToolsBlockedError();
        }
        throw err;
      } finally {
        activeFetchControllers.delete(localController);
        for (const { sig, onAbort } of upstreamSignals) {
          sig.removeEventListener?.('abort', onAbort);
        }
      }
    };
  }

  // Intercept XMLHttpRequest.prototype.send
  const XhrCtor = win.XMLHttpRequest;
  const hasOrigXhrSend = typeof XhrCtor === 'function' && XhrCtor.prototype && typeof XhrCtor.prototype.send === 'function';
  const origXhrSend = hasOrigXhrSend ? XhrCtor.prototype.send : null;
  if (hasOrigXhrSend) {
    XhrCtor.prototype.send = function wrappedXhrSend(...args) {
      if (state.blocked) {
        throw createDevToolsBlockedError();
      }
      activeXhrs.add(this);
      this.addEventListener?.('loadend', () => activeXhrs.delete(this), { once: true });
      try {
        return origXhrSend.apply(this, args);
      } catch (err) {
        activeXhrs.delete(this);
        throw err;
      }
    };
  }

  // Intercept navigator.sendBeacon
  const nav = win.navigator;
  const hasOrigBeacon = nav && typeof nav.sendBeacon === 'function';
  const origSendBeacon = hasOrigBeacon ? nav.sendBeacon : null;
  let beaconPatched = false;
  if (hasOrigBeacon) {
    try {
      nav.sendBeacon = (...args) => {
        if (state.blocked) return false;
        return origSendBeacon.apply(nav, args);
      };
      beaconPatched = true;
    } catch {
      beaconPatched = false;
    }
  }

  // Block win.open while DevTools is open
  const hasOrigOpen = typeof win.open === 'function';
  const origOpen = hasOrigOpen ? win.open : null;
  if (hasOrigOpen) {
    win.open = (...args) => {
      if (state.blocked) return null;
      return origOpen.apply(win, args);
    };
  }

  const suspendedMedia = new WeakMap();
  const suspendedFrames = new WeakMap();

  const abortInFlightNetwork = () => {
    const err = createDevToolsBlockedError();
    for (const ctrl of Array.from(activeFetchControllers)) {
      try {
        ctrl.abort(err);
      } catch {}
    }
    for (const xhr of Array.from(activeXhrs)) {
      try {
        xhr.abort?.();
      } catch {}
    }
  };

  const setSiblingInert = locked => {
    const children = doc.body?.children ? Array.from(doc.body.children) : [];
    for (const el of children) {
      if (!el || el === coverEl || el.id === COVER_ID) continue;
      if (locked) {
        if (!priorInert.has(el)) priorInert.set(el, Boolean(el.inert));
        if (!el.inert) {
          try {
            el.inert = true;
          } catch {}
        }
      } else if (priorInert.has(el)) {
        const prev = priorInert.get(el);
        if (Boolean(el.inert) !== prev) {
          try {
            el.inert = prev;
          } catch {}
        }
        priorInert.delete(el);
      }
    }
  };

  const suspendAllMedia = () => {
    const mediaNodes = doc.querySelectorAll?.('video, audio');
    if (mediaNodes) {
      for (const el of mediaNodes) {
        if (!el) continue;
        if (!el.paused) {
          try {
            el.pause?.();
          } catch {}
        }
        const currentSrc = el.getAttribute?.('src') || '';
        const sourceNodes = el.querySelectorAll ? Array.from(el.querySelectorAll('source')) : [];
        const hasSourceSrc = sourceNodes.some(s => Boolean(s.getAttribute?.('src')));
        if (currentSrc || hasSourceSrc) {
          if (!suspendedMedia.has(el)) {
            suspendedMedia.set(el, {
              src: currentSrc,
              currentTime: Number(el.currentTime || 0),
              sources: sourceNodes
                .map(s => ({ node: s, src: s.getAttribute?.('src') || '' }))
                .filter(entry => Boolean(entry.src))
            });
          }
          if (currentSrc) el.removeAttribute?.('src');
          for (const s of sourceNodes) {
            if (s.getAttribute?.('src')) s.removeAttribute?.('src');
          }
          try {
            el.load?.();
          } catch {}
        }
      }
    }

    const frameNodes = doc.querySelectorAll?.('iframe');
    if (frameNodes) {
      for (const frame of frameNodes) {
        if (!frame) continue;
        const src = frame.getAttribute?.('src') || '';
        if (src && src !== 'about:blank' && isDocumentPreviewFrame(src, pageOrigin)) {
          if (!suspendedFrames.has(frame)) {
            suspendedFrames.set(frame, src);
          }
          frame.setAttribute?.('src', 'about:blank');
        }
      }
    }
  };

  const restoreAllMedia = () => {
    const mediaNodes = doc.querySelectorAll?.('video, audio');
    if (mediaNodes) {
      for (const el of mediaNodes) {
        const saved = suspendedMedia.get(el);
        if (!saved) continue;
        suspendedMedia.delete(el);
        if (saved.src && el.getAttribute?.('src') !== saved.src) {
          el.setAttribute?.('src', saved.src);
        }
        for (const entry of saved.sources || []) {
          if (entry.src && entry.node?.getAttribute?.('src') !== entry.src) {
            entry.node.setAttribute?.('src', entry.src);
          }
        }
        if (Number.isFinite(saved.currentTime) && saved.currentTime > 0 && typeof el.addEventListener === 'function') {
          const seekTime = saved.currentTime;
          el.addEventListener(
            'loadedmetadata',
            () => {
              try {
                el.currentTime = seekTime;
              } catch {}
            },
            { once: true }
          );
        }
        try {
          el.load?.();
        } catch {}
      }
    }

    const frameNodes = doc.querySelectorAll?.('iframe');
    if (frameNodes) {
      for (const frame of frameNodes) {
        const savedSrc = suspendedFrames.get(frame);
        if (!savedSrc) continue;
        suspendedFrames.delete(frame);
        if (frame.getAttribute?.('src') !== savedSrc) {
          frame.setAttribute?.('src', savedSrc);
        }
      }
    }
  };

  const isLockUiIntact = () => {
    if (doc.documentElement && !doc.documentElement.classList?.contains(LOCK_CLASS)) {
      return false;
    }
    if (doc.body) {
      if (!doc.body.classList?.contains(LOCK_CLASS)) return false;
      if (
        !coverEl ||
        coverEl.parentNode !== doc.body ||
        doc.body.lastElementChild !== coverEl ||
        coverEl.className !== COVER_CLASS ||
        coverEl.hasAttribute?.('hidden') ||
        coverEl.hasAttribute?.('style')
      ) {
        return false;
      }
    }
    return true;
  };

  const applyLockUi = () => {
    if (syncingUi) return;
    syncingUi = true;
    try {
      if (doc.documentElement && !doc.documentElement.classList?.contains(LOCK_CLASS)) {
        doc.documentElement.classList?.add(LOCK_CLASS);
      }
      if (doc.body) {
        if (!doc.body.classList?.contains(LOCK_CLASS)) {
          doc.body.classList?.add(LOCK_CLASS);
        }
        const existing = doc.getElementById?.(COVER_ID);
        if (!coverEl || (existing && existing !== coverEl)) {
          existing?.remove?.();
          coverEl = buildCoverElement(doc, () => syncDevToolsState());
        }
        if (coverEl.className !== COVER_CLASS) {
          coverEl.className = COVER_CLASS;
        }
        if (coverEl.hasAttribute?.('hidden')) {
          coverEl.removeAttribute('hidden');
        }
        if (coverEl.hasAttribute?.('style')) {
          coverEl.removeAttribute('style');
        }
        if (coverEl.parentNode !== doc.body || doc.body.lastElementChild !== coverEl) {
          doc.body.append?.(coverEl);
        }
      }
      setSiblingInert(true);
      suspendAllMedia();
    } finally {
      observer?.takeRecords?.();
      syncingUi = false;
    }
  };

  const clearLockUi = () => {
    if (syncingUi) return;
    syncingUi = true;
    try {
      if (doc.documentElement?.classList?.contains(LOCK_CLASS)) {
        doc.documentElement.classList.remove(LOCK_CLASS);
      }
      if (doc.body?.classList?.contains(LOCK_CLASS)) {
        doc.body.classList.remove(LOCK_CLASS);
      }
      setSiblingInert(false);
      restoreAllMedia();
      if (coverEl?.parentNode) {
        coverEl.remove?.();
      }
      const leftover = doc.getElementById?.(COVER_ID);
      if (leftover && leftover.parentNode) {
        leftover.remove?.();
      }
    } finally {
      observer?.takeRecords?.();
      syncingUi = false;
    }
  };

  const notifyListeners = blocked => {
    for (const listener of Array.from(state.listeners)) {
      try {
        listener(blocked);
      } catch {}
    }
  };

  function syncDevToolsState() {
    const { blocked: nextBlocked } = evaluateDockedDevTools(win, state, {
      doc,
      widthThreshold,
      heightThreshold
    });
    if (nextBlocked) {
      const changed = !state.blocked;
      state.blocked = true;
      if (changed) {
        contextMenu?.close();
        abortInFlightNetwork();
        applyLockUi();
        notifyListeners(true);
      } else {
        if (!isLockUiIntact()) {
          applyLockUi();
        }
        if (!syncingUi) {
          syncingUi = true;
          try {
            suspendAllMedia();
          } finally {
            observer?.takeRecords?.();
            syncingUi = false;
          }
        }
      }
    } else if (state.blocked) {
      state.blocked = false;
      clearLockUi();
      notifyListeners(false);
    }
  }

  const contextMenu = installCustomContextMenu({
    win,
    doc,
    isBlocked: () => state.blocked,
    isTouchDevice: () => isMobileOrTouchViewport(win)
  });

  const onKeyDown = event => {
    if (isBlockedDevToolsShortcut(event)) {
      event.preventDefault?.();
      event.stopImmediatePropagation?.();
      event.stopPropagation?.();
    }
  };
  win.addEventListener?.('keydown', onKeyDown, true);

  const enforceContentIntegrity = () => {
    try {
      if (String(doc.designMode || '').toLowerCase() === 'on') {
        doc.designMode = 'off';
      }
    } catch {}
    sanitizeTamperedNode(doc.documentElement, pageOrigin);
    sanitizeTamperedNode(doc.body, pageOrigin);
    sanitizeTamperedNode(doc.querySelector?.('main'), pageOrigin);
    const extNodes = doc.querySelectorAll?.(
      '[id*="savior" i], [class*="savior" i], [id*="idm_download" i], [class*="idm_download" i], [id*="idmmzcc" i], link[href^="chrome-extension://"], link[href^="moz-extension://"]'
    );
    if (extNodes) {
      for (const el of extNodes) {
        sanitizeTamperedNode(el, pageOrigin);
      }
    }
  };

  enforceContentIntegrity();
  syncDevToolsState();

  const onResize = () => syncDevToolsState();
  const onVisibilityChange = () => {
    if (!doc.hidden) {
      enforceContentIntegrity();
      syncDevToolsState();
    }
  };
  win.addEventListener?.('resize', onResize);
  doc.addEventListener?.('visibilitychange', onVisibilityChange);

  const MutationObs = win.MutationObserver || globalThis.MutationObserver;
  const observeTarget = doc.documentElement || doc.body;
  let healWindowStart = 0;
  let healCount = 0;
  if (typeof MutationObs === 'function' && observeTarget) {
    observer = new MutationObs(mutations => {
      if (syncingUi) return;
      for (const m of mutations || []) {
        if (m.type === 'attributes') {
          sanitizeTamperedNode(m.target, pageOrigin);
        } else if (m.type === 'childList') {
          for (const added of m.addedNodes || []) {
            const removed = sanitizeTamperedNode(added, pageOrigin);
            if (!removed && typeof added?.querySelectorAll === 'function') {
              for (const child of added.querySelectorAll('script, iframe, object, embed, base, main, link')) {
                sanitizeTamperedNode(child, pageOrigin);
              }
            }
          }
        }
      }
      if (state.blocked && !isLockUiIntact()) {
        const now = Date.now();
        if (now - healWindowStart > 1000) {
          healWindowStart = now;
          healCount = 0;
        }
        if (++healCount <= 20) {
          applyLockUi();
        }
      }
    });
    observer.observe(observeTarget, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['contenteditable', 'src', 'href', 'class', 'hidden', 'style']
    });
  }

  if (Number.isFinite(checkMs) && checkMs > 0 && typeof win.setInterval === 'function') {
    intervalId = win.setInterval(() => {
      if (!doc.hidden) {
        enforceContentIntegrity();
        syncDevToolsState();
      }
    }, checkMs);
  }

  return () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (intervalId !== null) {
      win.clearInterval?.(intervalId);
      intervalId = null;
    }
    win.removeEventListener?.('keydown', onKeyDown, true);
    win.removeEventListener?.('resize', onResize);
    doc.removeEventListener?.('visibilitychange', onVisibilityChange);
    contextMenu?.destroy();
    if (hasOrigFetch) {
      win.fetch = origFetch;
    }
    if (hasOrigXhrSend) {
      XhrCtor.prototype.send = origXhrSend;
    }
    if (hasOrigOpen) {
      win.open = origOpen;
    }
    if (beaconPatched && nav) {
      try {
        nav.sendBeacon = origSendBeacon;
      } catch {}
    }
    clearLockUi();
    state.blocked = false;
    state.viewportInitialized = false;
    state.splitHostPane = false;
    INSTALLED_WINDOWS.delete(win);
  };
}
