// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Bộ công cụ & giao diện trình xem Video bài giảng Google Drive và Tài liệu / PDF
// Tuân thủ nghiêm ngặt CSP (không dùng inline style) và hệ thống thiết kế Trung tâm bồi dưỡng năng khiếu.
import { withBasePath } from '../../lib/base-path.mjs';

const DRIVE_VIDEO_MARKER_IN_TEXT = /(?:^|[\s·|—–\-:;]+)drive-video:([A-Za-z0-9_-]{1,128})/i;

const MEDIA_ICONS = {
  play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.55.83l11-6.86a1 1 0 0 0 0-1.66l-11-6.86A1 1 0 0 0 8 5.14Z"/></svg>',
  video: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor"/></svg>',
  drive: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M9 11h6"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
  sheet: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>',
  external: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  expand: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  collapse: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  chevronLeft: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>',
  zoomIn: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  zoomOut: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  minus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  sidebar: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>',
  fitPage: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><polyline points="9 7 12 4 15 7"/><polyline points="15 17 12 20 9 17"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  material: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  document: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  rotateCw: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/></svg>',
  wide: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 8 21 12 17 16"/><polyline points="7 8 3 12 7 16"/><line x1="3" y1="12" x2="21" y2="12"/></svg>',
  split: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/></svg>',
  volumeHigh: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  volumeLow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
  volumeMute: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>',
  rewind10: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><text x="12" y="15.3" text-anchor="middle" font-size="7.2" font-weight="700" font-family="system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>',
  forward10: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/><text x="12" y="15.3" text-anchor="middle" font-size="7.2" font-weight="700" font-family="system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>',
  settings: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.4 1.1H21a2 2 0 0 1 0 4h-.09c-.63.08-1.14.5-1.51 1.1Z"/></svg>',
  pip: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/></svg>',
  fullscreenEnter: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><polyline points="3 9 3 3 9 3"/><polyline points="21 15 21 21 15 21"/></svg>',
  fullscreenExit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><polyline points="14 20 14 14 20 14"/><polyline points="4 10 10 10 10 4"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="11" cy="18" r="2" fill="currentColor"/></svg>',
  captions: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M10.5 9.8a2.3 2.3 0 1 0 0 4.4"/><path d="M17 9.8a2.3 2.3 0 1 0 0 4.4"/></svg>'
};

function mediaEl(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'text') node.textContent = v;
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(child.nodeType ? child : String(child));
    }
  }
  return node;
}

export function mediaIcon(name) {
  const svg = MEDIA_ICONS[name];
  if (!svg) return null;
  const span = document.createElement('span');
  span.className = 'icon media-svg-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = svg;
  return span;
}

function mediaIconSlot(name) {
  return mediaEl('span', { class: 'media-btn-icon-slot', 'aria-hidden': 'true' }, mediaIcon(name));
}

export function parseLessonTopicAndVideo(item = {}) {
  if (!item || typeof item !== 'object') return { cleanTopic: '', driveVideoFileId: null };

  let driveVideoFileId = null;
  for (const candidate of [item.drive_video_id, item.driveVideoFileId, item.driveVideoId]) {
    if (typeof candidate === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(candidate.trim())) {
      driveVideoFileId = candidate.trim();
      break;
    }
  }

  const rawTopic = typeof item.topic === 'string' ? item.topic.trim() : '';
  let cleanTopic = rawTopic
    .replace(/(?:^|\s)\|\|s:\d{1,3}\|d:[0-9-]{0,10}\|t:[0-9:-]{0,11}(?:\|c:[01])?(?=\s|$)/gi, ' ')
    .trim();

  if (rawTopic) {
    const driveMatch = DRIVE_VIDEO_MARKER_IN_TEXT.exec(rawTopic);
    if (driveMatch) {
      if (!driveVideoFileId) driveVideoFileId = driveMatch[1];
      cleanTopic = cleanTopic
        .replace(/drive-video:[A-Za-z0-9_-]{1,128}/gi, '')
        .replace(/\(\s*\)/g, '')
        .replace(/\[\s*\]/g, '')
        .replace(/^[\s·|—–\-:;]+|[\s·|—–\-:;]+$/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
  }

  return { cleanTopic, driveVideoFileId };
}

export function classifyLessonFile(name = '', contentType = '') {
  const lowerName = String(name || '').toLowerCase().trim();
  const lowerType = String(contentType || '').toLowerCase().trim();

  if (lowerType.includes('pdf') || /\.pdf$/i.test(lowerName)) {
    return { kind: 'pdf', badge: 'PDF', label: 'Tài liệu PDF', iconName: 'pdf' };
  }
  if (
    lowerType.includes('word') ||
    lowerType.includes('officedocument.wordprocessingml') ||
    /\.(docx?|rtf|odt)$/i.test(lowerName)
  ) {
    return { kind: 'word', badge: 'WORD', label: 'Tài liệu Word', iconName: 'drive' };
  }
  if (
    lowerType.includes('excel') ||
    lowerType.includes('spreadsheet') ||
    /\.(xlsx?|csv|ods)$/i.test(lowerName)
  ) {
    return { kind: 'sheet', badge: 'EXCEL', label: 'Bảng tính', iconName: 'sheet' };
  }
  if (
    lowerType.includes('presentation') ||
    lowerType.includes('powerpoint') ||
    /\.(pptx?|odp)$/i.test(lowerName)
  ) {
    return { kind: 'slide', badge: 'SLIDE', label: 'Bài trình chiếu', iconName: 'drive' };
  }
  if (lowerType.startsWith('image/') || /\.(jpe?g|png|gif|webp|svg|bmp)$/i.test(lowerName)) {
    return { kind: 'image', badge: 'HÌNH ẢNH', label: 'Hình ảnh bài học', iconName: 'image' };
  }
  if (lowerType.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(lowerName)) {
    return { kind: 'video', badge: 'VIDEO', label: 'Video bài giảng', iconName: 'video' };
  }
  return { kind: 'other', badge: 'TÀI LIỆU', label: 'Tệp đính kèm', iconName: 'drive' };
}

export function formatFileSize(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num < 1024) return `${Math.round(num)} B`;
  const kb = num / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1).replace('.', ',')} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

export function syncTheaterBodyLock() {
  if (typeof document === 'undefined' || !document.body) return;
  const hasTheater = Boolean(document.querySelector('.media-viewer-panel.is-inline.is-theater'));
  document.body.classList.toggle('mc-theater-lock', hasTheater);
}

function createTheaterToggleButton(targetPanel, buttonClass = 'media-toolbar-btn', { iconOnly = false } = {}) {
  const labelSpan = iconOnly ? null : mediaEl('span', { text: 'Phóng to toàn trang' });
  const iconHolder = mediaIconSlot('expand');
  let escHandler = null;
  const setExpandedState = expanded => {
    const labelText = expanded ? 'Thu gọn khung' : 'Phóng to toàn trang';
    targetPanel.classList.toggle('is-theater', expanded);
    syncTheaterBodyLock();
    toggleBtn.setAttribute('aria-pressed', String(expanded));
    toggleBtn.setAttribute('aria-label', labelText);
    toggleBtn.title = labelText;
    if (labelSpan) labelSpan.textContent = labelText;
    iconHolder.replaceChildren(mediaIcon(expanded ? 'collapse' : 'expand'));
    if (expanded && !escHandler && typeof document !== 'undefined') {
      escHandler = ev => {
        if (!targetPanel.isConnected) {
          document.removeEventListener('keydown', escHandler, true);
          escHandler = null;
          syncTheaterBodyLock();
          return;
        }
        if (ev.key === 'Escape' && targetPanel.classList.contains('is-theater') && targetPanel.classList.contains('is-inline')) {
          ev.preventDefault();
          ev.stopPropagation();
          setExpandedState(false);
        }
      };
      document.addEventListener('keydown', escHandler, true);
    } else if (!expanded && escHandler && typeof document !== 'undefined') {
      document.removeEventListener('keydown', escHandler, true);
      escHandler = null;
    }
  };
  const toggleBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: iconOnly ? `${buttonClass} is-icon-only` : buttonClass,
      'aria-pressed': 'false',
      'aria-label': 'Phóng to toàn trang',
      title: 'Phóng to toàn trang',
      onclick: () => {
        const nextState = !targetPanel.classList.contains('is-theater');
        setExpandedState(nextState);
      }
    },
    iconHolder,
    labelSpan
  );
  return toggleBtn;
}

function createDrivePopoutShield() {
  return mediaEl(
    'div',
    {
      class: 'drive-popout-shield',
      title: 'Trung tâm bồi dưỡng năng khiếu · Học liệu lưu trữ nội bộ',
      oncontextmenu: e => e.preventDefault(),
      onclick: e => {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    mediaEl('img', {
      class: 'drive-popout-shield-logo',
      src: withBasePath('/logo.png?v=20261207_brand_v3'),
      alt: 'Logo Trung tâm bồi dưỡng năng khiếu',
      width: '36',
      height: '36',
      draggable: 'false'
    })
  );
}

function formatVideoTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function drawTimelineCanvas(canvas, duration, currentTime, buffered) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width || 1000;
  const h = canvas.height || 10;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.fillRect(0, 0, w, h);
  if (Number.isFinite(duration) && duration > 0) {
    if (buffered && typeof buffered.length === 'number') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
      for (let i = 0; i < buffered.length; i++) {
        try {
          const bStart = Math.max(0, Math.min(1, buffered.start(i) / duration));
          const bEnd = Math.max(0, Math.min(1, buffered.end(i) / duration));
          if (bEnd > bStart) {
            ctx.fillRect(bStart * w, 0, (bEnd - bStart) * w, h);
          }
        } catch {}
      }
    }
    const playedRatio = Math.max(0, Math.min(1, currentTime / duration));
    ctx.fillStyle = '#8ab4f8';
    ctx.fillRect(0, 0, playedRatio * w, h);
  }
}

function drawVolumeCanvas(canvas, volume, muted) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width || 120;
  const h = canvas.height || 8;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.fillRect(0, 0, w, h);
  const ratio = muted ? 0 : Math.max(0, Math.min(1, Number(volume) || 0));
  if (ratio > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w * ratio, h);
  }
}

const VIDEO_PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function isAllowedVideoMediaPath(pathname) {
  return (
    pathname === '/api/video-media' ||
    /^\/api\/video-media\/[A-Za-z0-9_-]{1,64}\.(?:mp4|mov|webm|mkv|m4v|avi|mpeg|mpg)$/i.test(pathname)
  );
}

