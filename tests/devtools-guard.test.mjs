import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEVTOOLS_BLOCKED_ERROR_CODE,
  isLocalDevHost,
  isMobileOrTouchViewport,
  isEmbeddedBrowser,
  isBlockedDevToolsShortcut,
  isDockedDevToolsOpen,
  evaluateDockedDevTools,
  isDevToolsBlocked,
  onDevToolsBlockChange,
  isAllowedScriptSrc,
  isAllowedFrameSrc,
  isDownloaderExtensionNode,
  sanitizeTamperedNode,
  installDevToolsGuard
} from '../src/app/devtools-guard.mjs';
import { resolveContextMenuItems } from '../src/components/context-menu.mjs';
import { firebaseConfig } from '../src/app/config.js';

function createClassList(node) {
  const classes = new Set();
  return {
    add: (...tokens) => {
      for (const t of tokens) if (t) classes.add(t);
    },
    remove: (...tokens) => {
      for (const t of tokens) classes.delete(t);
    },
    contains: (token) => classes.has(token),
    toArray: () => [...classes]
  };
}

function createDomNode(tag, attrsInit = {}) {
  const attrs = new Map(Object.entries(attrsInit));
  let removed = false;
  const children = [];
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: attrsInit.id || '',
    className: attrsInit.class || '',
    contentEditable: 'inherit',
    inert: false,
    paused: false,
    style: {},
    parentNode: null,
    children,
    classList: null,
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => {
      attrs.set(k, String(v));
      if (k === 'id') node.id = String(v);
      if (k === 'class') node.className = String(v);
    },
    removeAttribute: (k) => attrs.delete(k),
    append(...items) {
      for (const item of items) {
        if (!item) continue;
        item.parentNode = node;
        children.push(item);
      }
    },
    remove() {
      removed = true;
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx !== -1) node.parentNode.children.splice(idx, 1);
        node.parentNode = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    dispatchEvent(type) {
      for (const fn of listeners.get(type) || []) fn();
    },
    pause() {
      node.paused = true;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    get removed() {
      return removed;
    }
  };
  node.classList = createClassList(node);
  return node;
}

test('isLocalDevHost recognizes local development origins and leaves production protected', () => {
  assert.equal(isLocalDevHost('localhost', 'http:'), true);
  assert.equal(isLocalDevHost('127.0.0.1', 'http:'), true);
  assert.equal(isLocalDevHost('::1', 'http:'), true);
  assert.equal(isLocalDevHost('[::1]', 'http:'), true);
  assert.equal(isLocalDevHost('qa.localhost', 'http:'), true);
  assert.equal(isLocalDevHost('', 'file:'), true);
  assert.equal(isLocalDevHost('mathcenter.example.com', 'https:'), false);
  assert.equal(isLocalDevHost('api.example.com', 'https:'), false);
});

test('isDockedDevToolsOpen handles desktop zoom ratios, fullscreen, mobile soft keyboards, and docked panels accurately', () => {
  const desktopWin = (outerWidth, innerWidth, outerHeight, innerHeight, extra = {}) => ({
    outerWidth,
    innerWidth,
    outerHeight,
    innerHeight,
    chrome: {},
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' },
    matchMedia: () => ({ matches: false }),
    ...extra
  });

  // Closed DevTools across zoom levels (100%, 125%, 150%, 80%, fullscreen)
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1440, 900, 810)), false);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1152, 900, 648)), false);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 960, 900, 540)), false);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1800, 900, 1012)), false);
  assert.equal(isDockedDevToolsOpen(desktopWin(1920, 1920, 1080, 1080)), false);

  // Mobile/touch keyboard shrinking innerHeight & pinch zoom must NOT trigger false positive
  assert.equal(
    isMobileOrTouchViewport({
      navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }
    }),
    true
  );
  assert.equal(
    isDockedDevToolsOpen({
      outerWidth: 390,
      innerWidth: 390,
      outerHeight: 844,
      innerHeight: 420,
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile' }
    }),
    false
  );
  assert.equal(
    isDockedDevToolsOpen(
      desktopWin(1440, 900, 900, 540, {
        visualViewport: { scale: 1.5 }
      })
    ),
    false
  );

  // Right-docked DevTools (width >= 160px) at 100%, 125%, 80% zoom
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1040, 900, 810)), true);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 832, 900, 648)), true);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1300, 900, 1012)), true);

  // Bottom-docked DevTools (height >= 220px) at 100%, 125%, 80% zoom
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1440, 900, 520)), true);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1152, 900, 416)), true);
  assert.equal(isDockedDevToolsOpen(desktopWin(1440, 1800, 900, 650)), true);
});

