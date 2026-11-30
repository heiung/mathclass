// Copyright (c) 2026 HeiuNG. All Rights Reserved.
const SVG_NS = 'http://www.w3.org/2000/svg';
const MENU_ID = 'mc-context-menu';
const MENU_CLASS = 'mc-ctx-menu';
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'file',
  'color',
  'range',
  'hidden',
  'image'
]);

const ICONS = {
  back: [{ tag: 'path', d: 'M19 12H5' }, { tag: 'path', d: 'm12 19-7-7 7-7' }],
  forward: [{ tag: 'path', d: 'M5 12h14' }, { tag: 'path', d: 'm12 5 7 7-7 7' }],
  reload: [
    { tag: 'path', d: 'M21 12a9 9 0 1 1-2.64-6.36' },
    { tag: 'polyline', points: '21 3 21 9 15 9' }
  ],
  undo: [
    { tag: 'path', d: 'M3 7v6h6' },
    { tag: 'path', d: 'M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13' }
  ],
  redo: [
    { tag: 'path', d: 'M21 7v6h-6' },
    { tag: 'path', d: 'M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13' }
  ],
  copy: [
    { tag: 'rect', x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' },
    { tag: 'path', d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }
  ],
  scissors: [
    { tag: 'circle', cx: '6', cy: '6', r: '3' },
    { tag: 'circle', cx: '6', cy: '18', r: '3' },
    { tag: 'line', x1: '20', y1: '4', x2: '8.12', y2: '15.88' },
    { tag: 'line', x1: '14.47', y1: '14.48', x2: '20', y2: '20' },
    { tag: 'line', x1: '8.12', y1: '8.12', x2: '12', y2: '12' }
  ],
  clipboard: [
    { tag: 'rect', x: '8', y: '2', width: '8', height: '4', rx: '1', ry: '1' },
    { tag: 'path', d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }
  ],
  pastePlain: [
    { tag: 'rect', x: '8', y: '2', width: '8', height: '4', rx: '1', ry: '1' },
    { tag: 'path', d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' },
    { tag: 'line', x1: '9', y1: '12', x2: '15', y2: '12' },
    { tag: 'line', x1: '9', y1: '16', x2: '13', y2: '16' }
  ],
  trash: [
    { tag: 'polyline', points: '3 6 5 6 21 6' },
    { tag: 'path', d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }
  ],
  selectAll: [
    { tag: 'rect', x: '3', y: '3', width: '18', height: '18', rx: '2' },
    { tag: 'path', d: 'M8 12h8' },
    { tag: 'path', d: 'M12 8v8' }
  ],
  external: [
    { tag: 'path', d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' },
    { tag: 'polyline', points: '15 3 21 3 21 9' },
    { tag: 'line', x1: '10', y1: '14', x2: '21', y2: '3' }
  ],
  windowNew: [
    { tag: 'rect', x: '3', y: '4', width: '18', height: '16', rx: '2' },
    { tag: 'line', x1: '3', y1: '9', x2: '21', y2: '9' },
    { tag: 'line', x1: '12', y1: '12', x2: '12', y2: '17' },
    { tag: 'line', x1: '9.5', y1: '14.5', x2: '14.5', y2: '14.5' }
  ],
  link: [
    { tag: 'path', d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' },
    { tag: 'path', d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }
  ],
  search: [
    { tag: 'circle', cx: '11', cy: '11', r: '8' },
    { tag: 'line', x1: '21', y1: '21', x2: '16.65', y2: '16.65' }
  ],
  translate: [
    { tag: 'path', d: 'm5 8 6 6' },
    { tag: 'path', d: 'm4 14 6-6 2-3' },
    { tag: 'path', d: 'M2 5h12' },
    { tag: 'path', d: 'M7 2h1' },
    { tag: 'path', d: 'm22 22-5-10-5 10' },
    { tag: 'path', d: 'M14 18h6' }
  ],
  print: [
    { tag: 'polyline', points: '6 9 6 2 18 2 18 9' },
    { tag: 'path', d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' },
    { tag: 'rect', x: '6', y: '14', width: '12', height: '8' }
  ],
  arrowUp: [
    { tag: 'line', x1: '12', y1: '19', x2: '12', y2: '5' },
    { tag: 'polyline', points: '5 12 12 5 19 12' }
  ],
  fullscreen: [
    { tag: 'polyline', points: '15 3 21 3 21 9' },
    { tag: 'polyline', points: '9 21 3 21 3 15' },
    { tag: 'line', x1: '21', y1: '3', x2: '14', y2: '10' },
    { tag: 'line', x1: '3', y1: '21', x2: '10', y2: '14' }
  ],
  image: [
    { tag: 'rect', x: '3', y: '3', width: '18', height: '18', rx: '2', ry: '2' },
    { tag: 'circle', cx: '8.5', cy: '8.5', r: '1.5' },
    { tag: 'polyline', points: '21 15 16 10 5 21' }
  ]
};

function renderIcon(doc, name) {
  const shapes = ICONS[name];
  if (!shapes) return null;
  const wrap = doc.createElement('span');
  wrap.className = 'mc-ctx-icon';
  wrap.setAttribute?.('aria-hidden', 'true');
  if (typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const shape of shapes) {
      const el = doc.createElementNS(SVG_NS, shape.tag);
      for (const [k, v] of Object.entries(shape)) {
        if (k !== 'tag') el.setAttribute(k, String(v));
      }
      svg.append?.(el);
    }
    wrap.append?.(svg);
  }
  return wrap;
}

function truncateQuote(text, max = 24) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

export function resolveContextMenuItems({
  selectionText = '',
  editableSelectionText = '',
  historyLength = 1,
  isVideoArea = false,
  isEditable = false,
  isPassword = false,
  canCut = false,
  canCopy = false,
  canPaste = true,
  linkHref = '',
  linkText = '',
  imageSrc = '',
  canScrollTop = false,
  isFullscreen = false,
  canFullscreen = true,
  actions = {}
} = {}) {
  const cleanSel = String(selectionText || '').trim();
  const cleanEditableSel = String(editableSelectionText || '').trim();
  const cleanLink = String(linkHref || '').trim();
  const cleanLinkText = String(linkText || '').replace(/\s+/g, ' ').trim();
  const cleanImg = String(imageSrc || '').trim();
  const backDisabled = Number(historyLength || 1) <= 1;

  if (isEditable) {
    const items = [
      {
        id: 'undo',
        label: 'Hoàn tác',
        shortcut: 'Ctrl+Z',
        icon: 'undo',
        disabled: !canPaste,
        onSelect: actions.undo
      },
      {
        id: 'redo',
        label: 'Làm lại',
        shortcut: 'Ctrl+Y',
        icon: 'redo',
        disabled: !canPaste,
        onSelect: actions.redo
      },
      { type: 'separator' },
      {
        id: 'cut',
        label: 'Cắt',
        shortcut: 'Ctrl+X',
        icon: 'scissors',
        disabled: !canCut || isPassword,
        onSelect: actions.cut
      },
      {
        id: 'copy',
        label: 'Sao chép',
        shortcut: 'Ctrl+C',
        icon: 'copy',
        disabled: !canCopy || isPassword,
        onSelect: actions.copy
      },
      {
        id: 'paste',
        label: 'Dán',
        shortcut: 'Ctrl+V',
        icon: 'clipboard',
        disabled: !canPaste,
        onSelect: actions.paste
      },
      {
        id: 'paste-plain',
        label: 'Dán văn bản thuần',
        shortcut: 'Ctrl+Shift+V',
        icon: 'pastePlain',
        disabled: !canPaste,
        onSelect: actions.pastePlain
      },
      {
        id: 'delete',
        label: 'Xóa',
        shortcut: 'Del',
        icon: 'trash',
        disabled: !canCut,
        onSelect: actions.deleteSelection
      },
      { type: 'separator' },
      {
        id: 'select-all',
        label: 'Chọn tất cả',
        shortcut: 'Ctrl+A',
        icon: 'selectAll',
        onSelect: actions.selectAll
      }
    ];
    if (!isPassword && cleanEditableSel) {
      items.push(
        { type: 'separator' },
        {
          id: 'search-google',
          label: `Tìm kiếm trên Google cho "${truncateQuote(cleanEditableSel)}"`,
          icon: 'search',
          onSelect: actions.searchEditable
        }
      );
    }
    return items;
  }

  if (cleanLink) {
    const items = [
      {
        id: 'open-link-tab',
        label: 'Mở liên kết trong tab mới',
        icon: 'external',
        onSelect: actions.openLinkTab
      },
      {
        id: 'open-link-window',
        label: 'Mở liên kết trong cửa sổ mới',
        icon: 'windowNew',
        onSelect: actions.openLinkWindow
      },
      { type: 'separator' },
      {
        id: 'copy-link',
        label: 'Sao chép địa chỉ liên kết',
        icon: 'link',
        onSelect: actions.copyLink
      }
    ];
    if (cleanLinkText) {
      items.push({
        id: 'copy-link-text',
        label: 'Sao chép nội dung liên kết',
        icon: 'copy',
        onSelect: actions.copyLinkText
      });
    }
    if (cleanSel) {
      items.push(
        { type: 'separator' },
        {
          id: 'copy',
          label: 'Sao chép',
          shortcut: 'Ctrl+C',
          icon: 'copy',
          onSelect: actions.copySelection
        },
        {
          id: 'search-google',
          label: `Tìm kiếm trên Google cho "${truncateQuote(cleanSel)}"`,
          icon: 'search',
          onSelect: actions.searchSelection
        }
      );
    }
    items.push(
      { type: 'separator' },
      {
        id: 'back',
        label: 'Quay lại',
        shortcut: 'Alt+←',
        icon: 'back',
        disabled: backDisabled,
        onSelect: actions.back
      },
      {
        id: 'forward',
        label: 'Chuyển tiếp',
        shortcut: 'Alt+→',
        icon: 'forward',
        onSelect: actions.forward
      },
      {
        id: 'reload',
        label: 'Tải lại',
        shortcut: 'Ctrl+R',
        icon: 'reload',
        onSelect: actions.reload
      }
    );
    return items;
  }

  if (cleanImg && !isVideoArea) {
    return [
      {
        id: 'open-image-tab',
        label: 'Mở hình ảnh trong tab mới',
        icon: 'external',
        onSelect: actions.openImageTab
      },
      {
        id: 'copy-image',
        label: 'Sao chép hình ảnh',
        icon: 'image',
        onSelect: actions.copyImage
      },
      {
        id: 'copy-image-url',
        label: 'Sao chép địa chỉ hình ảnh',
        icon: 'link',
        onSelect: actions.copyImageUrl
      },
      { type: 'separator' },
      {
        id: 'back',
        label: 'Quay lại',
        shortcut: 'Alt+←',
        icon: 'back',
        disabled: backDisabled,
        onSelect: actions.back
      },
      {
        id: 'forward',
        label: 'Chuyển tiếp',
        shortcut: 'Alt+→',
        icon: 'forward',
        onSelect: actions.forward
      },
      {
        id: 'reload',
        label: 'Tải lại',
        shortcut: 'Ctrl+R',
        icon: 'reload',
        onSelect: actions.reload
      },
      { type: 'separator' },
      {
        id: 'print',
        label: 'In...',
        shortcut: 'Ctrl+P',
        icon: 'print',
        onSelect: actions.printPage
      }
    ];
  }

  if (cleanSel) {
    return [
      {
        id: 'copy',
        label: 'Sao chép',
        shortcut: 'Ctrl+C',
        icon: 'copy',
        onSelect: actions.copySelection
      },
      {
        id: 'search-google',
        label: `Tìm kiếm trên Google cho "${truncateQuote(cleanSel)}"`,
        icon: 'search',
        onSelect: actions.searchSelection
      },
      {
        id: 'translate-vi',
        label: 'Dịch sang tiếng Việt',
        icon: 'translate',
        onSelect: actions.translateSelection
      },
      { type: 'separator' },
      {
        id: 'select-all',
        label: 'Chọn tất cả',
        shortcut: 'Ctrl+A',
        icon: 'selectAll',
        onSelect: actions.selectAllPage
      },
      {
        id: 'print',
        label: 'In...',
        shortcut: 'Ctrl+P',
        icon: 'print',
        onSelect: actions.printPage
      },
      { type: 'separator' },
      {
        id: 'back',
        label: 'Quay lại',
        shortcut: 'Alt+←',
        icon: 'back',
        disabled: backDisabled,
        onSelect: actions.back
      },
      {
        id: 'forward',
        label: 'Chuyển tiếp',
        shortcut: 'Alt+→',
        icon: 'forward',
        onSelect: actions.forward
      },
      {
        id: 'reload',
        label: 'Tải lại',
        shortcut: 'Ctrl+R',
        icon: 'reload',
        onSelect: actions.reload
      }
    ];
  }

  const pageItems = [
    {
      id: 'back',
      label: 'Quay lại',
      shortcut: 'Alt+←',
      icon: 'back',
      disabled: backDisabled,
      onSelect: actions.back
    },
    {
      id: 'forward',
      label: 'Chuyển tiếp',
      shortcut: 'Alt+→',
      icon: 'forward',
      onSelect: actions.forward
    },
    {
      id: 'reload',
      label: 'Tải lại',
      shortcut: 'Ctrl+R',
      icon: 'reload',
      onSelect: actions.reload
    }
  ];

  if (!isVideoArea) {
    pageItems.push(
      { type: 'separator' },
      {
        id: 'print',
        label: 'In...',
        shortcut: 'Ctrl+P',
        icon: 'print',
        onSelect: actions.printPage
      },
      {
        id: 'copy-url',
        label: 'Sao chép địa chỉ trang',
        icon: 'link',
        onSelect: actions.copyPageUrl
      },
      {
        id: 'select-all',
        label: 'Chọn tất cả',
        shortcut: 'Ctrl+A',
        icon: 'selectAll',
        onSelect: actions.selectAllPage
      },
      { type: 'separator' },
      {
        id: 'scroll-top',
        label: 'Lên đầu trang',
        shortcut: 'Home',
        icon: 'arrowUp',
        disabled: !canScrollTop,
        onSelect: actions.scrollToTop
      }
    );
  }

  if (canFullscreen) {
    if (isVideoArea) pageItems.push({ type: 'separator' });
    pageItems.push({
      id: 'fullscreen',
      label: isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình',
      shortcut: 'F11',
      icon: 'fullscreen',
      onSelect: actions.toggleFullscreen
    });
  }

  return pageItems;
}

function getEditableTarget(node) {
  if (!node || typeof node !== 'object') return null;
  const tag = String(node.tagName || '').toLowerCase();
  if (tag === 'textarea') return node;
  if (tag === 'input') {
    const type = String(node.type || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(type) ? null : node;
  }
  if (node.isContentEditable) return node;
  return node.closest?.('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') || null;
}

function getSelectedEditableText(win, el) {
  if (!el) return '';
  if (typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number' && typeof el.value === 'string') {
    return el.value.slice(el.selectionStart, el.selectionEnd);
  }
  return String(win.getSelection?.()?.toString() || '');
}

function resolveHttpHref(win, target) {
  const linkEl = target?.closest?.('a[href]');
  if (!linkEl) return { href: '', text: '' };
  const raw = String(linkEl.getAttribute?.('href') || linkEl.href || '').trim();
  if (!raw || raw.startsWith('#')) return { href: '', text: '' };
  try {
    const resolved = new URL(raw, win.location?.href || 'https://mathcenter.example.com/');
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return { href: resolved.href, text: String(linkEl.textContent || '').trim() };
    }
  } catch {}
  return { href: '', text: '' };
}

function resolvePublicImageSrc(win, target) {
  const imgEl = target?.closest?.('img');
  if (!imgEl) return { imgEl: null, src: '' };
  const raw = String(imgEl.currentSrc || imgEl.getAttribute?.('src') || imgEl.src || '').trim();
  if (!raw) return { imgEl: null, src: '' };
  try {
    const resolved = new URL(raw, win.location?.href || 'https://mathcenter.example.com/');
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return { imgEl: null, src: '' };
    }
    if (/^\/api\/(?:practice-media|notice-media|video-media)(?:\/|$)/i.test(resolved.pathname)) {
      return { imgEl: null, src: '' };
    }
    return { imgEl, src: resolved.href };
  } catch {
    return { imgEl: null, src: '' };
  }
}

export function installCustomContextMenu({
  win = globalThis.window,
  doc = globalThis.document,
  isBlocked = () => false,
  isTouchDevice = () => false
} = {}) {
  if (!win || !doc) return { close: () => {}, destroy: () => {} };

  let menuEl = null;
  let itemButtons = [];
  let cleanupOpenListeners = null;

  async function copyText(text) {
    const value = String(text || '');
    if (!value) return;
    try {
      if (win.navigator?.clipboard?.writeText) {
        await win.navigator.clipboard.writeText(value);
        return;
      }
    } catch {}
    try {
      doc.execCommand?.('copy');
    } catch {}
  }

  function undoEditable(el) {
    if (!el || el.disabled || el.readOnly) return;
    el.focus?.();
    try {
      doc.execCommand?.('undo');
    } catch {}
  }

  function redoEditable(el) {
    if (!el || el.disabled || el.readOnly) return;
    el.focus?.();
    try {
      doc.execCommand?.('redo');
    } catch {}
  }

  function deleteSelectionInEditable(el) {
    if (!el || el.disabled || el.readOnly) return;
    if (typeof el.setRangeText === 'function' && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      el.focus?.();
      el.setRangeText('', el.selectionStart, el.selectionEnd, 'end');
      el.dispatchEvent?.(new Event('input', { bubbles: true }));
      el.dispatchEvent?.(new Event('change', { bubbles: true }));
      return;
    }
    try {
      el.focus?.();
      doc.execCommand?.('delete');
    } catch {}
  }

  function cutFromEditable(el) {
    if (!el || el.disabled || el.readOnly) return;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'input' && String(el.type || '').toLowerCase() === 'password') return;
    const selected = getSelectedEditableText(win, el);
    if (!selected) return;
    copyText(selected);
    deleteSelectionInEditable(el);
  }

  async function pasteIntoEditable(el, { plain = false } = {}) {
    if (!el || el.disabled || el.readOnly) return;
    let text = '';
    try {
      if (win.navigator?.clipboard?.readText) {
        text = await win.navigator.clipboard.readText();
      }
    } catch {}
    if (!text) return;
    const tag = String(el.tagName || '').toLowerCase();
    if (plain) {
      text = tag === 'input' ? text.replace(/\r?\n/g, ' ') : text.replace(/\r\n/g, '\n');
    }
    el.focus?.();
    if (typeof el.setRangeText === 'function' && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
      el.dispatchEvent?.(new Event('input', { bubbles: true }));
      el.dispatchEvent?.(new Event('change', { bubbles: true }));
      return;
    }
    try {
      doc.execCommand?.('insertText', false, text);
    } catch {}
  }

  function selectAllInEditable(el) {
    if (!el) return;
    el.focus?.();
    if (typeof el.select === 'function') {
      el.select();
      return;
    }
    try {
      const sel = win.getSelection?.();
      if (sel && typeof doc.createRange === 'function') {
        const range = doc.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}
  }

  function selectAllPage() {
    try {
      const targetRoot = doc.querySelector?.('main') || doc.body;
      const sel = win.getSelection?.();
      if (sel && targetRoot && typeof doc.createRange === 'function') {
        const range = doc.createRange();
        range.selectNodeContents(targetRoot);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}
  }

  function searchGoogle(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    win.open?.(`https://www.google.com/search?q=${encodeURIComponent(clean)}`, '_blank', 'noopener,noreferrer');
  }

  function translateVietnamese(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    win.open?.(
      `https://translate.google.com/?sl=auto&tl=vi&text=${encodeURIComponent(clean)}`,
      '_blank',
      'noopener,noreferrer'
    );
  }

  async function copyImageToClipboard(imgEl, imgSrc) {
    try {
      if (
        imgEl &&
        win.navigator?.clipboard?.write &&
        typeof win.ClipboardItem === 'function' &&
        Number(imgEl.naturalWidth) > 0 &&
        Number(imgEl.naturalHeight) > 0
      ) {
        const canvas = doc.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
          ctx.drawImage(imgEl, 0, 0);
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
          if (blob) {
            await win.navigator.clipboard.write([new win.ClipboardItem({ 'image/png': blob })]);
            return;
          }
        }
      }
    } catch {}
    await copyText(imgSrc);
  }

  function toggleFullscreen() {
    try {
      if (doc.fullscreenElement) {
        doc.exitFullscreen?.();
      } else {
        doc.documentElement?.requestFullscreen?.();
      }
    } catch {}
  }

  function scrollToTop() {
    try {
      win.scrollTo?.({ top: 0, behavior: 'smooth' });
    } catch {}
  }

  function close() {
    if (cleanupOpenListeners) {
      cleanupOpenListeners();
      cleanupOpenListeners = null;
    }
    if (menuEl) {
      menuEl.remove?.();
      menuEl = null;
    }
    doc.getElementById?.(MENU_ID)?.remove?.();
    itemButtons = [];
  }

  function positionMenu(el, clientX, clientY) {
    if (!el?.style) return;
    const rect = el.getBoundingClientRect?.() || { width: 256, height: 220 };
    const w = Math.max(180, Number(rect.width) || 256);
    const h = Math.max(80, Number(rect.height) || 220);
    const vw = Number(win.innerWidth || 1280);
    const vh = Number(win.innerHeight || 800);
    let x = clientX + w > vw - 8 ? clientX - w : clientX;
    let y = clientY + h > vh - 8 ? clientY - h : clientY;
    x = Math.max(8, Math.min(x, vw - w - 8));
    y = Math.max(8, Math.min(y, vh - h - 8));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  function onContextMenu(event) {
    if (isTouchDevice?.()) return;
    event.preventDefault?.();
    close();
    if (isBlocked?.()) return;

    const target = event.target || doc.body;
    const editableEl = getEditableTarget(target);
    const isEditable = Boolean(editableEl);
    const isPassword =
      Boolean(editableEl) &&
      String(editableEl.tagName || '').toLowerCase() === 'input' &&
      String(editableEl.type || '').toLowerCase() === 'password';
    const readonly = Boolean(editableEl && (editableEl.disabled || editableEl.readOnly));
    const editableSel = isEditable ? getSelectedEditableText(win, editableEl) : '';
    const pageSel = String(win.getSelection?.()?.toString() || '');
    const linkInfo = !isEditable ? resolveHttpHref(win, target) : { href: '', text: '' };
    const imgInfo = !isEditable && !linkInfo.href ? resolvePublicImageSrc(win, target) : { imgEl: null, src: '' };
    const isVideoArea = Boolean(
      target?.closest?.('video, .drive-video-stage, .gdv-player-panel, .notice-video-stage')
    );

    const items = resolveContextMenuItems({
      selectionText: pageSel,
      editableSelectionText: editableSel,
      historyLength: Number(win.history?.length || 1),
      isVideoArea,
      isEditable,
      isPassword,
      canCut: !readonly && editableSel.length > 0,
      canCopy: editableSel.length > 0,
      canPaste: !readonly,
      linkHref: linkInfo.href,
      linkText: linkInfo.text,
      imageSrc: imgInfo.src,
      canScrollTop: Number(win.scrollY || doc.documentElement?.scrollTop || 0) > 40,
      isFullscreen: Boolean(doc.fullscreenElement),
      canFullscreen: typeof doc.documentElement?.requestFullscreen === 'function',
      actions: {
        undo: () => undoEditable(editableEl),
        redo: () => redoEditable(editableEl),
        cut: () => cutFromEditable(editableEl),
        copy: () => copyText(editableSel),
        paste: () => pasteIntoEditable(editableEl, { plain: false }),
        pastePlain: () => pasteIntoEditable(editableEl, { plain: true }),
        deleteSelection: () => deleteSelectionInEditable(editableEl),
        selectAll: () => selectAllInEditable(editableEl),
        searchEditable: () => searchGoogle(editableSel),
        openLinkTab: () => win.open?.(linkInfo.href, '_blank', 'noopener,noreferrer'),
        openLinkWindow: () => win.open?.(linkInfo.href, '_blank', 'noopener,noreferrer,width=1120,height=760'),
        copyLink: () => copyText(linkInfo.href),
        copyLinkText: () => copyText(linkInfo.text),
        openImageTab: () => win.open?.(imgInfo.src, '_blank', 'noopener,noreferrer'),
        copyImage: () => copyImageToClipboard(imgInfo.imgEl, imgInfo.src),
        copyImageUrl: () => copyText(imgInfo.src),
        copySelection: () => copyText(pageSel),
        searchSelection: () => searchGoogle(pageSel),
        translateSelection: () => translateVietnamese(pageSel),
        selectAllPage: () => selectAllPage(),
        printPage: () => win.print?.(),
        back: () => win.history?.back?.(),
        forward: () => win.history?.forward?.(),
        reload: () => win.location?.reload?.(),
        copyPageUrl: () => copyText(win.location?.href || ''),
        scrollToTop: () => scrollToTop(),
        toggleFullscreen: () => toggleFullscreen()
      }
    });

    if (!items.length || !doc.body) return;

    const el = doc.createElement('div');
    el.id = MENU_ID;
    el.className = MENU_CLASS;
    el.setAttribute?.('role', 'menu');
    el.setAttribute?.('aria-label', 'Menu thao tác');

    const buttons = [];
    for (const item of items) {
      if (item.type === 'separator') {
        if (!buttons.length) continue;
        const sep = doc.createElement('div');
        sep.className = 'mc-ctx-sep';
        sep.setAttribute?.('role', 'separator');
        el.append?.(sep);
        continue;
      }

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'mc-ctx-item';
      btn.setAttribute?.('role', 'menuitem');
      if (item.disabled) {
        btn.disabled = true;
        btn.setAttribute?.('aria-disabled', 'true');
      }

      const mainSpan = doc.createElement('span');
      mainSpan.className = 'mc-ctx-item-main';
      if (item.icon) {
        const iconEl = renderIcon(doc, item.icon);
        if (iconEl) mainSpan.append?.(iconEl);
      }
      const labelEl = doc.createElement('span');
      labelEl.className = 'mc-ctx-label';
      labelEl.textContent = item.label || '';
      mainSpan.append?.(labelEl);
      btn.append?.(mainSpan);

      if (item.shortcut) {
        const scEl = doc.createElement('span');
        scEl.className = 'mc-ctx-shortcut';
        scEl.textContent = item.shortcut;
        btn.append?.(scEl);
      }

      btn.addEventListener?.('mousedown', e => {
        e.preventDefault?.();
      });
      btn.addEventListener?.('click', e => {
        e.stopPropagation?.();
        if (item.disabled) return;
        close();
        item.onSelect?.();
      });

      el.append?.(btn);
      buttons.push(btn);
    }

    const mountTarget = target?.closest?.('dialog[open]') || doc.body;
    mountTarget.append?.(el);
    menuEl = el;
    itemButtons = buttons;
    positionMenu(el, Number(event.clientX || 0), Number(event.clientY || 0));

    const onOutsideDown = e => {
      if (menuEl && (e.target === menuEl || menuEl.contains?.(e.target))) return;
      close();
    };
    const onKeyDown = e => {
      if (!menuEl) return;
      const enabled = itemButtons.filter(b => !b.disabled);
      if (e.key === 'Escape') {
        e.preventDefault?.();
        close();
        return;
      }
      if (!enabled.length) return;
      const idx = enabled.indexOf(doc.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault?.();
        enabled[(idx + 1) % enabled.length]?.focus?.();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault?.();
        enabled[(idx - 1 + enabled.length) % enabled.length]?.focus?.();
      }
    };
    const onCloseWindow = () => close();

    doc.addEventListener?.('pointerdown', onOutsideDown, true);
    doc.addEventListener?.('mousedown', onOutsideDown, true);
    doc.addEventListener?.('keydown', onKeyDown, true);
    win.addEventListener?.('scroll', onCloseWindow, true);
    win.addEventListener?.('resize', onCloseWindow);
    win.addEventListener?.('blur', onCloseWindow);
    doc.addEventListener?.('visibilitychange', onCloseWindow);

    cleanupOpenListeners = () => {
      doc.removeEventListener?.('pointerdown', onOutsideDown, true);
      doc.removeEventListener?.('mousedown', onOutsideDown, true);
      doc.removeEventListener?.('keydown', onKeyDown, true);
      win.removeEventListener?.('scroll', onCloseWindow, true);
      win.removeEventListener?.('resize', onCloseWindow);
      win.removeEventListener?.('blur', onCloseWindow);
      doc.removeEventListener?.('visibilitychange', onCloseWindow);
    };
  }

  doc.addEventListener?.('contextmenu', onContextMenu, true);

  return {
    close,
    destroy: () => {
      close();
      doc.removeEventListener?.('contextmenu', onContextMenu, true);
    }
  };
}