export function isAllowedYoutubeEmbedUrl(urlOrString) {
  try {
    const parsed = urlOrString instanceof URL ? urlOrString : new URL(String(urlOrString || ''));
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'www.youtube-nocookie.com' &&
      /^\/embed\/[A-Za-z0-9_-]{11}$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function extractYoutubeVideoId(urlOrString) {
  try {
    const parsed = urlOrString instanceof URL ? urlOrString : new URL(String(urlOrString || ''));
    if (!isAllowedYoutubeEmbedUrl(parsed)) return null;
    const match = /^\/embed\/([A-Za-z0-9_-]{11})$/.exec(parsed.pathname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function buildCustomYoutubeEmbedUrl(urlOrString, origin = '') {
  const parsed = urlOrString instanceof URL ? new URL(urlOrString.href) : new URL(String(urlOrString || ''));
  if (!isAllowedYoutubeEmbedUrl(parsed)) {
    throw Error('Địa chỉ phát video YouTube không hợp lệ.');
  }
  parsed.searchParams.set('rel', '0');
  parsed.searchParams.set('modestbranding', '1');
  parsed.searchParams.set('playsinline', '1');
  parsed.searchParams.set('iv_load_policy', '3');
  parsed.searchParams.set('controls', '0');
  parsed.searchParams.set('disablekb', '1');
  parsed.searchParams.set('fs', '0');
  parsed.searchParams.set('enablejsapi', '1');
  parsed.searchParams.set('cc_lang_pref', 'vi');
  parsed.searchParams.set('cc_load_policy', '0');
  parsed.searchParams.set('widgetid', '1');
  if (typeof origin === 'string' && /^https?:\/\//i.test(origin.trim())) {
    parsed.searchParams.set('origin', origin.trim());
  }
  return parsed.href;
}

export function mapYoutubeQualityLabel(code) {
  switch (String(code || '').trim().toLowerCase()) {
    case 'highres':
    case 'hd2160':
      return '4K';
    case 'hd1440':
      return '1440p';
    case 'hd1080':
      return '1080p';
    case 'hd720':
      return '720p';
    case 'large':
      return '480p';
    case 'medium':
      return '360p';
    case 'small':
      return '240p';
    case 'tiny':
      return '144p';
    default:
      return '';
  }
}
const VIDEO_QUALITY_TIERS = [
  { id: 'auto', label: 'Tự động', shortLabel: 'Tự động', minHeight: 0, filterClass: '' },
  { id: '1080', label: '1080p Full HD', shortLabel: '1080p', minHeight: 900, filterClass: '' },
  { id: '720', label: '720p HD', shortLabel: '720p', minHeight: 540, filterClass: 'is-quality-720' },
  { id: '480', label: '480p SD', shortLabel: '480p', minHeight: 0, filterClass: 'is-quality-480' }
];
const VIDEO_CAPTION_FONT_SIZES = [
  { value: -1, label: 'Nhỏ (75%)' },
  { value: 0, label: 'Chuẩn (100%)' },
  { value: 1, label: 'Lớn (150%)' },
  { value: 2, label: 'Rất lớn (200%)' },
  { value: 3, label: 'Cực lớn (300%)' }
];
const VIDEO_CAPTION_TRANSLATE_LANGS = [
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'en', label: 'Tiếng Anh' },
  { code: 'zh-Hans', label: 'Tiếng Trung' },
  { code: 'ja', label: 'Tiếng Nhật' },
  { code: 'ko', label: 'Tiếng Hàn' },
  { code: 'fr', label: 'Tiếng Pháp' },
  { code: 'de', label: 'Tiếng Đức' }
];
const CAPTION_LANG_LABELS = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  'zh-hans': 'Tiếng Trung',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  fr: 'Tiếng Pháp',
  de: 'Tiếng Đức'
};
function formatYoutubeCaptionTrackLabel(track) {
  const code = String(track?.languageCode || '').trim();
  const baseLabel =
    String(track?.displayName || track?.languageName || '').trim() ||
    CAPTION_LANG_LABELS[code.toLowerCase()] ||
    (code ? code.toUpperCase() : 'Mặc định');
  const customName = String(track?.name || '').trim();
  const withName =
    customName && customName.toLowerCase() !== baseLabel.toLowerCase()
      ? `${baseLabel} · ${customName}`
      : baseLabel;
  if (track?.kind === 'asr' && !withName.toLowerCase().includes('tự động')) {
    return `${withName} (tự động)`;
  }
  return withName;
}

export function createDriveVideoLectureElement({
  title = 'Bài giảng',
  topic = '',
  badgeText = 'HD',
  playlist = [],
  activeIndex = 0,
  onSelectPlaylist = null,
  extraActionNode = null,
  loadStreamUrl = null,
  loadPreviewUrl = null,
  inline = false,
  onOpenModal = null
}) {
  const panel = mediaEl('div', {
    class: `media-viewer-panel drive-video-lecture-panel gdv-player-panel is-paused is-controls-visible${inline ? ' is-inline' : ''}`,
    tabindex: '0',
    oncontextmenu: e => e.preventDefault()
  });

  const loadingBanner = mediaEl(
    'div',
    { class: 'media-stage-status', role: 'status', 'aria-live': 'polite' },
    mediaEl('span', { class: 'media-spinner', 'aria-hidden': 'true' }),
    mediaEl('span', { text: 'Đang kết nối luồng phát bài giảng…' })
  );

  const video = mediaEl('video', {
    class: 'gdv-video-el',
    playsinline: true,
    'webkit-playsinline': true,
    preload: 'metadata',
    controlsList: 'nodownload noremoteplayback',
    disablePictureInPicture: true,
    disableRemotePlayback: true,
    'data-savior-ignore': 'true',
    'data-no-download': 'true',
    draggable: 'false',
    'aria-label': `Video bài giảng ${title}`,
    oncontextmenu: e => e.preventDefault()
  });
  video.playsInline = true;
  video.disablePictureInPicture = true;

  const feedbackToast = mediaEl('div', {
    class: 'gdv-feedback-toast',
    role: 'status',
    'aria-live': 'polite',
    hidden: true
  });

  const centerPlayIcon = mediaEl('span', { class: 'gdv-center-play-icon' }, mediaIcon('play'));
  const centerPlayBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-center-play-btn',
      'aria-label': 'Phát video bài giảng',
      title: 'Phát video (Phím cách)',
      onclick: e => {
        e.stopPropagation();
        togglePlayPause();
      }
    },
    centerPlayIcon
  );

  const timelineCanvas = mediaEl('canvas', {
    class: 'gdv-timeline-canvas',
    width: '1000',
    height: '10',
    'aria-hidden': 'true'
  });

  const scrubInput = mediaEl('input', {
    type: 'range',
    class: 'gdv-scrub-input',
    min: '0',
    max: '1000',
    step: '1',
    value: '0',
    'aria-label': 'Tua tiến độ video'
  });

  const timelineRow = mediaEl(
    'div',
    { class: 'gdv-timeline-row' },
    timelineCanvas,
    scrubInput
  );

  const playIconSlot = mediaIconSlot('play');
  const playBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-play-btn',
      'aria-label': 'Phát video',
      title: 'Phát (Phím cách / K)',
      onclick: () => togglePlayPause()
    },
    playIconSlot
  );

  const skipBackBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-skip-back-btn',
      'aria-label': 'Tua lùi 10 giây',
      title: 'Lùi 10 giây (J)',
      onclick: () => seekRelative(-10)
    },
    mediaIcon('rewind10')
  );

  const skipFwdBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-skip-fwd-btn',
      'aria-label': 'Tua tới 10 giây',
      title: 'Tới 10 giây (L)',
      onclick: () => seekRelative(10)
    },
    mediaIcon('forward10')
  );

  const volumeIconSlot = mediaIconSlot('volumeHigh');
  const muteBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-mute-btn',
      'aria-label': 'Tắt tiếng',
      title: 'Tắt tiếng (M)',
      onclick: () => toggleMute()
    },
    volumeIconSlot
  );

  const volumeCanvas = mediaEl('canvas', {
    class: 'gdv-volume-canvas',
    width: '120',
    height: '8',
    'aria-hidden': 'true'
  });

  const volumeInput = mediaEl('input', {
    type: 'range',
    class: 'gdv-volume-input',
    min: '0',
    max: '100',
    step: '1',
    value: '100',
    'aria-label': 'Âm lượng'
  });

  const volumeWrap = mediaEl(
    'div',
    { class: 'gdv-volume-wrap' },
    volumeCanvas,
    volumeInput
  );

  const timeDisplay = mediaEl('span', {
    class: 'gdv-time-display',
    text: '0:00 / 0:00'
  });

  const speedBadge = mediaEl('span', { class: 'gdv-speed-badge', hidden: true, text: '1x' });
  let detectedQualityLabel = !badgeText || badgeText === 'HD' ? '1080p' : badgeText;
  let currentQualityId = 'auto';
  let currentSpeed = 1;
  let captionsEnabled = false;
  let selectedCaptionKey = 'off';
  let selectedCaptionTrack = null;
  let captionFontSize = 0;
  let lastActiveCaptionSelection = null;
  let ytCaptionTracks = [];
  let ytCaptionsKnown = false;
  let ytApiInfo = {};
  let ytCaptionsProbed = false;
  let pendingAutoCaption = false;
  let settingsOpen = false;
  let settingsView = 'root'; // 'root' | 'speed' | 'captions' | 'caption-options' | 'caption-translate' | 'quality'

  const summarySpeedVal = mediaEl('span', { class: 'gdv-settings-row-value', text: 'Chuẩn (1x)' });
  const summaryCaptionsVal = mediaEl('span', { class: 'gdv-settings-row-value', text: 'Tắt' });
  const summaryQualityVal = mediaEl('span', { class: 'gdv-settings-row-value', text: 'Tự động' });

  const rootSpeedRow = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-settings-nav-row',
      role: 'menuitem',
      onclick: e => {
        e.stopPropagation();
        switchSettingsSubView('speed');
      }
    },
    mediaEl('span', { class: 'gdv-settings-row-label', text: 'Tốc độ' }),
    mediaEl(
      'span',
      { class: 'gdv-settings-row-right' },
      summarySpeedVal,
      mediaIcon('chevronRight')
    )
  );

  const rootCaptionsRow = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-settings-nav-row gdv-settings-captions-row',
      role: 'menuitem',
      onclick: e => {
        e.stopPropagation();
        switchSettingsSubView('captions');
      }
    },
    mediaEl('span', { class: 'gdv-settings-row-label', text: 'Phụ đề' }),
    mediaEl(
      'span',
      { class: 'gdv-settings-row-right' },
      summaryCaptionsVal,
      mediaIcon('chevronRight')
    )
  );

  const rootQualityRow = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-settings-nav-row',
      role: 'menuitem',
      onclick: e => {
        e.stopPropagation();
        switchSettingsSubView('quality');
      }
    },
    mediaEl('span', { class: 'gdv-settings-row-label', text: 'Chất lượng' }),
    mediaEl(
      'span',
      { class: 'gdv-settings-row-right' },
      summaryQualityVal,
      mediaIcon('chevronRight')
    )
  );

  const rootPane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-root-pane' },
    rootSpeedRow,
    rootCaptionsRow,
    rootQualityRow
  );

  const speedButtons = VIDEO_PLAYBACK_SPEEDS.map(rate => {
    const checkSlot = mediaEl('span', { class: 'gdv-speed-check' }, rate === 1 ? mediaIcon('check') : null);
    const labelText = rate === 1 ? 'Chuẩn (1x)' : `${rate}x`;
    return {
      rate,
      checkSlot,
      node: mediaEl(
        'button',
        {
          type: 'button',
          class: `gdv-settings-item${rate === 1 ? ' is-active' : ''}`,
          role: 'menuitemradio',
          'aria-checked': String(rate === 1),
          onclick: e => {
            e.stopPropagation();
            setPlaybackRate(rate);
            setSettingsOpen(false);
          }
        },
        checkSlot,
        mediaEl('span', { class: 'gdv-settings-item-label', text: labelText })
      )
    };
  });

  const speedPane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-sub-pane', hidden: true },
    mediaEl(
      'button',
      {
        type: 'button',
        class: 'gdv-settings-back-btn',
        onclick: e => {
          e.stopPropagation();
          switchSettingsSubView('root');
        }
      },
      mediaIcon('chevronLeft'),
      mediaEl('span', { text: 'Tốc độ' })
    ),
    mediaEl('div', { class: 'gdv-settings-list' }, ...speedButtons.map(item => item.node))
  );

  const qualityButtons = VIDEO_QUALITY_TIERS.map(tier => {
    const isDefault = tier.id === 'auto';
    const checkSlot = mediaEl('span', { class: 'gdv-speed-check' }, isDefault ? mediaIcon('check') : null);
    const labelSpan = mediaEl('span', {
      class: 'gdv-settings-item-label',
      text: tier.id === 'auto' ? `Tự động (${detectedQualityLabel})` : tier.label
    });
    return {
      tier,
      checkSlot,
      labelSpan,
      node: mediaEl(
        'button',
        {
          type: 'button',
          class: `gdv-settings-item${isDefault ? ' is-active' : ''}`,
          role: 'menuitemradio',
          'aria-checked': String(isDefault),
          onclick: e => {
            e.stopPropagation();
            setVideoQuality(tier.id);
            setSettingsOpen(false);
          }
        },
        checkSlot,
        labelSpan
      )
    };
  });

  const qualityPane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-sub-pane', hidden: true },
    mediaEl(
      'button',
      {
        type: 'button',
        class: 'gdv-settings-back-btn',
        onclick: e => {
          e.stopPropagation();
          switchSettingsSubView('root');
        }
      },
      mediaIcon('chevronLeft'),
      mediaEl('span', { text: 'Chất lượng' })
    ),
    mediaEl('div', { class: 'gdv-settings-list' }, ...qualityButtons.map(item => item.node))
  );

  const captionsOptionsActionBtn = mediaEl('button', {
    type: 'button',
    class: 'gdv-settings-header-action',
    text: 'Tùy chọn',
    onclick: e => {
      e.stopPropagation();
      switchSettingsSubView('caption-options');
    }
  });

  const captionsList = mediaEl('div', { class: 'gdv-settings-list' });

  const captionsPane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-sub-pane gdv-captions-pane', hidden: true },
    mediaEl(
      'div',
      { class: 'gdv-settings-subhead' },
      mediaEl(
        'button',
        {
          type: 'button',
          class: 'gdv-settings-back-btn',
          onclick: e => {
            e.stopPropagation();
            switchSettingsSubView('root');
          }
        },
        mediaIcon('chevronLeft'),
        mediaEl('span', { text: 'Phụ đề' })
      ),
      captionsOptionsActionBtn
    ),
    captionsList
  );

  const captionTranslateButtons = VIDEO_CAPTION_TRANSLATE_LANGS.map(lang => {
    const key = `translate:${lang.code}`;
    const checkSlot = mediaEl('span', { class: 'gdv-speed-check' });
    return {
      lang,
      key,
      checkSlot,
      node: mediaEl(
        'button',
        {
          type: 'button',
          class: 'gdv-settings-item',
          role: 'menuitemradio',
          'aria-checked': 'false',
          onclick: e => {
            e.stopPropagation();
            const baseTrack =
              ytCaptionTracks.find(t => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('vi')) ||
              ytCaptionTracks[0] ||
              { languageCode: 'vi' };
            const { translationLanguage: _ignored, ...cleanBase } = baseTrack && typeof baseTrack === 'object' ? baseTrack : { languageCode: 'vi' };
            applyCaptionSelection({
              key,
              summary: `Dịch: ${lang.label}`,
              feedback: `Dịch phụ đề: ${lang.label}`,
              track: { ...cleanBase, translationLanguage: { languageCode: lang.code } }
            });
            setSettingsOpen(false);
          }
        },
        checkSlot,
        mediaEl('span', { class: 'gdv-settings-item-label', text: lang.label })
      )
    };
  });

  const captionTranslatePane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-sub-pane gdv-caption-translate-pane', hidden: true },
    mediaEl(
      'button',
      {
        type: 'button',
        class: 'gdv-settings-back-btn',
        onclick: e => {
          e.stopPropagation();
          switchSettingsSubView('captions');
        }
      },
      mediaIcon('chevronLeft'),
      mediaEl('span', { text: 'Dịch tự động' })
    ),
    mediaEl('div', { class: 'gdv-settings-list' }, ...captionTranslateButtons.map(item => item.node))
  );

  const captionFontButtons = VIDEO_CAPTION_FONT_SIZES.map(opt => {
    const isDefault = opt.value === 0;
    const checkSlot = mediaEl('span', { class: 'gdv-speed-check' }, isDefault ? mediaIcon('check') : null);
    return {
      opt,
      checkSlot,
      node: mediaEl(
        'button',
        {
          type: 'button',
          class: `gdv-settings-item${isDefault ? ' is-active' : ''}`,
          role: 'menuitemradio',
          'aria-checked': String(isDefault),
          onclick: e => {
            e.stopPropagation();
            setCaptionFontSize(opt.value, opt.label);
            setSettingsOpen(false);
          }
        },
        checkSlot,
        mediaEl('span', { class: 'gdv-settings-item-label', text: opt.label })
      )
    };
  });

  const captionOptionsPane = mediaEl(
    'div',
    { class: 'gdv-settings-pane is-sub-pane gdv-caption-options-pane', hidden: true },
    mediaEl(
      'button',
      {
        type: 'button',
        class: 'gdv-settings-back-btn',
        onclick: e => {
          e.stopPropagation();
          switchSettingsSubView('captions');
        }
      },
      mediaIcon('chevronLeft'),
      mediaEl('span', { text: 'Tùy chọn phụ đề' })
    ),
    mediaEl('div', { class: 'gdv-settings-list' }, ...captionFontButtons.map(item => item.node))
  );

  function switchSettingsSubView(nextView) {
    settingsView = nextView;
    rootPane.hidden = nextView !== 'root';
    speedPane.hidden = nextView !== 'speed';
    captionsPane.hidden = nextView !== 'captions';
    captionTranslatePane.hidden = nextView !== 'caption-translate';
    captionOptionsPane.hidden = nextView !== 'caption-options';
    qualityPane.hidden = nextView !== 'quality';
    if (nextView === 'captions') {
      if (isYoutubeMode && ytState.ready && !ytCaptionsKnown && ytCaptionTracks.length === 0) {
        probeYoutubeCaptionsModule();
        sendYtCommand('getOption', ['captions', 'tracklist']);
      }
      renderCaptionsMenuList();
    }
  }

  const settingsMenu = mediaEl(
    'div',
    {
      class: 'gdv-settings-menu',
      role: 'menu',
      'aria-label': 'Cài đặt tốc độ phát, phụ đề và chất lượng hình ảnh',
      hidden: true,
      onclick: e => e.stopPropagation()
    },
    rootPane,
    speedPane,
    captionsPane,
    captionTranslatePane,
    captionOptionsPane,
    qualityPane
  );

  const settingsBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-settings-btn',
      'aria-label': 'Cài đặt tốc độ phát, phụ đề và chất lượng hình ảnh',
      'aria-expanded': 'false',
      'aria-haspopup': 'menu',
      title: 'Cài đặt phát video',
      onclick: e => {
        e.stopPropagation();
        setSettingsOpen(!settingsOpen);
      }
    },
    mediaIcon('settings'),
    speedBadge
  );

  const settingsAnchor = mediaEl(
    'div',
    { class: 'gdv-settings-anchor' },
    settingsMenu,
    settingsBtn
  );

  const fullscreenIconSlot = mediaIconSlot('fullscreenEnter');
  const fullscreenBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'gdv-btn gdv-fullscreen-btn',
      'aria-label': 'Toàn màn hình',
      title: 'Toàn màn hình (F)',
      onclick: e => {
        e.stopPropagation();
        toggleNativeFullscreen();
      }
    },
    fullscreenIconSlot
  );

  const controlsBar = mediaEl(
    'div',
    { class: 'gdv-controls-bar' },
    mediaEl(
      'div',
      { class: 'gdv-controls-left' },
      playBtn,
      skipBackBtn,
      skipFwdBtn,
      muteBtn,
      volumeWrap,
      timeDisplay
    ),
    mediaEl(
      'div',
      { class: 'gdv-controls-right' },
      settingsAnchor,
      fullscreenBtn
    )
  );

  const controlsOverlay = mediaEl(
    'div',
    {
      class: 'gdv-controls-overlay',
      onclick: e => e.stopPropagation(),
      onpointerenter: () => {
        isHoveringControls = true;
        revealControls({ transient: false });
      },
      onpointerleave: () => {
        isHoveringControls = false;
        revealControls({ transient: true });
      },
      onfocusin: () => revealControls({ transient: true })
    },
    timelineRow,
    controlsBar
  );

  const ytPoster = mediaEl('img', {
    class: 'gdv-yt-poster',
    alt: '',
    draggable: 'false',
    hidden: true
  });
  const ytSurface = mediaEl(
    'div',
    {
      class: 'gdv-yt-surface',
      hidden: true,
      oncontextmenu: e => e.preventDefault(),
      onclick: e => {
        e.stopPropagation();
        panel.focus?.();
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        togglePlayPause();
      },
      ondblclick: e => {
        e.stopPropagation();
        toggleNativeFullscreen();
      }
    },
    ytPoster
  );

  const stage = mediaEl(
    'div',
    {
      class: 'media-stage drive-video-stage gdv-stage',
      oncontextmenu: e => e.preventDefault()
    },
    loadingBanner,
    video,
    ytSurface,
    feedbackToast,
    centerPlayBtn,
    controlsOverlay
  );

  let idleTimer = null;
  let feedbackTimer = null;
  let isScrubbing = false;
  let isHoveringControls = false;
  let loadGeneration = 0;
  let pendingResumeTime = 0;
  let disposed = false;
  let ytFrame = null;
  let isYoutubeMode = false;
  let ytHandshakeTimer = null;
  let ytCaptionTimer = null;
  let ytMessageListener = null;
  const ytWidgetId = 1;
  const ytState = {
    ready: false,
    hasStarted: false,
    paused: true,
    ended: false,
    playerState: -1,
    duration: 0,
    currentTime: 0,
    loadedFraction: 0,
    volume: 1,
    muted: false,
    pendingPlay: false,
    errorCode: null
  };

  function sendYtCommand(func, args = []) {
    const win = ytFrame?.contentWindow;
    if (!win || typeof win.postMessage !== 'function') return;
    try {
      win.postMessage(
        JSON.stringify({ event: 'command', func, args, id: ytWidgetId, channel: 'widget' }),
        'https://www.youtube-nocookie.com'
      );
    } catch {}
  }

  function stopYtHandshake() {
    if (ytHandshakeTimer) {
      clearInterval(ytHandshakeTimer);
      ytHandshakeTimer = null;
    }
  }

  function startYtHandshake() {
    stopYtHandshake();
    const ping = () => {
      const win = ytFrame?.contentWindow;
      if (disposed || !isYoutubeMode || !win || typeof win.postMessage !== 'function' || ytState.ready) {
        if (ytState.ready || !isYoutubeMode || disposed) stopYtHandshake();
        return;
      }
      try {
        win.postMessage(
          JSON.stringify({ event: 'listening', id: ytWidgetId, channel: 'widget' }),
          'https://www.youtube-nocookie.com'
        );
        for (const evName of ['onReady', 'onStateChange', 'onPlaybackRateChange', 'onApiChange', 'onError']) {
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'addEventListener', args: [evName], id: ytWidgetId, channel: 'widget' }),
            'https://www.youtube-nocookie.com'
          );
        }
      } catch {}
    };
    ping();
    let attempts = 0;
    ytHandshakeTimer = setInterval(() => {
      attempts++;
      if (ytState.ready || attempts >= 25 || disposed || !isYoutubeMode) {
        stopYtHandshake();
        return;
      }
      ping();
    }, 300);
  }

  function isMediaPaused() {
    if (isYoutubeMode) return ytState.paused || ytState.ended;
    return video.paused || video.ended;
  }

  function getMediaDuration() {
    if (isYoutubeMode) return Number.isFinite(ytState.duration) && ytState.duration > 0 ? ytState.duration : 0;
    return Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  }

  function getMediaCurrentTime() {
    if (isYoutubeMode) return Number.isFinite(ytState.currentTime) && ytState.currentTime >= 0 ? ytState.currentTime : 0;
    return Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0;
  }

  function getMediaBufferedRanges() {
    if (!isYoutubeMode) return video.buffered;
    const dur = getMediaDuration();
    const frac = Math.max(0, Math.min(1, Number(ytState.loadedFraction) || 0));
    if (dur <= 0 || frac <= 0) return null;
    return {
      length: 1,
      start: () => 0,
      end: () => dur * frac
    };
  }

  function getMediaVolume() {
    return isYoutubeMode ? ytState.volume : video.volume;
  }

  function isMediaMuted() {
    return isYoutubeMode ? ytState.muted : video.muted;
  }

  function seekMediaTo(targetSec, allowSeekAhead = true) {
    const dur = getMediaDuration();
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, targetSec) : targetSec);
    if (isYoutubeMode) {
      ytState.currentTime = clamped;
      if (ytState.ended && clamped < dur) {
        ytState.ended = false;
      }
      sendYtCommand('seekTo', [clamped, Boolean(allowSeekAhead)]);
      return clamped;
    }
    video.currentTime = clamped;
    return clamped;
  }

  function playMedia() {
    if (isYoutubeMode) {
      if (ytState.ended) {
        seekMediaTo(0, true);
        ytState.ended = false;
        ytState.hasStarted = false;
      }
      if (!ytState.ready) {
        ytState.pendingPlay = true;
      } else {
        ytState.pendingPlay = false;
      }
      if (!ytState.hasStarted) {
        showStageSpinner('Đang bắt đầu phát bài giảng…');
        panel.classList.add('is-buffering');
      }
      sendYtCommand('playVideo');
      return;
    }
    return video.play();
  }

  function pauseMedia() {
    if (isYoutubeMode) {
      ytState.pendingPlay = false;
      ytState.paused = true;
      sendYtCommand('pauseVideo');
      syncPlayState();
      return;
    }
    if (!video.paused) video.pause();
  }

  function showFeedback(text) {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackToast.textContent = text;
    feedbackToast.hidden = false;
    feedbackTimer = setTimeout(() => {
      feedbackToast.hidden = true;
    }, 850);
  }

  function showStageSpinner(text = 'Đang kết nối luồng phát bài giảng…') {
    loadingBanner.classList.remove('is-error');
    loadingBanner.hidden = false;
    loadingBanner.replaceChildren(
      mediaEl('span', { class: 'media-spinner', 'aria-hidden': 'true' }),
      mediaEl('span', { text })
    );
  }

  function showStageError(message, onRetry) {
    panel.classList.remove('is-buffering', 'is-frame-loaded');
    loadingBanner.classList.add('is-error');
    loadingBanner.hidden = false;
    loadingBanner.replaceChildren(
      mediaEl(
        'div',
        { class: 'mc-stage-error-box' },
        mediaEl('p', {
          class: 'mc-stage-error-msg',
          role: 'alert',
          text: message
        }),
        mediaEl('button', {
          type: 'button',
          class: 'media-toolbar-btn mc-stage-retry-btn',
          text: 'Thử tải lại',
          onclick: e => {
            e.stopPropagation();
            if (typeof onRetry === 'function') onRetry();
          }
        })
      )
    );
  }

  function clearLoadingOverlay() {
    loadingBanner.hidden = true;
    loadingBanner.classList.remove('is-error');
    panel.classList.remove('is-buffering');
    panel.classList.add('is-frame-loaded');
  }

  function revealControls({ transient = true, delayMs = 2600 } = {}) {
    if (idleTimer) clearTimeout(idleTimer);
    panel.classList.add('is-controls-visible');
    if (transient && !isMediaPaused() && !settingsOpen && !isScrubbing && !isHoveringControls) {
      idleTimer = setTimeout(() => {
        if (!isMediaPaused() && !settingsOpen && !isScrubbing && !isHoveringControls) {
          panel.classList.remove('is-controls-visible');
        }
      }, delayMs);
    }
  }

  function syncCaptionTranslateButtons() {
    for (const item of captionTranslateButtons) {
      const active = selectedCaptionKey === item.key;
      item.node.classList.toggle('is-active', active);
      item.node.setAttribute('aria-checked', String(active));
      if (active) item.checkSlot.replaceChildren(mediaIcon('check'));
      else item.checkSlot.replaceChildren();
    }
  }

  function syncCaptionFontSizeUi() {
    for (const item of captionFontButtons) {
      const active = item.opt.value === captionFontSize;
      item.node.classList.toggle('is-active', active);
      item.node.setAttribute('aria-checked', String(active));
      if (active) item.checkSlot.replaceChildren(mediaIcon('check'));
      else item.checkSlot.replaceChildren();
    }
  }

  function buildCaptionRadioItem({ key, label, onSelect }) {
    const active = selectedCaptionKey === key;
    const checkSlot = mediaEl('span', { class: 'gdv-speed-check' }, active ? mediaIcon('check') : null);
    return mediaEl(
      'button',
      {
        type: 'button',
        class: `gdv-settings-item${active ? ' is-active' : ''}`,
        role: 'menuitemradio',
        'aria-checked': String(active),
        onclick: e => {
          e.stopPropagation();
          onSelect();
          setSettingsOpen(false);
        }
      },
      checkSlot,
      mediaEl('span', { class: 'gdv-settings-item-label', text: label })
    );
  }

  function renderCaptionsMenuList() {
    const hasRealYtTracks = Array.isArray(ytCaptionTracks) && ytCaptionTracks.length > 0;
    captionsOptionsActionBtn.hidden = !isYoutubeMode || (ytCaptionsKnown && !hasRealYtTracks);
    syncCaptionTranslateButtons();
    const items = [
      buildCaptionRadioItem({
        key: 'off',
        label: 'Tắt',
        onSelect: () => selectCaptionOff()
      })
    ];
    if (isYoutubeMode) {
      if (hasRealYtTracks) {
        ytCaptionTracks.forEach((track, idx) => {
          const trackLabel = formatYoutubeCaptionTrackLabel(track);
          items.push(
            buildCaptionRadioItem({
              key: `track:${idx}`,
              label: trackLabel,
              onSelect: () =>
                applyCaptionSelection({
                  key: `track:${idx}`,
                  summary: trackLabel,
                  feedback: `Phụ đề: ${trackLabel}`,
                  track
                })
            })
          );
        });
        items.push(
          mediaEl(
            'button',
            {
              type: 'button',
              class: 'gdv-settings-nav-row is-sub-aligned',
              role: 'menuitem',
              onclick: e => {
                e.stopPropagation();
                switchSettingsSubView('caption-translate');
              }
            },
            mediaEl(
              'span',
              { class: 'gdv-settings-row-lead' },
              mediaEl('span', { class: 'gdv-speed-check', 'aria-hidden': 'true' }),
              mediaEl('span', { class: 'gdv-settings-row-label', text: 'Dịch tự động' })
            ),
            mediaEl('span', { class: 'gdv-settings-row-right' }, mediaIcon('chevronRight'))
          )
        );
      } else if (ytCaptionsKnown) {
        items.push(mediaEl('div', { class: 'gdv-settings-empty-note', text: 'Video này chưa có phụ đề' }));
      } else {
        items.push(
          buildCaptionRadioItem({
            key: 'default',
            label: 'Tự động (theo video)',
            onSelect: () =>
              applyCaptionSelection({
                key: 'default',
                summary: 'Tự động',
                feedback: 'Đã bật phụ đề',
                track: null
              })
          })
        );
      }
    } else {
      const tracks = video.textTracks;
      let trackCount = 0;
      if (tracks && typeof tracks.length === 'number') {
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i];
          if (!t || (t.kind !== 'subtitles' && t.kind !== 'captions')) continue;
          const idx = i;
          const label = String(t.label || t.language || `Phụ đề ${trackCount + 1}`).trim();
          trackCount++;
          items.push(
            buildCaptionRadioItem({
              key: `native:${idx}`,
              label,
              onSelect: () =>
                applyCaptionSelection({
                  key: `native:${idx}`,
                  summary: label,
                  feedback: `Phụ đề: ${label}`,
                  textTrackIndex: idx
                })
            })
          );
        }
      }
      if (trackCount === 0) {
        items.push(mediaEl('div', { class: 'gdv-settings-empty-note', text: 'Video chưa có phụ đề' }));
      }
    }
    captionsList.replaceChildren(...items);
  }

  function pickPreferredYoutubeCaptionTrack() {
    if (selectedCaptionTrack && typeof selectedCaptionTrack === 'object') {
      return selectedCaptionTrack;
    }
    if (Array.isArray(ytCaptionTracks) && ytCaptionTracks.length > 0) {
      const viTrack = ytCaptionTracks.find(
        t => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('vi')
      );
      if (viTrack) return viTrack;
      return ytCaptionTracks[0];
    }
    return { languageCode: 'vi' };
  }

  function probeYoutubeCaptionsModule() {
    if (!isYoutubeMode || !ytState.ready || ytCaptionsProbed) return;
    ytCaptionsProbed = true;
    sendYtCommand('loadModule', ['captions']);
    if (!captionsEnabled) {
      sendYtCommand('setOption', ['captions', 'track', {}]);
    }
  }

  function applyYoutubeCaptionsState(enabled) {
    if (ytCaptionTimer) {
      clearTimeout(ytCaptionTimer);
      ytCaptionTimer = null;
    }
    if (enabled) {
      const hasTracklist = Array.isArray(ytCaptionTracks) && ytCaptionTracks.length > 0;
      if (selectedCaptionKey === 'default' && !hasTracklist) {
        pendingAutoCaption = true;
        ytCaptionsProbed = true;
        sendYtCommand('loadModule', ['captions']);
        sendYtCommand('setOption', ['captions', 'fontSize', captionFontSize]);
        sendYtCommand('setOption', ['captions', 'track', { languageCode: 'vi' }]);
        sendYtCommand('setOption', ['captions', 'reload', true]);
        return;
      }
      pendingAutoCaption = false;
      ytCaptionsProbed = true;
      const targetTrack = pickPreferredYoutubeCaptionTrack();
      sendYtCommand('loadModule', ['captions']);
      sendYtCommand('setOption', ['captions', 'fontSize', captionFontSize]);
      if (targetTrack) {
        sendYtCommand('setOption', ['captions', 'track', targetTrack]);
        sendYtCommand('setOption', ['captions', 'reload', true]);
      }
      ytCaptionTimer = setTimeout(() => {
        ytCaptionTimer = null;
        if (!disposed && isYoutubeMode && captionsEnabled) {
          sendYtCommand('setOption', ['captions', 'fontSize', captionFontSize]);
          const delayedTrack = pickPreferredYoutubeCaptionTrack();
          if (delayedTrack) {
            sendYtCommand('setOption', ['captions', 'track', delayedTrack]);
          }
        }
      }, 250);
    } else {
      pendingAutoCaption = false;
      sendYtCommand('setOption', ['captions', 'track', {}]);
      if (!ytCaptionsProbed) {
        sendYtCommand('unloadModule', ['captions']);
      }
    }
  }

  function applyCaptionSelection(selection) {
    captionsEnabled = true;
    selectedCaptionKey = selection.key;
    selectedCaptionTrack = selection.track || null;
    lastActiveCaptionSelection = selection;
    summaryCaptionsVal.textContent = selection.summary;
    renderCaptionsMenuList();
    revealControls();
    if (isYoutubeMode) {
      applyYoutubeCaptionsState(true);
    } else {
      const tracks = video.textTracks;
      if (tracks && typeof tracks.length === 'number') {
        for (let i = 0; i < tracks.length; i++) {
          const track = tracks[i];
          if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
          track.mode = i === selection.textTrackIndex ? 'showing' : 'hidden';
        }
      }
    }
    if (selection.feedback) {
      showFeedback(selection.feedback);
    }
  }

  function selectCaptionOff({ silent = false } = {}) {
    captionsEnabled = false;
    pendingAutoCaption = false;
    selectedCaptionKey = 'off';
    selectedCaptionTrack = null;
    summaryCaptionsVal.textContent =
      isYoutubeMode && ytCaptionsKnown && (!Array.isArray(ytCaptionTracks) || ytCaptionTracks.length === 0)
        ? 'Không có'
        : 'Tắt';
    renderCaptionsMenuList();
    if (isYoutubeMode) {
      applyYoutubeCaptionsState(false);
    } else {
      const tracks = video.textTracks;
      if (tracks && typeof tracks.length === 'number') {
        for (let i = 0; i < tracks.length; i++) {
          const track = tracks[i];
          if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
          track.mode = 'hidden';
        }
      }
    }
    if (!silent) {
      revealControls();
      showFeedback('Đã tắt phụ đề');
    }
  }

  function setCaptionFontSize(nextSize, labelText = '') {
    captionFontSize = nextSize;
    syncCaptionFontSizeUi();
    if (isYoutubeMode) {
      if (captionsEnabled) sendYtCommand('loadModule', ['captions']);
      sendYtCommand('setOption', ['captions', 'fontSize', nextSize]);
    }
    if (labelText) {
      showFeedback(`Cỡ chữ phụ đề: ${labelText}`);
    }
  }

  function toggleCaptions() {
    revealControls();
    if (captionsEnabled) {
      selectCaptionOff();
      return;
    }
    if (isYoutubeMode) {
      if (ytCaptionsKnown && (!Array.isArray(ytCaptionTracks) || ytCaptionTracks.length === 0)) {
        showFeedback('Video này chưa có phụ đề');
        return;
      }
      if (lastActiveCaptionSelection) {
        applyCaptionSelection(lastActiveCaptionSelection);
        return;
      }
      if (Array.isArray(ytCaptionTracks) && ytCaptionTracks.length > 0) {
        const viIdx = ytCaptionTracks.findIndex(
          t => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('vi')
        );
        const idx = viIdx >= 0 ? viIdx : 0;
        const trackLabel = formatYoutubeCaptionTrackLabel(ytCaptionTracks[idx]);
        applyCaptionSelection({
          key: `track:${idx}`,
          summary: trackLabel,
          feedback: `Phụ đề: ${trackLabel}`,
          track: ytCaptionTracks[idx]
        });
        return;
      }
      applyCaptionSelection({
        key: 'default',
        summary: 'Tự động',
        feedback: 'Đã bật phụ đề',
        track: null
      });
      return;
    }
    const tracks = video.textTracks;
    let firstIdx = -1;
    let firstLabel = '';
    if (tracks && typeof tracks.length === 'number') {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
        firstIdx = i;
        firstLabel = String(track.label || track.language || 'Phụ đề').trim();
        break;
      }
    }
    if (firstIdx < 0) {
      showFeedback('Video này chưa có phụ đề');
      return;
    }
    applyCaptionSelection({
      key: `native:${firstIdx}`,
      summary: firstLabel,
      feedback: `Phụ đề: ${firstLabel}`,
      textTrackIndex: firstIdx
    });
  }

  function setSettingsOpen(nextOpen) {
    settingsOpen = Boolean(nextOpen);
    if (settingsOpen) {
      switchSettingsSubView('root');
    }
    settingsMenu.hidden = !settingsOpen;
    panel.classList.toggle('is-settings-open', settingsOpen);
    settingsBtn.setAttribute('aria-expanded', String(settingsOpen));
    revealControls({ transient: !settingsOpen });
  }

  function syncSpeedUi(rate) {
    currentSpeed = rate;
    const rateLabel = rate === 1 ? 'Chuẩn (1x)' : `${rate}x`;
    summarySpeedVal.textContent = rateLabel;
    speedBadge.textContent = `${rate}x`;
    speedBadge.hidden = rate === 1;
    for (const item of speedButtons) {
      const active = item.rate === rate;
      item.node.classList.toggle('is-active', active);
      item.node.setAttribute('aria-checked', String(active));
      if (active) item.checkSlot.replaceChildren(mediaIcon('check'));
      else item.checkSlot.replaceChildren();
    }
    return rateLabel;
  }

  function setPlaybackRate(rate) {
    const rateLabel = syncSpeedUi(rate);
    if (isYoutubeMode) {
      sendYtCommand('setPlaybackRate', [rate]);
    } else {
      video.playbackRate = rate;
    }
    showFeedback(`Tốc độ ${rateLabel}`);
  }

  function syncYoutubeQualityAvailability(ytMode) {
    for (const item of qualityButtons) {
      if (item.tier.id !== 'auto') {
        item.node.hidden = Boolean(ytMode);
      }
    }
  }

  function syncQualityLabels() {
    const autoItem = qualityButtons.find(q => q.tier.id === 'auto');
    if (autoItem) {
      const suffix = detectedQualityLabel && detectedQualityLabel !== 'Tự động' ? ` (${detectedQualityLabel})` : '';
      autoItem.labelSpan.textContent = `Tự động${suffix}`;
    }
    const chosenTier = VIDEO_QUALITY_TIERS.find(t => t.id === currentQualityId) || VIDEO_QUALITY_TIERS[0];
    summaryQualityVal.textContent = chosenTier.shortLabel;
  }

  function setVideoQuality(qualityId, { silent = false } = {}) {
    currentQualityId = isYoutubeMode ? 'auto' : qualityId;
    const chosenTier = VIDEO_QUALITY_TIERS.find(t => t.id === currentQualityId) || VIDEO_QUALITY_TIERS[0];
    video.classList.remove('is-quality-720', 'is-quality-480');
    if (!isYoutubeMode && chosenTier.filterClass) {
      video.classList.add(chosenTier.filterClass);
    }
    for (const item of qualityButtons) {
      const active = item.tier.id === chosenTier.id;
      item.node.classList.toggle('is-active', active);
      item.node.setAttribute('aria-checked', String(active));
      if (active) item.checkSlot.replaceChildren(mediaIcon('check'));
      else item.checkSlot.replaceChildren();
    }
    syncQualityLabels();
    if (!silent) {
      const autoLabel =
        detectedQualityLabel && detectedQualityLabel !== 'Tự động' ? `Tự động (${detectedQualityLabel})` : 'Tự động';
      showFeedback(`Chất lượng ${chosenTier.id === 'auto' ? autoLabel : chosenTier.shortLabel}`);
    }
  }

  function syncPlayState() {
    const paused = isMediaPaused();
    panel.classList.toggle('is-paused', paused);
    const label = paused ? 'Phát video' : 'Tạm dừng video';
    playBtn.setAttribute('aria-label', label);
    playBtn.title = paused ? 'Phát (Phím cách / K)' : 'Tạm dừng (Phím cách / K)';
    playIconSlot.replaceChildren(mediaIcon(paused ? 'play' : 'pause'));
    centerPlayBtn.hidden = !paused;
    revealControls({ transient: !paused });
  }

  function syncVolumeUi() {
    const muted = isMediaMuted();
    const vol = getMediaVolume();
    const effVol = muted ? 0 : vol;
    volumeInput.value = String(Math.round(effVol * 100));
    drawVolumeCanvas(volumeCanvas, vol, muted);
    const iconName = effVol === 0 ? 'volumeMute' : effVol < 0.5 ? 'volumeLow' : 'volumeHigh';
    volumeIconSlot.replaceChildren(mediaIcon(iconName));
    muteBtn.setAttribute('aria-label', muted ? 'Bật tiếng' : 'Tắt tiếng');
    muteBtn.title = muted ? 'Bật tiếng (M)' : 'Tắt tiếng (M)';
  }

  function syncTimelineUi() {
    const dur = getMediaDuration();
    const cur = getMediaCurrentTime();
    timeDisplay.textContent = `${formatVideoTime(cur)} / ${formatVideoTime(dur)}`;
    if (!isScrubbing) {
      scrubInput.value = dur > 0 ? String(Math.round((cur / dur) * 1000)) : '0';
    }
    drawTimelineCanvas(timelineCanvas, dur, cur, getMediaBufferedRanges());
  }

  let theaterEscHandler = null;
  function setTheaterFallback(expanded) {
    panel.classList.toggle('is-theater', Boolean(expanded));
    syncTheaterBodyLock();
    syncFullscreenUi();
    if (expanded && !theaterEscHandler && typeof document !== 'undefined') {
      theaterEscHandler = ev => {
        if (!panel.isConnected) {
          setTheaterFallback(false);
          return;
        }
        if (ev.key === 'Escape' && panel.classList.contains('is-theater') && panel.classList.contains('is-inline')) {
          ev.preventDefault();
          ev.stopPropagation();
          setTheaterFallback(false);
        }
      };
      document.addEventListener('keydown', theaterEscHandler, true);
    } else if (!expanded && theaterEscHandler && typeof document !== 'undefined') {
      document.removeEventListener('keydown', theaterEscHandler, true);
      theaterEscHandler = null;
    }
  }

  function syncFullscreenUi() {
    const isExpanded =
      (typeof document !== 'undefined' && document.fullscreenElement === panel) ||
      panel.classList.contains('is-theater');
    const label = isExpanded ? 'Thoát toàn màn hình' : 'Toàn màn hình';
    fullscreenBtn.setAttribute('aria-label', label);
    fullscreenBtn.setAttribute('aria-pressed', String(isExpanded));
    fullscreenBtn.title = isExpanded ? 'Thoát toàn màn hình (F)' : 'Toàn màn hình (F)';
    fullscreenIconSlot.replaceChildren(mediaIcon(isExpanded ? 'fullscreenExit' : 'fullscreenEnter'));
  }

  async function togglePlayPause() {
    revealControls();
    if (isYoutubeMode) {
      if (ytState.errorCode !== null) {
        await mountStream({ resume: true });
        return;
      }
      if (isMediaPaused()) {
        playMedia();
      } else {
        pauseMedia();
      }
      return;
    }
    if (video.error) {
      await mountStream({ resume: true });
      return;
    }
    if (video.paused || video.ended) {
      try {
        await video.play();
      } catch {}
    } else {
      video.pause();
    }
  }

  function seekRelative(deltaSec) {
    const dur = getMediaDuration();
    const cur = getMediaCurrentTime();
    const next = Math.max(0, dur > 0 ? Math.min(dur, cur + deltaSec) : Math.max(0, cur + deltaSec));
    seekMediaTo(next, true);
    syncTimelineUi();
    revealControls();
    showFeedback(deltaSec > 0 ? `+${deltaSec} giây` : `${deltaSec} giây`);
  }

  function toggleMute() {
    if (isYoutubeMode) {
      if (ytState.muted || ytState.volume === 0) {
        ytState.muted = false;
        sendYtCommand('unMute');
        if (ytState.volume === 0) {
          ytState.volume = 0.7;
          sendYtCommand('setVolume', [70]);
        }
        showFeedback('Đã bật tiếng');
      } else {
        ytState.muted = true;
        sendYtCommand('mute');
        showFeedback('Đã tắt tiếng');
      }
      syncVolumeUi();
      revealControls();
      return;
    }
    if (video.muted || video.volume === 0) {
      video.muted = false;
      if (video.volume === 0) video.volume = 0.7;
      showFeedback('Đã bật tiếng');
    } else {
      video.muted = true;
      showFeedback('Đã tắt tiếng');
    }
    syncVolumeUi();
    revealControls();
  }

  async function toggleNativeFullscreen() {
    if (panel.classList.contains('is-theater')) {
      setTheaterFallback(false);
      return;
    }
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement === panel) {
        await document.exitFullscreen();
        return;
      }
      if (typeof panel.requestFullscreen === 'function') {
        await panel.requestFullscreen();
        return;
      }
      if (!isYoutubeMode && typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
        return;
      }
    } catch {}
    setTheaterFallback(true);
  }

  scrubInput.addEventListener('pointerdown', () => {
    isScrubbing = true;
    revealControls({ transient: false });
  });
  scrubInput.addEventListener('input', () => {
    const dur = getMediaDuration();
    if (dur > 0) {
      const target = (Number(scrubInput.value) / 1000) * dur;
      seekMediaTo(target, false);
      timeDisplay.textContent = `${formatVideoTime(target)} / ${formatVideoTime(dur)}`;
      drawTimelineCanvas(timelineCanvas, dur, target, getMediaBufferedRanges());
    }
  });
  const endScrub = () => {
    if (!isScrubbing) return;
    if (isYoutubeMode) {
      const dur = getMediaDuration();
      if (dur > 0) {
        const target = (Number(scrubInput.value) / 1000) * dur;
        seekMediaTo(target, true);
      }
    }
    isScrubbing = false;
    revealControls();
  };
  scrubInput.addEventListener('change', endScrub);
  scrubInput.addEventListener('pointerup', endScrub);
  scrubInput.addEventListener('pointercancel', endScrub);
  scrubInput.addEventListener('blur', endScrub);

  volumeInput.addEventListener('input', () => {
    const nextVol = Math.max(0, Math.min(1, Number(volumeInput.value) / 100));
    if (isYoutubeMode) {
      ytState.volume = nextVol;
      ytState.muted = nextVol === 0;
      sendYtCommand('setVolume', [Math.round(nextVol * 100)]);
      sendYtCommand(nextVol === 0 ? 'mute' : 'unMute');
      syncVolumeUi();
      revealControls();
      return;
    }
    video.volume = nextVol;
    video.muted = nextVol === 0;
    syncVolumeUi();
    revealControls();
  });

  video.addEventListener('click', e => {
    e.stopPropagation();
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    togglePlayPause();
  });
  video.addEventListener('dblclick', e => {
    e.stopPropagation();
    toggleNativeFullscreen();
  });
  video.addEventListener('webkitendfullscreen', () => {
    syncPlayState();
    syncFullscreenUi();
    revealControls();
  });
  video.addEventListener('play', syncPlayState);
  video.addEventListener('pause', () => {
    panel.classList.remove('is-buffering');
    if (!loadingBanner.classList.contains('is-error')) {
      loadingBanner.hidden = true;
    }
    syncPlayState();
  });
  video.addEventListener('ended', () => {
    panel.classList.remove('is-buffering');
    if (!loadingBanner.classList.contains('is-error')) {
      loadingBanner.hidden = true;
    }
    syncPlayState();
  });
  video.addEventListener('timeupdate', syncTimelineUi);
  video.addEventListener('progress', syncTimelineUi);
  video.addEventListener('durationchange', syncTimelineUi);
  video.addEventListener('waiting', () => {
    if (!video.getAttribute('src') || video.paused) return;
    showStageSpinner('Đang đệm bài giảng…');
    panel.classList.add('is-buffering');
  });
  video.addEventListener('loadeddata', clearLoadingOverlay);
  video.addEventListener('canplay', clearLoadingOverlay);
  video.addEventListener('playing', () => {
    clearLoadingOverlay();
    syncPlayState();
  });
  video.addEventListener('loadedmetadata', () => {
    clearLoadingOverlay();
    video.playbackRate = currentSpeed;
    if (pendingResumeTime > 0 && Number.isFinite(video.duration) && pendingResumeTime < video.duration) {
      try {
        video.currentTime = pendingResumeTime;
      } catch {}
    }
    pendingResumeTime = 0;
    if (video.videoHeight > 0) {
      const qLabel =
        video.videoHeight >= 2160
          ? '4K'
          : video.videoHeight >= 1080
            ? '1080p'
            : video.videoHeight >= 720
              ? '720p'
              : video.videoHeight >= 480
                ? '480p'
                : `${video.videoHeight}p`;
      detectedQualityLabel = qLabel;
      syncQualityLabels();
    }
    syncTimelineUi();
  });
  video.addEventListener('error', () => {
    if (disposed || !panel.isConnected || !video.getAttribute('src')) return;
    const errCode = video.error?.code;
    if (errCode === 1 && !video.getAttribute('src')) return;
    const msg =
      errCode === 2
        ? 'Kết nối mạng bị gián đoạn khi tải video. Vui lòng kiểm tra mạng và bấm Thử tải lại.'
        : errCode === 3
          ? 'Không thể giải mã khung hình video trên thiết bị này. Bấm Thử tải lại để phát tiếp.'
          : 'Luồng video bị gián đoạn hoặc liên kết vừa hết hạn. Bấm Thử tải lại để tiếp tục xem.';
    showStageError(msg, () => mountStream({ resume: true }));
  });

  stage.addEventListener('pointermove', () => revealControls());
  stage.addEventListener('pointerleave', () => {
    isHoveringControls = false;
    if (!isMediaPaused() && !settingsOpen && !isScrubbing) {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!isMediaPaused() && !settingsOpen && !isScrubbing && !isHoveringControls) {
          panel.classList.remove('is-controls-visible');
        }
      }, 600);
    }
  });

  panel.addEventListener('keydown', ev => {
    if (ev.defaultPrevented || ev.target?.matches?.('input,textarea,select')) return;
    if (ev.key === 'Escape' && settingsOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      setSettingsOpen(false);
      return;
    }
    if (ev.key === ' ' || ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      togglePlayPause();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      seekRelative(-5);
    } else if (ev.key.toLowerCase() === 'j') {
      ev.preventDefault();
      seekRelative(-10);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      seekRelative(5);
    } else if (ev.key.toLowerCase() === 'l') {
      ev.preventDefault();
      seekRelative(10);
    } else if (ev.key.toLowerCase() === 'm') {
      ev.preventDefault();
      toggleMute();
    } else if (ev.key.toLowerCase() === 'c') {
      ev.preventDefault();
      toggleCaptions();
    } else if (ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      toggleNativeFullscreen();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      const nextVol = Math.min(1, getMediaVolume() + 0.1);
      if (isYoutubeMode) {
        ytState.muted = false;
        ytState.volume = nextVol;
        sendYtCommand('unMute');
        sendYtCommand('setVolume', [Math.round(nextVol * 100)]);
      } else {
        video.muted = false;
        video.volume = nextVol;
      }
      syncVolumeUi();
      showFeedback(`Âm lượng ${Math.round(getMediaVolume() * 100)}%`);
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      const nextVol = Math.max(0, getMediaVolume() - 0.1);
      if (isYoutubeMode) {
        ytState.volume = nextVol;
        ytState.muted = nextVol === 0;
        sendYtCommand('setVolume', [Math.round(nextVol * 100)]);
        if (nextVol === 0) sendYtCommand('mute');
      } else {
        video.volume = nextVol;
        video.muted = nextVol === 0;
      }
      syncVolumeUi();
      showFeedback(`Âm lượng ${Math.round(getMediaVolume() * 100)}%`);
    } else if (/^[0-9]$/.test(ev.key) && getMediaDuration() > 0) {
      ev.preventDefault();
      const target = (Number(ev.key) / 10) * getMediaDuration();
      seekMediaTo(target, true);
      syncTimelineUi();
      revealControls();
    }
  });

  function applyYtPlayerState(nextState) {
    if (typeof nextState !== 'number' || !Number.isFinite(nextState) || nextState === ytState.playerState) return;
    ytState.playerState = nextState;
    let isFirstStart = false;
    if (nextState === 1) {
      isFirstStart = !ytState.hasStarted;
      ytState.hasStarted = true;
      ytState.paused = false;
      ytState.ended = false;
      panel.classList.remove('is-yt-standby');
      clearLoadingOverlay();
    } else if (nextState === 2) {
      ytState.paused = true;
      ytState.ended = false;
      panel.classList.remove('is-buffering');
      if (!loadingBanner.classList.contains('is-error')) loadingBanner.hidden = true;
    } else if (nextState === 0) {
      ytState.hasStarted = false;
      ytState.paused = true;
      ytState.ended = true;
      panel.classList.add('is-yt-standby');
      panel.classList.remove('is-buffering');
      if (!loadingBanner.classList.contains('is-error')) loadingBanner.hidden = true;
    } else if (nextState === 3) {
      if (!ytState.paused || ytState.pendingPlay || !ytState.hasStarted) {
        showStageSpinner('Đang đệm bài giảng…');
        panel.classList.add('is-buffering');
      }
    } else if (nextState === -1 || nextState === 5) {
      ytState.paused = true;
      ytState.ended = false;
      clearLoadingOverlay();
    }
    syncPlayState();
    if (isFirstStart) {
      probeYoutubeCaptionsModule();
      revealControls({ transient: true, delayMs: 4200 });
    }
  }

  function cleanupYoutubeSession() {
    stopYtHandshake();
    if (ytCaptionTimer) {
      clearTimeout(ytCaptionTimer);
      ytCaptionTimer = null;
    }
    if (ytMessageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', ytMessageListener);
    }
    ytMessageListener = null;
    if (ytFrame) {
      try {
        ytFrame.src = 'about:blank';
        ytFrame.remove();
      } catch {}
      ytFrame = null;
    }
    isYoutubeMode = false;
    isHoveringControls = false;
    captionsEnabled = false;
    selectedCaptionKey = 'off';
    selectedCaptionTrack = null;
    captionFontSize = 0;
    lastActiveCaptionSelection = null;
    ytCaptionTracks = [];
    ytCaptionsKnown = false;
    ytApiInfo = {};
    ytCaptionsProbed = false;
    pendingAutoCaption = false;
    summaryCaptionsVal.textContent = 'Tắt';
    syncCaptionFontSizeUi();
    renderCaptionsMenuList();
    ytSurface.hidden = true;
    ytPoster.hidden = true;
    ytPoster.removeAttribute('src');
    panel.classList.remove('is-youtube-mode', 'is-yt-standby');
    syncYoutubeQualityAvailability(false);
    Object.assign(ytState, {
      ready: false,
      hasStarted: false,
      paused: true,
      ended: false,
      playerState: -1,
      duration: 0,
      currentTime: 0,
      loadedFraction: 0,
      volume: 1,
      muted: false,
      pendingPlay: false,
      errorCode: null
    });
  }

  function handleYtMessage(ev) {
    if (disposed || !isYoutubeMode || !ytFrame) return;
    if (ev.origin !== 'https://www.youtube-nocookie.com' && ev.origin !== 'https://www.youtube.com') return;
    if (ytFrame.contentWindow && ev.source !== ytFrame.contentWindow) return;
    let msg = null;
    try {
      msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const evName = msg.event;
    if (
      evName !== 'onReady' &&
      evName !== 'initialDelivery' &&
      evName !== 'infoDelivery' &&
      evName !== 'apiInfoDelivery' &&
      evName !== 'onStateChange' &&
      evName !== 'onPlaybackRateChange' &&
      evName !== 'onApiChange' &&
      evName !== 'onError'
    ) {
      return;
    }
    const wasReady = ytState.ready;
    ytState.ready = true;
    stopYtHandshake();
    clearLoadingOverlay();

    if (evName === 'apiInfoDelivery') {
      if (msg.info && typeof msg.info === 'object') {
        for (const [k, v] of Object.entries(msg.info)) {
          if (k === 'captions' && v && typeof v === 'object') {
            ytApiInfo.captions = { ...(ytApiInfo.captions || {}), ...v };
          } else {
            ytApiInfo[k] = v;
          }
        }
        const apiTracklist = Array.isArray(ytApiInfo.captions?.tracklist) ? ytApiInfo.captions.tracklist : null;
        if (apiTracklist) {
          ytCaptionTracks = apiTracklist;
          ytCaptionsKnown = true;
          if (pendingAutoCaption) {
            pendingAutoCaption = false;
            if (ytCaptionTracks.length > 0) {
              const viIdx = ytCaptionTracks.findIndex(
                t => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('vi')
              );
              const idx = viIdx >= 0 ? viIdx : 0;
              const trackLabel = formatYoutubeCaptionTrackLabel(ytCaptionTracks[idx]);
              applyCaptionSelection({
                key: `track:${idx}`,
                summary: trackLabel,
                feedback: `Phụ đề: ${trackLabel}`,
                track: ytCaptionTracks[idx]
              });
            } else {
              selectCaptionOff({ silent: true });
              showFeedback('Video này chưa có phụ đề');
            }
          } else if (!captionsEnabled) {
            summaryCaptionsVal.textContent = ytCaptionTracks.length > 0 ? 'Tắt' : 'Không có';
            if (ytApiInfo.captions?.track && ytApiInfo.captions.track.languageCode) {
              sendYtCommand('setOption', ['captions', 'track', {}]);
            }
          }
          renderCaptionsMenuList();
        }
      }
      return;
    }

    if (evName === 'onError') {
      const code = Number(msg.info);
      ytState.errorCode = code;
      const errText =
        code === 100
          ? 'Video bài giảng không tồn tại hoặc đã bị gỡ khỏi YouTube.'
          : code === 101 || code === 150
            ? 'Video YouTube hiện chưa bật quyền nhúng phát trên trang web.'
            : 'Không thể phát video YouTube lúc này. Vui lòng bấm Thử tải lại.';
      showStageError(errText, () => mountStream({ resume: true }));
      return;
    }

    if (evName === 'onStateChange') {
      if (typeof msg.info === 'number' && Number.isFinite(msg.info)) {
        applyYtPlayerState(msg.info);
      }
      return;
    }

    if (evName === 'onPlaybackRateChange') {
      if (typeof msg.info === 'number' && VIDEO_PLAYBACK_SPEEDS.includes(msg.info)) syncSpeedUi(msg.info);
      return;
    }

    if (evName === 'onApiChange') {
      if (captionsEnabled) {
        applyYoutubeCaptionsState(true);
      } else if (ytCaptionsProbed) {
        sendYtCommand('setOption', ['captions', 'track', {}]);
      }
      return;
    }

    const info = msg.info && typeof msg.info === 'object' ? msg.info : null;
    if (info) {
      if (typeof info.duration === 'number' && Number.isFinite(info.duration) && info.duration > 0) {
        ytState.duration = info.duration;
      }
      if (!isScrubbing && typeof info.currentTime === 'number' && Number.isFinite(info.currentTime) && info.currentTime >= 0) {
        ytState.currentTime = info.currentTime;
      }
      if (typeof info.videoLoadedFraction === 'number' && Number.isFinite(info.videoLoadedFraction) && info.videoLoadedFraction >= 0) {
        ytState.loadedFraction = Math.max(0, Math.min(1, info.videoLoadedFraction));
      }
      if (typeof info.volume === 'number' && Number.isFinite(info.volume)) {
        ytState.volume = Math.max(0, Math.min(1, info.volume / 100));
      }
      if (typeof info.muted === 'boolean') {
        ytState.muted = info.muted;
      }
      const incomingTracklist = Array.isArray(info?.captions?.tracklist)
        ? info.captions.tracklist
        : Array.isArray(info?.tracklist)
          ? info.tracklist
          : null;
      if (incomingTracklist) {
        ytCaptionTracks = incomingTracklist;
        ytCaptionsKnown = true;
        if (!captionsEnabled && selectedCaptionKey === 'off') {
          summaryCaptionsVal.textContent = ytCaptionTracks.length > 0 ? 'Tắt' : 'Không có';
        }
        renderCaptionsMenuList();
      }
      if (typeof info.playbackQuality === 'string') {
        const mapped = mapYoutubeQualityLabel(info.playbackQuality);
        if (mapped && mapped !== detectedQualityLabel) {
          detectedQualityLabel = mapped;
          syncQualityLabels();
        }
      }
      if (wasReady && typeof info.playbackRate === 'number' && VIDEO_PLAYBACK_SPEEDS.includes(info.playbackRate)) {
        syncSpeedUi(info.playbackRate);
      }
      if (typeof info.playerState === 'number' && Number.isFinite(info.playerState)) {
        applyYtPlayerState(info.playerState);
      }
      syncVolumeUi();
      syncTimelineUi();
    }

    if (!wasReady) {
      if (pendingResumeTime > 0) {
        seekMediaTo(pendingResumeTime, true);
        pendingResumeTime = 0;
      }
      if (currentSpeed !== 1) {
        sendYtCommand('setPlaybackRate', [currentSpeed]);
      }
      if (captionsEnabled) {
        applyYoutubeCaptionsState(true);
      }
      if (ytState.pendingPlay) {
        ytState.pendingPlay = false;
        sendYtCommand('playVideo');
      }
    }
  }

  const onDocPointerDown = ev => {
    if (settingsOpen && !settingsAnchor.contains(ev.target)) {
      setSettingsOpen(false);
    }
  };
  const onDocFullscreenChange = () => syncFullscreenUi();
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('fullscreenchange', onDocFullscreenChange);
  }

  function disposeVideo() {
    disposed = true;
    loadGeneration++;
    if (idleTimer) clearTimeout(idleTimer);
    if (feedbackTimer) clearTimeout(feedbackTimer);
    cleanupYoutubeSession();
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {}
    panel.classList.remove('is-theater');
    setTheaterFallback(false);
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('fullscreenchange', onDocFullscreenChange);
    }
  }
  panel._mcDisposeVideo = disposeVideo;

  async function mountStream({ resume = false } = {}) {
    const gen = ++loadGeneration;
    const prevTime = getMediaCurrentTime();
    if (resume && prevTime > 1) {
      pendingResumeTime = prevTime;
    } else if (!resume) {
      pendingResumeTime = 0;
    }
    cleanupYoutubeSession();
    showStageSpinner('Đang kết nối luồng phát bài giảng…');
    panel.classList.remove('is-frame-loaded', 'is-buffering');
    if (video.getAttribute('src')) {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    }

    try {
      const resolveUrl = typeof loadStreamUrl === 'function' ? loadStreamUrl : loadPreviewUrl;
      const rawResult = typeof resolveUrl === 'function' ? await resolveUrl() : null;
      const urlHref = typeof rawResult === 'string' ? rawResult : rawResult?.url;
      if (!urlHref) throw Error('Không nhận được liên kết phát video.');
      const parsed = new URL(
        urlHref,
        typeof window !== 'undefined' ? window.location.origin : 'https://api.example.com'
      );
      const wantsYoutube = rawResult?.provider === 'youtube' || isAllowedYoutubeEmbedUrl(parsed);
      if (wantsYoutube) {
        const ytId = extractYoutubeVideoId(parsed);
        if (!ytId) {
          throw Error('Địa chỉ phát video YouTube không hợp lệ.');
        }
        const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
        const embedHref = buildCustomYoutubeEmbedUrl(parsed, originUrl);
        if (disposed || gen !== loadGeneration || !panel.isConnected) return;
        isYoutubeMode = true;
        ytCaptionTracks = Array.isArray(rawResult?.captionTracks) ? rawResult.captionTracks : [];
        ytCaptionsKnown = Boolean(rawResult?.captionsKnown);
        summaryCaptionsVal.textContent = ytCaptionsKnown && ytCaptionTracks.length === 0 ? 'Không có' : 'Tắt';
        renderCaptionsMenuList();
        panel.classList.add('is-youtube-mode', 'is-paused', 'is-yt-standby');
        panel.classList.remove('is-buffering');
        setSettingsOpen(false);
        syncYoutubeQualityAvailability(true);
        detectedQualityLabel = 'Tự động';
        setVideoQuality('auto', { silent: true });
        ytPoster.src = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
        ytPoster.hidden = false;
        ytSurface.hidden = false;
        if (typeof window !== 'undefined') {
          ytMessageListener = handleYtMessage;
          window.addEventListener('message', ytMessageListener);
        }
        const nextFrame = mediaEl('iframe', {
          class: 'yt-video-frame',
          src: embedHref,
          title: `Video bài giảng ${cleanTitle}`,
          allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen',
          allowfullscreen: true,
          referrerpolicy: 'strict-origin-when-cross-origin'
        });
        nextFrame.addEventListener('load', () => {
          if (disposed || gen !== loadGeneration) return;
          clearLoadingOverlay();
          syncPlayState();
          startYtHandshake();
        });
        ytFrame = nextFrame;
        if (typeof stage.insertBefore === 'function') {
          stage.insertBefore(nextFrame, ytSurface);
        } else {
          stage.append(nextFrame);
        }
        syncPlayState();
        syncVolumeUi();
        syncTimelineUi();
        return;
      }
      const isLoopback =
        parsed.protocol === 'http:' &&
        (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
      if (
        (!isLoopback && parsed.protocol !== 'https:') ||
        !isAllowedVideoMediaPath(parsed.pathname) ||
        !parsed.searchParams.get('ticket')
      ) {
        throw Error('Địa chỉ luồng phát video không hợp lệ.');
      }
      if (disposed || gen !== loadGeneration || !panel.isConnected) return;
      video.src = parsed.href;
      video.load();
      loadingBanner.hidden = true;
      loadingBanner.classList.remove('is-error');
      syncPlayState();
      syncVolumeUi();
      syncTimelineUi();
    } catch (err) {
      if (disposed || gen !== loadGeneration || !panel.isConnected) return;
      showStageError(
        err?.message || 'Không thể tải luồng phát video. Vui lòng bấm Làm mới.',
        () => mountStream({ resume })
      );
    }
  }

  const reloadBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn is-icon-only',
      'aria-label': 'Làm mới khung phát bài giảng',
      title: 'Làm mới khung phát bài giảng',
      onclick: () => mountStream({ resume: true })
    },
    mediaIcon('refresh')
  );

  const toolbarActions = mediaEl(
    'div',
    { class: 'media-toolbar-actions' },
    reloadBtn,
    extraActionNode || null
  );

  const cleanTitle = String(title || 'Video bài giảng').trim() || 'Video bài giảng';
  const toolbar = mediaEl(
    'div',
    { class: 'media-viewer-toolbar mc-video-studio-bar gdv-topbar' },
    mediaEl(
      'div',
      { class: 'media-toolbar-meta mc-video-studio-identity' },
      mediaEl(
        'span',
        { class: 'mc-video-type-badge', 'aria-hidden': 'true' },
        mediaEl('span', { text: 'VIDEO' })
      ),
      mediaEl('strong', { class: 'mc-media-title', text: cleanTitle, title: cleanTitle })
    ),
    toolbarActions
  );

  const playlistStrip =
    Array.isArray(playlist) && playlist.length > 1
      ? mediaEl(
          'div',
          {
            class: 'mc-video-playlist-strip',
            role: 'tablist',
            'aria-label': 'Chọn video trong danh sách'
          },
          ...playlist.map((entry, idx) =>
            mediaEl(
              'button',
              {
                type: 'button',
                role: 'tab',
                'aria-selected': String(idx === activeIndex),
                class: `mc-video-playlist-item${idx === activeIndex ? ' is-active' : ''}`,
                onclick: () => {
                  if (idx !== activeIndex && typeof onSelectPlaylist === 'function') {
                    onSelectPlaylist(idx, entry);
                  }
                }
              },
              mediaEl('span', { class: 'mc-playlist-idx', text: String(idx + 1).padStart(2, '0') }),
              mediaEl('span', { class: 'mc-playlist-name', text: entry?.name || `Video ${idx + 1}` })
            )
          )
        )
      : null;

  panel.append(...[toolbar, playlistStrip, stage].filter(Boolean));
  drawVolumeCanvas(volumeCanvas, 1, false);
  drawTimelineCanvas(timelineCanvas, 0, 0, null);
  queueMicrotask(() => {
    mountStream();
  });
  return panel;
}