test('isAllowedScriptSrc and isAllowedFrameSrc strictly match CSP allowlists', () => {
  const origin = 'https://mathcenter.example.com';
  assert.equal(isAllowedScriptSrc('/app.js?v=123', origin), true);
  assert.equal(isAllowedScriptSrc('https://apis.google.com/js/api.js', origin), true);
  assert.equal(isAllowedScriptSrc('', origin), false);
  assert.equal(isAllowedScriptSrc('https://evil.example/inject.js', origin), false);
  assert.equal(isAllowedScriptSrc('javascript:alert(1)', origin), false);
  assert.equal(isAllowedScriptSrc('data:text/javascript,alert(1)', origin), false);

  assert.equal(isAllowedFrameSrc('', origin), true);
  assert.equal(isAllowedFrameSrc('about:blank', origin), true);
  assert.equal(isAllowedFrameSrc('https://drive.google.com/file/d/123/preview', origin), true);
  assert.equal(isAllowedFrameSrc('https://accounts.google.com/o/oauth2/iframe', origin), true);
  assert.equal(isAllowedFrameSrc('https://lh3.googleusercontent.com/test', origin), true);
  assert.equal(isAllowedFrameSrc('https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0', origin), true);
  assert.equal(isAllowedFrameSrc('https://www.youtube.com/embed/5O-3e5jHMHQ', origin), true);
  assert.equal(isAllowedFrameSrc('https://evil.example/phish', origin), false);
});

test('isBlockedDevToolsShortcut blocks F12 and DevTools/View-Source combos while keeping editing shortcuts working', () => {
  assert.equal(isBlockedDevToolsShortcut({ key: 'F12', code: 'F12' }), true);
  assert.equal(isBlockedDevToolsShortcut({ keyCode: 123 }), true);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, shiftKey: true, key: 'I' }), true);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, shiftKey: true, key: 'j' }), true);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, shiftKey: true, key: 'C' }), true);
  assert.equal(isBlockedDevToolsShortcut({ metaKey: true, altKey: true, key: 'i' }), true);
  assert.equal(isBlockedDevToolsShortcut({ metaKey: true, altKey: true, key: 'u' }), true);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'u' }), true);

  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'c' }), false);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'v' }), false);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'x' }), false);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'a' }), false);
  assert.equal(isBlockedDevToolsShortcut({ ctrlKey: true, key: 'r' }), false);
  assert.equal(isBlockedDevToolsShortcut({ key: 'F5' }), false);
  assert.equal(isBlockedDevToolsShortcut({ key: 'a' }), false);
});

test('resolveContextMenuItems provides compact browser-like menus without Inspect or View Source', () => {
  const noInspect = (items) => {
    for (const item of items) {
      if (item.label) {
        assert.doesNotMatch(item.label, /Kiểm tra|Inspect|Xem nguồn|Source/i);
      }
    }
  };

  const editable = resolveContextMenuItems({
    isEditable: true,
    editableSelectionText: 'Phương trình bậc hai',
    canCut: true,
    canCopy: true,
    canPaste: true
  });
  noInspect(editable);
  assert.deepEqual(
    editable.filter((i) => i.id).map((i) => i.id),
    ['undo', 'redo', 'cut', 'copy', 'paste', 'paste-plain', 'delete', 'select-all', 'search-google']
  );

  const pwd = resolveContextMenuItems({
    isEditable: true,
    isPassword: true,
    editableSelectionText: 'secret123',
    canCut: true,
    canCopy: true,
    canPaste: true
  });
  assert.equal(pwd.find((i) => i.id === 'cut').disabled, true);
  assert.equal(pwd.find((i) => i.id === 'copy').disabled, true);
  assert.equal(pwd.find((i) => i.id === 'paste').disabled, false);
  assert.equal(pwd.some((i) => i.id === 'search-google'), false);

  const linkItems = resolveContextMenuItems({
    linkHref: 'https://mathcenter.example.com/login',
    linkText: 'Vào lớp học',
    historyLength: 2
  });
  noInspect(linkItems);
  assert.deepEqual(
    linkItems.filter((i) => i.id).map((i) => i.id),
    ['open-link-tab', 'open-link-window', 'copy-link', 'copy-link-text', 'back', 'forward', 'reload']
  );

  const imgItems = resolveContextMenuItems({
    imageSrc: 'https://mathcenter.example.com/practice-covers/thptqg.webp',
    historyLength: 2
  });
  noInspect(imgItems);
  assert.deepEqual(
    imgItems.filter((i) => i.id).map((i) => i.id),
    ['open-image-tab', 'copy-image', 'copy-image-url', 'back', 'forward', 'reload', 'print']
  );

  const selItems = resolveContextMenuItems({ selectionText: 'Toán lớp 12', historyLength: 1 });
  noInspect(selItems);
  assert.deepEqual(
    selItems.filter((i) => i.id).map((i) => i.id),
    ['copy', 'search-google', 'translate-vi', 'select-all', 'print', 'back', 'forward', 'reload']
  );
  assert.equal(selItems.find((i) => i.id === 'back').disabled, true);

  const pageItems = resolveContextMenuItems({ historyLength: 2, canScrollTop: true, canFullscreen: true });
  noInspect(pageItems);
  assert.deepEqual(
    pageItems.filter((i) => i.id).map((i) => i.id),
    ['back', 'forward', 'reload', 'print', 'copy-url', 'select-all', 'scroll-top', 'fullscreen']
  );

  const videoItems = resolveContextMenuItems({ isVideoArea: true, historyLength: 2, canFullscreen: true });
  noInspect(videoItems);
  assert.deepEqual(
    videoItems.filter((i) => i.id).map((i) => i.id),
    ['back', 'forward', 'reload', 'fullscreen']
  );
});

