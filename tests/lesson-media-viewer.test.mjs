import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mediaIcon,
  parseLessonTopicAndVideo,
  classifyLessonFile,
  formatFileSize,
  isAllowedYoutubeEmbedUrl,
  extractYoutubeVideoId,
  buildCustomYoutubeEmbedUrl,
  mapYoutubeQualityLabel,
  createDriveVideoLectureElement,
  mountDriveStylePdfViewer
} from '../src/features/lessons/lesson-media-viewer.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('parseLessonTopicAndVideo separates clean topic and Drive video file ID', () => {
  const driveVideoTopic = parseLessonTopicAndVideo({
    title: 'Bài 4. Phương trình mặt phẳng',
    topic: 'Hình học 12 - Chương 3 · drive-video:file-uuid-987654'
  });
  assert.equal(driveVideoTopic.cleanTopic, 'Hình học 12 - Chương 3');
  assert.equal(driveVideoTopic.driveVideoFileId, 'file-uuid-987654');

  const driveOnlyTopic = parseLessonTopicAndVideo({
    title: 'Bài 5. Tích có hướng',
    topic: 'drive-video:file-uuid-112233'
  });
  assert.equal(driveOnlyTopic.cleanTopic, '');
  assert.equal(driveOnlyTopic.driveVideoFileId, 'file-uuid-112233');
});

test('classifyLessonFile returns appropriate badge and kind for each file type', () => {
  assert.equal(classifyLessonFile('De-cuong-Toan-12.pdf', 'application/pdf').badge, 'PDF');
  assert.equal(classifyLessonFile('Bai-tap-ve-nha.docx', '').kind, 'word');
  assert.equal(classifyLessonFile('Bang-diem.xlsx', '').kind, 'sheet');
  assert.equal(classifyLessonFile('Hinh-minh-hoa.png', 'image/png').kind, 'image');
  assert.equal(classifyLessonFile('Bai-giang.mp4', 'video/mp4').kind, 'video');
  assert.equal(classifyLessonFile('Ghi-chu.txt', 'text/plain').badge, 'TÀI LIỆU');
});

test('formatFileSize formats bytes into Vietnamese human-readable strings', () => {
  assert.equal(formatFileSize(0), '');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(45 * 1024), '45,0 KB');
  assert.equal(formatFileSize(250 * 1024), '250 KB');
  assert.equal(formatFileSize(2.5 * 1024 * 1024), '2,5 MB');
});