export function populateDrivePreviewPanel({
  panel,
  urlHref,
  path,
  name,
  type,
  onDownload,
  onPreviewPdf,
  onReload,
  extraActionNode = null
}) {
  const fileInfo = classifyLessonFile(name, type);
  panel.classList.add('media-viewer-panel');
  panel.addEventListener('contextmenu', e => e.preventDefault());

  const loadingBanner = mediaEl(
    'div',
    { class: 'media-stage-status', role: 'status', 'aria-live': 'polite' },
    mediaEl('span', { class: 'media-spinner', 'aria-hidden': 'true' }),
    mediaEl('span', { text: 'Đang tải tài liệu…' })
  );

  const frame = mediaEl('iframe', {
    class: 'drive-preview-frame',
    src: urlHref,
    title: `Tài liệu ${name}`,
    loading: 'lazy',
    referrerPolicy: 'no-referrer',
    sandbox: 'allow-scripts allow-same-origin'
  });

  frame.addEventListener('load', () => {
    loadingBanner.hidden = true;
    panel.classList.add('is-frame-loaded');
  });

  const reloadBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn is-icon-only',
      'aria-label': 'Tải lại khung xem tài liệu',
      title: 'Tải lại khung xem tài liệu',
      onclick: () => {
        loadingBanner.hidden = false;
        panel.classList.remove('is-frame-loaded');
        if (typeof onReload === 'function') onReload();
        else frame.src = urlHref;
      }
    },
    mediaIcon('refresh')
  );

  const downloadTopBtn =
    fileInfo.kind !== 'video' && typeof onDownload === 'function'
      ? mediaEl(
          'button',
          {
            type: 'button',
            class: 'primary media-download-btn',
            'aria-label': 'Tải tài liệu về máy',
            onclick: () => onDownload(path, name, '')
          },
          mediaIcon('download'),
          mediaEl('span', { class: 'pdf-download-label', text: 'Tải về' })
        )
      : null;

  const toolbarActions = mediaEl(
    'div',
    { class: 'media-toolbar-actions' },
    extraActionNode || null,
    createTheaterToggleButton(panel, 'media-toolbar-btn', { iconOnly: true }),
    reloadBtn
  );

  if (fileInfo.kind === 'pdf' && typeof onPreviewPdf === 'function') {
    toolbarActions.append(
      mediaEl(
        'button',
        {
          type: 'button',
          class: 'media-toolbar-btn',
          onclick: () => onPreviewPdf(path, name)
        },
        mediaIcon('pdf'),
        mediaEl('span', { text: 'Bản PDF nét cao' })
      )
    );
  }

  if (downloadTopBtn) toolbarActions.append(downloadTopBtn);

  const cleanDocName = String(name || 'Tài liệu').trim() || 'Tài liệu';
  const toolbar = mediaEl(
    'div',
    { class: 'media-viewer-toolbar mc-doc-studio-bar' },
    mediaEl(
      'div',
      { class: 'media-toolbar-meta' },
      mediaEl('span', {
        class: `file-type-badge file-type-${fileInfo.kind}`,
        text: fileInfo.badge
      }),
      mediaEl('strong', { class: 'mc-media-title', text: cleanDocName, title: cleanDocName })
    ),
    toolbarActions
  );

  const stage = mediaEl(
    'div',
    { class: 'media-stage drive-stage', oncontextmenu: e => e.preventDefault() },
    loadingBanner,
    frame,
    createDrivePopoutShield()
  );

  panel.replaceChildren(toolbar, stage);
}