test('installDevToolsGuard blocks F12, renders custom context menu without Inspect, blocks tampering, and locks UI + network when DevTools opens', async () => {
  const origin = 'https://mathcenter.example.com';
  const winListeners = new Map();
  const docListeners = new Map();
  let intervalFn = null;
  let observerCb = null;

  const htmlEl = createDomNode('html');
  const bodyEl = createDomNode('body', { contenteditable: 'true' });
  const headerEl = createDomNode('header');
  const mainEl = createDomNode('main', { contenteditable: 'true' });
  const videoUrl = 'https://api.example.com/api/video-media?ticket=v1.abc';
  const docFrameUrl = 'https://drive.google.com/file/d/123/preview';
  const authFrameUrl = 'https://accounts.google.com/o/oauth2/iframe';
  let videoLoadCalls = 0;
  const videoEl = createDomNode('video', { src: videoUrl });
  videoEl.currentTime = 42.5;
  videoEl.load = () => {
    videoLoadCalls++;
  };
  const docFrameEl = createDomNode('iframe', { src: docFrameUrl });
  const authFrameEl = createDomNode('iframe', { src: authFrameUrl });
  bodyEl.append(headerEl, mainEl, videoEl, docFrameEl, authFrameEl);

  let coverNode = null;
  const findById = (root, id) => {
    if (!root) return null;
    if (root.id === id) return root;
    for (const child of root.children || []) {
      const found = findById(child, id);
      if (found) return found;
    }
    return null;
  };

  class MockMutationObserver {
    constructor(cb) {
      observerCb = cb;
    }
    observe() {}
    disconnect() {
      observerCb = null;
    }
  }

  let fetchCalls = 0;
  let xhrSent = 0;
  let xhrAborted = 0;
  let beaconCalls = 0;
  let inFlightReject = null;
  let inFlightSignal = null;

  class MockXHR {
    constructor() {
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    abort() {
      xhrAborted++;
      for (const fn of this._listeners.get('loadend') || []) fn();
    }
  }
  MockXHR.prototype.send = function () {
    xhrSent++;
  };

  const origFetch = async (_url, init) => {
    fetchCalls++;
    inFlightSignal = init?.signal || null;
    if (_url === '/in-flight') {
      return new Promise((_resolve, reject) => {
        inFlightReject = reject;
        init?.signal?.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      });
    }
    return { ok: true };
  };

  let openCalls = 0;
  const win = {
    outerWidth: 1440,
    innerWidth: 1440,
    outerHeight: 900,
    innerHeight: 810,
    chrome: {},
    open: () => {
      openCalls++;
      return { closed: false };
    },
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
      sendBeacon: () => {
        beaconCalls++;
        return true;
      }
    },
    location: { hostname: 'mathcenter.example.com', protocol: 'https:', origin },
    fetch: origFetch,
    XMLHttpRequest: MockXHR,
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    setInterval(fn) {
      intervalFn = fn;
      return 1;
    },
    clearInterval() {
      intervalFn = null;
    }
  };
  const doc = {
    hidden: false,
    designMode: 'on',
    documentElement: htmlEl,
    body: bodyEl,
    getElementById: (id) => findById(bodyEl, id),
    querySelector: (sel) => (sel === 'main' ? mainEl : null),
    querySelectorAll: (sel) => (sel === 'video, audio' ? [videoEl] : sel === 'iframe' ? [docFrameEl, authFrameEl] : []),
    createElement: (tag) => {
      const node = createDomNode(tag);
      return node;
    },
    createElementNS: (_ns, tag) => createDomNode(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };

  const blockEvents = [];
  const unsubscribe = onDevToolsBlockChange((blocked) => blockEvents.push(blocked), win);

  const origWarn = console.warn;
  console.warn = () => {};
  let cleanup = () => {};
  try {
    cleanup = installDevToolsGuard({ win, doc, checkMs: 700 });

    // 1. Blocks F12/DevTools shortcuts, intercepts contextmenu with custom menu, leaves page unlocked initially
    assert.equal(winListeners.has('keydown'), true);
    assert.equal(docListeners.has('contextmenu'), true);
    assert.equal(isDevToolsBlocked(win), false);
    assert.equal(doc.getElementById('mc-devtools-guard'), null);

    let f12Prevented = false;
    let f12Stopped = false;
    for (const fn of winListeners.get('keydown') || []) {
      fn({
        key: 'F12',
        code: 'F12',
        preventDefault: () => { f12Prevented = true; },
        stopImmediatePropagation: () => { f12Stopped = true; },
        stopPropagation: () => {}
      });
    }
    assert.equal(f12Prevented, true);
    assert.equal(f12Stopped, true);

    let ctrlCPrevented = false;
    for (const fn of winListeners.get('keydown') || []) {
      fn({
        ctrlKey: true,
        key: 'c',
        preventDefault: () => { ctrlCPrevented = true; }
      });
    }
    assert.equal(ctrlCPrevented, false);

    let ctxPrevented = false;
    for (const fn of docListeners.get('contextmenu') || []) {
      fn({
        target: mainEl,
        clientX: 120,
        clientY: 160,
        preventDefault: () => { ctxPrevented = true; }
      });
    }
    assert.equal(ctxPrevented, true);
    assert.ok(doc.getElementById('mc-context-menu'));

    // 2. Blocks designMode & root contenteditable & unauthorized DOM injections
    assert.equal(doc.designMode, 'off');
    assert.equal(bodyEl.hasAttribute('contenteditable'), false);
    assert.equal(mainEl.hasAttribute('contenteditable'), false);
    doc.designMode = 'on';
    intervalFn?.();
    assert.equal(doc.designMode, 'off');

    const badScript = createDomNode('script', { src: 'https://evil.example/hack.js' });
    const inlineScript = createDomNode('script');
    const goodScript = createDomNode('script', { src: '/app.js?v=1' });
    const badFrame = createDomNode('iframe', { src: 'https://evil.example/frame' });
    const goodFrame = createDomNode('iframe', { src: 'https://drive.google.com/file/d/abc/preview' });
    const objNode = createDomNode('object');
    const embedNode = createDomNode('embed');
    const badBase = createDomNode('base', { href: 'https://evil.example/' });

    observerCb?.([
      {
        type: 'childList',
        addedNodes: [badScript, inlineScript, goodScript, badFrame, goodFrame, objNode, embedNode, badBase]
      },
      {
        type: 'attributes',
        target: createDomNode('main', { contenteditable: 'true' })
      }
    ]);

    assert.equal(badScript.removed, true);
    assert.equal(inlineScript.removed, true);
    assert.equal(goodScript.removed, false);
    assert.equal(badFrame.removed, true);
    assert.equal(goodFrame.removed, false);
    assert.equal(objNode.removed, true);
    assert.equal(embedNode.removed, true);
    assert.equal(badBase.removed, true);
    assert.equal(sanitizeTamperedNode(createDomNode('div', { contenteditable: 'true' }), origin), false);

    // Extension downloader UI/link removal vs legitimate MC nodes
    const saviorDiv = createDomNode('div', { class: 'coccoc-savior-bar' });
    const idmPanel = createDomNode('div', { id: 'idm_download_panel' });
    const extCss = createDomNode('link', { href: 'chrome-extension://abcdef/savior.css' });
    const safeCard = createDomNode('div', { id: 'mc-lesson-card', class: 'lesson-card' });
    assert.equal(isDownloaderExtensionNode(saviorDiv), true);
    assert.equal(isDownloaderExtensionNode(idmPanel), true);
    assert.equal(isDownloaderExtensionNode(extCss), true);
    assert.equal(isDownloaderExtensionNode(safeCard), false);
    assert.equal(sanitizeTamperedNode(saviorDiv, origin), true);
    assert.equal(sanitizeTamperedNode(idmPanel, origin), true);
    assert.equal(sanitizeTamperedNode(extCss, origin), true);
    assert.equal(sanitizeTamperedNode(safeCard, origin), false);
    assert.equal(saviorDiv.removed, true);
    assert.equal(idmPanel.removed, true);
    assert.equal(extCss.removed, true);
    assert.equal(safeCard.removed, false);

    // Start in-flight fetch & XHR before DevTools opens
    const inflightPromise = win.fetch('/in-flight');
    const inflightXhr = new win.XMLHttpRequest();
    inflightXhr.send('payload');
    assert.equal(fetchCalls, 1);
    assert.equal(xhrSent, 1);

    // 3. Open docked DevTools -> triggers cover, inert, media pause, abort in-flight, block new network calls
    win.innerWidth = 980;
    for (const fn of winListeners.get('resize') || []) fn();

    assert.equal(isDevToolsBlocked(win), true);
    assert.deepEqual(blockEvents, [true]);
    assert.equal(inFlightSignal?.aborted, true);
    await assert.rejects(inflightPromise, (err) => err?.code === DEVTOOLS_BLOCKED_ERROR_CODE);
    assert.equal(xhrAborted, 1);
    assert.equal(videoEl.paused, true);
    assert.equal(videoEl.getAttribute('src'), null);
    assert.equal(videoLoadCalls, 1);
    assert.equal(docFrameEl.getAttribute('src'), 'about:blank');
    assert.equal(authFrameEl.getAttribute('src'), authFrameUrl);
    assert.equal(win.open('https://api.example.com/api/video-media?ticket=v1.abc', '_blank'), null);
    assert.equal(openCalls, 0);
    assert.equal(htmlEl.classList.contains('mc-devtools-locked'), true);
    assert.equal(bodyEl.classList.contains('mc-devtools-locked'), true);
    assert.equal(headerEl.inert, true);
    assert.equal(mainEl.inert, true);

    coverNode = doc.getElementById('mc-devtools-guard');
    assert.ok(coverNode);
    assert.equal(coverNode.className, 'mc-devtools-cover');
    assert.equal(doc.getElementById('mc-context-menu'), null);

    // New fetch / XHR / sendBeacon must be blocked while DevTools is open
    await assert.rejects(win.fetch('/api/me'), (err) => err?.code === DEVTOOLS_BLOCKED_ERROR_CODE);
    assert.equal(fetchCalls, 1);
    assert.throws(() => new win.XMLHttpRequest().send('x'), (err) => err?.code === DEVTOOLS_BLOCKED_ERROR_CODE);
    assert.equal(xhrSent, 1);
    assert.equal(win.navigator.sendBeacon('/log', 'x'), false);
    assert.equal(beaconCalls, 0);

    // Self-healing if attacker removes or hides #mc-devtools-guard or strips lock class
    coverNode.remove();
    bodyEl.classList.remove('mc-devtools-locked');
    observerCb?.([
      { type: 'childList', target: bodyEl, removedNodes: [coverNode], addedNodes: [] },
      { type: 'attributes', target: bodyEl }
    ]);
    assert.ok(doc.getElementById('mc-devtools-guard'));
    assert.equal(bodyEl.classList.contains('mc-devtools-locked'), true);

    // 4. Close DevTools -> restores UI, state, and network cleanly
    win.innerWidth = 1440;
    for (const fn of winListeners.get('resize') || []) fn();

    assert.equal(isDevToolsBlocked(win), false);
    assert.deepEqual(blockEvents, [true, false]);
    assert.equal(doc.getElementById('mc-devtools-guard'), null);
    assert.equal(htmlEl.classList.contains('mc-devtools-locked'), false);
    assert.equal(bodyEl.classList.contains('mc-devtools-locked'), false);
    assert.equal(headerEl.inert, false);
    assert.equal(mainEl.inert, false);
    assert.equal(videoEl.getAttribute('src'), videoUrl);
    assert.equal(videoLoadCalls, 2);
    assert.equal(docFrameEl.getAttribute('src'), docFrameUrl);
    assert.ok(win.open('https://mathcenter.example.com/login', '_blank'));
    assert.equal(openCalls, 1);

    // Network works again
    const okRes = await win.fetch('/api/health');
    assert.equal(okRes.ok, true);
    assert.equal(fetchCalls, 2);
    new win.XMLHttpRequest().send('ok');
    assert.equal(xhrSent, 2);
    assert.equal(win.navigator.sendBeacon('/ping', '1'), true);
    assert.equal(beaconCalls, 1);
  } finally {
    unsubscribe();
    cleanup();
    console.warn = origWarn;
    assert.equal(inFlightReject !== null, true);
  }
});

test('firebaseConfig is frozen, all public pages wire DevTools guard + CSS cover + custom menu, and strict CSP holds', () => {
  assert.equal(Object.isFrozen(firebaseConfig), true);
  for (const file of ['src/app/devtools-guard.mjs', 'src/components/context-menu.mjs', 'dist/devtools-guard.js']) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /\bstyle\s*=/i, `${file} must not emit inline style= attributes`);
  }
  assert.doesNotMatch(
    readFileSync('src/app/devtools-guard.mjs', 'utf8'),
    /\.style\./i,
    'client/devtools-guard.mjs must not mutate inline .style properties'
  );
  for (const htmlFile of ['public/index.html', 'public/chinh-sach-bao-mat.html']) {
    const html = readFileSync(htmlFile, 'utf8');
    assert.match(html, /\/devtools-guard\.js/, `${htmlFile} must load /devtools-guard.js`);
  }
  assert.match(readFileSync('public/app.html', 'utf8'), /\/app\.js/, 'public/app.html must load /app.js');
  for (const cssFile of ['src/styles/app.css', 'src/styles/landing.css']) {
    const css = readFileSync(cssFile, 'utf8');
    assert.match(css, /\.mc-devtools-cover\s*\{/, `${cssFile} missing .mc-devtools-cover`);
    assert.match(css, /body\.mc-devtools-locked/, `${cssFile} missing body.mc-devtools-locked`);
    assert.match(css, /\.mc-ctx-menu\s*\{/, `${cssFile} missing .mc-ctx-menu`);
  }
});

test('installDevToolsGuard does not trigger a MutationObserver microtask infinite loop when locking, healing, or unlocking', async () => {
  const origin = 'https://mathcenter.example.com';
  const winListeners = new Map();
  let observerInstance = null;
  let observerCalls = 0;

  const flushMicrotasks = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) {
      await Promise.resolve();
    }
  };

  class AsyncMicrotaskObserver {
    constructor(cb) {
      this.cb = cb;
      this.queue = [];
      this.scheduled = false;
      observerInstance = this;
    }
    observe() {}
    disconnect() {
      this.queue = [];
    }
    takeRecords() {
      const drained = this.queue.slice();
      this.queue.length = 0;
      return drained;
    }
    enqueue(record) {
      this.queue.push(record);
      if (!this.scheduled) {
        this.scheduled = true;
        Promise.resolve().then(() => {
          this.scheduled = false;
          const batch = this.takeRecords();
          if (batch.length > 0) {
            observerCalls++;
            if (observerCalls > 30) return;
            this.cb(batch);
          }
        });
      }
    }
  }

  const makeLiveNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    let classNameVal = '';
    const node = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: '',
      contentEditable: 'inherit',
      inert: false,
      paused: true,
      parentNode: null,
      children,
      get className() {
        return classNameVal;
      },
      set className(val) {
        classNameVal = String(val);
        classes.clear();
        for (const t of classNameVal.split(/\s+/).filter(Boolean)) classes.add(t);
        observerInstance?.enqueue({ type: 'attributes', target: node });
      },
      classList: {
        add(...tokens) {
          for (const t of tokens) if (t) classes.add(t);
          classNameVal = [...classes].join(' ');
          observerInstance?.enqueue({ type: 'attributes', target: node });
        },
        remove(...tokens) {
          for (const t of tokens) classes.delete(t);
          classNameVal = [...classes].join(' ');
          observerInstance?.enqueue({ type: 'attributes', target: node });
        },
        contains: (t) => classes.has(t)
      },
      hasAttribute: (k) => attrs.has(k),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute(k, v) {
        attrs.set(k, String(v));
        observerInstance?.enqueue({ type: 'attributes', target: node });
      },
      removeAttribute(k) {
        attrs.delete(k);
        observerInstance?.enqueue({ type: 'attributes', target: node });
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          item.parentNode = node;
          children.push(item);
        }
        observerInstance?.enqueue({ type: 'childList', target: node, addedNodes: items, removedNodes: [] });
      },
      remove() {
        if (node.parentNode) {
          const parent = node.parentNode;
          const idx = parent.children.indexOf(node);
          if (idx !== -1) parent.children.splice(idx, 1);
          node.parentNode = null;
          observerInstance?.enqueue({ type: 'childList', target: parent, addedNodes: [], removedNodes: [node] });
        }
      },
      addEventListener() {},
      get lastElementChild() {
        return children[children.length - 1] || null;
      }
    };
    return node;
  };

  const htmlEl = makeLiveNode('html');
  const bodyEl = makeLiveNode('body');
  const mainEl = makeLiveNode('main');
  bodyEl.append(mainEl);

  const findById = (root, id) => {
    if (!root) return null;
    if (root.id === id) return root;
    for (const c of root.children || []) {
      const f = findById(c, id);
      if (f) return f;
    }
    return null;
  };

  let openCalls = 0;
  const win = {
    outerWidth: 1440,
    innerWidth: 1440,
    outerHeight: 900,
    innerHeight: 810,
    chrome: {},
    open: () => {
      openCalls++;
      return { closed: false };
    },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' },
    location: { hostname: 'mathcenter.example.com', protocol: 'https:', origin },
    MutationObserver: AsyncMicrotaskObserver,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval() {}
  };
  const doc = {
    hidden: false,
    designMode: 'off',
    documentElement: htmlEl,
    body: bodyEl,
    getElementById: (id) => findById(bodyEl, id),
    querySelector: (sel) => (sel === 'main' ? mainEl : null),
    querySelectorAll: () => [],
    createElement: (tag) => makeLiveNode(tag),
    createElementNS: (_ns, tag) => makeLiveNode(tag),
    addEventListener() {},
    removeEventListener() {}
  };

  const origWarn = console.warn;
  console.warn = () => {};
  let cleanup = () => {};
  try {
    cleanup = installDevToolsGuard({ win, doc, checkMs: 0 });
    await flushMicrotasks();
    observerCalls = 0;

    // 1. Open DevTools -> applyLockUi must drain its own records via takeRecords() => 0 observer re-triggers
    win.innerWidth = 960;
    for (const fn of winListeners.get('resize') || []) fn();
    await flushMicrotasks(10);
    assert.equal(isDevToolsBlocked(win), true);
    assert.ok(doc.getElementById('mc-devtools-guard'));
    assert.equal(observerCalls, 0);

    // 2. Hostile removal / hiding of cover -> observer triggers ONCE to heal, then stays silent
    const guardEl = doc.getElementById('mc-devtools-guard');
    guardEl.setAttribute('hidden', '');
    await flushMicrotasks(10);
    assert.equal(observerCalls, 1);
    assert.equal(guardEl.hasAttribute('hidden'), false);
    assert.ok(doc.getElementById('mc-devtools-guard'));

  // 3. Close DevTools -> unlocks cleanly with 0 observer loop
    win.innerWidth = 1440;
    for (const fn of winListeners.get('resize') || []) fn();
    await flushMicrotasks(10);
    assert.equal(isDevToolsBlocked(win), false);
    assert.equal(doc.getElementById('mc-devtools-guard'), null);
    assert.equal(observerCalls, 1);
  } finally {
    cleanup();
    console.warn = origWarn;
  }
});