test('mediaIcon supports all Academic Media Studio icon keys and returns SVG elements without inline styles', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: '',
        attrs: {},
        innerHTML: '',
        setAttribute(k, v) {
          this.attrs[k] = v;
        }
      };
    }
  };
  try {
    for (const key of [
      'play', 'pause', 'video', 'drive', 'pdf', 'material', 'document',
      'rotateCw', 'wide', 'split', 'trash', 'sidebar', 'fitPage', 'download', 'refresh',
      'expand', 'collapse', 'chevronLeft', 'chevronRight', 'minus', 'plus',
      'volumeHigh', 'volumeLow', 'volumeMute', 'rewind10', 'forward10',
      'settings', 'pip', 'fullscreenEnter', 'fullscreenExit', 'check', 'sliders', 'captions'
    ]) {
      const iconEl = mediaIcon(key);
      assert.ok(iconEl, `mediaIcon('${key}') must return an element, not null`);
      assert.match(iconEl.innerHTML, /<svg\b[^>]*>/i, `mediaIcon('${key}') must contain SVG markup`);
      assert.doesNotMatch(iconEl.innerHTML, /\bstyle\s*=/i, `mediaIcon('${key}') SVG must not use inline styles`);
    }
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('lesson-media-viewer.mjs implements cloned Google Drive HTML5 Video & PDF players without popout logo shield or inline styles', async () => {
  const src = await fs.readFile(path.join(ROOT_DIR, 'src/features/lessons/lesson-media-viewer.mjs'), 'utf8');
  assert.ok(src.includes('mc-video-studio-bar'), 'Video studio toolbar class missing');
  assert.ok(src.includes('mc-video-playlist-strip'), 'Video playlist strip missing');
  assert.equal(src.includes('is-wide-toggle-btn'), false, 'Video wide mode toggle should be removed');
  assert.ok(src.includes('mc-stage-error-msg'), 'Block stage error message class missing');
  assert.ok(src.includes('isAllowedVideoMediaPath'), 'Video media path validator missing');
  assert.ok(src.includes('isAllowedYoutubeEmbedUrl'), 'YouTube embed URL validator missing');
  assert.equal(isAllowedYoutubeEmbedUrl('https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0'), true);
  assert.equal(isAllowedYoutubeEmbedUrl('https://evil.example/embed/5O-3e5jHMHQ'), false);
  assert.equal(isAllowedYoutubeEmbedUrl('https://www.youtube-nocookie.com/embed/bad'), false);
  assert.equal(extractYoutubeVideoId('https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0'), '5O-3e5jHMHQ');
  assert.equal(extractYoutubeVideoId('https://evil.example/embed/5O-3e5jHMHQ'), null);
  const customEmbed = new URL(buildCustomYoutubeEmbedUrl('https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0', 'https://mathcenter.example.com'));
  assert.equal(customEmbed.searchParams.get('controls'), '0');
  assert.equal(customEmbed.searchParams.get('disablekb'), '1');
  assert.equal(customEmbed.searchParams.get('fs'), '0');
  assert.equal(customEmbed.searchParams.get('enablejsapi'), '1');
  assert.equal(customEmbed.searchParams.get('rel'), '0');
  assert.equal(customEmbed.searchParams.get('playsinline'), '1');
  assert.equal(customEmbed.searchParams.get('cc_lang_pref'), 'vi');
  assert.equal(customEmbed.searchParams.get('cc_load_policy'), '0');
  assert.equal(customEmbed.searchParams.get('origin'), 'https://mathcenter.example.com');
  assert.equal(mapYoutubeQualityLabel('hd1080'), '1080p');
  assert.equal(mapYoutubeQualityLabel('hd720'), '720p');
  assert.equal(mapYoutubeQualityLabel('highres'), '4K');
  assert.equal(mapYoutubeQualityLabel('unknown'), '');
  assert.ok(src.includes('gdv-video-el'), 'Cloned native video element class missing');
  assert.ok(src.includes('gdv-controls-overlay'), 'Google Drive video bottom overlay missing');
  assert.ok(src.includes('gdv-timeline-canvas'), 'Video timeline canvas missing');
  assert.ok(src.includes('gdv-scrub-input'), 'Video scrub slider missing');
  assert.ok(src.includes('gdv-settings-menu'), 'Video speed/quality settings menu missing');
  assert.ok(src.includes('mc-video-type-badge'), 'Red Drive video badge missing');
  assert.ok(src.includes('syncTheaterBodyLock'), 'Theater body lock sync helper missing');
  const videoFnStart = src.indexOf('export function createDriveVideoLectureElement');
  const videoFnEnd = src.indexOf('export function populateDrivePreviewPanel');
  const videoFnBody = src.slice(videoFnStart, videoFnEnd);
  assert.equal(videoFnBody.includes('createDrivePopoutShield'), false, 'Video player must not use logo popout shield');
  assert.equal(videoFnBody.includes('drive-video-frame'), false, 'Video player must not use Google Drive preview iframe');
  assert.equal(videoFnBody.includes('media-topic-pill'), false, 'Video topbar must not render date/topic pill');
  assert.equal(videoFnBody.includes('mc-quality-chip'), false, 'Video topbar must not render quality badge chip');
  assert.equal(videoFnBody.includes('createTheaterToggleButton'), false, 'Video topbar must not render redundant theater expand button');
  assert.ok(src.includes('pdf-rotate-btn'), 'PDF rotate control missing');
  assert.ok(src.includes('mc-pdf-type-badge'), 'Google Drive PDF type badge missing');
  assert.ok(src.includes('pdf-pill-subdivider'), 'PDF zoom/fit subdivider missing');
  assert.ok(src.includes('Vừa rộng'), 'Compact Vừa rộng zoom option missing');
  assert.ok(src.includes('Xoay trang 90'), 'PDF rotate label missing');
  assert.ok(src.includes('pdf-thumb-inline-toggle'), 'Inline PDF thumbnail toggle missing');
  assert.ok(src.includes('pdf-mobile-tools-toggle'), 'Mobile PDF tools drawer toggle missing');
  assert.ok(src.includes('pdf-mobile-page-badge'), 'Mobile compact PDF page badge missing');
  assert.ok(src.includes('function rotatePages'), 'rotatePages helper missing');
  assert.ok(src.includes('function mediaIconSlot'), 'mediaIconSlot helper missing');
  assert.doesNotMatch(src, /media-btn-icon-slot['"](?![^}]*aria-hidden)/, 'All media-btn-icon-slot wrappers must hide decorative icons from screen readers');
  assert.doesNotMatch(src, /setAttribute\s*\(\s*['"]style['"]/);
  assert.doesNotMatch(src, /\.\s*style\s*\./);
  assert.doesNotMatch(src, /\bstyle\s*=\s*["']/);
});

test('public/app.css scopes inline viewer height rules with :not(.is-theater) and styles cloned Google Drive video controls', async () => {
  const css = await fs.readFile(path.join(ROOT_DIR, 'src/styles/app.css'), 'utf8');
  assert.ok(css.includes('body.mc-theater-lock'), 'body.mc-theater-lock missing');
  assert.ok(css.includes('.assignment-split-doc-pane .pdf-viewer-panel.is-inline:not(.is-theater)'), 'Assignment split PDF must exclude :not(.is-theater)');
  assert.ok(css.includes('.session-split-doc-pane .pdf-viewer-panel.is-inline:not(.is-theater)'), 'Session split PDF must exclude :not(.is-theater)');
  assert.ok(css.includes('.submission-gallery-stage .pdf-viewer-panel.is-inline:not(.is-theater)'), 'Gallery stage PDF must exclude :not(.is-theater)');
  assert.ok(css.includes('.pdf-viewer-panel.is-compact:not(.is-theater) .mc-pdf-doc-title'), 'Compact title hide must exclude :not(.is-theater)');
  assert.ok(css.includes('.gdv-controls-overlay'), 'Video overlay CSS missing');
  assert.ok(css.includes('.gdv-yt-surface'), 'Custom YouTube interaction surface CSS missing');
  assert.ok(css.includes('.gdv-yt-poster'), 'Custom YouTube poster CSS missing');
  assert.ok(css.includes('.gdv-settings-subhead'), 'Settings captions subhead CSS missing');
  assert.ok(css.includes('.gdv-settings-header-action'), 'Settings captions options action CSS missing');
  assert.ok(css.includes('.gdv-settings-row-lead'), 'Settings aligned row lead CSS missing');
  assert.ok(css.includes('.gdv-settings-nav-row.is-sub-aligned'), 'Submenu aligned nav row CSS missing');
  assert.equal(
    css.includes('.gdv-player-panel:focus-within .gdv-controls-overlay'),
    false,
    'Controls overlay must not lock open via :focus-within after click'
  );
  assert.equal(
    /\.gdv-player-panel\.is-youtube-mode\s+\.gdv-controls-overlay\s*\{[^}]*display\s*:\s*none/.test(css),
    false,
    'YouTube mode must keep custom .gdv-controls-overlay visible'
  );
  assert.equal(
    /\.gdv-player-panel\.is-youtube-mode\s+\.gdv-center-play-btn\s*\{[^}]*display\s*:\s*none/.test(css),
    false,
    'YouTube mode must keep custom .gdv-center-play-btn visible'
  );
  assert.ok(css.includes('.mc-stage-error-box'), 'Stage error box CSS missing');
  assert.ok(css.includes('.mc-stage-error-msg'), 'Stage error message CSS missing');
  assert.match(css, /\.media-btn-icon-slot,\s*\.media-svg-icon\s*\{[^}]*pointer-events:\s*none;/, 'Icon slots must use pointer-events: none so button hit-targets never intercept clicks');
  assert.match(css, /\.gdv-settings-menu\s*\{[^}]*width:\s*max-content;[^}]*overflow-x:\s*hidden;/, 'Video settings menu must shrink-to-fit vertically and prevent horizontal overflow');
  assert.match(css, /\.pdf-page-sheet\s*\{[^}]*contain:\s*layout\s+style;/, 'PDF page sheet must enable layout/style containment');
  const previewCssMatch = css.match(/\.lesson-pdf-preview\s*\{[^}]*\}/);
  assert.ok(previewCssMatch, '.lesson-pdf-preview CSS block missing');
  assert.doesNotMatch(previewCssMatch[0], /\btransition\s*:/, '.lesson-pdf-preview must not animate canvas width');
});

function createFakeDomEnvironment() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  function makeClassList(node) {
    const set = new Set();
    return {
      add(...cls) {
        for (const c of cls) if (c) set.add(c);
        node.className = [...set].join(' ');
      },
      remove(...cls) {
        for (const c of cls) set.delete(c);
        node.className = [...set].join(' ');
      },
      toggle(c, force) {
        const next = force === undefined ? !set.has(c) : Boolean(force);
        if (next) set.add(c);
        else set.delete(c);
        node.className = [...set].join(' ');
        return next;
      },
      contains(c) {
        return set.has(c);
      },
      _syncFromString(str) {
        set.clear();
        for (const c of String(str || '').split(/\s+/).filter(Boolean)) set.add(c);
      }
    };
  }

  function makeNode(tag) {
    const postedMessages = [];
    const node = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      isConnected: true,
      attrs: {},
      children: [],
      listeners: {},
      className: '',
      value: '',
      textContent: '',
      width: 0,
      height: 0,
      scrollTop: 0,
      scrollLeft: 0,
      clientWidth: 800,
      clientHeight: 700,
      offsetTop: 0,
      offsetHeight: 800,
      paused: true,
      ended: false,
      muted: false,
      volume: 1,
      playbackRate: 1,
      currentTime: 0,
      duration: 0,
      buffered: null,
      pause() { this.paused = true; },
      load() {},
      play() { this.paused = false; return Promise.resolve(); },
      focus() {},
      postedMessages,
      contentWindow: tag === 'iframe' ? {
        postMessage(msg, targetOrigin) {
          postedMessages.push({ msg: JSON.parse(msg), targetOrigin });
        }
      } : null,
      get hidden() {
        return Object.prototype.hasOwnProperty.call(this.attrs, 'hidden');
      },
      set hidden(v) {
        if (v) this.attrs.hidden = '';
        else delete this.attrs.hidden;
      },
      get scrollHeight() {
        return Math.max(800, this.children.length * 800);
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'class') this.classList._syncFromString(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
      },
      removeAttribute(k) {
        delete this.attrs[k];
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some(ch => ch === target || ch.contains?.(target));
      },
      insertBefore(newNode, refNode) {
        if (!newNode || typeof newNode !== 'object') return newNode;
        newNode.parentNode = this;
        const idx = this.children.indexOf(refNode);
        if (idx >= 0) this.children.splice(idx, 0, newNode);
        else this.children.push(newNode);
        return newNode;
      },
      remove() {
        if (this.parentNode && Array.isArray(this.parentNode.children)) {
          this.parentNode.children = this.parentNode.children.filter(c => c !== this);
        }
      },
      append(...items) {
        for (const item of items) {
          if (item && typeof item === 'object') {
            item.parentNode = this;
            this.children.push(item);
          }
        }
      },
      replaceChildren(...items) {
        this.children = [];
        this.append(...items);
      },
      addEventListener(type, fn) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(fn);
      },
      removeEventListener(type, fn) {
        if (!this.listeners[type]) return;
        this.listeners[type] = this.listeners[type].filter(f => f !== fn);
      },
      dispatchEvent(ev) {
        for (const fn of this.listeners[ev.type] || []) fn(ev);
      },
      click() {
        const ev = { target: this, stopPropagation() {}, preventDefault() {} };
        if (typeof this.onclick === 'function') this.onclick(ev);
        for (const fn of this.listeners.click || []) fn(ev);
      },
      matches() {
        return false;
      },
      closest() {
        return null;
      },
      scrollTo() {},
      getContext() {
        return {
          clearRect() {},
          fillRect() {},
          drawImage() {},
          fillStyle: ''
        };
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
      },
      querySelectorAll(selector) {
        const out = [];
        const classMatch = selector.startsWith('.') ? selector.slice(1) : null;
        const walk = cur => {
          for (const ch of cur.children || []) {
            if (classMatch && ch.classList?.contains(classMatch)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    node.classList = makeClassList(node);
    return node;
  }

  const body = makeNode('body');
  const docListeners = {};
  const fakeDoc = {
    body,
    activeElement: null,
    createElement: tag => makeNode(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners[type]) return;
      docListeners[type] = docListeners[type].filter(f => f !== fn);
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const winListeners = {};
  const fakeWin = {
    innerWidth: 1280,
    devicePixelRatio: 1,
    location: { origin: 'https://mathcenter.example.com' },
    addEventListener(type, fn) {
      if (!winListeners[type]) winListeners[type] = [];
      winListeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners[type]) return;
      winListeners[type] = winListeners[type].filter(f => f !== fn);
    },
    dispatchMessage(payload) {
      for (const fn of winListeners.message || []) fn(payload);
    }
  };
  globalThis.document = fakeDoc;
  globalThis.window = fakeWin;

  return {
    makeNode,
    restore() {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    }
  };
}

function createFakePdfDoc(numPages = 24) {
  let cleanupCalls = 0;
  let docCleanupCalls = 0;
  let pageRenderCalls = 0;
  let thumbRenderCalls = 0;

  return {
    numPages,
    get stats() {
      return { cleanupCalls, docCleanupCalls, pageRenderCalls, thumbRenderCalls };
    },
    cleanup() {
      docCleanupCalls++;
    },
    async getPage(pageNumber) {
      return {
        pageNumber,
        rotate: 0,
        getViewport({ scale }) {
          return { width: 595 * scale, height: 842 * scale };
        },
        render({ canvas }) {
          if (canvas.classList?.contains('pdf-thumb-canvas')) {
            thumbRenderCalls++;
          } else {
            pageRenderCalls++;
          }
          return {
            promise: Promise.resolve(),
            cancel() {}
          };
        },
        cleanup() {
          cleanupCalls++;
        }
      };
    }
  };
}

test('mountDriveStylePdfViewer avoids upfront full-res allocation, evicts distant canvases, and releases memory on destroy', async () => {
  const dom = createFakeDomEnvironment();
  try {
    const doc = createFakePdfDoc(24);
    const panel = dom.makeNode('div');
    const ctrl = await mountDriveStylePdfViewer({
      panel,
      name: 'De-cuong-24-trang.pdf',
      doc,
      onDownload: () => {}
    });

    await new Promise(r => setTimeout(r, 40));

    const pageCanvases = panel.querySelectorAll('.lesson-pdf-preview');
    assert.equal(pageCanvases.length, 24);
    for (let i = 3; i < pageCanvases.length; i++) {
      assert.ok(pageCanvases[i].width <= 80, `Unrendered page ${i + 1} canvas width should remain tiny (${pageCanvases[i].width})`);
      assert.ok(pageCanvases[i].height <= 120, `Unrendered page ${i + 1} canvas height should remain tiny (${pageCanvases[i].height})`);
    }
    assert.ok(doc.stats.cleanupCalls > 0, 'page.cleanup() must be invoked');

    for (const target of [5, 10, 15, 20, 23]) {
      ctrl.scrollToPage(target);
      await new Promise(r => setTimeout(r, 40));
    }

    const renderedSheets = panel.querySelectorAll('.pdf-page-sheet').filter(s => s.classList.contains('is-rendered'));
    assert.ok(renderedSheets.length <= 7, `Active rendered canvas count must stay <= 7, got ${renderedSheets.length}`);
    const maxCanvasBytes = pageCanvases.reduce((sum, c) => sum + c.width * c.height * 4, 0);
    assert.ok(maxCanvasBytes < 55 * 1024 * 1024, `Total canvas backing memory must stay bounded, got ${(maxCanvasBytes / (1024 * 1024)).toFixed(1)} MB`);

    ctrl.destroy();
    const afterDestroyBytes = pageCanvases.reduce((sum, c) => sum + c.width * c.height * 4, 0);
    assert.equal(afterDestroyBytes, 0, 'destroy() must zero every canvas width/height to release GPU memory');
    assert.equal(doc.stats.docCleanupCalls, 1, 'destroy() must call doc.cleanup()');
  } finally {
    dom.restore();
  }
});

test('mountDriveStylePdfViewer skips thumbnail rendering while sidebar is collapsed and renders on toggle', async () => {
  const dom = createFakeDomEnvironment();
  try {
    const doc = createFakePdfDoc(10);
    const panel = dom.makeNode('div');
    const ctrl = await mountDriveStylePdfViewer({
      panel,
      name: 'Compact-thumbs.pdf',
      doc,
      compact: true,
      onDownload: () => {}
    });

    await new Promise(r => setTimeout(r, 40));
    assert.equal(doc.stats.thumbRenderCalls, 0, 'Thumbnails must not render via page.render() when sidebar starts collapsed');

    const toggleBtn = panel.querySelector('.pdf-thumb-inline-toggle');
    assert.ok(toggleBtn, 'Thumbnail toggle button missing');
    toggleBtn.click();
    await new Promise(r => setTimeout(r, 60));

    const thumbCanvases = panel.querySelectorAll('.pdf-thumb-canvas');
    assert.ok(doc.stats.thumbRenderCalls > 0 || thumbCanvases.some(c => c.width >= 100), 'Expanding thumbnails must trigger thumbnail drawing');
    ctrl.destroy();
  } finally {
    dom.restore();
  }
});

test('createDriveVideoLectureElement controls YouTube embeds through the custom player chrome and cleans up listeners', async () => {
  const dom = createFakeDomEnvironment();
  try {
    const panel = createDriveVideoLectureElement({
      title: 'Bài 1: Khảo sát hàm số',
      inline: true,
      loadStreamUrl: async () => ({
        provider: 'youtube',
        youtubeVideoId: '5O-3e5jHMHQ',
        url: 'https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3',
        captionsKnown: true,
        captionTracks: [{ languageCode: 'vi', name: '', kind: 'asr', isTranslatable: true }]
      })
    });

    await new Promise(r => setTimeout(r, 15));

    assert.equal(panel.classList.contains('is-youtube-mode'), true);
    assert.equal(panel.classList.contains('is-yt-standby'), true);
    const topbarButtons = panel.querySelectorAll('.media-toolbar-btn');
    assert.equal(
      topbarButtons.some(btn => btn.getAttribute('aria-label') === 'Phóng to toàn trang'),
      false,
      'Video topbar must not include redundant expand button'
    );

    const iframe = panel.querySelector('.yt-video-frame');
    assert.ok(iframe, 'YouTube iframe missing');
    const iframeUrl = new URL(iframe.getAttribute('src'));
    assert.equal(iframeUrl.hostname, 'www.youtube-nocookie.com');
    assert.equal(iframeUrl.searchParams.get('controls'), '0');
    assert.equal(iframeUrl.searchParams.get('disablekb'), '1');
    assert.equal(iframeUrl.searchParams.get('fs'), '0');
    assert.equal(iframeUrl.searchParams.get('enablejsapi'), '1');
    assert.equal(iframeUrl.searchParams.get('origin'), 'https://mathcenter.example.com');

    // Simulate iframe load -> triggers YouTube listening handshake
    iframe.dispatchEvent({ type: 'load' });
    assert.ok(iframe.postedMessages.some(m => m.msg.event === 'listening' && m.targetOrigin === 'https://www.youtube-nocookie.com'));

    // Simulate YouTube initialDelivery & ready
    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({
        event: 'initialDelivery',
        id: 1,
        info: {
          playerState: -1,
          currentTime: 0,
          duration: 120,
          videoLoadedFraction: 0.25,
          volume: 80,
          muted: false,
          playbackQuality: 'hd1080'
        }
      })
    });

    const timeDisplay = panel.querySelector('.gdv-time-display');
    assert.equal(timeDisplay.textContent, '0:00 / 2:00');

    // Spoofed origin is ignored
    iframe.postedMessages.length = 0;
    globalThis.window.dispatchMessage({
      origin: 'https://evil.example',
      source: iframe.contentWindow,
      data: JSON.stringify({ event: 'onStateChange', info: 1 })
    });
    assert.equal(panel.classList.contains('is-paused'), true);

    // Click center play button -> posts playVideo command and keeps standby cover during startup buffering
    const centerPlay = panel.querySelector('.gdv-center-play-btn');
    centerPlay.click();
    assert.ok(iframe.postedMessages.some(m => m.msg.event === 'command' && m.msg.func === 'playVideo'));
    assert.equal(panel.classList.contains('is-yt-standby'), true);

    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({ event: 'onStateChange', id: 1, info: 3 })
    });
    assert.equal(panel.classList.contains('is-yt-standby'), true);

    // YouTube reports playing at 30s -> standby drops & timeline updates
    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({
        event: 'infoDelivery',
        id: 1,
        info: { playerState: 1, currentTime: 30, duration: 120, videoLoadedFraction: 0.5 }
      })
    });
    assert.equal(panel.classList.contains('is-paused'), false);
    assert.equal(panel.classList.contains('is-yt-standby'), false);
    assert.equal(timeDisplay.textContent, '0:30 / 2:00');
    assert.equal(panel.querySelector('.gdv-scrub-input').value, '250');

    // Repeated infoDelivery packets with the same playerState=1 must not re-pin controls after hiding
    panel.classList.remove('is-controls-visible');
    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({
        event: 'infoDelivery',
        id: 1,
        info: { playerState: 1, currentTime: 35, duration: 120, videoLoadedFraction: 0.6 }
      })
    });
    assert.equal(panel.classList.contains('is-controls-visible'), false);
    assert.equal(timeDisplay.textContent, '0:35 / 2:00');

    // Captions live inside the settings gear menu (not as a standalone bottom bar button) with full YouTube options
    assert.equal(panel.querySelector('.gdv-cc-btn'), null);
    panel.querySelector('.gdv-settings-btn').click();
    const captionsNavRow = panel.querySelector('.gdv-settings-captions-row');
    assert.ok(captionsNavRow, 'Captions row missing inside gear menu');
    const summaryCaptions = captionsNavRow.querySelector('.gdv-settings-row-value');
    assert.equal(summaryCaptions.textContent, 'Tắt');

    captionsNavRow.click();
    const captionPane = panel.querySelector('.gdv-captions-pane');
    const captionItems = captionPane.querySelectorAll('.gdv-settings-item');
    assert.deepEqual(
      captionItems.map(btn => btn.querySelector('.gdv-settings-item-label')?.textContent),
      ['Tắt', 'Tiếng Việt (tự động)']
    );
    const viCapBtn = captionItems[1];
    assert.ok(viCapBtn, 'Real Vietnamese ASR caption item missing inside gear menu');
    iframe.postedMessages.length = 0;
    viCapBtn.click();
    assert.equal(summaryCaptions.textContent, 'Tiếng Việt (tự động)');
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'loadModule' && m.msg.args[0] === 'captions'));
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'track' && m.msg.args[2]?.languageCode === 'vi'));

    // Auto-translate submenu aligns with checkbox column and updates translationLanguage
    panel.querySelector('.gdv-settings-btn').click();
    captionsNavRow.click();
    const translateNavRow = captionPane
      .querySelectorAll('.gdv-settings-nav-row')
      .find(btn => btn.querySelector('.gdv-settings-row-label')?.textContent === 'Dịch tự động');
    assert.ok(translateNavRow, 'Auto-translate submenu row missing');
    assert.equal(translateNavRow.classList.contains('is-sub-aligned'), true);
    assert.ok(translateNavRow.querySelector('.gdv-speed-check'), 'Alignment spacer missing on Dịch tự động row');
    translateNavRow.click();
    const enTranslateBtn = panel.querySelector('.gdv-caption-translate-pane')
      .querySelectorAll('.gdv-settings-item')
      .find(btn => btn.querySelector('.gdv-settings-item-label')?.textContent === 'Tiếng Anh');
    assert.ok(enTranslateBtn);
    iframe.postedMessages.length = 0;
    enTranslateBtn.click();
    assert.equal(summaryCaptions.textContent, 'Dịch: Tiếng Anh');
    assert.ok(
      iframe.postedMessages.some(
        m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'track' && m.msg.args[2]?.translationLanguage?.languageCode === 'en'
      )
    );

    // Caption options (font size) submenu
    panel.querySelector('.gdv-settings-btn').click();
    captionsNavRow.click();
    panel.querySelector('.gdv-settings-header-action').click();
    const largeFontBtn = panel.querySelector('.gdv-caption-options-pane')
      .querySelectorAll('.gdv-settings-item')
      .find(btn => btn.querySelector('.gdv-settings-item-label')?.textContent === 'Lớn (150%)');
    assert.ok(largeFontBtn);
    iframe.postedMessages.length = 0;
    largeFontBtn.click();
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'fontSize' && m.msg.args[2] === 1));

    // 'c' keyboard shortcut still toggles captions OFF via empty track object
    iframe.postedMessages.length = 0;
    panel.dispatchEvent({ type: 'keydown', key: 'c', defaultPrevented: false, preventDefault() {} });
    assert.equal(summaryCaptions.textContent, 'Tắt');
    assert.ok(
      iframe.postedMessages.some(
        m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'track' && Object.keys(m.msg.args[2] || {}).length === 0
      )
    );

    // Mute button & skip forward button & speed selection send YouTube postMessage commands
    iframe.postedMessages.length = 0;
    panel.querySelector('.gdv-mute-btn').click();
    panel.querySelector('.gdv-skip-fwd-btn').click();
    const speed15Btn = panel.querySelectorAll('.gdv-settings-item').find(btn =>
      btn.querySelector('.gdv-settings-item-label')?.textContent === '1.5x'
    );
    assert.ok(speed15Btn);
    speed15Btn.click();
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'mute'));
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'seekTo' && m.msg.args[0] === 45));
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'setPlaybackRate' && m.msg.args[0] === 1.5));

    // Only Tự động quality item is visible in YouTube mode
    const visibleQualities = panel.querySelectorAll('.gdv-settings-item').filter(btn => {
      const label = btn.querySelector('.gdv-settings-item-label')?.textContent || '';
      return !btn.hidden && (label.includes('Tự động') || label.includes('1080p') || label.includes('720p') || label.includes('480p'));
    });
    assert.equal(visibleQualities.length, 1);
    assert.match(visibleQualities[0].querySelector('.gdv-settings-item-label').textContent, /^Tự động \(1080p\)$/);

    // Dispose cleans up iframe & state cleanly
    panel._ltchDisposeVideo();
    assert.equal(panel.classList.contains('is-youtube-mode'), false);
    assert.equal(panel.querySelector('.yt-video-frame'), null);
  } finally {
    dom.restore();
  }
});