export function createPdfViewerControls({
  panel,
  name,
  numPages,
  onSelectPage,
  onSelectZoom,
  onDownload
}) {
  panel.classList.add('media-viewer-panel', 'pdf-viewer-panel');

  const previous = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn',
      text: 'Trang trước',
      onclick: () => onSelectPage(-1)
    }
  );
  const label = mediaEl('span', {
    class: 'pdf-page-indicator',
    role: 'status',
    'aria-live': 'polite',
    text: `Trang 1 / ${numPages}`
  });
  const next = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn',
      text: 'Trang sau',
      onclick: () => onSelectPage(1)
    }
  );

  const zoomOutBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn pdf-zoom-btn',
      'aria-label': 'Thu nhỏ trang PDF',
      title: 'Thu nhỏ',
      onclick: () => onSelectZoom(-1)
    },
    mediaIcon('zoomOut')
  );
  const zoomResetBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn pdf-zoom-label',
      'aria-label': 'Đặt lại tỷ lệ thu phóng 100%',
      title: 'Đặt lại 100%',
      text: '100%',
      onclick: () => onSelectZoom(0)
    }
  );
  const zoomInBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'media-toolbar-btn pdf-zoom-btn',
      'aria-label': 'Phóng to trang PDF',
      title: 'Phóng to',
      onclick: () => onSelectZoom(1)
    },
    mediaIcon('zoomIn')
  );

  const downloadBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'primary media-download-btn',
      onclick: () => onDownload()
    },
    mediaIcon('download'),
    mediaEl('span', { text: 'Tải về máy' })
  );

  const toolbar = mediaEl(
    'div',
    { class: 'media-viewer-toolbar pdf-toolbar' },
    mediaEl(
      'div',
      { class: 'actions pdf-nav-group' },
      previous,
      label,
      next
    ),
    mediaEl(
      'div',
      { class: 'pdf-zoom-group', role: 'group', 'aria-label': 'Thu phóng tài liệu' },
      zoomOutBtn,
      zoomResetBtn,
      zoomInBtn
    ),
    mediaEl(
      'div',
      { class: 'media-toolbar-actions' },
      createTheaterToggleButton(panel),
      downloadBtn
    )
  );

  const canvas = mediaEl('canvas', {
    class: 'lesson-pdf-preview',
    role: 'img',
    'aria-label': `Nội dung ${name}`
  });

  const stage = mediaEl(
    'div',
    { class: 'media-stage pdf-stage' },
    canvas
  );

  return {
    toolbar,
    stage,
    canvas,
    previous,
    next,
    label,
    zoomOutBtn,
    zoomResetBtn,
    zoomInBtn
  };
}