test('evaluateDockedDevTools leaves narrow sidebars and panels unlocked while locking standard docked DevTools without false positives', () => {
  const makeWin = ({ outerWidth, innerWidth, outerHeight, innerHeight, screenW = 1920, screenH = 1080 }) => ({
    outerWidth,
    innerWidth,
    outerHeight,
    innerHeight,
    chrome: {},
    screen: { width: screenW, height: screenH },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' },
    matchMedia: () => ({ matches: false })
  });

  // 1. Narrow sidebars (<160px) and short bottom bars (<220px) never lock, and narrowing DevTools unlocks immediately
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1388, outerHeight: 900, innerHeight: 815 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1300, outerHeight: 900, innerHeight: 815 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1040, outerHeight: 900, innerHeight: 815 })).blocked, true);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1320, outerHeight: 900, innerHeight: 815 })).blocked, false);

  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1440, outerHeight: 900, innerHeight: 720 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1440, outerHeight: 900, innerHeight: 555 })).blocked, true);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1440, outerHeight: 900, innerHeight: 730 })).blocked, false);

  // 2. Bookmarks bar, Edge sidebar, half-screen resize, zoom 125%/80%, and F11 fullscreen never false-trigger
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1440, outerHeight: 900, innerHeight: 781 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 960, innerWidth: 908, outerHeight: 900, innerHeight: 781 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1152, outerHeight: 900, innerHeight: 652 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1440, innerWidth: 1800, outerHeight: 900, innerHeight: 1018 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1920, innerWidth: 1920, outerHeight: 1080, innerHeight: 1080 })).blocked, false);
  assert.equal(evaluateDockedDevTools(makeWin({ outerWidth: 1920, innerWidth: 1536, outerHeight: 1080, innerHeight: 864 })).blocked, false);
});