test('createDriveVideoLectureElement hides fake caption languages when video has no captions', async () => {
  const dom = createFakeDomEnvironment();
  try {
    const panel = createDriveVideoLectureElement({
      title: 'Bài 2: Không có phụ đề',
      inline: true,
      loadStreamUrl: async () => ({
        provider: 'youtube',
        youtubeVideoId: '5O-3e5jHMHQ',
        url: 'https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0',
        captionsKnown: true,
        captionTracks: []
      })
    });

    await new Promise(r => setTimeout(r, 15));

    const iframe = panel.querySelector('.yt-video-frame');
    panel.querySelector('.gdv-settings-btn').click();
    const captionsNavRow = panel.querySelector('.gdv-settings-captions-row');
    assert.equal(captionsNavRow.querySelector('.gdv-settings-row-value').textContent, 'Không có');

    captionsNavRow.click();
    const captionPane = panel.querySelector('.gdv-captions-pane');
    assert.deepEqual(
      captionPane.querySelectorAll('.gdv-settings-item').map(btn => btn.querySelector('.gdv-settings-item-label')?.textContent),
      ['Tắt']
    );
    assert.equal(captionPane.querySelector('.gdv-settings-empty-note')?.textContent, 'Video này chưa có phụ đề');
    assert.equal(captionPane.querySelectorAll('.gdv-settings-nav-row').length, 0);
    assert.equal(panel.querySelector('.gdv-settings-header-action').hidden, true);

    iframe.postedMessages.length = 0;
    panel.dispatchEvent({ type: 'keydown', key: 'c', defaultPrevented: false, preventDefault() {} });
    assert.equal(iframe.postedMessages.some(m => m.msg.func === 'loadModule'), false);

    panel._ltchDisposeVideo();
  } finally {
    dom.restore();
  }
});