export const PDF_ZOOM_STEPS = [50, 67, 75, 85, 100, 115, 125, 150, 175, 200];

const PDF_PLACEHOLDER_WIDTH = 60;
const PDF_THUMB_WIDTH = 120;
const PDF_THUMB_PLACEHOLDER_WIDTH = 30;

function computePlaceholderDims(baseWidth, baseHeight, targetWidth = PDF_PLACEHOLDER_WIDTH) {
  const safeW = Math.max(1, Number(baseWidth) || 595);
  const safeH = Math.max(1, Number(baseHeight) || 842);
  const width = Math.max(16, Math.round(targetWidth));
  const height = Math.max(16, Math.round((width * safeH) / safeW));
  return { width, height };
}

function resolveZoomCssWidth(zoomMode, stageWidth, compact) {
  const numeric = Number.parseInt(String(zoomMode), 10);
  if (Number.isFinite(numeric)) {
    switch (numeric) {
      case 50: return 380;
      case 67: return 500;
      case 75: return 560;
      case 85: return 640;
      case 115: return 860;
      case 125: return 940;
      case 150: return 1120;
      case 175: return 1310;
      case 200: return 1500;
      default: return Math.min(760, Math.max(360, stageWidth || 760));
    }
  }
  const fallbackStageW = Math.max(320, stageWidth || (compact ? 560 : 760));
  if (zoomMode === 'fit-page') return Math.min(560, fallbackStageW);
  if (zoomMode === 'fit-width') return Math.min(1040, Math.max(320, fallbackStageW - 24));
  return Math.min(760, fallbackStageW);
}