test('isEmbeddedBrowser distinguishes IDE webviews and automation browsers from standard Chrome, Firefox, and Safari', () => {
  // Embedded / IDE / Electron / WebView / webdriver environments -> true
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/33.0.0 Chrome/131.0.0.0 Safari/537.36' }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 Antigravity/1.0 Chrome/131.0.0.0 Safari/537.36' }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 VSCode/1.96.0 Chrome/131.0.0.0 Safari/537.36' }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 Cursor/0.45.0 Chrome/131.0.0.0 Safari/537.36' }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      chrome: {},
      navigator: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
        userAgentData: { brands: [{ brand: 'Chromium', version: '131' }, { brand: 'Antigravity', version: '2' }] }
      }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      chrome: {},
      navigator: { webdriver: true, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' }
    }),
    true
  );
  assert.equal(
    isEmbeddedBrowser({
      self: {},
      top: {},
      chrome: {},
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' }
    }),
    true
  );
  // Stripped UA inside Electron WebContentsView / CEF (Chrome/ UA without window.chrome) -> true
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' }
    }),
    true
  );

  // Standard desktop Chrome / Coc Coc / Edge / Firefox / Safari -> false
  assert.equal(
    isEmbeddedBrowser({
      chrome: {},
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 coc_coc_browser/137.0.0' }
    }),
    false
  );
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0' }
    }),
    false
  );
  assert.equal(
    isEmbeddedBrowser({
      navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }
    }),
    false
  );
});