test('createDriveVideoLectureElement discovers real caption tracks via YouTube apiInfoDelivery and activates auto selection', async () => {
  const dom = createFakeDomEnvironment();
  try {
    const panel = createDriveVideoLectureElement({
      title: 'Bài 3: Phụ đề động qua apiInfoDelivery',
      inline: true,
      loadStreamUrl: async () => ({
        provider: 'youtube',
        youtubeVideoId: '5O-3e5jHMHQ',
        url: 'https://www.youtube-nocookie.com/embed/5O-3e5jHMHQ?rel=0',
        captionsKnown: false,
        captionTracks: []
      })
    });

    await new Promise(r => setTimeout(r, 15));
    const iframe = panel.querySelector('.yt-video-frame');
    iframe.dispatchEvent({ type: 'load' });

    // Initial ready + playback triggers background probe while keeping captions OFF
    iframe.postedMessages.length = 0;
    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({ event: 'infoDelivery', id: 1, info: { playerState: 1, currentTime: 2, duration: 90 } })
    });
    assert.ok(iframe.postedMessages.some(m => m.msg.func === 'loadModule' && m.msg.args[0] === 'captions'));
    assert.ok(
      iframe.postedMessages.some(
        m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'track' && Object.keys(m.msg.args[2] || {}).length === 0
      )
    );

    // User clicks "Tự động (theo video)" BEFORE apiInfoDelivery arrives -> activates immediately + resolves to real track when apiInfoDelivery arrives
    panel.querySelector('.gdv-settings-btn').click();
    const captionsNavRow = panel.querySelector('.gdv-settings-captions-row');
    captionsNavRow.click();
    const captionPane = panel.querySelector('.gdv-captions-pane');
    const autoBtn = captionPane
      .querySelectorAll('.gdv-settings-item')
      .find(btn => btn.querySelector('.gdv-settings-item-label')?.textContent === 'Tự động (theo video)');
    assert.ok(autoBtn);
    autoBtn.click();

    iframe.postedMessages.length = 0;
    globalThis.window.dispatchMessage({
      origin: 'https://www.youtube-nocookie.com',
      source: iframe.contentWindow,
      data: JSON.stringify({
        event: 'apiInfoDelivery',
        id: 1,
        info: {
          namespaces: ['captions'],
          captions: {
            tracklist: [{ languageCode: 'vi', displayName: 'Tiếng Việt (tạo tự động)', kind: 'asr', vss_id: 'a.vi', is_translatable: true }]
          }
        }
      })
    });
    assert.equal(captionsNavRow.querySelector('.gdv-settings-row-value').textContent, 'Tiếng Việt (tạo tự động)');
    assert.ok(
      iframe.postedMessages.some(
        m => m.msg.func === 'setOption' && m.msg.args[0] === 'captions' && m.msg.args[1] === 'track' && m.msg.args[2]?.languageCode === 'vi'
      )
    );

    panel.querySelector('.gdv-settings-btn').click();
    captionsNavRow.click();
    assert.deepEqual(
      captionPane.querySelectorAll('.gdv-settings-item').map(btn => btn.querySelector('.gdv-settings-item-label')?.textContent),
      ['Tắt', 'Tiếng Việt (tạo tự động)']
    );
    assert.ok(
      captionPane.querySelectorAll('.gdv-settings-nav-row').some(r => r.querySelector('.gdv-settings-row-label')?.textContent === 'Dịch tự động')
    );

    panel._ltchDisposeVideo();
  } finally {
    dom.restore();
  }
});