function computeAdaptivePdfScale(baseWidth, baseHeight, { zoomMode = '100', stageWidth = 760, compact = false, dpr = 1 } = {}) {
  const safeW = Math.max(1, Number(baseWidth) || 595);
  const safeH = Math.max(1, Number(baseHeight) || 842);
  const safeDpr = Math.min(Math.max(Number(dpr) || 1, 1), 1.5);
  const numeric = Number.parseInt(String(zoomMode), 10);
  const isHighZoom = Number.isFinite(numeric) && numeric >= 150;
  const maxW = isHighZoom ? 1550 : (compact ? 920 : 1240);
  const maxH = isHighZoom ? 2200 : (compact ? 1300 : 1750);
  const maxScale = isHighZoom ? 2.2 : 1.85;
  const minTargetW = compact ? 560 : 720;
  const cssWidth = resolveZoomCssWidth(zoomMode, stageWidth, compact);
  const desiredPxW = Math.min(maxW, Math.max(minTargetW, cssWidth * safeDpr));
  return Math.max(0.5, Math.min(maxScale, desiredPxW / safeW, maxH / safeH));
}

function isRenderCancelledError(error) {
  return Boolean(error && (error.name === 'RenderingCancelledException' || /cancelled/i.test(String(error.message || ''))));
}