test('evaluateDockedDevTools and installDevToolsGuard leave Antigravity built-in browser and split panes unlocked while blocking standard browser DevTools', () => {
  // 1. Antigravity Electron webview (Chrome/ UA without window.chrome) at 34% and resized to 60% width -> stays unlocked, F12 & context menu active
  const webviewWin = {
    outerWidth: 1536,
    innerWidth: 520,
    outerHeight: 864,
    innerHeight: 740,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' },
    location: { hostname: 'mathcenter.example.com', protocol: 'https:', origin: 'https://mathcenter.example.com' },
    matchMedia: () => ({ matches: false }),
    winListeners: new Map(),
    addEventListener(t, fn) {
      if (!this.winListeners.has(t)) this.winListeners.set(t, new Set());
      this.winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      this.winListeners.get(t)?.delete(fn);
    }
  };
  const htmlEl = createDomNode('html');
  const bodyEl = createDomNode('body');
  const docListeners = new Map();
  const webviewDoc = {
    hidden: false,
    designMode: 'off',
    documentElement: htmlEl,
    body: bodyEl,
    getElementById: (id) => bodyEl.children.find((c) => c.id === id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => createDomNode(tag),
    createElementNS: (_ns, tag) => createDomNode(tag),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      docListeners.get(t)?.delete(fn);
    }
  };
  const origWarn = console.warn;
  console.warn = () => {};
  let cleanup = () => {};
  try {
    cleanup = installDevToolsGuard({ win: webviewWin, doc: webviewDoc, checkMs: 0 });
    assert.equal(isDevToolsBlocked(webviewWin), false);
    assert.equal(webviewDoc.getElementById('mc-devtools-guard'), null);

    webviewWin.innerWidth = 920;
    for (const fn of webviewWin.winListeners.get('resize') || []) fn();
    assert.equal(isDevToolsBlocked(webviewWin), false);

    // F12 shortcut and custom context menu still remain active inside built-in browser
    let f12Prevented = false;
    for (const fn of webviewWin.winListeners.get('keydown') || []) {
      fn({ key: 'F12', code: 'F12', preventDefault: () => { f12Prevented = true; }, stopImmediatePropagation: () => {}, stopPropagation: () => {} });
    }
    assert.equal(f12Prevented, true);
    assert.equal(docListeners.has('contextmenu'), true);
  } finally {
    cleanup();
    console.warn = origWarn;
  }

  // 2. Spoofed-Chrome Alloy side pane / Edge Split Screen booting with >= 45% width gap -> never false-locks across horizontal resize, while bottom-docked DevTools still locks
  const splitTracker = { viewportInitialized: false, splitHostPane: false };
  const splitWin = {
    outerWidth: 1536,
    innerWidth: 520,
    outerHeight: 864,
    innerHeight: 770,
    chrome: {},
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' },
    matchMedia: () => ({ matches: false })
  };
  assert.equal(evaluateDockedDevTools(splitWin, splitTracker).blocked, false);
  assert.equal(splitTracker.splitHostPane, true);
  splitWin.innerWidth = 920;
  assert.equal(evaluateDockedDevTools(splitWin, splitTracker).blocked, false);
  splitWin.innerWidth = 450;
  assert.equal(evaluateDockedDevTools(splitWin, splitTracker).blocked, false);
  splitWin.innerWidth = 1536;
  splitWin.innerHeight = 500; // bottom DevTools opened when pane fills width -> height gap triggers
  assert.equal(evaluateDockedDevTools(splitWin, splitTracker).blocked, true);

  // 3. Normal desktop Chrome booting full-width -> opening DevTools locks and dragging past 50% STAYS locked, closing unlocks
  const normalTracker = { viewportInitialized: false, splitHostPane: false };
  const normalWin = {
    outerWidth: 1440,
    innerWidth: 1440,
    outerHeight: 900,
    innerHeight: 815,
    chrome: {},
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' },
    matchMedia: () => ({ matches: false })
  };
  assert.equal(evaluateDockedDevTools(normalWin, normalTracker).blocked, false);
  assert.equal(normalTracker.splitHostPane, false);
  normalWin.innerWidth = 980;
  assert.equal(evaluateDockedDevTools(normalWin, normalTracker).blocked, true);
  normalWin.innerWidth = 600;
  assert.equal(evaluateDockedDevTools(normalWin, normalTracker).blocked, true);
  normalWin.innerWidth = 1440;
  assert.equal(evaluateDockedDevTools(normalWin, normalTracker).blocked, false);

  // 4. Normal desktop Chrome booting with standard docked DevTools already open (<45% gap) -> locks immediately
  const preOpenTracker = { viewportInitialized: false, splitHostPane: false };
  const preOpenWin = {
    outerWidth: 1440,
    innerWidth: 1040,
    outerHeight: 900,
    innerHeight: 815,
    chrome: {},
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' },
    matchMedia: () => ({ matches: false })
  };
  assert.equal(evaluateDockedDevTools(preOpenWin, preOpenTracker).blocked, true);

  // 5. Standard desktop Firefox (no window.chrome) with docked DevTools -> locks immediately
  const fxTracker = { viewportInitialized: false, splitHostPane: false };
  const fxWin = {
    outerWidth: 1440,
    innerWidth: 1040,
    outerHeight: 900,
    innerHeight: 815,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0' },
    matchMedia: () => ({ matches: false })
  };
  assert.equal(evaluateDockedDevTools(fxWin, fxTracker).blocked, true);
});