export async function mountDriveStylePdfViewer({
  panel,
  name,
  doc,
  isClosed = () => false,
  onDownload,
  compact = false,
  extraActionNode = null
}) {
  const numPages = doc.numPages || 1;
  panel.classList.add('media-viewer-panel', 'pdf-viewer-panel');
  if (compact) panel.classList.add('is-compact');
  panel.classList.toggle('is-single-page', numPages <= 1);

  const isCompactViewport = Boolean(compact || (typeof window !== 'undefined' && window.innerWidth <= 768));
  const defaultThumbsCollapsed = Boolean(compact || (typeof window !== 'undefined' && window.innerWidth <= 960));
  const maxRenderedPages = isCompactViewport ? 5 : 7;

  let destroyed = false;
  const isViewerClosed = () => destroyed || isClosed();

  let currentPage = 1;
  let userRotation = 0;
  let zoomMode = isCompactViewport ? 'fit-width' : '100'; // '50'..'200' | 'fit-page' | 'fit-width'
  let isProgrammaticScroll = false;
  let scrollUnlockTimer = null;
  let scrollRafId = null;
  let zoomRerenderTimer = null;
  let observer = null;
  let thumbObserver = null;
  let touchCounter = 0;
  let activeThumbEntry = null;
  let isMainQueueRunning = false;
  let isThumbQueueRunning = false;
  let activeMainEntry = null;
  let activeThumbTask = null;

  const visiblePages = new Set();
  const visibleThumbs = new Set();
  const renderQueue = new Set();
  const thumbQueue = new Set();

  function areThumbsVisible() {
    return !readerBody.classList.contains('is-thumbs-collapsed');
  }

  function yieldFrame() {
    return new Promise(resolve => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  const prevPageBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-nav-prev',
      'aria-label': 'Trang trước',
      title: 'Trang trước (←)',
      onclick: () => scrollToPage(currentPage - 1)
    },
    mediaIcon('chevronLeft')
  );

  const pageInput = mediaEl('input', {
    type: 'number',
    class: 'pdf-page-input',
    min: '1',
    max: String(numPages),
    value: '1',
    'aria-label': 'Số trang hiện tại'
  });

  const pageTotalSpan = mediaEl('span', {
    class: 'pdf-page-total',
    text: `/ ${numPages}`
  });

  const label = mediaEl('span', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
    text: `Trang 1 / ${numPages}`
  });

  const nextPageBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-nav-next',
      'aria-label': 'Trang sau',
      title: 'Trang sau (→)',
      onclick: () => scrollToPage(currentPage + 1)
    },
    mediaIcon('chevronRight')
  );

  const pageJumper = mediaEl(
    'div',
    { class: 'pdf-page-jumper' },
    prevPageBtn,
    pageInput,
    pageTotalSpan,
    nextPageBtn,
    label
  );

  function commitPageInput() {
    const parsed = Number.parseInt(pageInput.value, 10);
    if (Number.isFinite(parsed)) {
      const target = Math.min(numPages, Math.max(1, parsed));
      pageInput.value = String(target);
      scrollToPage(target);
    } else {
      pageInput.value = String(currentPage);
    }
  }

  pageInput.addEventListener('change', commitPageInput);
  pageInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitPageInput();
      pageInput.blur();
    }
  });

  const zoomOutBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-zoom-btn is-step',
      'aria-label': 'Thu nhỏ (Ctrl + -)',
      title: 'Thu nhỏ (Ctrl + -)',
      onclick: () => stepZoom(-1)
    },
    mediaIcon('minus')
  );

  const zoomOptions = [
    ['fit-width', 'Vừa rộng'],
    ['fit-page', 'Vừa trang'],
    ['50', '50%'],
    ['67', '67%'],
    ['75', '75%'],
    ['85', '85%'],
    ['100', '100%'],
    ['115', '115%'],
    ['125', '125%'],
    ['150', '150%'],
    ['175', '175%'],
    ['200', '200%']
  ];

  const zoomSelect = mediaEl(
    'select',
    {
      class: 'pdf-zoom-select',
      'aria-label': 'Chọn mức thu phóng tài liệu'
    },
    ...zoomOptions.map(([val, text]) => {
      const opt = mediaEl('option', { value: val, text });
      if (val === zoomMode) opt.selected = true;
      return opt;
    })
  );

  zoomSelect.addEventListener('change', () => {
    applyZoom(zoomSelect.value);
  });

  const zoomInBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-zoom-btn is-step',
      'aria-label': 'Phóng to (Ctrl + +)',
      title: 'Phóng to (Ctrl + +)',
      onclick: () => stepZoom(1)
    },
    mediaIcon('plus')
  );

  const fitWidthBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: `pdf-pill-icon-btn pdf-pill-fit-btn${zoomMode === 'fit-width' ? ' is-active' : ''}`,
      'aria-pressed': String(zoomMode === 'fit-width'),
      'aria-label': 'Vừa chiều rộng khung đọc',
      title: 'Vừa chiều rộng khung đọc / 100%',
      onclick: () => applyZoom(zoomMode === 'fit-width' ? '100' : 'fit-width')
    },
    mediaIcon('fitPage')
  );

  const rotateBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-rotate-btn',
      'aria-label': 'Xoay trang 90 độ',
      title: 'Xoay trang 90°',
      onclick: () => rotatePages()
    },
    mediaIcon('rotateCw')
  );

  const downloadRightBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-action-btn pdf-pill-download-btn',
      'aria-label': 'Tải tài liệu về máy',
      title: 'Tải tài liệu về máy',
      onclick: () => onDownload()
    },
    mediaIcon('download'),
    mediaEl('span', { class: 'pdf-download-label', text: 'Tải về' })
  );

  const thumbList = mediaEl('div', {
    class: 'pdf-thumb-list',
    role: 'navigation',
    'aria-label': 'Danh sách trang thu nhỏ'
  });

  const thumbSidebar = mediaEl(
    'aside',
    { class: 'pdf-thumb-sidebar' },
    thumbList
  );

  const stream = mediaEl('div', { class: 'pdf-document-stream' });
  const stage = mediaEl(
    'div',
    {
      class: 'media-stage pdf-stage',
      'data-zoom': zoomMode,
      tabindex: '0',
      'aria-label': `Trình đọc tài liệu ${name}`
    },
    stream
  );

  const readerBody = mediaEl(
    'div',
    { class: `pdf-drive-body${defaultThumbsCollapsed ? ' is-thumbs-collapsed' : ''}` },
    thumbSidebar,
    stage
  );

  const thumbToggleBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-thumb-inline-toggle',
      'aria-pressed': String(!defaultThumbsCollapsed),
      'aria-label': 'Ẩn hoặc hiện trang thu nhỏ',
      title: 'Ẩn/hiện trang thu nhỏ',
      onclick: () => {
        const collapsed = readerBody.classList.toggle('is-thumbs-collapsed');
        thumbToggleBtn.setAttribute('aria-pressed', String(!collapsed));
        if (collapsed) {
          cancelActiveThumbRender();
          thumbQueue.clear();
        } else {
          for (const p of visibleThumbs) {
            enqueueThumbRender(p);
          }
          for (let p = Math.max(1, currentPage - 1); p <= Math.min(numPages, currentPage + 4); p++) {
            enqueueThumbRender(p);
          }
        }
      }
    },
    mediaIcon('sidebar')
  );

  const cleanDocTitle = String(name || 'Tài liệu PDF').trim() || 'Tài liệu PDF';
  const mobilePageBadge = mediaEl('span', {
    class: 'pdf-mobile-page-badge',
    'aria-hidden': 'true',
    text: `1/${numPages}`
  });

  let mobileToolsOpen = false;
  let toolbar = null;
  const mobileToolsToggleBtn = mediaEl(
    'button',
    {
      type: 'button',
      class: 'pdf-pill-icon-btn pdf-mobile-tools-toggle',
      'aria-expanded': 'false',
      'aria-label': 'Mở công cụ trang và thu phóng',
      title: 'Công cụ xem PDF',
      onclick: () => {
        mobileToolsOpen = !mobileToolsOpen;
        toolbar?.classList.toggle('is-mobile-tools-open', mobileToolsOpen);
        mobileToolsToggleBtn.classList.toggle('is-active', mobileToolsOpen);
        mobileToolsToggleBtn.setAttribute('aria-expanded', String(mobileToolsOpen));
        mobileToolsToggleBtn.setAttribute(
          'aria-label',
          mobileToolsOpen ? 'Thu gọn công cụ trang và thu phóng' : 'Mở công cụ trang và thu phóng'
        );
      }
    },
    mediaIcon('sliders')
  );

  toolbar = mediaEl(
    'div',
    { class: 'pdf-drive-pillbar', role: 'toolbar', 'aria-label': 'Thanh công cụ trình đọc PDF' },
    mediaEl(
      'div',
      { class: 'pdf-pill-left' },
      thumbToggleBtn,
      mediaEl('span', { class: 'mc-pdf-type-badge', 'aria-hidden': 'true', text: 'PDF' }),
      mediaEl('strong', { class: 'mc-pdf-doc-title', text: cleanDocTitle, title: cleanDocTitle }),
      mobilePageBadge
    ),
    mediaEl(
      'div',
      { class: 'pdf-pill-center' },
      pageJumper,
      mediaEl('span', { class: 'pdf-pill-divider', 'aria-hidden': 'true' }),
      mediaEl(
        'div',
        { class: 'pdf-pill-zoom-cluster', role: 'group', 'aria-label': 'Thu phóng và xoay trang' },
        zoomOutBtn,
        zoomSelect,
        zoomInBtn,
        mediaEl('span', { class: 'pdf-pill-subdivider', 'aria-hidden': 'true' }),
        fitWidthBtn,
        rotateBtn
      )
    ),
    mediaEl(
      'div',
      { class: 'pdf-pill-right' },
      mobileToolsToggleBtn,
      extraActionNode || null,
      createTheaterToggleButton(panel, 'pdf-pill-icon-btn pdf-pill-theater-btn', { iconOnly: true }),
      downloadRightBtn
    )
  );

  const pageEntries = [];
  for (let i = 1; i <= numPages; i++) {
    const canvas = mediaEl('canvas', {
      class: 'lesson-pdf-preview',
      role: 'img',
      'aria-label': `Trang ${i} / ${numPages} — ${name}`
    });
    const sheet = mediaEl(
      'div',
      { class: 'pdf-page-sheet', 'data-page': String(i) },
      canvas
    );
    stream.append(sheet);

    const thumbCanvas = mediaEl('canvas', {
      class: 'pdf-thumb-canvas',
      width: String(PDF_THUMB_PLACEHOLDER_WIDTH),
      height: '42',
      'aria-hidden': 'true'
    });
    const thumbBtn = mediaEl(
      'button',
      {
        type: 'button',
        class: `pdf-thumb-item${i === 1 ? ' is-active' : ''}`,
        'data-page': String(i),
        'aria-label': `Chuyển tới trang ${i}`,
        onclick: () => scrollToPage(i)
      },
      mediaEl('span', { class: 'pdf-thumb-num', text: String(i) }),
      mediaEl('div', { class: 'pdf-thumb-card' }, thumbCanvas)
    );
    thumbList.append(thumbBtn);

    const entry = {
      pageNumber: i,
      sheet,
      canvas,
      thumbBtn,
      thumbCanvas,
      thumbDrawn: false,
      rendered: false,
      rendering: false,
      renderedScale: 0,
      needsRerender: false,
      renderTask: null,
      lastTouchedAt: 0,
      placeholderW: PDF_PLACEHOLDER_WIDTH,
      placeholderH: 85,
      thumbPlaceholderW: PDF_THUMB_PLACEHOLDER_WIDTH,
      thumbPlaceholderH: 42
    };
    if (i === 1) activeThumbEntry = entry;
    pageEntries.push(entry);
  }

  function syncUiState() {
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = currentPage >= numPages;
    if (document.activeElement !== pageInput) {
      pageInput.value = String(currentPage);
    }
    label.textContent = `Trang ${currentPage} / ${numPages}`;
    mobilePageBadge.textContent = `${currentPage}/${numPages}`;

    const nextThumbEntry = pageEntries[currentPage - 1] || null;
    if (activeThumbEntry && activeThumbEntry !== nextThumbEntry) {
      activeThumbEntry.thumbBtn.classList.remove('is-active');
    }
    if (nextThumbEntry) {
      nextThumbEntry.thumbBtn.classList.add('is-active');
      activeThumbEntry = nextThumbEntry;
      if (areThumbsVisible()) {
        const top = nextThumbEntry.thumbBtn.offsetTop;
        const bottom = top + nextThumbEntry.thumbBtn.offsetHeight;
        if (top < thumbList.scrollTop || bottom > thumbList.scrollTop + thumbList.clientHeight) {
          thumbList.scrollTo({
            top: Math.max(0, top - thumbList.clientHeight / 2 + nextThumbEntry.thumbBtn.offsetHeight / 2),
            behavior: 'smooth'
          });
        }
      }
    }

    if (zoomSelect.value !== zoomMode) {
      zoomSelect.value = zoomMode;
      zoomSelect._mcSelectController?.sync?.();
    }

    const isFitWidth = zoomMode === 'fit-width';
    fitWidthBtn.classList.toggle('is-active', isFitWidth);
    fitWidthBtn.setAttribute('aria-pressed', String(isFitWidth));

    const numericZoom = Number.parseInt(zoomMode, 10);
    const atMin = Number.isFinite(numericZoom) && numericZoom <= PDF_ZOOM_STEPS[0];
    const atMax = Number.isFinite(numericZoom) && numericZoom >= PDF_ZOOM_STEPS[PDF_ZOOM_STEPS.length - 1];
    zoomOutBtn.disabled = atMin;
    zoomInBtn.disabled = atMax;
  }

  function getTargetScaleForDims(baseWidth, baseHeight) {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return computeAdaptivePdfScale(baseWidth, baseHeight, {
      zoomMode,
      stageWidth: stage.clientWidth || (compact ? 560 : 760),
      compact,
      dpr
    });
  }

  function applyZoom(nextMode) {
    if (isViewerClosed()) return;
    const prevScrollHeight = Math.max(1, stage.scrollHeight);
    const centerRatio = (stage.scrollTop + stage.clientHeight * 0.35) / prevScrollHeight;
    zoomMode = String(nextMode);
    stage.setAttribute('data-zoom', zoomMode);
    syncUiState();
    requestAnimationFrame(() => {
      if (isViewerClosed()) return;
      const nextScrollHeight = Math.max(1, stage.scrollHeight);
      stage.scrollTop = Math.max(0, centerRatio * nextScrollHeight - stage.clientHeight * 0.35);
    });
    if (zoomRerenderTimer) clearTimeout(zoomRerenderTimer);
    zoomRerenderTimer = setTimeout(() => {
      zoomRerenderTimer = null;
      if (isViewerClosed()) return;
      const candidates = visiblePages.size > 0
        ? [...visiblePages]
        : [currentPage - 1, currentPage, currentPage + 1].filter(p => p >= 1 && p <= numPages);
      for (const p of candidates) {
        const entry = pageEntries[p - 1];
        if (!entry || !entry.rendered) continue;
        const baseW = entry.baseWidth || 595;
        const baseH = entry.baseHeight || 842;
        const desiredScale = getTargetScaleForDims(baseW, baseH);
        if (entry.renderedScale > 0 && entry.renderedScale < desiredScale * 0.82) {
          enqueuePageRender(p, { force: true });
        }
      }
    }, 180);
  }

  function stepZoom(direction) {
    let currentNumeric = Number.parseInt(zoomMode, 10);
    if (!Number.isFinite(currentNumeric)) {
      currentNumeric = zoomMode === 'fit-page' ? 75 : zoomMode === 'fit-width' ? 125 : 100;
    }
    let idx = PDF_ZOOM_STEPS.findIndex(step => step >= currentNumeric);
    if (idx === -1) idx = PDF_ZOOM_STEPS.length - 1;
    const nextIdx = Math.min(PDF_ZOOM_STEPS.length - 1, Math.max(0, idx + direction));
    applyZoom(String(PDF_ZOOM_STEPS[nextIdx]));
  }

  function cancelActiveThumbRender() {
    if (activeThumbTask) {
      try {
        activeThumbTask.cancel?.();
      } catch {}
      activeThumbTask = null;
    }
  }

  function cancelAllRenderTasks() {
    cancelActiveThumbRender();
    for (const entry of pageEntries) {
      if (entry.renderTask) {
        try {
          entry.renderTask.cancel?.();
        } catch {}
        entry.renderTask = null;
      }
      entry.rendering = false;
    }
  }

  function releasePageCanvas(entry) {
    if (!entry) return;
    if (entry.renderTask) {
      try {
        entry.renderTask.cancel?.();
      } catch {}
      entry.renderTask = null;
    }
    entry.rendering = false;
    entry.rendered = false;
    entry.renderedScale = 0;
    entry.needsRerender = false;
    entry.canvas.width = entry.placeholderW;
    entry.canvas.height = entry.placeholderH;
    entry.sheet.classList.remove('is-rendered');
  }

  function evictDistantPages() {
    const renderedEntries = pageEntries.filter(entry => entry.rendered);
    if (renderedEntries.length <= maxRenderedPages) return;
    let remaining = renderedEntries.length;
    const evictable = renderedEntries
      .filter(entry => !visiblePages.has(entry.pageNumber) && Math.abs(entry.pageNumber - currentPage) > 1)
      .sort((a, b) => {
        const distDiff = Math.abs(b.pageNumber - currentPage) - Math.abs(a.pageNumber - currentPage);
        if (distDiff !== 0) return distDiff;
        return a.lastTouchedAt - b.lastTouchedAt;
      });
    for (const entry of evictable) {
      if (remaining <= maxRenderedPages) break;
      releasePageCanvas(entry);
      remaining--;
    }
    if (remaining > maxRenderedPages) {
      const fallbackEvictable = renderedEntries
        .filter(entry => entry.rendered && Math.abs(entry.pageNumber - currentPage) > 2)
        .sort((a, b) => {
          const distDiff = Math.abs(b.pageNumber - currentPage) - Math.abs(a.pageNumber - currentPage);
          if (distDiff !== 0) return distDiff;
          return a.lastTouchedAt - b.lastTouchedAt;
        });
      for (const entry of fallbackEvictable) {
        if (remaining <= maxRenderedPages) break;
        releasePageCanvas(entry);
        remaining--;
      }
    }
  }

  function scrollToPage(targetPage) {
    if (isViewerClosed()) return;
    const clamped = Math.min(numPages, Math.max(1, targetPage));
    const entry = pageEntries[clamped - 1];
    if (!entry) return;
    currentPage = clamped;
    syncUiState();
    evictDistantPages();
    enqueuePageRender(clamped);
    if (clamped - 1 >= 1) enqueuePageRender(clamped - 1);
    if (clamped + 1 <= numPages) enqueuePageRender(clamped + 1);
    if (areThumbsVisible()) {
      for (let p = Math.max(1, clamped - 1); p <= Math.min(numPages, clamped + 3); p++) {
        enqueueThumbRender(p);
      }
    }

    isProgrammaticScroll = true;
    if (scrollUnlockTimer) clearTimeout(scrollUnlockTimer);
    const topOffset = Math.max(0, entry.sheet.offsetTop - 8);
    stage.scrollTo({ top: topOffset, behavior: 'smooth' });
    scrollUnlockTimer = setTimeout(() => {
      isProgrammaticScroll = false;
    }, 380);
  }

  async function rotatePages() {
    if (isViewerClosed()) return;
    userRotation = (userRotation + 90) % 360;
    rotateBtn.setAttribute('aria-label', `Xoay trang 90 độ (hiện ${userRotation}°)`);
    cancelAllRenderTasks();
    renderQueue.clear();
    thumbQueue.clear();
    for (const entry of pageEntries) {
      entry.rendered = false;
      entry.rendering = false;
      entry.renderedScale = 0;
      entry.needsRerender = false;
      entry.thumbDrawn = false;
      entry.sheet.classList.remove('is-rendered');
    }
    try {
      const firstPage = await doc.getPage(1);
      if (!isViewerClosed()) {
        const effRot = ((firstPage.rotate || 0) + userRotation) % 360;
        const base = firstPage.getViewport({ scale: 1, rotation: effRot });
        const ph = computePlaceholderDims(base.width, base.height, PDF_PLACEHOLDER_WIDTH);
        const tPh = computePlaceholderDims(base.width, base.height, PDF_THUMB_PLACEHOLDER_WIDTH);
        const isLandscape = base.width > base.height;
        for (const entry of pageEntries) {
          entry.baseWidth = base.width;
          entry.baseHeight = base.height;
          entry.placeholderW = ph.width;
          entry.placeholderH = ph.height;
          entry.thumbPlaceholderW = tPh.width;
          entry.thumbPlaceholderH = tPh.height;
          entry.canvas.width = ph.width;
          entry.canvas.height = ph.height;
          entry.thumbCanvas.width = tPh.width;
          entry.thumbCanvas.height = tPh.height;
          if (isLandscape) entry.canvas.setAttribute('data-orientation', 'landscape');
          else entry.canvas.removeAttribute('data-orientation');
        }
      }
      try {
        firstPage.cleanup?.();
      } catch {}
    } catch {}
    await renderPageNow(currentPage);
    if (currentPage - 1 >= 1 && !isViewerClosed()) enqueuePageRender(currentPage - 1);
    if (currentPage + 1 <= numPages && !isViewerClosed()) enqueuePageRender(currentPage + 1);
    if (areThumbsVisible() && !isViewerClosed()) {
      for (let p = Math.max(1, currentPage - 1); p <= Math.min(numPages, currentPage + 4); p++) {
        enqueueThumbRender(p);
      }
    }
  }

  function findPageAtProbeY(probeY) {
    if (!pageEntries.length) return currentPage;
    let lo = 0;
    let hi = pageEntries.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const top = pageEntries[mid].sheet.offsetTop;
      if (top <= probeY) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return pageEntries[best].pageNumber;
  }

  function handleStageScrollFrame() {
    scrollRafId = null;
    if (isProgrammaticScroll || isViewerClosed()) return;
    const probeY = stage.scrollTop + stage.clientHeight * 0.35;
    const bestPage = findPageAtProbeY(probeY);
    if (bestPage !== currentPage) {
      currentPage = bestPage;
      syncUiState();
      evictDistantPages();
      enqueuePageRender(currentPage);
      if (currentPage + 1 <= numPages) enqueuePageRender(currentPage + 1);
    }
  }

  stage.addEventListener(
    'scroll',
    () => {
      if (isProgrammaticScroll || isViewerClosed()) return;
      if (scrollRafId !== null) return;
      if (typeof requestAnimationFrame === 'function') {
        scrollRafId = requestAnimationFrame(handleStageScrollFrame);
      } else {
        handleStageScrollFrame();
      }
    },
    { passive: true }
  );

  stage.addEventListener('keydown', event => {
    if (isClosed() || event.defaultPrevented) return;
    if (event.target?.matches?.('input,textarea,select,button')) return;
    if ((event.ctrlKey || event.metaKey) && (event.key === '=' || event.key === '+')) {
      event.preventDefault();
      stepZoom(1);
    } else if ((event.ctrlKey || event.metaKey) && event.key === '-') {
      event.preventDefault();
      stepZoom(-1);
    } else if ((event.ctrlKey || event.metaKey) && event.key === '0') {
      event.preventDefault();
      applyZoom('100');
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault();
      scrollToPage(currentPage - 1);
    } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
      event.preventDefault();
      scrollToPage(currentPage + 1);
    }
  });

  stage.addEventListener(
    'wheel',
    event => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        stepZoom(event.deltaY < 0 ? 1 : -1);
      }
    },
    { passive: false }
  );

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;

  stage.addEventListener('pointerdown', event => {
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      event.target.closest('button, input, select')
    ) {
      return;
    }
    isDragging = true;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    startScrollLeft = stage.scrollLeft;
    startScrollTop = stage.scrollTop;
    stage.classList.add('is-panning');
  });

  const onWindowPointerMove = event => {
    if (!isDragging) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    stage.scrollLeft = startScrollLeft - dx;
    stage.scrollTop = startScrollTop - dy;
  };

  const onWindowPointerUp = () => {
    if (!isDragging) return;
    isDragging = false;
    stage.classList.remove('is-panning');
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
  }

  function copyPageToThumbnail(entry) {
    if (
      !entry ||
      !areThumbsVisible() ||
      entry.thumbDrawn ||
      !entry.rendered ||
      entry.canvas.width <= entry.placeholderW ||
      entry.canvas.height <= entry.placeholderH
    ) {
      return;
    }
    try {
      const ratio = entry.canvas.height / entry.canvas.width;
      entry.thumbCanvas.width = PDF_THUMB_WIDTH;
      entry.thumbCanvas.height = Math.max(72, Math.round(PDF_THUMB_WIDTH * ratio));
      const ctx = entry.thumbCanvas.getContext('2d');
      ctx?.drawImage(entry.canvas, 0, 0, entry.thumbCanvas.width, entry.thumbCanvas.height);
      entry.thumbDrawn = true;
    } catch {
      // Bỏ qua nếu không thể sao chép thumbnail
    }
  }

  async function renderThumbNow(pageNumber) {
    const entry = pageEntries[pageNumber - 1];
    if (!entry || entry.thumbDrawn || isViewerClosed() || !areThumbsVisible()) return;
    if (entry.rendered) {
      copyPageToThumbnail(entry);
      return;
    }
    let page = null;
    try {
      page = await doc.getPage(pageNumber);
      if (isViewerClosed() || entry.thumbDrawn || !areThumbsVisible()) return;
      const effRot = ((page.rotate || 0) + userRotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: effRot });
      const thumbScale = Math.min(0.28, PDF_THUMB_WIDTH / Math.max(1, base.width));
      const vp = page.getViewport({ scale: thumbScale, rotation: effRot });
      entry.thumbCanvas.width = Math.max(1, Math.ceil(vp.width));
      entry.thumbCanvas.height = Math.max(1, Math.ceil(vp.height));
      const task = page.render({
        canvas: entry.thumbCanvas,
        canvasContext: entry.thumbCanvas.getContext('2d'),
        viewport: vp
      });
      activeThumbTask = task;
      await task.promise;
      if (!isViewerClosed() && areThumbsVisible()) {
        entry.thumbDrawn = true;
      }
    } catch (error) {
      if (!isRenderCancelledError(error)) {
        // Giữ khung thu nhỏ an toàn
      }
    } finally {
      activeThumbTask = null;
      try {
        page?.cleanup?.();
      } catch {}
    }
  }

  function pickNextQueuedThumb() {
    let bestPage = null;
    let bestScore = Infinity;
    for (const p of thumbQueue) {
      const score = (visibleThumbs.has(p) ? 0 : 1000) + Math.abs(p - currentPage);
      if (score < bestScore) {
        bestScore = score;
        bestPage = p;
      }
    }
    if (bestPage !== null) thumbQueue.delete(bestPage);
    return bestPage;
  }

  async function drainThumbQueue() {
    if (isThumbQueueRunning || isViewerClosed() || !areThumbsVisible()) return;
    isThumbQueueRunning = true;
    try {
      while (!isViewerClosed() && areThumbsVisible() && thumbQueue.size > 0) {
        const nextPage = pickNextQueuedThumb();
        if (nextPage === null) break;
        await renderThumbNow(nextPage);
        if (thumbQueue.size > 0 && !isViewerClosed() && areThumbsVisible()) {
          await yieldFrame();
        }
      }
    } finally {
      isThumbQueueRunning = false;
    }
  }

  function enqueueThumbRender(pageNumber) {
    const entry = pageEntries[pageNumber - 1];
    if (!entry || entry.thumbDrawn || isViewerClosed() || !areThumbsVisible()) return;
    thumbQueue.add(pageNumber);
    drainThumbQueue();
  }

  async function renderPageNow(pageNumber) {
    const entry = pageEntries[pageNumber - 1];
    if (!entry || entry.rendering || isViewerClosed()) return;
    if (entry.rendered && !entry.needsRerender) return;
    entry.rendering = true;
    entry.needsRerender = false;
    activeMainEntry = entry;
    let page = null;
    try {
      page = await doc.getPage(pageNumber);
      if (isViewerClosed()) return;
      const effRot = ((page.rotate || 0) + userRotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: effRot });
      entry.baseWidth = base.width;
      entry.baseHeight = base.height;
      const ph = computePlaceholderDims(base.width, base.height, PDF_PLACEHOLDER_WIDTH);
      entry.placeholderW = ph.width;
      entry.placeholderH = ph.height;
      if (base.width > base.height) {
        entry.canvas.setAttribute('data-orientation', 'landscape');
      } else {
        entry.canvas.removeAttribute('data-orientation');
      }
      const renderScale = getTargetScaleForDims(base.width, base.height);
      const viewport = page.getViewport({ scale: renderScale, rotation: effRot });
      entry.canvas.width = Math.max(1, Math.ceil(viewport.width));
      entry.canvas.height = Math.max(1, Math.ceil(viewport.height));
      const task = page.render({
        canvas: entry.canvas,
        canvasContext: entry.canvas.getContext('2d'),
        viewport
      });
      entry.renderTask = task;
      await task.promise;
      if (isViewerClosed()) return;
      entry.rendered = true;
      entry.renderedScale = renderScale;
      entry.lastTouchedAt = ++touchCounter;
      entry.sheet.classList.add('is-rendered');
      copyPageToThumbnail(entry);
    } catch (error) {
      if (isRenderCancelledError(error)) {
        if (!entry.rendered) {
          entry.canvas.width = entry.placeholderW;
          entry.canvas.height = entry.placeholderH;
        }
      } else {
        // Giữ khung trang an toàn nếu một trang lỗi
      }
    } finally {
      entry.renderTask = null;
      entry.rendering = false;
      if (activeMainEntry === entry) activeMainEntry = null;
      try {
        page?.cleanup?.();
      } catch {}
    }
  }

  function pickNextQueuedPage() {
    let bestPage = null;
    let bestScore = Infinity;
    for (const p of [...renderQueue]) {
      const entry = pageEntries[p - 1];
      const isVisible = visiblePages.has(p) && visiblePages.size <= maxRenderedPages;
      const nearCurrent = Math.abs(p - currentPage) <= 2;
      if (!entry || (!isVisible && !nearCurrent)) {
        renderQueue.delete(p);
        continue;
      }
      if (entry.rendered && !entry.needsRerender) {
        entry.lastTouchedAt = ++touchCounter;
        renderQueue.delete(p);
        continue;
      }
      const score = (isVisible ? 0 : 1000) + Math.abs(p - currentPage);
      if (score < bestScore) {
        bestScore = score;
        bestPage = p;
      }
    }
    if (bestPage !== null) renderQueue.delete(bestPage);
    return bestPage;
  }

  async function drainMainRenderQueue() {
    if (isMainQueueRunning || isViewerClosed()) return;
    isMainQueueRunning = true;
    try {
      while (!isViewerClosed() && renderQueue.size > 0) {
        const nextPage = pickNextQueuedPage();
        if (nextPage === null) break;
        await renderPageNow(nextPage);
        evictDistantPages();
        if (renderQueue.size > 0 && !isViewerClosed()) {
          await yieldFrame();
        }
      }
    } finally {
      isMainQueueRunning = false;
    }
  }

  function enqueuePageRender(pageNumber, { force = false } = {}) {
    const entry = pageEntries[pageNumber - 1];
    if (!entry || isViewerClosed()) return;
    if (force) entry.needsRerender = true;
    if (entry.rendered && !entry.needsRerender) {
      entry.lastTouchedAt = ++touchCounter;
      return;
    }
    renderQueue.add(pageNumber);
    if (
      activeMainEntry &&
      activeMainEntry !== entry &&
      !visiblePages.has(activeMainEntry.pageNumber) &&
      Math.abs(activeMainEntry.pageNumber - currentPage) > 2
    ) {
      try {
        activeMainEntry.renderTask?.cancel?.();
      } catch {}
    }
    drainMainRenderQueue();
  }

  try {
    const firstPage = await doc.getPage(1);
    if (!isViewerClosed()) {
      const effRot = ((firstPage.rotate || 0) + userRotation) % 360;
      const base = firstPage.getViewport({ scale: 1, rotation: effRot });
      const ph = computePlaceholderDims(base.width, base.height, PDF_PLACEHOLDER_WIDTH);
      const tPh = computePlaceholderDims(base.width, base.height, PDF_THUMB_PLACEHOLDER_WIDTH);
      const isLandscape = base.width > base.height;
      for (const entry of pageEntries) {
        entry.baseWidth = base.width;
        entry.baseHeight = base.height;
        entry.placeholderW = ph.width;
        entry.placeholderH = ph.height;
        entry.thumbPlaceholderW = tPh.width;
        entry.thumbPlaceholderH = tPh.height;
        entry.canvas.width = ph.width;
        entry.canvas.height = ph.height;
        entry.thumbCanvas.width = tPh.width;
        entry.thumbCanvas.height = tPh.height;
        if (isLandscape) entry.canvas.setAttribute('data-orientation', 'landscape');
      }
    }
    try {
      firstPage.cleanup?.();
    } catch {}
  } catch {
    // Bỏ qua nếu trang 1 sẽ được xử lý trong renderPageNow
  }

  panel.setAttribute('aria-busy', 'false');
  panel.replaceChildren(toolbar, readerBody);
  syncUiState();

  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(
      entries => {
        for (const item of entries) {
          const p = Number.parseInt(item.target.getAttribute('data-page'), 10);
          if (!Number.isFinite(p)) continue;
          if (item.isIntersecting) {
            visiblePages.add(p);
            enqueuePageRender(p);
          } else {
            visiblePages.delete(p);
          }
        }
      },
      { root: stage, rootMargin: '300px 0px' }
    );
    thumbObserver = new IntersectionObserver(
      entries => {
        for (const item of entries) {
          const p = Number.parseInt(item.target.getAttribute('data-page'), 10);
          if (!Number.isFinite(p)) continue;
          if (item.isIntersecting) {
            visibleThumbs.add(p);
            if (areThumbsVisible()) enqueueThumbRender(p);
          } else {
            visibleThumbs.delete(p);
          }
        }
      },
      { root: thumbList, rootMargin: '200px 0px' }
    );
    for (const entry of pageEntries) {
      observer.observe(entry.sheet);
      thumbObserver.observe(entry.thumbBtn);
    }
  }

  await renderPageNow(1);
  if (numPages >= 2 && !isViewerClosed()) {
    enqueuePageRender(2);
  }
  if (areThumbsVisible() && !isViewerClosed()) {
    for (let i = 1; i <= Math.min(numPages, 4); i++) {
      enqueueThumbRender(i);
    }
  }

  return {
    toolbar,
    stage,
    scrollToPage,
    stepZoom,
    applyZoom,
    rotatePages,
    getCurrentPage: () => currentPage,
    destroy: () => {
      destroyed = true;
      if (observer) observer.disconnect();
      if (thumbObserver) thumbObserver.disconnect();
      if (scrollUnlockTimer) clearTimeout(scrollUnlockTimer);
      if (zoomRerenderTimer) clearTimeout(zoomRerenderTimer);
      if (scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
      }
      cancelAllRenderTasks();
      renderQueue.clear();
      thumbQueue.clear();
      visiblePages.clear();
      visibleThumbs.clear();
      for (const entry of pageEntries) {
        entry.rendered = false;
        entry.rendering = false;
        entry.canvas.width = 0;
        entry.canvas.height = 0;
        entry.thumbCanvas.width = 0;
        entry.thumbCanvas.height = 0;
      }
      try {
        doc.cleanup?.();
      } catch {}
      panel.classList.remove('is-theater');
      syncTheaterBodyLock();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', onWindowPointerUp);
        window.removeEventListener('pointercancel', onWindowPointerUp);
      }
    }
  };
}

