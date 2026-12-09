// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Giao diện Phòng luyện 3 Giai đoạn (THPTQG · HSA · TSA) & Hệ thống Đăng tải Đề Word (.docx)
// Thương hiệu: Lớp Toán năng khiếu ([MC]) — 100% Light Mode
import { withBasePath } from '../../lib/base-path.mjs';
import { parseForumMath, renderForumFormula, sanitizeLegacyForumText } from '../forum/forum-math.mjs';
import { tryRenderVariationOrSignTable } from '../../components/math-variation-table.mjs';
import { createQuestionMathEditor } from './question-math-editor.mjs';
import { createActionMenu } from '../../components/action-menu.mjs';
import { invalidateOpsPracticeStatsCache } from '../notices/notices-workspace.mjs';
import { parseWordExamFiles, groupBulkExamSourceFiles, extractBulkExamNumber, normalizeCommandTag } from '../../../shared/word-exam-parser.mjs';
import { parseHsaPdfExamFiles, isPdfFileName, classifyHsaPdfFileName, applySolutionQuestionToExamQuestion } from '../../../shared/hsa-pdf-exam-parser.mjs';
import { missingPracticeImageIds, practiceImageSource, restorePracticeImages } from '../../../shared/practice-media.mjs';
import { HSA_COMBINATIONS, checkExamStructure } from '../../../worker/questions.mjs';
import {
  MAX_FULLSCREEN_WARNINGS,
  getFullscreenElement,
  isFullscreenApiSupported,
  requestPracticeFullscreen,
  exitPracticeFullscreen,
  detectPracticeDeviceType,
  getPracticeViewportLabel
} from './practice-fullscreen.mjs';
import {
  EXAM_FORM_SPECS,
  normalizeSchoolYearLabel,
  createAiExamGuideCard,
  openAiExamGuideModal
} from './word-exam-ai-guide.mjs';

export function formatExamTitleDisplay(rawTitle = '') {
  return String(rawTitle || '').trim();
}

export function sanitizeQuestionMathFields(q) {
  if (!q || typeof q !== 'object') return q;
  const copy = { ...q };
  for (const key of ['prompt', 'solution', 'passageContent']) {
    if (typeof copy[key] === 'string') copy[key] = sanitizeLegacyForumText(copy[key]);
  }
  for (const key of ['options', 'statements', 'cards']) {
    if (Array.isArray(copy[key])) {
      copy[key] = copy[key].map((item) =>
        typeof item === 'string'
          ? sanitizeLegacyForumText(item)
          : item && typeof item === 'object' && typeof item.text === 'string'
            ? { ...item, text: sanitizeLegacyForumText(item.text) }
            : item
      );
    }
  }
  return copy;
}

function pctStep(pct, minNonZero = 5) {
  const n = Math.max(0, Math.min(100, Number(pct) || 0));
  if (n <= 0) return 0;
  return Math.max(minNonZero, Math.min(100, Math.round(n / 5) * 5));
}

function pctWidthClass(pct, minNonZero = 5) {
  return `mc-pct-w-${pctStep(pct, minNonZero)}`;
}

function pctHeightClass(pct) {
  const n = Math.max(6, Math.min(100, Number(pct) || 0));
  return `mc-pct-h-${pctStep(n, 5)}`;
}

const SUBJECT_LABELS = {
  physics: 'Vật lí',
  chemistry: 'Hóa học',
  biology: 'Sinh học',
  history: 'Lịch sử',
  geography: 'Địa lí',
  english: 'Tiếng Anh'
};

const SECTION_LABELS = {
  thptqg: {
    all: 'Đề thi môn Toán THPTQG',
    part_1: 'Phần I. Trắc nghiệm 4 phương án',
    part_2: 'Phần II. Trắc nghiệm Đúng / Sai',
    part_3: 'Phần III. Trả lời ngắn'
  },
  hsa: {
    all: 'Đề tổng hợp 3 phần HSA',
    part_1: 'Phần 1: Tư duy Định lượng',
    part_2: 'Phần 2: Tư duy Định tính (Ngôn ngữ - Văn học)',
    part_3: 'Phần 3: Khoa học / Tiếng Anh'
  },
  tsa: {
    all: 'Đề tổng hợp 3 phần TSA',
    part_1: 'Phần 1: Tư duy Toán học',
    part_2: 'Phần 2: Tư duy Đọc hiểu',
    part_3: 'Phần 3: Tư duy Khoa học / Giải quyết vấn đề'
  }
};

const QUESTION_TYPE_LABELS = {
  single: 'Trắc nghiệm 1 đáp án',
  multiple: 'Chọn nhiều đáp án',
  true_false: 'Đúng / Sai',
  short: 'Trả lời ngắn',
  fill_blank: 'Điền khuyết trong câu',
  drag_drop: 'Kéo thả thẻ đáp án'
};

export function getClientPassageClusterKey(q) {
  if (!q || typeof q !== 'object') return '';
  const sec = String(q.section || 'part_1');
  const subj = String(q.subject || '');
  if (q.clusterId) return `cid:${sec}:${subj}:${q.clusterId}`;
  if (q.passageId) return `pid:${sec}:${subj}:${q.passageId}`;
  const rawPassage = typeof q.passageContent === 'string' ? q.passageContent.trim() : '';
  if (rawPassage) {
    return `ptxt:${sec}:${subj}:${rawPassage.slice(0, 160)}`;
  }
  return '';
}

export function rewriteClientPassageQuestionNumbers(passageText, clusterNumbers, passageIndex = 0) {
  if (!passageText || typeof passageText !== 'string' || !Array.isArray(clusterNumbers) || !clusterNumbers.length) {
    return passageText;
  }
  const first = clusterNumbers[0];
  const last = clusterNumbers[clusterNumbers.length - 1];
  let out = passageText;

  if (passageIndex >= 1) {
    out = out.replace(
      /^(\s*(?:<[^>]+>\s*)*Reading\s+comprehension\s+)\d+/i,
      (_, p1) => `${p1}${passageIndex}`
    );
  }

  out = out.replace(
    /(trả\s+lời(?:\s+cho)?\s+các\s+câu(?:\s+hỏi)?(?:\s+sau)?\s+)\d+(?:\s*,\s*\d+)+/gi,
    (_, p1) => `${p1}${clusterNumbers.join(', ')}`
  );

  out = out.replace(
    /((?:trả\s+lời(?:\s+cho)?\s+)?(?:các\s+)?câu(?:\s+hỏi)?(?:\s+sau)?\s+từ(?:\s+câu)?\s+)\d+(\s*(?:[-–—]|đến|tới)(?:\s+câu)?\s*)\d+/gi,
    (_, p1, sep) => (first === last ? `${p1}${first}` : `${p1}${first}${sep}${last}`)
  );

  out = out.replace(
    /(^\s*(?:<[^>]+>\s*)*câu(?:\s+hỏi)?\s+)\d+(\s*(?:[-–—]|đến|tới)(?:\s+câu)?\s*)\d+/gim,
    (_, p1, sep) => (first === last ? `${p1}${first}` : `${p1}${first}${sep}${last}`)
  );

  out = out.replace(
    /((?:answer\s+(?:each\s+question|the\s+questions|questions?)|questions?)\s+from\s+)\d+(\s*(?:to|[-–—])\s*)\d+/gi,
    (_, p1, sep) => (first === last ? `${p1}${first}` : `${p1}${first}${sep}${last}`)
  );

  out = out.replace(
    /(\bquestions?\s+)\d+(\s*(?:to|[-–—])\s*)\d+/gi,
    (_, p1, sep) => (first === last ? `${p1}${first}` : `${p1}${first}${sep}${last}`)
  );

  return out;
}

export function sanitizeClientPromptNumberPrefix(promptText) {
  if (!promptText || typeof promptText !== 'string') return promptText;
  return promptText.replace(
    /^(\s*(?:<(?:strong|b|em|i|u)>\s*)*)(?:Câu(?:\s+hỏi)?|Question)\s+\d+\s*[.:](\s*(?:<\/(?:strong|b|em|i|u)>\s*)*)\s*/i,
    (full, openTags, closeTags) => {
      const openCount = (openTags.match(/</g) || []).length;
      const closeCount = (closeTags.match(/<\//g) || []).length;
      return openCount === closeCount ? '' : openTags;
    }
  );
}

/** Rút gọn đề bài thô thành đoạn xem trước dễ đọc trên danh sách câu hỏi cột trái (bỏ HTML, token ảnh, dấu $ và lệnh LaTeX phổ biến). */
export function formatQuestionPreviewSnippet(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/\[\[\s*img\s*:[^\]]+\]\]/gi, ' [Hình minh họa] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\$\$|\\\[|\\\]|\\\(|\\\)|\$/g, '');
  for (let i = 0; i < 2; i++) {
    text = text
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
      .replace(/\\(?:mathrm|text|mathbf|boldsymbol)\{([^{}]+)\}/g, '$1');
  }
  return text
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\[,;:!\s]/g, ' ')
    .replace(/\\int(?![a-zA-Z])/g, '∫')
    .replace(/\\sum(?![a-zA-Z])/g, '∑')
    .replace(/\\sqrt(?![a-zA-Z])/g, '√')
    .replace(/\\(?:le|leq)(?![a-zA-Z])/g, '≤')
    .replace(/\\(?:ge|geq)(?![a-zA-Z])/g, '≥')
    .replace(/\\neq(?![a-zA-Z])/g, '≠')
    .replace(/\\pm(?![a-zA-Z])/g, '±')
    .replace(/\\times(?![a-zA-Z])/g, '×')
    .replace(/\\cdot(?![a-zA-Z])/g, '·')
    .replace(/\\infty(?![a-zA-Z])/g, '∞')
    .replace(/\\pi(?![a-zA-Z])/g, 'π')
    .replace(/\\(?:to|rightarrow)(?![a-zA-Z])/g, '→')
    .replace(/\\Rightarrow(?![a-zA-Z])/g, '⇒')
    .replace(/\\Leftrightarrow(?![a-zA-Z])/g, '⇔')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function renumberClientExamQuestions(questions, { examType = 'thptqg', practiceMode = null } = {}) {
  if (!Array.isArray(questions) || !questions.length) return [];
  const normType = String(examType || 'thptqg').toLowerCase();
  const distinctSections = new Set(questions.map((q) => q?.section || 'part_1'));
  const hasHighHsaDisplayNum =
    normType === 'hsa' && questions.some((q) => Number(q?.displayNumber) >= 51);
  const isFullHsa =
    normType === 'hsa' &&
    (practiceMode === 'full' || distinctSections.size > 1 || hasHighHsaDisplayNum);

  const secOffsets = {
    part_1: 1,
    part_2: isFullHsa ? 51 : 1,
    part_3: isFullHsa ? 101 : 1
  };
  const secCounts = { part_1: 0, part_2: 0, part_3: 0 };
  let globalCounter = 1;

  const out = questions.map((q) => {
    if (!q || typeof q !== 'object') return q;
    const sec = q.section || 'part_1';
    let displayNumber;
    if (normType === 'thptqg') {
      displayNumber = globalCounter++;
    } else {
      const base = secOffsets[sec] || 1;
      const offset = secCounts[sec] || 0;
      secCounts[sec] = offset + 1;
      displayNumber = base + offset;
    }
    const nextQ = {
      ...q,
      section: sec,
      displayNumber
    };
    if (typeof nextQ.prompt === 'string' && nextQ.prompt) {
      nextQ.prompt = sanitizeClientPromptNumberPrefix(nextQ.prompt);
    }
    return nextQ;
  });

  const clusterGroups = new Map();
  let syntheticClusterSeq = 0;
  for (const q of out) {
    if (!q || typeof q !== 'object') continue;
    const cKey = getClientPassageClusterKey(q);
    if (!cKey) continue;
    if (!clusterGroups.has(cKey)) {
      syntheticClusterSeq++;
      clusterGroups.set(cKey, {
        seq: syntheticClusterSeq,
        secSubjKey: `${q.section || 'part_1'}:${q.subject || ''}`,
        items: []
      });
    }
    clusterGroups.get(cKey).items.push(q);
  }

  const passageCountByScope = new Map();
  for (const group of clusterGroups.values()) {
    const scopeIdx = (passageCountByScope.get(group.secSubjKey) || 0) + 1;
    passageCountByScope.set(group.secSubjKey, scopeIdx);
    const nums = group.items.map((item) => item.displayNumber);
    const sharedPassageId =
      group.items.find((item) => item.passageId)?.passageId || `passage_auto_${group.seq}`;
    const sharedClusterId =
      group.items.find((item) => item.clusterId)?.clusterId || `cluster_auto_${group.seq}`;

    for (const item of group.items) {
      if (!item.passageId && item.passageContent) item.passageId = sharedPassageId;
      if (!item.clusterId && item.passageContent) item.clusterId = sharedClusterId;
      if (typeof item.passageContent === 'string' && item.passageContent) {
        item.passageContent = rewriteClientPassageQuestionNumbers(item.passageContent, nums, scopeIdx);
      }
    }
  }

  return out;
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'class') {
      node.className = v;
    } else if (k === 'text') {
      node.textContent = v;
    } else if (k === 'html') {
      node.innerHTML = v;
    } else if (k in node && k !== 'list' && k !== 'form') {
      node[k] = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c !== null && c !== undefined && c !== false) {
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  return node;
}

function createPracticeEntryModal(content, actions, extraClass = '') {
  return h(
    'div',
    { class: `mc-modal-card mc-tsa-9s-entry-modal ${extraClass}`.trim() },
    h('div', {
      class: 'mc-practice-entry-body',
      tabindex: 0,
      role: 'region',
      'aria-label': 'Thông tin và các phần thi'
    }, content),
    h('div', { class: 'mc-practice-entry-actions' }, actions)
  );
}

function createDocMetaIcon() {
  const wrap = h('span', { class: 'mc-meta-doc-icon', 'aria-hidden': 'true' });
  wrap.innerHTML =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>';
  return wrap;
}

const PRACTICE_UI_SVGS = {
  arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>',
  chevronUp: '<polyline points="18 15 12 9 6 15"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3v4"/><path d="M21 5h-4"/><path d="M5 17v3"/><path d="M6.5 18.5h-3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  alertTriangle:
    '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  uploadCloud: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><polyline points="9 15 12 12 15 15"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  filter: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="10" y1="18" x2="14" y2="18"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  caretDown: '<path d="M7 10l5 5 5-5H7z" fill="currentColor" stroke="none"/>'
};

function timestampToDatetimeLocalValue(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseDatetimeLocalValue(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(str);
  if (!m) return NaN;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0), 0);
  const ms = d.getTime();
  return Number.isSafeInteger(ms) ? ms : NaN;
}

function formatScheduleShortVi(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (v) => String(v).padStart(2, '0');
  const nowYear = new Date().getFullYear();
  const datePart = d.getFullYear() === nowYear
    ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${datePart}`;
}

function uiIcon(name, size = 16) {
  const paths = PRACTICE_UI_SVGS[name];
  if (!paths) return null;
  const span = h('span', { class: 'mc-btn-svg-icon', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  return span;
}

function getSelectedOptionLabel(selectEl, fallback = '') {
  if (!selectEl) return fallback;
  const opt = selectEl.selectedOptions?.[0] || [...(selectEl.options || [])].find((o) => o.selected);
  return (opt?.textContent || fallback).trim();
}

function renderCompactToolbarWithFilterPanel({
  toolbarEl,
  panelId,
  searchBox,
  exportBtn,
  fields = [],
  activeCount = 0,
  isOpen = false,
  summaryText = '',
  onToggle,
  onReset
}) {
  const validFields = fields.filter((f) => f && f.controlEl);
  const hasFilters = validFields.length > 0;
  let openState = Boolean(hasFilters && isOpen);

  const filterBtn = hasFilters
    ? h(
        'button',
        {
          type: 'button',
          class: `ops-action-btn mc-er-filter-toggle${openState ? ' is-open' : ''}${activeCount > 0 ? ' has-active-filters' : ''}`,
          'aria-expanded': String(openState),
          'aria-controls': panelId,
          'aria-label': activeCount > 0 ? `Bộ lọc (${activeCount} đang áp dụng)` : 'Bộ lọc',
          onclick: () => {
            openState = !openState;
            toolbarEl.classList.toggle('is-filters-open', openState);
            filterBtn.classList.toggle('is-open', openState);
            filterBtn.setAttribute('aria-expanded', String(openState));
            if (typeof onToggle === 'function') onToggle(openState);
          }
        },
        uiIcon('filter', 16),
        h('span', { class: 'mc-er-filter-toggle-label', text: 'Lọc' }),
        activeCount > 0 ? h('span', { class: 'mc-er-filter-count', text: String(activeCount) }) : null
      )
    : null;

  const primaryRow = h('div', { class: 'mc-er-primary-row' }, searchBox, filterBtn, exportBtn);

  const summaryNode =
    hasFilters && summaryText
      ? h('p', { class: 'mc-er-filter-summary', 'aria-live': 'polite', text: summaryText })
      : null;

  const fieldNodes = validFields.map((f) => {
    const cls = `mc-er-filter-field${f.wide ? ' is-wide' : f.compact ? ' is-compact' : ''}`;
    return h('div', { class: cls }, h('span', { class: 'mc-er-filter-field-label', text: f.label }), f.controlEl);
  });

  if (hasFilters && activeCount > 0 && typeof onReset === 'function') {
    const resetAllWide = fieldNodes.every((n) => n.classList.contains('is-wide'));
    fieldNodes.push(
      h(
        'div',
        { class: `mc-er-filter-field is-reset-slot${resetAllWide ? ' is-wide' : ''}` },
        h('button', {
          type: 'button',
          class: 'ops-action-btn mc-er-filter-reset-btn',
          text: 'Đặt lại',
          onclick: onReset
        })
      )
    );
  }

  const filterPanel = hasFilters ? h('div', { id: panelId, class: 'mc-er-filter-panel' }, ...fieldNodes) : null;
  toolbarEl.classList.toggle('is-filters-open', openState);
  toolbarEl.replaceChildren(...[primaryRow, summaryNode, filterPanel].filter(Boolean));
}

function openDeleteExamConfirmModal(examSummary, onConfirmDelete) {
  let busy = false;
  const titleId = `mc-delete-exam-title-${Date.now()}`;
  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const confirmBtn = h('button', { type: 'button', class: 'mc-btn mc-btn-danger' }, 'Xóa vĩnh viễn');
  const closeBtn = h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại' }, '×');

  const cleanupAndClose = () => {
    if (busy) return;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanupAndClose();
    }
  };

  closeBtn.onclick = cleanupAndClose;

  confirmBtn.onclick = async () => {
    if (busy) return;
    busy = true;
    confirmBtn.disabled = true;
    closeBtn.disabled = true;
    confirmBtn.textContent = 'Đang xóa...';
    errorBox.hidden = true;
    errorBox.textContent = '';
    try {
      await onConfirmDelete();
      busy = false;
      cleanupAndClose();
    } catch (err) {
      busy = false;
      confirmBtn.disabled = false;
      closeBtn.disabled = false;
      confirmBtn.textContent = 'Xóa vĩnh viễn';
      errorBox.textContent = err?.message || 'Không thể xóa đề thi. Vui lòng thử lại.';
      errorBox.hidden = false;
    }
  };

  const card = h(
    'div',
    {
      class: 'mc-modal-card mc-delete-confirm-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      onclick: (e) => e.stopPropagation()
    },
    h(
      'div',
      { class: 'mc-modal-header' },
      h('h3', { id: titleId, text: 'Xóa đề thi khỏi phòng luyện' }),
      closeBtn
    ),
    h('p', { class: 'mc-delete-confirm-title', text: formatExamTitleDisplay(examSummary?.title) || 'Đề thi đã chọn' }),
    h('p', {
      class: 'mc-modal-sub',
      text: 'Xóa vĩnh viễn đề thi cùng toàn bộ lượt làm bài liên quan. Không thể khôi phục.'
    }),
    errorBox,
    h('div', { class: 'mc-modal-footer' }, confirmBtn)
  );

  const backdrop = h(
    'div',
    {
      class: 'mc-modal-backdrop',
      onclick: cleanupAndClose
    },
    card
  );

  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  closeBtn.focus();
}

function openBulkDeleteExamsConfirmModal(examsToDelete, onConfirmDelete) {
  const list = Array.isArray(examsToDelete) ? examsToDelete : [];
  if (!list.length) return;
  let busy = false;
  const titleId = `mc-bulk-delete-title-${Date.now()}`;
  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const confirmBtn = h('button', { type: 'button', class: 'mc-btn mc-btn-danger' }, `Xóa vĩnh viễn ${list.length} đề`);
  const cancelBtn = h('button', { type: 'button', class: 'mc-btn mc-btn-outline' }, 'Hủy');
  const closeBtn = h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại' }, '×');

  const cleanupAndClose = () => {
    if (busy) return;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanupAndClose();
    }
  };
  closeBtn.onclick = cleanupAndClose;
  cancelBtn.onclick = cleanupAndClose;

  confirmBtn.onclick = async () => {
    if (busy) return;
    busy = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    closeBtn.disabled = true;
    confirmBtn.textContent = `Đang xóa (0/${list.length})...`;
    errorBox.hidden = true;
    errorBox.textContent = '';
    try {
      await onConfirmDelete((doneCount, totalCount) => {
        confirmBtn.textContent = `Đang xóa (${doneCount}/${totalCount})...`;
      });
      busy = false;
      cleanupAndClose();
    } catch (err) {
      busy = false;
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      closeBtn.disabled = false;
      confirmBtn.textContent = `Xóa vĩnh viễn ${list.length} đề`;
      errorBox.textContent = err?.message || 'Không thể xóa các đề đã chọn. Vui lòng thử lại.';
      errorBox.hidden = false;
    }
  };

  const previewList = h(
    'ul',
    { class: 'mc-bulk-delete-preview-list' },
    ...list.map((ex) =>
      h(
        'li',
        { class: 'mc-bulk-delete-preview-item' },
        h('strong', { text: ex.examCode ? `Đề ${ex.examCode}` : 'Bộ đề' }),
        h('span', { text: formatExamTitleDisplay(ex.title) || ex.id })
      )
    )
  );

  const card = h(
    'div',
    {
      class: 'mc-modal-card mc-delete-confirm-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      onclick: (e) => e.stopPropagation()
    },
    h(
      'div',
      { class: 'mc-modal-header' },
      h('h3', { id: titleId, text: `Xóa ${list.length} đề thi đã chọn` }),
      closeBtn
    ),
    h('p', {
      class: 'mc-modal-sub',
      text: 'Xóa vĩnh viễn các đề thi dưới đây cùng toàn bộ bài làm, báo lỗi và tài liệu chữa đề liên quan. Không thể khôi phục.'
    }),
    previewList,
    errorBox,
    h('div', { class: 'mc-modal-footer' }, cancelBtn, confirmBtn)
  );

  const backdrop = h(
    'div',
    {
      class: 'mc-modal-backdrop',
      onclick: cleanupAndClose
    },
    card
  );

  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  closeBtn.focus();
}

function openExamScheduleModal(examSummary, { api, status, onSaved }) {
  let busy = false;
  const titleId = `mc-schedule-modal-title-${Date.now()}`;
  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const closeBtn = h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại' }, '×');
  const cancelBtn = h('button', { type: 'button', class: 'mc-btn mc-btn-outline' }, 'Hủy');
  const saveBtn = h('button', { type: 'button', class: 'mc-btn mc-btn-primary' }, 'Lưu lịch hẹn');

  const openInputId = `sched-modal-open-${Date.now()}`;
  const closeInputId = `sched-modal-close-${Date.now()}`;
  const openInput = h('input', {
    id: openInputId,
    type: 'datetime-local',
    class: 'mc-input',
    value: timestampToDatetimeLocalValue(examSummary?.scheduledOpensAt ?? examSummary?.scheduled_opens_at ?? null)
  });
  const closeInput = h('input', {
    id: closeInputId,
    type: 'datetime-local',
    class: 'mc-input',
    value: timestampToDatetimeLocalValue(examSummary?.scheduledClosesAt ?? examSummary?.scheduled_closes_at ?? null)
  });

  const isDraft = examSummary?.status === 'draft';
  const publishIfDraftCheckbox = isDraft
    ? h('input', { type: 'checkbox', checked: true })
    : null;

  const cleanupAndClose = () => {
    if (busy) return;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanupAndClose();
    }
  };
  closeBtn.onclick = cleanupAndClose;
  cancelBtn.onclick = cleanupAndClose;

  const submitSchedule = async ({ opensAtOverride, closesAtOverride, forcePublish = false } = {}) => {
    if (busy) return;
    const parsedOpen = opensAtOverride !== undefined ? opensAtOverride : parseDatetimeLocalValue(openInput.value);
    const parsedClose = closesAtOverride !== undefined ? closesAtOverride : parseDatetimeLocalValue(closeInput.value);
    if (Number.isNaN(parsedOpen) || Number.isNaN(parsedClose)) {
      errorBox.textContent = 'Định dạng ngày giờ không hợp lệ.';
      errorBox.hidden = false;
      return;
    }
    if (parsedOpen && parsedClose && parsedClose <= parsedOpen) {
      errorBox.textContent = 'Thời điểm đóng đề phải sau thời điểm phát hành đề.';
      errorBox.hidden = false;
      return;
    }
    busy = true;
    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    closeBtn.disabled = true;
    saveBtn.textContent = 'Đang lưu...';
    errorBox.hidden = true;
    try {
      await api('/api/admin/practice/exams', {
        method: 'POST',
        body: {
          action: 'update_schedule',
          examId: examSummary.id,
          scheduledOpensAt: parsedOpen,
          scheduledClosesAt: parsedClose,
          publishIfDraft: Boolean(forcePublish || publishIfDraftCheckbox?.checked),
          allowPartialStructure: true
        }
      });
      busy = false;
      cleanupAndClose();
      status(
        parsedOpen && parsedOpen > Date.now()
          ? `Đã hẹn giờ phát hành đề lúc ${formatScheduleShortVi(parsedOpen)}.`
          : parsedClose
            ? `Đã cập nhật lịch đóng đề lúc ${formatScheduleShortVi(parsedClose)}.`
            : 'Đã cập nhật lịch mở / đóng đề thi.',
        false,
        'success'
      );
      if (typeof onSaved === 'function') await onSaved();
    } catch (err) {
      busy = false;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      closeBtn.disabled = false;
      saveBtn.textContent = 'Lưu lịch hẹn';
      errorBox.textContent = err?.message || 'Không lưu được lịch mở / đóng đề.';
      errorBox.hidden = false;
    }
  };

  saveBtn.onclick = () => submitSchedule();

  const card = h(
    'div',
    {
      class: 'mc-modal-card mc-schedule-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      onclick: (e) => e.stopPropagation()
    },
    h(
      'div',
      { class: 'mc-modal-header' },
      h('h3', { id: titleId, text: 'Hẹn giờ phát hành & đóng đề' }),
      closeBtn
    ),
    h('p', { class: 'mc-delete-confirm-title', text: formatExamTitleDisplay(examSummary?.title) || 'Đề thi đã chọn' }),
    h(
      'div',
      { class: 'mc-schedule-field-group' },
      h(
        'div',
        { class: 'mc-field-label' },
        h('label', { class: 'mc-schedule-label', for: openInputId, text: 'Thời điểm phát hành / mở đề (để trống = mở ngay)' }),
        h(
          'div',
          { class: 'mc-schedule-input-row' },
          openInput,
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
              onclick: () => {
                openInput.value = '';
              }
            },
            'Mở ngay'
          )
        )
      ),
      h(
        'div',
        { class: 'mc-field-label' },
        h('label', { class: 'mc-schedule-label', for: closeInputId, text: 'Thời điểm đóng đề (để trống = không giới hạn)' }),
        h(
          'div',
          { class: 'mc-schedule-input-row' },
          closeInput,
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
              onclick: () => {
                closeInput.value = '';
              }
            },
            'Không đóng'
          )
        )
      ),
      publishIfDraftCheckbox
        ? h(
            'label',
            { class: 'mc-inline-check' },
            publishIfDraftCheckbox,
            h('span', { text: 'Tự động chuyển từ Bản nháp sang Phát hành theo lịch này' })
          )
        : null
    ),
    errorBox,
    h('div', { class: 'mc-modal-footer' }, cancelBtn, saveBtn)
  );

  const backdrop = h(
    'div',
    {
      class: 'mc-modal-backdrop',
      onclick: cleanupAndClose
    },
    card
  );

  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  openInput.focus();
}

function openUploadInterruptConfirmModal({
  title = 'Dừng quá trình đang chạy?',
  subtitle = '',
  detailLines = [],
  stayLabel = 'Tiếp tục',
  pauseLabel = null,
  closeLabel = 'Dừng & Đóng',
  onStay = null,
  onPause = null,
  onConfirmClose = null
}) {
  const titleId = `mc-interrupt-title-${Date.now()}`;
  const closeDialog = (invokeStay = false) => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (invokeStay && typeof onStay === 'function') onStay();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDialog(true);
    }
  };

  const closeBtn = h('button', {
    type: 'button',
    class: 'mc-modal-close',
    'aria-label': 'Quay lại cửa sổ đang chạy',
    onclick: () => closeDialog(true),
    text: '×'
  });

  const stayBtn = h('button', {
    type: 'button',
    class: 'mc-btn mc-btn-outline',
    'data-interrupt-stay': '1',
    onclick: () => closeDialog(true),
    text: stayLabel
  });

  const pauseBtn = pauseLabel
    ? h('button', {
        type: 'button',
        class: 'mc-btn mc-btn-outline',
        'data-interrupt-pause': '1',
        onclick: () => {
          closeDialog(false);
          if (typeof onPause === 'function') onPause();
        },
        text: pauseLabel
      })
    : null;

  const confirmCloseBtn = h('button', {
    type: 'button',
    class: 'mc-btn mc-btn-danger',
    'data-interrupt-close': '1',
    onclick: () => {
      closeDialog(false);
      if (typeof onConfirmClose === 'function') onConfirmClose();
    },
    text: closeLabel
  });

  const detailsBox = Array.isArray(detailLines) && detailLines.length
    ? h(
        'ul',
        { class: 'mc-interrupt-detail-list' },
        ...detailLines.map((line) => h('li', { text: line }))
      )
    : null;

  const card = h(
    'div',
    {
      class: 'mc-modal-card mc-interrupt-confirm-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      onclick: (e) => e.stopPropagation()
    },
    h(
      'div',
      { class: 'mc-modal-header' },
      h('h3', { id: titleId, text: title }),
      closeBtn
    ),
    subtitle ? h('p', { class: 'mc-modal-sub', text: subtitle }) : null,
    detailsBox,
    h('div', { class: 'mc-modal-footer mc-interrupt-actions' }, stayBtn, pauseBtn, confirmCloseBtn)
  );

  const backdrop = h(
    'div',
    {
      class: 'mc-modal-backdrop mc-confirm-layer',
      onclick: () => closeDialog(true)
    },
    card
  );

  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  stayBtn.focus();
  return { close: () => closeDialog(false), backdrop };
}

const COMPACT_PRACTICE_MEDIA = '(max-width: 1024px), (hover: none) and (pointer: coarse)';

function isCompactPracticeLayout() {
  return window.matchMedia(COMPACT_PRACTICE_MEDIA).matches;
}

function createPracticeDeviceNotice(examType, onDismiss = () => {}) {
  if (!['hsa', 'tsa'].includes(String(examType).toLowerCase())) return null;
  const nav = window.navigator;
  const mobileDevice = nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(nav.userAgent || '') ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (!isCompactPracticeLayout() && !mobileDevice) return null;
  const notice = h('aside', {class: 'mc-device-experience-notice', role: 'status'},
    h('p', {}, h('strong', {text: `Gợi ý cho phòng luyện ${String(examType).toUpperCase()}`}),
      h('span', {text: 'Nên dùng máy tính để trải nghiệm tốt nhất; vẫn hỗ trợ điện thoại và máy tính bảng.'})),
    h('button', {type: 'button', text: 'Đã hiểu', 'aria-label': 'Đã hiểu gợi ý sử dụng máy tính', onclick: () => {
      onDismiss();
      notice.remove();
    }})
  );
  return notice;
}

function focusQuestionCard(card) {
  if (!card) return;
  if (isCompactPracticeLayout()) {
    card.tabIndex = -1;
    card.focus({preventScroll: true});
  }
  card.scrollIntoView({behavior: isCompactPracticeLayout() && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
}

function formatDurationClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')} : ${String(s).padStart(2, '0')}`;
}

function formatTimeSpentVi(totalSeconds) {
  const sec = Math.max(1, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s} giây`;
  return `${m}p ${String(s).padStart(2, '0')}s`;
}

function formatDateTimeVi(ts) {
  if (!ts) return '';
  return new Date(Number(ts)).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function formatCompactDurationVi(totalSeconds) {
  const sec = Math.max(1, Math.floor(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  return `${m}p`;
}

function formatCompactDateTimeVi(ts) {
  if (!ts) return '—';
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function isQuestionAnswered(q, val) {
  if (val === undefined || val === null || val === '') return false;
  if (q.type === 'multiple') return Array.isArray(val) && val.length > 0;
  if (q.type === 'true_false') {
    const m = Array.isArray(q.statements) ? q.statements.length : 1;
    return Array.isArray(val) && val.length === m && val.every((x) => typeof x === 'boolean');
  }
  if (q.type === 'fill_blank') {
    const cnt = q.blankCount || (Array.isArray(q.blanks) ? q.blanks.length : 1);
    return Array.isArray(val) && val.length >= cnt && val.slice(0, cnt).every((x) => String(x ?? '').trim() !== '');
  }
  if (q.type === 'drag_drop') {
    const cnt = q.slotCount || (Array.isArray(q.answer) ? q.answer.length : 1);
    return Array.isArray(val) && val.length >= cnt && val.slice(0, cnt).every((x) => String(x ?? '').trim() !== '');
  }
  return String(val).trim() !== '';
}

function isQuestionPartiallyAnswered(q, val) {
  if (val === undefined || val === null || val === '') return false;
  if (Array.isArray(val)) return val.some((x) => x !== null && x !== undefined && String(x).trim() !== '');
  return String(val).trim() !== '';
}

// Render một chuỗi văn bản có chứa **in đậm**, //in nghiêng//, __gạch chân__, [[img:id]], và LaTeX $...$
function appendFormattedMaskedText(target, text, mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom = true) {
  const escOpen = markerOpen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escClose = markerClose.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const markerRe = new RegExp(`${escOpen}(\\d+)${escClose}`, 'g');
  const appendPlainWithMath = (dest, plain) => {
    if (!plain) return;
    if (!mathParts.length) {
      dest.append(document.createTextNode(plain));
      return;
    }
    let last = 0;
    let mm;
    markerRe.lastIndex = 0;
    while ((mm = markerRe.exec(plain)) !== null) {
      if (mm.index > last) dest.append(document.createTextNode(plain.slice(last, mm.index)));
      const part = mathParts[Number(mm[1])];
      let nextIdx = mm.index + mm[0].length;
      if (part) {
        const span = document.createElement('span');
        span.className = part.display ? 'forum-math-display' : 'forum-math-inline';
        try {
          span.innerHTML = renderForumFormula(part.latex, part.display);
        } catch {
          span.classList.add('forum-math-invalid');
          span.textContent = part.raw;
        }
        const trailingPunct = !part.display ? /^([.,;:!?)\]}]+)/.exec(plain.slice(nextIdx)) : null;
        if (trailingPunct) {
          const wrap = document.createElement('span');
          wrap.className = 'mc-nowrap-punct';
          wrap.append(span, document.createTextNode(trailingPunct[1]));
          dest.append(wrap);
          nextIdx += trailingPunct[1].length;
        } else {
          dest.append(span);
        }
      }
      last = nextIdx;
    }
    if (last < plain.length) dest.append(document.createTextNode(plain.slice(last)));
  };

  // Xử lý **đậm**, //nghiêng//, __gạch chân__, <u>, <sup>, <sub>, [[img:id]], và đoạn [1], [2]
  const tokenRe = /(\*\*[^*]+\*\*|(?<![:/])\/\/[^/\r\n]+\/\/|__[^_]+__|<(strong|em|u|sup|sub)>[\s\S]*?<\/\2>|\[\[(?:IMAGE|img):[^\]]+\]\]|\[\d{1,2}\])/gi;
  let lastIdx = 0;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > lastIdx) {
      appendPlainWithMath(target, text.slice(lastIdx, m.index));
    }
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const el = h('strong');
      appendFormattedMaskedText(el, tok.slice(2, -2), mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom);
      target.append(el);
    } else if (tok.startsWith('//') && tok.endsWith('//')) {
      const el = h('em');
      appendFormattedMaskedText(el, tok.slice(2, -2), mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom);
      target.append(el);
    } else if (tok.startsWith('__') && tok.endsWith('__')) {
      const el = h('u');
      appendFormattedMaskedText(el, tok.slice(2, -2), mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom);
      target.append(el);
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const el = h(tag);
      appendFormattedMaskedText(el, tok.slice(tag.length + 2, -(tag.length + 3)), mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom);
      target.append(el);
    } else if (/^\[\[(?:IMAGE|img):([^\]]+)\]\]$/i.test(tok)) {
      const imgId = tok.replace(/^\[\[(?:IMAGE|img):/i, '').replace(/\]\]$/, '').trim();
      if (renderedMediaIds) renderedMediaIds.add(imgId);
      target.append(createMediaFigure(mediaMap?.get(imgId), { allowZoom: allowImageZoom }) || h('span', { class: 'meta', text: 'Thiếu hình minh họa' }));
    } else if (/^\[\d{1,2}\]$/.test(tok)) {
      target.append(h('strong', { class: 'mc-para-ref', text: tok }));
    } else {
      appendPlainWithMath(target, tok);
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < text.length) {
    appendPlainWithMath(target, text.slice(lastIdx));
  }
}

export function appendFormattedInlineMath(target, rawSegment, mediaList = [], renderedMediaIds = null, options = {}) {
  const mediaMap = Array.isArray(mediaList) && mediaList.length
    ? new Map(mediaList.map((m) => [m.id, m]))
    : null;
  const rawStr = String(rawSegment || '');
  const parts = parseForumMath(rawStr, Infinity);
  const mathParts = [];
  let markerOpen = '\uE000M';
  let markerClose = '\uE001';
  while (rawStr.includes(markerOpen)) markerOpen += 'X';
  while (rawStr.includes(markerClose)) markerClose += 'Y';
  let masked = '';
  for (const part of parts) {
    if (part.type === 'math') {
      const idx = mathParts.length;
      mathParts.push(part);
      masked += `${markerOpen}${idx}${markerClose}`;
    } else {
      masked += part.value;
    }
  }
  const allowImageZoom = options?.allowImageZoom !== false;
  appendFormattedMaskedText(target, masked, mathParts, mediaMap, renderedMediaIds, markerOpen, markerClose, allowImageZoom);
}

const SAFE_TABLE_INLINE_TAGS = {
  b: 'strong',
  strong: 'strong',
  i: 'em',
  em: 'em',
  u: 'u',
  sup: 'sup',
  sub: 'sub'
};

function appendSafeTableCellNodes(target, sourceNode, mediaList, renderedMediaIds, options = {}) {
  if (!sourceNode) return;
  let textBuf = '';
  const flushText = () => {
    if (!textBuf) return;
    appendFormattedInlineMath(target, textBuf, mediaList, renderedMediaIds, options);
    textBuf = '';
  };

  for (const child of sourceNode.childNodes) {
    if (child.nodeType === 3) {
      textBuf += child.textContent || '';
      continue;
    }
    if (child.nodeType !== 1) continue;
    const tag = child.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') continue;
    if (tag === 'br') {
      flushText();
      target.append(document.createElement('br'));
      continue;
    }
    const mappedTag = SAFE_TABLE_INLINE_TAGS[tag];
    if (mappedTag) {
      flushText();
      const el = h(mappedTag);
      appendSafeTableCellNodes(el, child, mediaList, renderedMediaIds, options);
      target.append(el);
      continue;
    }
    if (tag === 'p' || tag === 'div') {
      flushText();
      if (target.childNodes.length && target.lastChild?.tagName?.toLowerCase() !== 'br') {
        target.append(document.createElement('br'));
      }
      appendSafeTableCellNodes(target, child, mediaList, renderedMediaIds, options);
      continue;
    }
    flushText();
    appendSafeTableCellNodes(target, child, mediaList, renderedMediaIds, options);
  }
  flushText();
}

function wrapScrollablePracticeTable(table) {
  const scroller = h('div', { class: 'mc-table-scroll' }, table);
  const view = document.defaultView;
  if (!view?.customElements || !view.ResizeObserver) return scroller;
  const elementName = 'mc-scrollable-table';
  if (!view.customElements.get(elementName)) {
    view.customElements.define(elementName, class extends view.HTMLElement {
      connectedCallback() {
        const scroller = this.firstElementChild;
        const hint = this.lastElementChild;
        this.resizeObserver = new view.ResizeObserver(() => {
          const overflows = scroller.scrollWidth > scroller.clientWidth + 1;
          hint.hidden = !overflows;
          if (overflows) {
            scroller.tabIndex = 0;
            scroller.setAttribute('role', 'region');
            scroller.setAttribute('aria-label', 'Bảng dữ liệu, có thể cuộn ngang');
          } else {
            scroller.removeAttribute('tabindex');
            scroller.removeAttribute('role');
            scroller.removeAttribute('aria-label');
          }
        });
        this.resizeObserver.observe(scroller);
        this.resizeObserver.observe(scroller.firstElementChild);
      }

      disconnectedCallback() {
        this.resizeObserver.disconnect();
      }
    });
  }
  return h(elementName, { class: elementName },
    scroller,
    h('div', { class: 'mc-table-scroll-hint', hidden: true, 'aria-hidden': 'true', text: '↔ Cuộn ngang để xem đủ các cột' })
  );
}

export function renderSafeTableElement(tableHtml, mediaList = [], renderedMediaIds = null, options = {}) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(tableHtml, 'text/html');
  const srcTable = doc.querySelector('table');
  if (!srcTable) return h('div', { text: tableHtml });
  const mathWidget = tryRenderVariationOrSignTable(srcTable);
  if (mathWidget) return wrapScrollablePracticeTable(mathWidget);

  const tableEl = h('table', { class: 'mc-content-table' });
  const rows = srcTable.querySelectorAll('tr');
  rows.forEach((tr, rIdx) => {
    const trEl = h('tr');
    const cells = tr.querySelectorAll('th, td');
    cells.forEach((cell) => {
      const tag = cell.tagName.toLowerCase() === 'th' || rIdx === 0 ? 'th' : 'td';
      const cellEl = h(tag);
      const colSpan = Number.parseInt(cell.getAttribute('colspan') || '1', 10);
      const rowSpan = Number.parseInt(cell.getAttribute('rowspan') || '1', 10);
      if (Number.isFinite(colSpan) && colSpan > 1) cellEl.setAttribute('colspan', String(Math.min(24, colSpan)));
      if (Number.isFinite(rowSpan) && rowSpan > 1) cellEl.setAttribute('rowspan', String(Math.min(50, rowSpan)));
      appendSafeTableCellNodes(cellEl, cell, mediaList, renderedMediaIds, options);
      trEl.append(cellEl);
    });
    tableEl.append(trEl);
  });
  return wrapScrollablePracticeTable(tableEl);
}

export function openPracticeImageLightbox(src, altText = 'Hình minh họa câu hỏi') {
  if (!src) return;
  const prevActive = document.activeElement;
  const ZOOM_STEPS = [50, 75, 100, 125, 150, 175, 200, 250, 300, 400];
  const QUICK_ZOOM_PERCENT = 175;
  const MIN_ZOOM = ZOOM_STEPS[0];
  const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];
  let zoomPercent = 100;
  let initW = 0;
  let initH = 0;
  let isDragging = false;
  let suppressNextClick = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartScrollLeft = 0;
  let dragStartScrollTop = 0;
  let dragMoved = false;

  const imgEl = h('img', {
    src,
    alt: altText,
    class: 'mc-img-lightbox-img',
    draggable: false
  });

  const hintEl = h('span', {
    class: 'mc-img-lightbox-hint',
    text: 'Bấm vào hình, lăn chuột hoặc dùng nút +/− để thu phóng'
  });

  const zoomOutBtn = h('button', {
    type: 'button',
    class: 'mc-img-lightbox-step-btn',
    'aria-label': 'Thu nhỏ hình ảnh',
    title: 'Thu nhỏ (−)',
    text: '−'
  });

  const zoomReadout = h('span', {
    class: 'mc-img-lightbox-zoom-level',
    'aria-live': 'polite',
    text: '100%'
  });

  const zoomInBtn = h('button', {
    type: 'button',
    class: 'mc-img-lightbox-step-btn',
    'aria-label': 'Phóng to hình ảnh',
    title: 'Phóng to (+)',
    text: '+'
  });

  const zoomBtn = h('button', {
    type: 'button',
    class: 'mc-img-lightbox-zoom-btn',
    'aria-pressed': 'false',
    text: 'Phóng to'
  });

  const closeBtn = h('button', {
    type: 'button',
    class: 'mc-modal-close mc-img-lightbox-close-btn',
    'aria-label': 'Đóng xem hình phóng to',
    text: '×'
  });

  const stageEl = h('div', { class: 'mc-img-lightbox-stage' }, imgEl);

  const backdrop = h(
    'div',
    {
      class: 'mc-img-lightbox-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Xem phóng to hình ảnh'
    },
    h(
      'div',
      { class: 'mc-img-lightbox-dialog', onclick: (e) => e.stopPropagation() },
      h(
        'div',
        { class: 'mc-img-lightbox-toolbar' },
        hintEl,
        h(
          'div',
          { class: 'mc-img-lightbox-actions' },
          h('div', { class: 'mc-img-lightbox-stepper' }, zoomOutBtn, zoomReadout, zoomInBtn),
          zoomBtn,
          closeBtn
        )
      ),
      stageEl
    )
  );

  const captureInitialSize = () => {
    if (zoomPercent !== 100) return;
    const rect = imgEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      initW = rect.width;
      initH = rect.height;
    }
  };

  const computeBaseFitSize = () => {
    const availW = Math.max(160, stageEl.clientWidth - 36);
    const availH = Math.max(140, stageEl.clientHeight - 36);
    const nw = imgEl.naturalWidth || initW || 480;
    const nh = imgEl.naturalHeight || initH || 320;
    const fitRatio = Math.min(1, availW / nw, availH / nh);
    return {
      w: Math.max(40, nw * fitRatio),
      h: Math.max(40, nh * fitRatio)
    };
  };

  const syncToolbarUi = () => {
    const isScaled = zoomPercent !== 100;
    zoomReadout.textContent = `${zoomPercent}%`;
    zoomOutBtn.disabled = zoomPercent <= MIN_ZOOM;
    zoomInBtn.disabled = zoomPercent >= MAX_ZOOM;
    zoomBtn.setAttribute('aria-pressed', String(isScaled));
    zoomBtn.textContent = isScaled ? 'Thu gọn vừa màn hình' : 'Phóng to';
    hintEl.textContent = zoomPercent > 100
      ? 'Kéo chuột để di chuyển · Bấm vào hình hoặc nút để thu gọn'
      : 'Bấm vào hình, lăn chuột hoặc dùng nút +/− để thu phóng';
  };

  const applyZoom = (nextZoom, focalClientX = null, focalClientY = null) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(nextZoom)));
    if (zoomPercent === 100) captureInitialSize();

    const stageRect = stageEl.getBoundingClientRect();
    const anchorX = Number.isFinite(focalClientX) ? focalClientX : stageRect.left + stageRect.width / 2;
    const anchorY = Number.isFinite(focalClientY) ? focalClientY : stageRect.top + stageRect.height / 2;
    const beforeRect = imgEl.getBoundingClientRect();
    const relX = beforeRect.width > 0 ? Math.min(1, Math.max(0, (anchorX - beforeRect.left) / beforeRect.width)) : 0.5;
    const relY = beforeRect.height > 0 ? Math.min(1, Math.max(0, (anchorY - beforeRect.top) / beforeRect.height)) : 0.5;

    zoomPercent = clamped;

    if (zoomPercent === 100) {
      imgEl.classList.remove('is-zoomed', 'is-dragging');
      imgEl.removeAttribute('width');
      imgEl.removeAttribute('height');
      stageEl.scrollLeft = 0;
      stageEl.scrollTop = 0;
    } else {
      const base = computeBaseFitSize();
      const targetW = Math.max(32, Math.round((base.w * zoomPercent) / 100));
      const targetH = Math.max(32, Math.round((base.h * zoomPercent) / 100));
      imgEl.setAttribute('width', String(targetW));
      imgEl.setAttribute('height', String(targetH));
      imgEl.classList.add('is-zoomed');

      const afterRect = imgEl.getBoundingClientRect();
      if (afterRect.width > 0 && afterRect.height > 0) {
        const nextAnchorX = afterRect.left + relX * afterRect.width;
        const nextAnchorY = afterRect.top + relY * afterRect.height;
        stageEl.scrollLeft += nextAnchorX - anchorX;
        stageEl.scrollTop += nextAnchorY - anchorY;
      }
    }

    syncToolbarUi();
  };

  const stepZoom = (direction, focalX = null, focalY = null) => {
    if (direction > 0) {
      const next = ZOOM_STEPS.find((step) => step > zoomPercent) ?? MAX_ZOOM;
      applyZoom(next, focalX, focalY);
    } else {
      const prev = [...ZOOM_STEPS].reverse().find((step) => step < zoomPercent) ?? MIN_ZOOM;
      applyZoom(prev, focalX, focalY);
    }
  };

  const toggleQuickZoom = (focalX = null, focalY = null) => {
    applyZoom(zoomPercent === 100 ? QUICK_ZOOM_PERCENT : 100, focalX, focalY);
  };

  const onImgLoad = () => {
    if (zoomPercent === 100) {
      captureInitialSize();
    } else {
      applyZoom(zoomPercent);
    }
  };

  const onMouseDown = (e) => {
    if (e.button !== 0 || zoomPercent <= 100) return;
    isDragging = true;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartScrollLeft = stageEl.scrollLeft;
    dragStartScrollTop = stageEl.scrollTop;
    imgEl.classList.add('is-dragging');
    e.preventDefault();
  };

  const onMouseMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (!dragMoved && (Math.abs(dx) >= 6 || Math.abs(dy) >= 6)) {
      dragMoved = true;
    }
    stageEl.scrollLeft = dragStartScrollLeft - dx;
    stageEl.scrollTop = dragStartScrollTop - dy;
  };

  const onMouseUp = () => {
    if (!isDragging) return;
    isDragging = false;
    imgEl.classList.remove('is-dragging');
    if (dragMoved) {
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    }
  };

  const onWheel = (e) => {
    if (e.deltaY === 0) return;
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY);
  };

  const onImgClick = (e) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    toggleQuickZoom(e.clientX, e.clientY);
  };

  const cleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    backdrop.remove();
    if (prevActive && typeof prevActive.focus === 'function' && prevActive.isConnected) {
      prevActive.focus();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      stepZoom(1);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      stepZoom(-1);
    } else if (e.key === '0') {
      e.preventDefault();
      applyZoom(100);
    }
  };

  imgEl.addEventListener('load', onImgLoad);
  imgEl.addEventListener('click', onImgClick);
  stageEl.addEventListener('mousedown', onMouseDown);
  stageEl.addEventListener('wheel', onWheel, { passive: false });
  zoomOutBtn.addEventListener('click', () => stepZoom(-1));
  zoomInBtn.addEventListener('click', () => stepZoom(1));
  zoomBtn.addEventListener('click', () => toggleQuickZoom());
  closeBtn.addEventListener('click', cleanup);
  backdrop.addEventListener('click', cleanup);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  document.addEventListener('keydown', onKeyDown);

  syncToolbarUi();
  document.body.append(backdrop);
  if (imgEl.complete) captureInitialSize();
  closeBtn.focus();
}

function createMediaFigure(mediaItem, { allowZoom = true } = {}) {
  const src = practiceImageSource(mediaItem);
  if (!src) return null;
  const imgProps = {
    src,
    alt: 'Hình minh họa câu hỏi',
    loading: 'lazy',
    decoding: 'async',
    class: allowZoom ? 'mc-q-image is-zoomable' : 'mc-q-image'
  };
  if (allowZoom) {
    imgProps.tabIndex = 0;
    imgProps.role = 'button';
    imgProps.title = 'Bấm để phóng to hình ảnh';
    imgProps['aria-label'] = 'Phóng to hình minh họa';
    imgProps.onclick = (e) => {
      e.stopPropagation();
      openPracticeImageLightbox(src, imgProps.alt);
    };
    imgProps.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        openPracticeImageLightbox(src, imgProps.alt);
      }
    };
  }
  const img = h('img', {
    ...imgProps,
    onerror: () => img.replaceWith(h('span', { class: 'meta', text: 'Không tải được hình minh họa' }))
  });
  return h('figure', { class: 'mc-q-figure' }, img);
}

function* splitMathParagraphs(text) {
  let paragraph = '';
  for (const part of parseForumMath(text, Infinity)) {
    if (part.type === 'math') {
      paragraph += part.raw;
      continue;
    }
    const lines = part.value.split(/\n+/);
    paragraph += lines[0];
    for (const line of lines.slice(1)) {
      if (paragraph.trim()) yield paragraph.trim();
      paragraph = line;
    }
  }
  if (paragraph.trim()) yield paragraph.trim();
}

// Render toàn bộ đoạn nội dung (có thể chứa bảng <table>, [[img:id]] / [[IMAGE:id]], dòng mới và LaTeX)
export function renderRichMathBlock(container, rawText, mediaList = [], options = {}) {
  container.replaceChildren();
  const text = String(rawText || '');
  const allowImageZoom = options.allowImageZoom !== false;
  const renderedMediaIds = new Set();
  for (const field of options.otherMediaFields || []) {
    for (const match of String(field || '').matchAll(/\[\[(?:IMAGE|img):([^\]]+)\]\]/gi)) {
      renderedMediaIds.add(match[1].trim());
    }
  }

  // Tách các khối <table>...</table>
  const blockRe = /(<table[\s\S]*?<\/table>)/gi;
  const segments = text.split(blockRe);

  for (const seg of segments) {
    if (!seg) continue;
    if (/^<table[\s\S]*<\/table>$/i.test(seg.trim())) {
      container.append(renderSafeTableElement(seg, mediaList, renderedMediaIds, { allowImageZoom }));
      continue;
    }

    for (const line of splitMathParagraphs(seg)) {
      const p = h('div', { class: 'mc-rich-line' });

      appendFormattedInlineMath(p, line, mediaList, renderedMediaIds, { allowImageZoom });
      container.append(p);
    }
  }

  // Hiển thị các hình ảnh đính kèm chưa có thẻ [[img:id]] trong lời dẫn
  if (options.appendUnreferenced !== false) {
    const onlySolution = Boolean(options.onlySolutionMedia);
    for (const m of mediaList || []) {
      if (!m || !m.id || renderedMediaIds.has(m.id)) continue;
      if (onlySolution && !m.inSolution) continue;
      if (!onlySolution && m.inSolution) continue;
      const fig = createMediaFigure(m, { allowZoom: allowImageZoom });
      if (fig) container.append(fig);
    }
  }
}

// Render câu hỏi có ô trống {{1}}, {{2}} ngay trong dòng văn bản (cho Điền khuyết & Kéo thả TSA)
export function renderInteractivePromptWithBlanks(container, question, currentResponse, onSlotChange, options = {}) {
  container.replaceChildren();
  const text = String(question.prompt || '');
  const mediaList = question.media || [];
  const mediaMap = new Map(mediaList.map((m) => [m.id, m]));
  const renderedMediaIds = new Set();
  for (const label of question.cards || []) {
    for (const match of String(label).matchAll(/\[\[(?:IMAGE|img):([^\]]+)\]\]/gi)) {
      renderedMediaIds.add(match[1].trim());
    }
  }

  const isDragDrop = question.type === 'drag_drop';
  const cards = Array.isArray(question.cards) ? question.cards : [];
  const slotCount =
    question.blankCount ||
    question.slotCount ||
    (Array.isArray(question.blanks) ? question.blanks.length : 0) ||
    (Array.isArray(question.answer) ? question.answer.length : 1);

  const values = Array.isArray(currentResponse)
    ? [...currentResponse]
    : Array.from({ length: slotCount }, () => '');
  while (values.length < slotCount) values.push('');

  const segments = text.split(/(<table[\s\S]*?<\/table>)/gi);
  for (const seg of segments) {
    if (!seg) continue;
    if (/^<table[\s\S]*<\/table>$/i.test(seg.trim())) {
      container.append(renderSafeTableElement(seg.trim(), mediaList, renderedMediaIds));
      continue;
    }

    for (const paragraph of splitMathParagraphs(seg)) {
      const trimmed = parseForumMath(paragraph, Infinity).map(part => {
        if (part.type === 'text') return part.value;
        const fragments = part.latex.split(/(\{\{\s*\d{1,2}\s*\}\})/);
        if (fragments.length === 1) return part.raw;
        return fragments.map((fragment, index) =>
          index % 2 || !fragment.trim() ? fragment : `\\(${fragment}\\)`
        ).join('');
      }).join('');
      const lineEl = h('div', { class: 'mc-rich-line mc-inline-slots-line' });
    const slotRe = /\{\{\s*(\d{1,2})\s*\}\}|\[\[(?:IMAGE|img):([^\]]+)\]\]/gi;
    let lastIdx = 0;
    let m;

    while ((m = slotRe.exec(trimmed)) !== null) {
      if (m.index > lastIdx) {
        appendFormattedInlineMath(lineEl, trimmed.slice(lastIdx, m.index), mediaList, renderedMediaIds);
      }
      if (m[2]) {
        const imgId = m[2].trim();
        renderedMediaIds.add(imgId);
        const fig = createMediaFigure(mediaMap.get(imgId));
        lineEl.append(fig || h('span', { class: 'meta', text: 'Thiếu hình minh họa' }));
        lastIdx = m.index + m[0].length;
      } else {
        const slotNum = Math.max(1, Number(m[1]));
        const slotIdx = slotNum - 1;
        const curVal = values[slotIdx] || '';
        let slotNode = null;

        if (options.readOnly) {
          slotNode = h('strong', { text: `[Ô ${slotNum}]` });
        } else if (!isDragDrop) {
          // Ô nhập điền khuyết trực tiếp trong câu
          const inp = h('input', {
            type: 'text',
            class: `mc-inline-blank-input${curVal ? ' is-filled' : ''}`,
            value: curVal,
            placeholder: 'Nhập đáp án',
            'aria-label': `Ô trống ${slotNum}`,
            oninput: (e) => {
              const next = [...values];
              next[slotIdx] = e.target.value;
              values[slotIdx] = e.target.value;
              inp.classList.toggle('is-filled', Boolean(e.target.value.trim()));
              onSlotChange(next);
            }
          });
          slotNode = inp;
        } else {
          // Ô thả thẻ kéo thả (hỗ trợ cả Kéo-Thả HTML5 lẫn Chạm-Chọn trên điện thoại)
          const cardIdx = /^T(\d{1,2})$/i.exec(curVal) ? Number(RegExp.$1) - 1 : -1;
          const cardText = cardIdx >= 0 && cards[cardIdx] ? cards[cardIdx] : '';

          const dropSlot = h('button', {
            type: 'button',
            class: `mc-drag-slot${cardText ? ' is-filled' : ''}${options.activeCardToken ? ' is-awaiting-drop' : ''}`,
            'data-slot-index': String(slotIdx),
            'aria-label': cardText ? null : `Ô thả thẻ ${slotNum}`,
            ondragover: (e) => {
              e.preventDefault();
              dropSlot.classList.add('is-dragover');
            },
            ondragleave: () => {
              dropSlot.classList.remove('is-dragover');
            },
            ondrop: (e) => {
              e.preventDefault();
              dropSlot.classList.remove('is-dragover');
              const token = e.dataTransfer?.getData('text/plain') || '';
              if (!/^T\d{1,2}$/i.test(token)) return;
              const next = values.map((v, idx) => (v === token && idx !== slotIdx ? '' : v));
              next[slotIdx] = token.toUpperCase();
              onSlotChange(next);
            },
            onclick: () => {
              const pickedToken = options.getSelectedCardToken?.();
              if (pickedToken) {
                const next = values.map((v, idx) => (v === pickedToken && idx !== slotIdx ? '' : v));
                next[slotIdx] = pickedToken;
                options.clearSelectedCardToken?.();
                onSlotChange(next);
              } else if (curVal) {
                // Nhấn vào ô đã điền để gỡ thẻ trả về kho
                const next = [...values];
                next[slotIdx] = '';
                onSlotChange(next);
              }
            }
          });

          if (cardText) {
            const labelSpan = h('span', { class: 'mc-drag-slot-content' });
            appendFormattedInlineMath(labelSpan, cardText, mediaList, renderedMediaIds, { allowImageZoom: false });
            dropSlot.append(
              h('span', { class: 'mc-drag-slot-num', text: `(${slotNum})` }),
              labelSpan,
              h('span', { class: 'mc-drag-slot-clear', title: 'Gỡ thẻ', text: '×' })
            );
          } else {
            dropSlot.append(
              h('span', {
                class: 'mc-drag-slot-placeholder',
                text: 'Chọn hoặc kéo thẻ'
              })
            );
          }
          slotNode = dropSlot;
        }

        let nextIdx = m.index + m[0].length;
        const trailingPunct = /^([.,;:!?)\]}]+)/.exec(trimmed.slice(nextIdx));
        if (trailingPunct && slotNode) {
          lineEl.append(
            h('span', { class: 'mc-nowrap-punct' }, slotNode, document.createTextNode(trailingPunct[1]))
          );
          nextIdx += trailingPunct[1].length;
        } else if (slotNode) {
          lineEl.append(slotNode);
        }
        lastIdx = nextIdx;
      }
    }

      if (lastIdx < trimmed.length) {
        appendFormattedInlineMath(lineEl, trimmed.slice(lastIdx), mediaList, renderedMediaIds);
      }
      container.append(lineEl);
    }
  }

  for (const m of mediaList) {
    if (m && m.id && !m.inSolution && !renderedMediaIds.has(m.id)) {
      const fig = createMediaFigure(m);
      if (fig) container.append(fig);
    }
  }
}

// Tạo lớp phủ Watermark chéo chống chụp màn hình (lưới 3x2 trên desktop/tablet, 2x3 trên mobile)
export function createWatermarkLayer(access) {
  const code = access?.studentCode || 'MC';
  const name = access?.displayName || 'Học sinh MC';
  const stamp = `MC - ${code} - ${name}`;
  const layer = h('div', { class: 'mc-exam-watermark', 'aria-hidden': 'true' });
  for (let i = 0; i < 6; i++) {
    layer.append(h('span', { class: 'mc-exam-watermark-item', text: stamp }));
  }
  return layer;
}

const REPORT_CATEGORY_OPTIONS = [
  { key: 'content_error', label: 'Đề sai / lỗi công thức' },
  { key: 'wrong_answer', label: 'Sai đáp án' },
  { key: 'media_error', label: 'Thiếu / lỗi hình ảnh' },
  { key: 'solution_error', label: 'Lỗi lời giải' },
  { key: 'duplicate_question', label: 'Trùng câu hỏi' },
  { key: 'other', label: 'Khác' }
];

const REPORT_CATEGORY_LABELS = Object.fromEntries(REPORT_CATEGORY_OPTIONS.map((o) => [o.key, o.label]));

function findQuestionIndexByFocus(questions, { questionId = '', questionCode = '', questionOrder = 0 } = {}) {
  const list = Array.isArray(questions) ? questions : [];
  if (!list.length) return -1;
  let idx = -1;
  if (questionId) {
    idx = list.findIndex((q) => q && q.id === questionId);
  }
  if (idx < 0 && questionCode) {
    idx = list.findIndex((q) => q && (q.questionCode || q.question_code) === questionCode);
  }
  const numOrder = Number(questionOrder) || 0;
  if (idx < 0 && numOrder > 0) {
    idx = list.findIndex((q) => q && Number(q.order || q.displayNumber) === numOrder);
    if (idx < 0 && numOrder <= list.length) {
      idx = numOrder - 1;
    }
  }
  return idx;
}

function formatStudentResponseSummary(q, resp) {
  if (resp === undefined || resp === null || resp === '') return 'Chưa trả lời';
  if (q?.type === 'single') return `Chọn: ${String(resp).toUpperCase()}`;
  if (q?.type === 'multiple') {
    const arr = Array.isArray(resp) ? resp : [];
    return arr.length ? `Chọn: ${arr.map((x) => String(x).toUpperCase()).join(', ')}` : 'Chưa trả lời';
  }
  if (q?.type === 'true_false') {
    const arr = Array.isArray(resp) ? resp : [];
    const filled = arr
      .map((val, idx) => (val === true || val === false ? `${String.fromCharCode(97 + idx)}:${val ? 'Đúng' : 'Sai'}` : null))
      .filter(Boolean);
    return filled.length ? filled.join(' · ') : 'Chưa trả lời';
  }
  if (q?.type === 'fill_blank' || q?.type === 'drag_drop') {
    const arr = Array.isArray(resp) ? resp : [];
    const filled = arr.map((v, i) => `(${i + 1}) ${v || '—'}`);
    return filled.length ? filled.join(' · ') : 'Chưa trả lời';
  }
  if (typeof resp === 'object') {
    const entries = Object.entries(resp).filter(([, v]) => v !== '' && v !== null && v !== undefined);
    return entries.length ? entries.map(([k, v]) => `${k}: ${v}`).join(', ') : 'Chưa trả lời';
  }
  return `Trả lời: ${String(resp)}`;
}

function renderSingleQuestionPreview(previewBox, activeQ, displayNumber) {
  if (!previewBox || !activeQ) return;
  previewBox.replaceChildren();
  previewBox.append(
    h(
      'div',
      { class: 'mc-preview-head' },
      h('strong', { text: `Xem trước hiển thị Câu ${displayNumber}` }),
      activeQ.questionCode ? h('span', { class: 'mc-q-code-badge', text: `#${activeQ.questionCode}` }) : null
    )
  );
  if (activeQ.passageContent) {
    const pBlock = h('div', { class: 'mc-passage-box' });
    const pBody = h('div', { class: 'mc-passage-body' });
    renderRichMathBlock(pBody, activeQ.passageContent, activeQ.passageMedia || []);
    pBlock.append(h('div', { class: 'mc-passage-badge', text: 'NGỮ LIỆU CỤM CÂU HỎI' }), pBody);
    previewBox.append(pBlock);
  }
  const pPrompt = h('div', { class: 'mc-q-prompt' });
  if (activeQ.type === 'fill_blank' || activeQ.type === 'drag_drop') {
    renderInteractivePromptWithBlanks(pPrompt, activeQ, [], null, { readOnly: true });
  } else {
    renderRichMathBlock(pPrompt, activeQ.prompt, activeQ.media || [], {
      otherMediaFields: [...(activeQ.options || []), ...(activeQ.statements || [])]
    });
  }
  previewBox.append(pPrompt);

  if (activeQ.type === 'single' || activeQ.type === 'multiple') {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const optWrap = h('div', { class: 'mc-sol-options-grid' });
    (activeQ.options || []).forEach((optText, oIdx) => {
      const letKey = letters[oIdx] || String(oIdx + 1);
      const isCorr =
        activeQ.type === 'single'
          ? activeQ.answer === letKey
          : Array.isArray(activeQ.answers) && activeQ.answers.includes(letKey);
      const optNode = h('div', { class: 'mc-opt-text' });
      renderRichMathBlock(optNode, optText, activeQ.media || [], { appendUnreferenced: false });
      optWrap.append(
        h(
          'div',
          { class: `mc-sol-option-item${isCorr ? ' is-correct-opt' : ''}` },
          h('span', { class: 'mc-opt-letter', text: letKey }),
          optNode,
          isCorr ? h('span', { class: 'mc-opt-tag is-corr', text: 'Đáp án đúng' }) : null
        )
      );
    });
    previewBox.append(optWrap);
  } else if (activeQ.type === 'true_false') {
    const stWrap = h('div', { class: 'mc-sol-options-grid' });
    (activeQ.statements || []).forEach((stText, sIdx) => {
      const letKey = String.fromCharCode(97 + sIdx);
      const isTrue = activeQ.answers?.[sIdx] === true;
      const stNode = h('div', { class: 'mc-opt-text' });
      renderRichMathBlock(stNode, stText, activeQ.media || [], { appendUnreferenced: false });
      stWrap.append(
        h(
          'div',
          { class: `mc-sol-option-item${isTrue ? ' is-correct-opt' : ''}` },
          h('span', { class: 'mc-opt-letter', text: `${letKey})` }),
          stNode,
          h('span', {
            class: `mc-opt-tag ${isTrue ? 'is-corr' : 'is-neutral'}`,
            text: isTrue ? 'Đúng' : 'Sai'
          })
        )
      );
    });
    previewBox.append(stWrap);
  } else if (activeQ.type === 'short') {
    previewBox.append(
      h(
        'div',
        { class: 'mc-sol-short-box' },
        h('span', { text: 'Đáp án đúng: ' }),
        h('strong', { text: (activeQ.accepted || []).join(' | ') || '—' })
      )
    );
  }

  if (activeQ.solution) {
    const solPreview = h('div', { class: 'mc-sol-explanation' });
    const solBody = h('div', { class: 'mc-sol-explanation-body' });
    renderRichMathBlock(solBody, activeQ.solution, activeQ.media || [], { onlySolutionMedia: true });
    solPreview.append(h('div', { class: 'mc-sol-explanation-title', text: 'LỜI GIẢI CHI TIẾT' }), solBody);
    previewBox.append(solPreview);
  }
}

function createQuestionTypeSpecificEditor(activeQ, onPreviewChange) {
  const typeSpecificEditor = h('div', { class: 'mc-type-specific-editor' });
  const radioName = `single_corr_${Math.random().toString(36).slice(2, 8)}`;
  if (activeQ.type === 'single') {
    const letters = ['A', 'B', 'C', 'D'];
    if (!Array.isArray(activeQ.options) || activeQ.options.length < 4) {
      activeQ.options = ['Phương án A', 'Phương án B', 'Phương án C', 'Phương án D'];
    }
    letters.forEach((letKey, oIdx) => {
      typeSpecificEditor.append(
        h(
          'div',
          { class: 'mc-opt-edit-row' },
          h(
            'label',
            { class: 'mc-radio-corr' },
            h('input', {
              type: 'radio',
              name: radioName,
              checked: activeQ.answer === letKey,
              onchange: () => {
                activeQ.answer = letKey;
                onPreviewChange();
              }
            }),
            `[${letKey}] Đúng`
          ),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: activeQ.options[oIdx] || '',
            oninput: (e) => {
              activeQ.options[oIdx] = e.target.value;
              onPreviewChange();
            }
          })
        )
      );
    });
  } else if (activeQ.type === 'multiple') {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    if (!Array.isArray(activeQ.options) || activeQ.options.length < 2) {
      activeQ.options = ['', '', '', ''];
    }
    if (!Array.isArray(activeQ.answers)) activeQ.answers = ['A'];
    activeQ.options.forEach((optVal, oIdx) => {
      const letKey = letters[oIdx];
      typeSpecificEditor.append(
        h(
          'div',
          { class: 'mc-opt-edit-row' },
          h(
            'label',
            { class: 'mc-radio-corr' },
            h('input', {
              type: 'checkbox',
              checked: activeQ.answers.includes(letKey),
              onchange: (e) => {
                const s = new Set(activeQ.answers);
                if (e.target.checked) s.add(letKey);
                else s.delete(letKey);
                activeQ.answers = [...s].sort();
                onPreviewChange();
              }
            }),
            `[${letKey}]`
          ),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: optVal || '',
            oninput: (e) => {
              activeQ.options[oIdx] = e.target.value;
              onPreviewChange();
            }
          })
        )
      );
    });
  } else if (activeQ.type === 'true_false') {
    if (!Array.isArray(activeQ.statements) || !activeQ.statements.length) {
      activeQ.statements = ['Mệnh đề a', 'Mệnh đề b', 'Mệnh đề c', 'Mệnh đề d'];
      activeQ.answers = [true, false, true, true];
    }
    activeQ.statements.forEach((stVal, sIdx) => {
      const letKey = String.fromCharCode(97 + sIdx);
      typeSpecificEditor.append(
        h(
          'div',
          { class: 'mc-opt-edit-row' },
          h(
            'select',
            {
              class: 'mc-select is-compact',
              onchange: (e) => {
                activeQ.answers[sIdx] = e.target.value === 'true';
                onPreviewChange();
              }
            },
            h('option', { value: 'true', selected: activeQ.answers?.[sIdx] === true, text: `Ý ${letKey}: Đúng` }),
            h('option', { value: 'false', selected: activeQ.answers?.[sIdx] === false, text: `Ý ${letKey}: Sai` })
          ),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: stVal || '',
            oninput: (e) => {
              activeQ.statements[sIdx] = e.target.value;
              onPreviewChange();
            }
          })
        )
      );
    });
  } else if (activeQ.type === 'short') {
    typeSpecificEditor.append(
      h(
        'label',
        { class: 'mc-field-label' },
        h('span', { text: 'Đáp án đúng (ngăn cách nhiều cách ghi bằng dấu | , ví dụ: 2,5 | 5/2)' }),
        h('input', {
          type: 'text',
          class: 'mc-input',
          value: (activeQ.accepted || []).join(' | '),
          oninput: (e) => {
            activeQ.accepted = e.target.value
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean);
            onPreviewChange();
          }
        })
      )
    );
  } else if (activeQ.type === 'fill_blank') {
    const blanks = Array.isArray(activeQ.blanks) ? activeQ.blanks : [{ accepted: [''], kind: 'text' }];
    activeQ.blanks = blanks;
    blanks.forEach((bObj, bIdx) => {
      typeSpecificEditor.append(
        h(
          'label',
          { class: 'mc-field-label' },
          h('span', { text: `Đáp án ô trống {{${bIdx + 1}}} (ngăn nhiều cách viết bằng dấu | )` }),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: (bObj.accepted || []).join(' | '),
            oninput: (e) => {
              bObj.accepted = e.target.value
                .split('|')
                .map((s) => s.trim())
                .filter(Boolean);
              onPreviewChange();
            }
          })
        )
      );
    });
  } else if (activeQ.type === 'drag_drop') {
    typeSpecificEditor.append(
      h(
        'label',
        { class: 'mc-field-label' },
        h('span', { text: 'Danh sách thẻ [THẺ] T1, T2, ... (mỗi dòng 1 thẻ)' }),
        h('textarea', {
          class: 'mc-input mc-textarea',
          rows: 3,
          value: (activeQ.cards || []).join('\n'),
          oninput: (e) => {
            activeQ.cards = e.target.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
            onPreviewChange();
          }
        })
      ),
      h(
        'label',
        { class: 'mc-field-label' },
        h('span', { text: 'Mã thẻ đúng cho từng ô {{1}}, {{2}}... (ngăn bằng dấu phẩy, ví dụ: T4, T1, T2)' }),
        h('input', {
          type: 'text',
          class: 'mc-input',
          value: (activeQ.answer || []).join(', '),
          oninput: (e) => {
            activeQ.answer = e.target.value
              .split(/[,;\s]+/)
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean);
            onPreviewChange();
          }
        })
      )
    );
  }
  return typeSpecificEditor;
}

// Hộp thoại Báo lỗi câu hỏi (#MC-xxxx)
export function openReportQuestionModal({ api, status, attemptId, examId, question, onReported = null }) {
  const existingBackdrop = document.getElementById('mc-report-question-backdrop');
  if (existingBackdrop) existingBackdrop.remove();
  const qCode = question.questionCode || `Q-${question.displayNumber || 1}`;
  const backdrop = h('div', { id: 'mc-report-question-backdrop', class: 'mc-modal-backdrop mc-report-question-backdrop' });
  const closeModal = () => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  document.addEventListener('keydown', onKeyDown);
  let selectedCategory = 'content_error';
  const noteInput = h('textarea', {
    class: 'mc-input mc-textarea',
    rows: 3,
    maxLength: 2000,
    placeholder: 'Mô tả chi tiết lỗi (không bắt buộc nếu đã chọn phân loại phía trên)...'
  });
  const errEl = h('p', { class: 'form-error', hidden: true });
  const submitBtn = h('button', { type: 'submit', class: 'mc-btn mc-btn-primary', text: 'Gửi báo lỗi' });

  const catGrid = h('div', { class: 'mc-report-cat-grid', role: 'radiogroup', 'aria-label': 'Phân loại lỗi câu hỏi' });
  const syncCategoryUi = () => {
    for (const btn of catGrid.children) {
      const active = btn.dataset.cat === selectedCategory;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    noteInput.placeholder =
      selectedCategory === 'other'
        ? 'Nhập mô tả lỗi câu hỏi (tối thiểu 5 ký tự)...'
        : 'Ghi chú thêm cho Thầy/Cô (không bắt buộc)...';
    errEl.hidden = true;
  };
  for (const opt of REPORT_CATEGORY_OPTIONS) {
    const chipBtn = h('button', {
      type: 'button',
      class: `mc-report-cat-chip${opt.key === selectedCategory ? ' is-active' : ''}`,
      'data-cat': opt.key,
      role: 'radio',
      'aria-checked': opt.key === selectedCategory ? 'true' : 'false',
      text: opt.label,
      onclick: () => {
        selectedCategory = opt.key;
        syncCategoryUi();
      }
    });
    catGrid.append(chipBtn);
  }
  noteInput.addEventListener('input', () => {
    if (!errEl.hidden) errEl.hidden = true;
  });

  const form = h(
    'form',
    {
      class: 'mc-modal-card mc-report-student-modal',
      onsubmit: async (e) => {
        e.preventDefault();
        const note = noteInput.value.trim();
        if (selectedCategory === 'other' && note.length < 5) {
          errEl.textContent = 'Vui lòng nhập mô tả lỗi (ít nhất 5 ký tự) hoặc chọn một phân loại phía trên.';
          errEl.hidden = false;
          noteInput.focus();
          return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang gửi...';
        errEl.hidden = true;
        try {
          await api('/api/practice/report-error', {
            method: 'POST',
            body: {
              attemptId,
              examId,
              questionId: question.id,
              questionCode: qCode,
              category: selectedCategory,
              note
            }
          });
          closeModal();
          if (typeof onReported === 'function') {
            onReported({ questionId: question.id, questionCode: qCode, category: selectedCategory, note });
          }
          status(`Đã gửi báo lỗi cho câu ${question.displayNumber || ''} (#${qCode}). Cảm ơn bạn!`, false, 'success');
        } catch (err) {
          errEl.textContent = err?.message || 'Không thể gửi báo lỗi. Vui lòng thử lại.';
          errEl.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Gửi báo lỗi';
        }
      }
    },
    h(
      'div',
      { class: 'mc-modal-header' },
      h('h3', { text: `Báo lỗi Câu ${question.displayNumber || ''} · Mã #${qCode}` }),
      h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại', onclick: closeModal, text: '×' })
    ),
    h(
      'div',
      { class: 'mc-modal-body mc-report-student-body' },
      errEl,
      h(
        'div',
        { class: 'mc-report-cat-block' },
        h('span', { class: 'mc-report-cat-title', text: 'Chọn nhanh vấn đề bạn gặp phải' }),
        catGrid
      ),
      h(
        'label',
        { class: 'mc-field-label' },
        h('span', { text: 'Mô tả chi tiết (tùy chọn)' }),
        noteInput
      )
    ),
    h(
      'div',
      { class: 'mc-modal-footer' },
      h('button', { type: 'button', class: 'mc-btn mc-btn-outline', onclick: closeModal, text: 'Hủy' }),
      submitBtn
    )
  );

  backdrop.append(form);
  document.body.append(backdrop);
  noteInput.focus();
}

// ============================================================================
// GIAI ĐOẠN 3: TRANG KẾT QUẢ & LỜI GIẢI CHI TIẾT (2 CỘT CHUẨN 9STUDY)
// ============================================================================
export function mountResultReviewOverlay({
  resultData,
  access,
  api,
  status,
  onRetakeExam,
  onCloseToLobby,
  showHsaSummaryFirst = false
}) {
  const existing = document.getElementById('mc-practice-fullscreen-root');
  if (existing) existing.remove();

  const overlay = h('div', {
    id: 'mc-practice-fullscreen-root',
    class: 'mc-exam-fullscreen-overlay is-result-mode'
  });
  document.body.append(overlay);
  document.body.classList.add('mc-exam-body-lock');

  const cleanupAndClose = () => {
    overlay.remove();
    document.body.classList.remove('mc-exam-body-lock');
    if (typeof onCloseToLobby === 'function') onCloseToLobby();
  };

  let currentData = resultData;
  let showingHsaTable = Boolean(showHsaSummaryFirst && currentData.examType === 'hsa');
  let activeLeftTab = 'overview'; // 'overview' | 'by_type'
  let activeRightFilter = 'all'; // 'all' | 'correct' | 'wrong' | 'skipped'
  const reportedQuestionSet = new Set();
  const markReportedBtn = (btn) => {
    if (!btn) return;
    btn.classList.add('is-reported');
    btn.title = 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)';
    btn.setAttribute('aria-label', 'Đã báo lỗi câu hỏi');
    btn.replaceChildren(uiIcon('check', 16), h('span', { class: 'mc-q-action-label', text: 'Đã báo lỗi' }));
  };

  function render() {
    overlay.replaceChildren();
    overlay.append(createWatermarkLayer(access));

    if (showingHsaTable) {
      // Màn hình KẾT QUẢ HOÀN THÀNH BÀI THI chuẩn 9Study HSA
      const secMap = new Map((currentData.sectionSummary || []).map((s) => [s.section, s]));
      const p1 = secMap.get('part_1');
      const p2 = secMap.get('part_2');
      const p3 = secMap.get('part_3');

      const totalQuestionsCount =
        (p1?.total || 0) + (p2?.total || 0) + (p3?.total || 0) ||
        (Array.isArray(currentData.questions) ? currentData.questions.length : 150);
      const totalPct =
        currentData.max > 0 ? ((Number(currentData.score || 0) / Number(currentData.max)) * 100).toFixed(1) : '0.0';

      const buildPartRow = (label, partData) => {
        if (!partData) return null;
        const pct = partData.max > 0 ? ((Number(partData.earned || 0) / Number(partData.max)) * 100).toFixed(1) : '0.0';
        return h(
          'tr',
          {},
          h('td', { class: 'is-left', text: label }),
          h('td', { text: String(partData.total || 50) }),
          h('td', { text: `${partData.earned ?? 0}/${partData.max ?? 50}` }),
          h('td', { text: `${pct}%` })
        );
      };

      const p3ComboObj = HSA_COMBINATIONS.find(
        (c) => c.code.toUpperCase() === String(currentData.selectedCombination || '').toUpperCase()
      );
      const p3Label =
        String(currentData.selectedCombination || '').toLowerCase() === 'english'
          ? 'Phần 3: Tiếng Anh'
          : `Phần 3: Khoa học${p3ComboObj ? ` (${p3ComboObj.name})` : ''}`;

      const hsaTopBar = h(
        'header',
        {
          class: 'mc-hsa-9s-topbar'
        },
        h(
          'div',
          { class: 'mc-hsa-9s-topbar-left' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-hsa-9s-top-exit-btn',
              'aria-label': 'Thoát',
              title: 'Thoát',
              onclick: () => {
                overlay.remove();
                document.body.classList.remove('mc-exam-body-lock');
                if (typeof onRetakeExam === 'function') onRetakeExam();
                else if (typeof onCloseToLobby === 'function') onCloseToLobby();
              }
            },
            uiIcon('arrowLeft', 18),
            h('span', { class: 'mc-hsa-exit-label', text: 'Thoát' })
          )
        ),
        h(
          'div',
          { class: 'mc-hsa-9s-topbar-center' },
          h('div', {
            class: 'mc-hsa-9s-top-title',
            text: (formatExamTitleDisplay(currentData.examTitle) || 'ĐỀ THI THỬ ĐÁNH GIÁ NĂNG LỰC HSA').toUpperCase()
          })
        ),
        h(
          'div',
          { class: 'mc-hsa-9s-topbar-right' }
        )
      );

      const summaryWrap = h(
        'div',
        {
          class: 'mc-hsa-summary-screen'
        },
        hsaTopBar,
        h(
          'div',
          { class: 'mc-hsa-summary-card' },
          h('h2', { class: 'mc-hsa-9s-res-heading', text: 'KẾT QUẢ HOÀN THÀNH BÀI THI' }),
          h(
            'div',
            { class: 'mc-hsa-9s-res-candidate' },
            h('span', {}, 'Họ và tên: ', h('strong', { text: currentData.candidateName || access?.displayName || 'Học sinh' })),
            h('span', {}, 'Mã số: ', h('strong', { text: currentData.candidateCode || (currentData.isPreview ? (currentData.candidateRoleLabel || 'Ban điều hành') : (access?.studentCode || currentData.uid || '20260001')) })),
            h('span', {}, 'SBD: ', h('strong', { text: '1' }))
          ),
          h('div', {
            class: 'mc-hsa-9s-res-rawscore',
            text: `Điểm gốc: ${currentData.score}/${currentData.max}`
          }),
          h('h3', { class: 'mc-hsa-9s-res-subheading', text: 'DIỄN GIẢI CHI TIẾT' }),
          h(
            'table',
            { class: 'mc-hsa-summary-table' },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { class: 'is-left', text: 'Phần thi' }),
                h('th', { text: 'Số câu' }),
                h('th', { text: 'Điểm gốc' }),
                h('th', { text: '% đạt' })
              )
            ),
            h(
              'tbody',
              {},
              buildPartRow('Phần 1: Tư duy Định lượng', p1),
              buildPartRow('Phần 2: Tư duy Định tính', p2),
              buildPartRow(p3Label, p3),
              h(
                'tr',
                { class: 'is-total-row' },
                h('td', { class: 'is-left', text: 'Tổng' }),
                h('td', { text: String(totalQuestionsCount) }),
                h('td', { text: `${currentData.score}/${currentData.max}` }),
                h('td', { text: `${totalPct}%` })
              )
            )
          ),
          h(
            'div',
            { class: 'mc-hsa-9s-res-notes' },
            h('p', { text: 'Vui lòng giữ nguyên giao diện này và đợi ký nhận nộp bài.' }),
            h('p', {
              text: 'Sau ký nhận nộp bài, bạn có thể đóng bài thi bằng việc bấm nút <Đã ký nhận nộp bài. Đóng bài thi>.'
            }),
            h('p', {
              class: 'is-bold',
              text: 'Bạn chỉ được rời khỏi phòng thi khi cán bộ coi thi cho phép.'
            })
          ),
          h(
            'div',
            { class: 'mc-hsa-summary-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'mc-hsa-9s-res-btn is-review',
                onclick: () => {
                  showingHsaTable = false;
                  render();
                }
              },
              'Xem lại bài thi (ở một tab khác)'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mc-hsa-9s-res-btn is-close',
                onclick: cleanupAndClose
              },
              'Đã ký nhận nộp bài. Đóng bài thi.'
            )
          )
        )
      );
      overlay.append(summaryWrap);
      return;
    }

    const results = Array.isArray(currentData.results) ? currentData.results : [];
    const questions = renumberClientExamQuestions(
      Array.isArray(currentData.questions) ? currentData.questions : [],
      {
        examType: currentData.examType,
        practiceMode: currentData.practiceMode
      }
    );
    const resultByQId = new Map(results.map((r) => [r.id, r]));

    const correctCount = results.filter((r) => r.answered && r.correct).length;
    const wrongCount = results.filter((r) => r.answered && !r.correct).length;
    const skippedCount = results.filter((r) => !r.answered).length;
    const scorePct = currentData.max > 0 ? Math.min(100, Math.round((currentData.score / currentData.max) * 100)) : 0;

    // Header trên cùng
    const topBar = h(
      'header',
      { class: `mc-result-topbar is-${currentData.examType || 'thptqg'}` },
      h(
        'div',
        { class: 'mc-result-topbar-left' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-ghost mc-result-back-btn',
            'aria-label': 'Quay về Sảnh đề',
            title: 'Quay về Sảnh đề',
            onclick: cleanupAndClose
          },
          uiIcon('arrowLeft', 18),
          h('span', { class: 'mc-result-back-label', text: 'Quay về Sảnh đề' })
        ),
        h('h1', { class: 'mc-result-exam-title', text: formatExamTitleDisplay(currentData.examTitle) || 'Kết quả bài thi' })
      ),
      h(
        'div',
        { class: 'mc-result-topbar-right' },
        Array.isArray(currentData.history) && currentData.history.length > 1
          ? h(
              'select',
              {
                class: 'mc-select',
                'aria-label': 'Chọn lần làm bài để xem lại',
                onchange: async (e) => {
                  const nextAttId = e.target.value;
                  if (!nextAttId || nextAttId === currentData.attemptId) return;
                  try {
                    status('Đang tải kết quả lần làm bài...', false, 'loading');
                    const loaded = await api(`/api/practice/exams/${currentData.examId}/attempts/${nextAttId}`);
                    status('');
                    currentData = loaded;
                    render();
                  } catch (err) {
                    status(err?.message || 'Không tải được lần làm bài.', true);
                  }
                }
              },
              ...currentData.history.map((hItem) =>
                h('option', {
                  value: hItem.attemptId,
                  selected: hItem.attemptId === currentData.attemptId,
                  text: `${currentData.isPreview || hItem.isPreview ? `Làm thử lần ${hItem.attemptNo}` : `Lần ${hItem.attemptNo}`}: ${hItem.score}/${hItem.max} điểm (${formatDateTimeVi(hItem.submittedAt)})`
                })
              )
            )
          : null,
        onRetakeExam
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-primary',
                onclick: () => {
                  overlay.remove();
                  document.body.classList.remove('mc-exam-body-lock');
                  onRetakeExam();
                }
              },
              currentData.isPreview ? 'Làm thử lại đề' : 'Làm lại đề này'
            )
          : null
      )
    );

    // Cột trái: Vòng tròn điểm + 4 chỉ số + Tabs (Tổng quan / Theo dạng câu) + Tiến độ câu + Phổ điểm
    const strokeDash = `${scorePct}, 100`;
    const previewOwnerText = currentData.isPreview
      ? `Làm thử đề${currentData.candidateName ? ` · ${currentData.candidateRoleLabel ? `${currentData.candidateRoleLabel}: ` : ''}${currentData.candidateName}` : ''}`
      : '';
    const leftPanel = h(
      'aside',
      { class: 'mc-result-left-col' },
      h(
        'div',
        { class: 'mc-result-score-card' },
        h(
          'div',
          { class: 'mc-score-ring-wrap' },
          h(
            'svg',
            { viewBox: '0 0 36 36', class: 'mc-score-ring-svg' },
            h('path', {
              class: 'mc-score-ring-bg',
              d: 'M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831'
            }),
            h('path', {
              class: 'mc-score-ring-fill',
              'stroke-dasharray': strokeDash,
              d: 'M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831'
            })
          ),
          h(
            'div',
            { class: 'mc-score-ring-center' },
            h('span', { class: 'mc-score-ring-label', text: 'Điểm số' }),
            h('strong', { class: 'mc-score-ring-value', text: `${currentData.score}` }),
            h('span', { class: 'mc-score-ring-max', text: `/ ${currentData.max}` })
          )
        ),
        previewOwnerText
          ? h('div', { class: 'mc-result-preview-owner', text: previewOwnerText })
          : null,
        h(
          'div',
          { class: 'mc-result-kpi-grid' },
          h(
            'div',
            { class: 'mc-result-kpi-item is-time' },
            h('span', { class: 'mc-kpi-label', text: 'Thời gian' }),
            h('strong', { text: formatTimeSpentVi(currentData.timeSpentSeconds) })
          ),
          h(
            'div',
            { class: 'mc-result-kpi-item is-correct' },
            h('span', { class: 'mc-kpi-label', text: 'Câu đúng' }),
            h('strong', { text: String(correctCount) })
          ),
          h(
            'div',
            { class: 'mc-result-kpi-item is-wrong' },
            h('span', { class: 'mc-kpi-label', text: 'Câu sai' }),
            h('strong', { text: String(wrongCount) })
          ),
          h(
            'div',
            { class: 'mc-result-kpi-item is-skipped' },
            h('span', { class: 'mc-kpi-label', text: 'Chưa làm' }),
            h('strong', { text: String(skippedCount) })
          )
        )
      ),
      currentData.submissionReason === 'fullscreen_violation_limit'
        ? h(
            'div',
            { class: 'mc-result-proctor-banner is-auto-submitted', role: 'status' },
            h('strong', { text: 'Tự động nộp bài do vi phạm toàn màn hình' }),
            h('span', {
              text: `Hệ thống đã tự động nộp bài sau khi thoát chế độ toàn màn hình vượt quá 3 lần cảnh báo (${currentData.fullscreenExitCount || 4} lần).`
            })
          )
        : Number(currentData.fullscreenExitCount) > 0
          ? h(
              'div',
              { class: 'mc-result-proctor-banner is-flagged', role: 'status' },
              h('strong', { text: `Cảnh báo toàn màn hình: ${currentData.fullscreenExitCount}/${MAX_FULLSCREEN_WARNINGS} lần` }),
              h('span', { text: 'Lịch sử thoát toàn màn hình đã được lưu cho Ban điều hành.' })
            )
          : null,
      h(
        'div',
        { class: 'mc-result-tabs' },
        h(
          'button',
          {
            type: 'button',
            class: `mc-result-tab${activeLeftTab === 'overview' ? ' is-active' : ''}`,
            onclick: () => {
              activeLeftTab = 'overview';
              render();
            }
          },
          'Tổng quan'
        ),
        h(
          'button',
          {
            type: 'button',
            class: `mc-result-tab${activeLeftTab === 'by_type' ? ' is-active' : ''}`,
            onclick: () => {
              activeLeftTab = 'by_type';
              render();
            }
          },
          'Theo dạng câu'
        )
      )
    );

    if (activeLeftTab === 'overview') {
      // Lưới Tiến độ theo câu
      const navGrid = h('div', { class: 'mc-result-q-grid' });
      questions.forEach((q, idx) => {
        const r = resultByQId.get(q.id);
        const stateCls = !r?.answered ? 'is-skipped' : r.correct ? 'is-correct' : 'is-wrong';
        const num = q.displayNumber || idx + 1;
        navGrid.append(
          h(
            'button',
            {
              type: 'button',
              class: `mc-result-q-pill ${stateCls}`,
              text: String(num),
              onclick: () => {
                const card = document.getElementById(`mc-sol-card-${q.id}`);
                focusQuestionCard(card);
              }
            }
          )
        );
      });

      const distBuckets = Array.isArray(currentData.distribution)
        ? currentData.distribution
        : [
            { label: '0–20%', count: 0 },
            { label: '20–40%', count: 0 },
            { label: '40–60%', count: 0 },
            { label: '60–80%', count: 0 },
            { label: '80–100%', count: 1 }
          ];
      const maxBucket = Math.max(1, ...distBuckets.map((b) => b.count));

      leftPanel.append(
        h(
          'div',
          { class: 'mc-result-box' },
          h('h2', { class: 'mc-result-box-title', text: 'Tiến độ theo câu (Nhấn để nhảy tới lời giải)' }),
          navGrid
        ),
        h(
          'div',
          { class: 'mc-result-box' },
          h('h2', { class: 'mc-result-box-title', text: 'Phổ điểm bài thi' }),
          h(
            'div',
            { class: 'mc-dist-chart' },
            ...distBuckets.map((b) => {
              const hPct = Math.round((b.count / maxBucket) * 100);
              const compactLabel = String(b.label || '').replace(/\s*-\s*/g, '–');
              return h(
                'div',
                { class: 'mc-dist-col' },
                h('span', { class: 'mc-dist-count', text: String(b.count) }),
                h(
                  'div',
                  { class: 'mc-dist-bar-track' },
                  h('div', { class: `mc-dist-bar-fill ${pctHeightClass(hPct)}` })
                ),
                h('span', { class: 'mc-dist-label', text: compactLabel })
              );
            })
          )
        )
      );
    } else {
      // Thống kê theo dạng câu hỏi (không dùng Chủ đề)
      const byType = new Map();
      for (const q of questions) {
        const r = resultByQId.get(q.id);
        const t = q.type || 'single';
        if (!byType.has(t)) byType.set(t, { total: 0, correct: 0, earned: 0, max: 0 });
        const st = byType.get(t);
        st.total += 1;
        if (r?.correct) st.correct += 1;
        st.earned = Math.round((st.earned + Number(r?.earned || 0)) * 100) / 100;
        st.max = Math.round((st.max + Number(r?.points || q.points || 1)) * 100) / 100;
      }
      leftPanel.append(
        h(
          'div',
          { class: 'mc-result-box' },
          h('h2', { class: 'mc-result-box-title', text: 'Độ chính xác theo dạng câu hỏi' }),
          ...Array.from(byType.entries()).map(([typeKey, st]) => {
            const pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
            return h(
              'div',
              { class: 'mc-type-stat-row' },
              h(
                'div',
                { class: 'mc-type-stat-head' },
                h('strong', { text: QUESTION_TYPE_LABELS[typeKey] || typeKey }),
                h('span', { text: `${st.correct}/${st.total} câu (${st.earned}/${st.max}đ)` })
              ),
              h(
                'div',
                { class: 'mc-type-stat-track' },
                h('div', { class: `mc-type-stat-fill ${pctWidthClass(pct)}` })
              )
            );
          })
        )
      );
    }

    // Cột phải: Danh sách Chi tiết bài làm
    const rightCol = h('main', { class: 'mc-result-right-col' });
    const filterOptions = [
      ['all', `Tất cả (${questions.length})`],
      ['correct', `Câu đúng (${correctCount})`],
      ['wrong', `Câu sai (${wrongCount})`],
      ['skipped', `Chưa làm (${skippedCount})`]
    ];
    const filterSelect = h(
      'select',
      {
        class: 'mc-select mc-result-filter-select',
        'aria-label': 'Lọc câu hỏi trong chi tiết bài làm',
        onchange: (e) => {
          activeRightFilter = e.target.value;
          render();
        }
      },
      ...filterOptions.map(([fKey, fLabel]) =>
        h('option', { value: fKey, selected: activeRightFilter === fKey, text: fLabel })
      )
    );
    const filterBar = h(
      'div',
      { class: 'mc-result-filter-bar' },
      h('h3', { text: 'Chi tiết bài làm' }),
      filterSelect
    );
    rightCol.append(filterBar);

    const filteredQuestions = questions.filter((q) => {
      const r = resultByQId.get(q.id);
      if (activeRightFilter === 'correct') return r?.answered && r?.correct;
      if (activeRightFilter === 'wrong') return r?.answered && !r?.correct;
      if (activeRightFilter === 'skipped') return !r?.answered;
      return true;
    });

    let lastPassageKey = null;
    for (const q of filteredQuestions) {
      const r = resultByQId.get(q.id) || { answered: false, correct: false, earned: 0, points: q.points || 1 };
      const maxPts = r.points ?? r.max ?? q.points ?? 1;
      const userResp = currentData.responses?.[q.id];
      const num = q.displayNumber || q.order || 1;
      const qCode = q.questionCode || `MC-${num}`;
      const pKey = getClientPassageClusterKey(q);

      if (q.passageContent && pKey && pKey !== lastPassageKey) {
        lastPassageKey = pKey;
        const clusterPeers = questions.filter((item) => getClientPassageClusterKey(item) === pKey);
        const firstPNum = clusterPeers[0]?.displayNumber || num;
        const lastPNum = clusterPeers[clusterPeers.length - 1]?.displayNumber || num;
        const passageRangeText =
          firstPNum !== lastPNum
            ? `NGỮ LIỆU DÙNG CHUNG (CÂU ${firstPNum} – ${lastPNum})`
            : `NGỮ LIỆU DÙNG CHUNG (CÂU ${firstPNum})`;
        const passageBox = h('div', { class: 'mc-passage-box' });
        const passageBody = h('div', { class: 'mc-passage-body' });
        renderRichMathBlock(passageBody, q.passageContent, q.passageMedia || []);
        passageBox.append(
          h('div', { class: 'mc-passage-badge', text: passageRangeText }),
          passageBody
        );
        rightCol.append(passageBox);
      }

      const statusBadge = !r.answered
        ? h('span', { class: 'mc-sol-badge is-skipped', text: '— Chưa làm (0đ)' })
        : r.correct
          ? h('span', { class: 'mc-sol-badge is-correct', text: `✓ Đúng (+${r.earned}đ)` })
          : h('span', { class: 'mc-sol-badge is-wrong', text: `✕ Sai (${r.earned}/${maxPts}đ)` });

      const promptBox = h('div', { class: 'mc-q-prompt' });
      if (q.type === 'fill_blank' || q.type === 'drag_drop') {
        renderInteractivePromptWithBlanks(promptBox, q, [], null, { readOnly: true });
      } else {
        renderRichMathBlock(promptBox, q.prompt, q.media || [], { otherMediaFields: [...(q.options || []), ...(q.statements || [])] });
      }

      const answerReviewBox = h('div', { class: 'mc-sol-answer-review' });
      const makeAnswerStrong = (val) => {
        const strong = h('strong');
        appendFormattedInlineMath(strong, String(val ?? ''), q.media || []);
        return strong;
      };

      if (q.type === 'single' || q.type === 'multiple') {
        const opts = Array.isArray(q.options) ? q.options : [];
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        const correctSet = new Set(
          q.type === 'single'
            ? [String(q.answer || '').toUpperCase()]
            : (Array.isArray(q.answers) ? q.answers : []).map((x) => String(x).toUpperCase())
        );
        const userSet = new Set(
          q.type === 'single'
            ? userResp
              ? [String(userResp).toUpperCase()]
              : []
            : (Array.isArray(userResp) ? userResp : []).map((x) => String(x).toUpperCase())
        );

        const optList = h('div', { class: 'mc-sol-options-grid' });
        opts.forEach((optText, idx) => {
          const letter = letters[idx] || String(idx + 1);
          const isCorr = correctSet.has(letter);
          const isChosen = userSet.has(letter);
          const cls = isCorr
            ? 'is-correct-opt'
            : isChosen && !isCorr
              ? 'is-wrong-opt'
              : '';
          const optContent = h('div', { class: 'mc-opt-text' });
          renderRichMathBlock(optContent, optText, q.media || [], { appendUnreferenced: false });
          optList.append(
            h(
              'div',
              { class: `mc-sol-option-item ${cls}` },
              h('span', { class: 'mc-opt-letter', text: letter }),
              optContent,
              isCorr ? h('span', { class: 'mc-opt-tag is-corr', text: 'Đáp án đúng' }) : null,
              isChosen && !isCorr ? h('span', { class: 'mc-opt-tag is-user-wrong', text: 'Bạn chọn' }) : null,
              isChosen && isCorr ? h('span', { class: 'mc-opt-tag is-user-corr', text: 'Bạn chọn ✓' }) : null
            )
          );
        });
        answerReviewBox.append(optList);
      } else if (q.type === 'true_false') {
        const statements = Array.isArray(q.statements) ? q.statements : [q.prompt];
        const expectedArr = Array.isArray(q.answers) ? q.answers : [];
        const userArr = Array.isArray(userResp) ? userResp : [];
        const tbl = h(
          'table',
          { class: 'mc-tf-review-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { text: 'Mệnh đề' }),
              h('th', { text: 'Bài làm của bạn' }),
              h('th', { text: 'Đáp án đúng' })
            )
          )
        );
        const tbody = h('tbody');
        statements.forEach((stText, sIdx) => {
          const stLabel = statements.length > 1 ? `${String.fromCharCode(97 + sIdx)}) ` : '';
          const cellText = h('td');
          renderRichMathBlock(cellText, `${stLabel}${stText}`, q.media || [], { appendUnreferenced: false });
          const uVal = userArr[sIdx];
          const expVal = expectedArr[sIdx];
          const isSubCorr = typeof uVal === 'boolean' && uVal === expVal;
          tbody.append(
            h(
              'tr',
              { class: isSubCorr ? 'is-sub-correct' : 'is-sub-wrong' },
              cellText,
              h('td', {
                text: typeof uVal === 'boolean' ? (uVal ? 'Đúng' : 'Sai') : 'Chưa chọn'
              }),
              h('td', {
                class: 'is-expected-cell',
                text: expVal ? 'Đúng' : 'Sai'
              })
            )
          );
        });
        tbl.append(tbody);
        answerReviewBox.append(tbl);
      } else if (q.type === 'short') {
        const acceptedStr = Array.isArray(q.accepted) ? q.accepted.join(' | ') : String(q.answer || '');
        answerReviewBox.append(
          h(
            'div',
            { class: 'mc-short-review-row' },
            h(
              'div',
              { class: `mc-short-box ${r.correct ? 'is-corr' : 'is-wrong'}` },
              h('span', { text: 'Đáp án của bạn:' }),
              makeAnswerStrong(userResp !== undefined && userResp !== '' ? String(userResp) : '(Để trống)')
            ),
            h(
              'div',
              { class: 'mc-short-box is-corr' },
              h('span', { text: 'Đáp án đúng:' }),
              makeAnswerStrong(acceptedStr)
            )
          )
        );
      } else if (q.type === 'fill_blank') {
        const blanks = Array.isArray(q.blanks) ? q.blanks : [];
        const userArr = Array.isArray(userResp) ? userResp : [];
        answerReviewBox.append(
          h(
            'div',
            { class: 'mc-blanks-review-list' },
            ...blanks.map((b, bIdx) =>
              h(
                'div',
                { class: 'mc-short-review-row' },
                h(
                  'div',
                  { class: 'mc-short-box' },
                  h('span', { text: `Ô trống (${bIdx + 1}) bạn điền:` }),
                  makeAnswerStrong(userArr[bIdx] || '(Để trống)')
                ),
                h(
                  'div',
                  { class: 'mc-short-box is-corr' },
                  h('span', { text: `Đáp án (${bIdx + 1}):` }),
                  makeAnswerStrong((b.accepted || []).join(' | '))
                )
              )
            )
          )
        );
      } else if (q.type === 'drag_drop') {
        const cards = Array.isArray(q.cards) ? q.cards : [];
        const expectedArr = Array.isArray(q.answer) ? q.answer : [];
        const userArr = Array.isArray(userResp) ? userResp : [];
        const resolveCardLabel = (tok) => {
          const m = /^T(\d{1,2})$/i.exec(String(tok || ''));
          return makeAnswerStrong((m ? cards[Number(m[1]) - 1] : '') || '(Chưa thả)');
        };
        answerReviewBox.append(
          h(
            'div',
            { class: 'mc-blanks-review-list' },
            ...expectedArr.map((expTok, sIdx) =>
              h(
                'div',
                { class: 'mc-short-review-row' },
                h(
                  'div',
                  { class: 'mc-short-box' },
                  h('span', { text: `Vị trí (${sIdx + 1}) bạn chọn:` }),
                  resolveCardLabel(userArr[sIdx])
                ),
                h(
                  'div',
                  { class: 'mc-short-box is-corr' },
                  h('span', { text: `Đáp án (${sIdx + 1}):` }),
                  resolveCardLabel(expTok)
                )
              )
            )
          )
        );
      }

      const solutionBlock = h('div', { class: 'mc-sol-explanation' });
      const solBody = h('div', { class: 'mc-sol-explanation-body' });
      renderRichMathBlock(
        solBody,
        q.solution || 'Đáp án chuẩn đã được đối chiếu như trên.',
        q.media || [],
        { onlySolutionMedia: true }
      );
      solutionBlock.append(
        h('div', { class: 'mc-sol-explanation-title', text: 'LỜI GIẢI CHI TIẾT' }),
        solBody
      );

      rightCol.append(
        h(
          'article',
          { id: `mc-sol-card-${q.id}`, class: 'mc-sol-question-card' },
          h(
            'div',
            { class: 'mc-sol-card-head' },
            h(
              'div',
              { class: 'mc-sol-card-head-left' },
              h('span', { class: 'mc-q-number-badge', text: `Câu ${num}` }),
              h('span', { class: 'mc-q-code-badge', text: `#${qCode}` }),
              q.subject && SUBJECT_LABELS[q.subject]
                ? h('span', { class: 'mc-q-subj-badge', text: SUBJECT_LABELS[q.subject] })
                : null
            ),
            h(
              'div',
              { class: 'mc-sol-card-head-right' },
              statusBadge,
              (() => {
                const isRep = reportedQuestionSet.has(qCode) || reportedQuestionSet.has(q.id);
                const btn = h(
                  'button',
                  {
                    type: 'button',
                    class: `mc-report-btn${isRep ? ' is-reported' : ''}`,
                    title: isRep ? 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)' : 'Báo lỗi câu hỏi',
                    'aria-label': isRep ? 'Đã báo lỗi câu hỏi' : 'Báo lỗi câu hỏi',
                    onclick: () =>
                      openReportQuestionModal({
                        api,
                        status,
                        attemptId: currentData.attemptId,
                        examId: currentData.examId,
                        question: q,
                        onReported: () => {
                          reportedQuestionSet.add(qCode);
                          if (q.id) reportedQuestionSet.add(q.id);
                          markReportedBtn(btn);
                        }
                      })
                  },
                  uiIcon(isRep ? 'check' : 'alertTriangle', 16),
                  h('span', { class: 'mc-q-action-label', text: isRep ? 'Đã báo lỗi' : 'Báo lỗi' })
                );
                return btn;
              })()
            )
          ),
          promptBox,
          answerReviewBox,
          solutionBlock
        )
      );
    }

    overlay.append(topBar, h('div', { class: 'mc-result-2col-layout' }, leftPanel, rightCol));
  }

  render();
}

// ============================================================================
// GIAI ĐOẠN 2: PHÒNG THI TRỰC TUYẾN 3 GIAO DIỆN CHUYÊN BIỆT (THPTQG · HSA · TSA)
// ============================================================================
export function mountExamTakingOverlay({
  initialAttempt,
  access,
  api,
  status,
  enforceFullscreen = null,
  onSubmitted,
  onExitLobby,
  onSwitchMode
}) {
  const existing = document.getElementById('mc-practice-fullscreen-root');
  if (existing) existing.remove();

  const overlay = h('div', {
    id: 'mc-practice-fullscreen-root',
    class: `mc-exam-fullscreen-overlay is-room-${initialAttempt.examType || 'thptqg'}`
  });
  document.body.append(overlay);
  document.body.classList.add('mc-exam-body-lock');

  const proctorFullscreen = enforceFullscreen === null
    ? Boolean(!initialAttempt?.isPreview && !access?.isStaff)
    : Boolean(enforceFullscreen);
  const fsApiSupported = isFullscreenApiSupported();

  let state = { ...initialAttempt };
  let activeDeviceToken = initialAttempt.activeDeviceToken || '';
  let responses = { ...(initialAttempt.responses || {}) };
  let flaggedSet = new Set(Array.isArray(initialAttempt.draftMeta?.flagged) ? initialAttempt.draftMeta.flagged : []);
  let viewedSet = new Set();
  const reportedQuestionSet = new Set();
  const markExamReportedBtn = (btn) => {
    if (!btn) return;
    btn.classList.add('is-reported');
    btn.title = 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)';
    btn.setAttribute('aria-label', 'Đã báo lỗi câu hỏi');
    btn.replaceChildren(uiIcon('check', 16), h('span', { class: 'mc-q-action-label', text: 'Đã báo lỗi' }));
  };
  let currentQuestionIndex = 0;
  let selectedDragCardToken = null;
  let selectedDragCardQId = null;
  let pendingTsaScrollToQId = null;
  let prevTsaClusterKey = '';
  let hsaComboConfirmed = false;
  let startingSection = false;
  let pendingHsaCombo = state.selectedCombination || 'Q01';
  let tsaSectionGateOpen = false;
  let questionElapsedMap = {};
  let activeTsaElapsedKey = '';
  let serverOffsetMs = (Number(initialAttempt.serverNow) || Date.now()) - Date.now();
  let isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let draftDirty = false;
  let draftTimer = null;
  let activeDraftSyncPromise = null;
  let clockInterval = null;
  let isSubmitting = false;
  let compactPaletteOpen = false;
  let compactPassageOpen = false;
  let deviceNoticeDismissed = false;
  let fsWarningCount = Math.max(
    0,
    Number(initialAttempt?.fullscreenExitCount ?? initialAttempt?.draftMeta?.fullscreenExitCount ?? 0) || 0
  );
  let fsSessionActive = proctorFullscreen;
  let fsWasEntered = Boolean(proctorFullscreen && getFullscreenElement());
  let fsModalBackdrop = null;
  let fsAutoSubmitTriggered = false;
  let fsExitAllowed = false;
  let fsPendingReturn = false;
  let fsVisibilityLeft = false;
  let fsFallbackLogged = false;
  const createRoomDeviceNotice = () => deviceNoticeDismissed ? null : createPracticeDeviceNotice(state.examType, () => { deviceNoticeDismissed = true; });

  const localStorageKey = `mc_draft_${state.attemptId}`;
  // Khôi phục bản nháp mới hơn từ localStorage (nếu có)
  try {
    const savedRaw = localStorage.getItem(localStorageKey);
    if (savedRaw) {
      const parsed = JSON.parse(savedRaw);
      if (parsed && parsed.responses && typeof parsed.responses === 'object') {
        responses = { ...responses, ...parsed.responses };
      }
      if (Array.isArray(parsed?.flagged)) {
        flaggedSet = new Set([...flaggedSet, ...parsed.flagged]);
      }
    }
  } catch {}

  const saveLocalDraft = () => {
    try {
      localStorage.setItem(
        localStorageKey,
        JSON.stringify({
          responses,
          flagged: [...flaggedSet],
          updatedAt: Date.now()
        })
      );
    } catch {}
  };

  const syncServerDraft = async () => {
    if (activeDraftSyncPromise) return activeDraftSyncPromise;
    if (!draftDirty || isSubmitting) return;
    draftDirty = false;
    const currentQ = (state.visibleQuestions || [])[currentQuestionIndex];
    activeDraftSyncPromise = (async () => {
      try {
        const res = await api(`/api/exams/${state.examId}/draft`, {
          method: 'POST',
          body: {
            attemptId: state.attemptId,
            activeDeviceToken,
            responses,
            draftMeta: {
              flagged: [...flaggedSet],
              currentQuestionId: currentQ?.id || null
            }
          }
        });
        if (res?.serverNow) {
          serverOffsetMs = Number(res.serverNow) - Date.now();
        }
      } catch (err) {
        if (err?.status === 409 && err?.code === 'DEVICE_SUPERSEDED') {
          fsExitAllowed = true;
          fsSessionActive = false;
          cleanupListeners();
          status('Bài thi đã được mở trên một thiết bị hoặc tab mới hơn.', true);
          overlay.remove();
          document.body.classList.remove('mc-exam-body-lock');
          if (proctorFullscreen) exitPracticeFullscreen();
          if (typeof onExitLobby === 'function') onExitLobby();
          return;
        }
        draftDirty = true;
      } finally {
        activeDraftSyncPromise = null;
      }
    })();
    return activeDraftSyncPromise;
  };

  async function pauseAndAwaitDraftSync({ clearDirty = false } = {}) {
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    if (clearDirty) draftDirty = false;
    if (activeDraftSyncPromise) {
      try {
        await activeDraftSyncPromise;
      } catch {}
    }
  }

  const scheduleDraftSync = () => {
    saveLocalDraft();
    draftDirty = true;
    if (draftTimer) return;
    const delayMs = 12000 + Math.floor(Math.random() * 4000);
    draftTimer = setTimeout(() => {
      draftTimer = null;
      syncServerDraft();
    }, delayMs);
  };

  const updateResponse = (qId, val, { rerender = false } = {}) => {
    responses[qId] = val;
    scheduleDraftSync();
    if (rerender) renderRoom();
    else updatePaletteAndProgressIndicators();
  };

  const toggleFlagQuestion = (qId) => {
    if (flaggedSet.has(qId)) flaggedSet.delete(qId);
    else flaggedSet.add(qId);
    scheduleDraftSync();
    renderRoom();
  };

  const onOnline = () => {
    isOffline = false;
    updateOfflineBanner();
    syncServerDraft();
  };
  const onOffline = () => {
    isOffline = true;
    updateOfflineBanner();
  };
  const onBeforeUnload = (e) => {
    if (!isSubmitting) {
      saveLocalDraft();
      e.preventDefault();
      e.returnValue = '';
    }
  };

  function closeFsModal() {
    if (fsModalBackdrop) {
      fsModalBackdrop.remove();
      fsModalBackdrop = null;
    }
  }

  async function sendProctorEvent(eventType, extra = {}) {
    if (!proctorFullscreen || !state?.attemptId || state?.isPreview) return null;
    const currentQ = (state.visibleQuestions || [])[currentQuestionIndex] || null;
    const qNum = Number.isInteger(currentQ?.displayNumber)
      ? currentQ.displayNumber
      : (currentQuestionIndex + 1 || null);
    try {
      return await api(`/api/practice/attempts/${state.attemptId}/proctor-event`, {
        method: 'POST',
        body: {
          eventType,
          activeDeviceToken,
          sectionKey: state.currentSection || 'all',
          questionNumber: qNum,
          deviceType: detectPracticeDeviceType(),
          viewport: getPracticeViewportLabel(),
          ...extra
        }
      });
    } catch {
      return null;
    }
  }

  function showFullscreenModal({ mode, title, description, note = '', warningBadge = '', showMeter = false, count = 0, primaryLabel = 'Quay lại bài làm', onPrimary = null, secondaryLabel = '', onSecondary = null }) {
    closeFsModal();
    const errorMsg = h('p', { class: 'mc-fs-warning-error', role: 'alert', hidden: true });
    const actionsRow = h('div', { class: 'mc-fs-warning-actions' });

    if (secondaryLabel && typeof onSecondary === 'function') {
      actionsRow.append(
        h('button', {
          type: 'button',
          class: 'mc-fs-secondary-btn',
          text: secondaryLabel,
          onclick: () => onSecondary()
        })
      );
    }

    let primaryBtn = null;
    if (primaryLabel && typeof onPrimary === 'function') {
      primaryBtn = h('button', {
        type: 'button',
        class: `mc-fs-return-btn${count >= MAX_FULLSCREEN_WARNINGS ? ' is-urgent' : ''}`,
        text: primaryLabel,
        onclick: () => onPrimary({ errorMsg, primaryBtn })
      });
      actionsRow.append(primaryBtn);
    }

    const meterEl = showMeter
      ? h(
          'div',
          { class: 'mc-fs-warning-meter', 'aria-hidden': 'true' },
          ...Array.from({ length: MAX_FULLSCREEN_WARNINGS }, (_, i) =>
            h('span', { class: `mc-fs-meter-seg${i < count ? ' is-used' : ''}` })
          )
        )
      : null;

    const modalCard = h(
      'div',
      {
        class: `mc-modal-card mc-fs-warning-modal is-${mode}`,
        role: mode === 'warning' || mode === 'autosubmit' ? 'alertdialog' : 'dialog',
        'aria-modal': 'true',
        'aria-label': title
      },
      h('div', { class: `mc-fs-warning-icon is-${mode}`, 'aria-hidden': 'true' }, uiIcon('alertTriangle', 26)),
      warningBadge
        ? h('div', { class: `mc-fs-warning-pill${count >= MAX_FULLSCREEN_WARNINGS ? ' is-final' : ''}`, text: warningBadge })
        : null,
      h('h3', { class: 'mc-fs-warning-title', text: title }),
      meterEl,
      h('p', { class: 'mc-fs-warning-desc', text: description }),
      note ? h('p', { class: 'mc-fs-warning-note', text: note }) : null,
      errorMsg,
      actionsRow.childNodes.length ? actionsRow : null
    );

    fsModalBackdrop = h(
      'div',
      {
        class: `mc-modal-backdrop mc-fs-warning-backdrop is-${mode}`,
        'data-fs-mode': mode
      },
      modalCard
    );
    document.body.append(fsModalBackdrop);
    primaryBtn?.focus();
  }

  function showEntryFullscreenGate() {
    if (!fsSessionActive || fsExitAllowed || isSubmitting) return;
    showFullscreenModal({
      mode: 'entry_gate',
      title: fsWarningCount > 0 ? 'Tiếp tục làm bài ở chế độ toàn màn hình' : 'Bật chế độ toàn màn hình để làm bài',
      description: 'Để đảm bảo tính nghiêm túc và tránh tra cứu trong lúc làm bài, hệ thống yêu cầu bật toàn màn hình cho đến khi bạn nộp bài xong.',
      note: `Lưu ý: Nếu thoát toàn màn hình quá ${MAX_FULLSCREEN_WARNINGS} lần, bài làm sẽ tự động nộp.`,
      warningBadge: fsWarningCount > 0 ? `Đã cảnh báo: ${fsWarningCount}/${MAX_FULLSCREEN_WARNINGS} lần` : 'Chế độ thi tập trung',
      primaryLabel: fsWarningCount > 0 ? 'Quay lại bài làm' : 'Vào toàn màn hình & Làm bài',
      onPrimary: async ({ errorMsg }) => {
        const entered = fsApiSupported ? await requestPracticeFullscreen() : true;
        if (!entered && fsApiSupported) {
          errorMsg.textContent = 'Trình duyệt chưa cấp quyền toàn màn hình. Vui lòng bấm lại nút trên để tiếp tục.';
          errorMsg.hidden = false;
          return;
        }
        fsWasEntered = true;
        closeFsModal();
        sendProctorEvent('fullscreen_enter', { source: 'entry_gate' });
      }
    });
  }

  function openLeaveGuardModal(onConfirmSubmitNow) {
    if (!fsSessionActive || fsExitAllowed || isSubmitting) {
      if (typeof onConfirmSubmitNow === 'function') onConfirmSubmitNow();
      return;
    }
    showFullscreenModal({
      mode: 'leave_guard',
      title: 'Không thể thoát khi đang làm bài',
      description: 'Phòng luyện đang bật chế độ toàn màn hình chống tra cứu. Toàn màn hình chỉ tắt sau khi bạn đã nộp bài và chuyển sang trang đáp án.',
      note: 'Bạn muốn quay lại tiếp tục làm bài hay nộp bài ngay bây giờ?',
      warningBadge: fsWarningCount > 0 ? `Cảnh báo hiện tại: ${fsWarningCount}/${MAX_FULLSCREEN_WARNINGS}` : 'Đang làm bài',
      primaryLabel: 'Quay lại bài làm',
      onPrimary: async () => {
        if (fsApiSupported && !getFullscreenElement()) {
          await requestPracticeFullscreen();
        }
        fsWasEntered = true;
        closeFsModal();
      },
      secondaryLabel: 'Nộp bài ngay',
      onSecondary: () => {
        closeFsModal();
        openConfirmSubmitModal({ isSectionEnd: false });
      }
    });
  }

  async function triggerViolationAutoSubmit() {
    if (fsAutoSubmitTriggered || isSubmitting || fsExitAllowed) return;
    fsAutoSubmitTriggered = true;
    showFullscreenModal({
      mode: 'autosubmit',
      title: 'Tự động nộp bài do vượt quá giới hạn cảnh báo',
      description: `Bạn đã thoát chế độ toàn màn hình ${fsWarningCount} lần (vượt quá ${MAX_FULLSCREEN_WARNINGS} lần cho phép). Hệ thống đang tự động nộp bài và chuyển sang trang đáp án...`,
      warningBadge: `Vi phạm ${fsWarningCount}/${MAX_FULLSCREEN_WARNINGS}`,
      showMeter: true,
      count: MAX_FULLSCREEN_WARNINGS
    });
    const ok = await submitFullExam({ submissionReason: 'fullscreen_violation_limit' });
    if (!ok) {
      fsAutoSubmitTriggered = false;
      showFullscreenModal({
        mode: 'autosubmit',
        title: 'Chưa thể gửi bài tự động',
        description: 'Kết nối mạng bị gián đoạn khi tự động nộp bài. Bấm nút dưới để gửi lại bài làm ngay.',
        warningBadge: `Vi phạm ${fsWarningCount}/${MAX_FULLSCREEN_WARNINGS}`,
        primaryLabel: 'Gửi bài làm ngay',
        onPrimary: async () => {
          await submitFullExam({ submissionReason: 'fullscreen_violation_limit' });
        }
      });
    }
  }

  async function handleProctorExitViolation(source = 'fullscreenchange') {
    if (!fsSessionActive || fsExitAllowed || isSubmitting || fsAutoSubmitTriggered || !fsWasEntered) return;
    fsWarningCount += 1;

    if (fsWarningCount > MAX_FULLSCREEN_WARNINGS) {
      sendProctorEvent('fullscreen_exit_warning', { source });
      await triggerViolationAutoSubmit();
      return;
    }

    const renderWarningModal = (cnt) => {
      const remaining = MAX_FULLSCREEN_WARNINGS - cnt;
      showFullscreenModal({
        mode: 'warning',
        title: 'Cảnh báo thoát chế độ toàn màn hình',
        description:
          cnt >= MAX_FULLSCREEN_WARNINGS
            ? 'Đây là lần cảnh báo cuối cùng (3/3). Nếu bạn thoát toàn màn hình thêm 1 lần nữa, hệ thống sẽ tự động nộp bài ngay lập tức!'
            : `Hệ thống phát hiện bạn vừa thoát chế độ toàn màn hình trong lúc làm bài. Vui lòng bấm "Quay lại bài làm" để tiếp tục thi nghiêm túc.`,
        note:
          cnt >= MAX_FULLSCREEN_WARNINGS
            ? 'Vượt quá 3 lần cảnh báo sẽ tự động nộp bài.'
            : `Còn ${remaining} lần cảnh báo trước khi bài làm tự động nộp.`,
        warningBadge: `Cảnh báo lần ${cnt}/${MAX_FULLSCREEN_WARNINGS}`,
        showMeter: true,
        count: cnt,
        primaryLabel: 'Quay lại bài làm',
        onPrimary: async ({ errorMsg }) => {
          if (fsPendingReturn) return;
          fsPendingReturn = true;
          try {
            if (fsApiSupported) {
              const ok = await requestPracticeFullscreen();
              if (!ok && !getFullscreenElement()) {
                errorMsg.textContent = 'Không bật được toàn màn hình. Vui lòng bấm lại nút "Quay lại bài làm".';
                errorMsg.hidden = false;
                return;
              }
            }
            fsWasEntered = true;
            closeFsModal();
            sendProctorEvent('fullscreen_return', { source: 'return_button' });
          } finally {
            fsPendingReturn = false;
          }
        }
      });
    };

    renderWarningModal(fsWarningCount);
    const res = await sendProctorEvent('fullscreen_exit_warning', { source });
    if (res && Number.isFinite(Number(res.warningCount))) {
      fsWarningCount = Math.max(fsWarningCount, Number(res.warningCount));
      if (res.shouldAutoSubmit || fsWarningCount > MAX_FULLSCREEN_WARNINGS) {
        await triggerViolationAutoSubmit();
        return;
      }
      if (fsModalBackdrop?.dataset?.fsMode === 'warning') {
        renderWarningModal(fsWarningCount);
      }
    }
  }

  function handleRoomExitAttempt(fallbackAction) {
    if (proctorFullscreen && !fsExitAllowed) {
      openLeaveGuardModal(() => {
        syncServerDraft();
        fallbackAction();
      });
      return;
    }
    syncServerDraft();
    fallbackAction();
  }

  const onFullscreenChange = () => {
    if (!fsSessionActive || fsExitAllowed || isSubmitting || fsAutoSubmitTriggered || !fsApiSupported) return;
    if (getFullscreenElement()) {
      fsWasEntered = true;
      if (fsModalBackdrop && fsModalBackdrop.dataset?.fsMode !== 'leave_guard') {
        const wasWarning = fsModalBackdrop.dataset?.fsMode === 'warning';
        closeFsModal();
        if (wasWarning) sendProctorEvent('fullscreen_return', { source: 'browser_reenter' });
      }
    } else if (fsWasEntered) {
      handleProctorExitViolation('fullscreenchange');
    }
  };

  const onProctorVisibilityChange = () => {
    if (!fsSessionActive || fsExitAllowed || isSubmitting || fsAutoSubmitTriggered) return;
    if (fsApiSupported) return;
    if (document.hidden) {
      fsVisibilityLeft = true;
    } else if (fsVisibilityLeft) {
      fsVisibilityLeft = false;
      fsWasEntered = true;
      handleProctorExitViolation('visibility_fallback');
    }
  };

  let pendingAutoSubmitTimer = null;
  const onDraftVisibilityFlush = () => {
    if (document.hidden && draftDirty && !isSubmitting) {
      if (draftTimer) {
        clearTimeout(draftTimer);
        draftTimer = null;
      }
      syncServerDraft();
    }
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onDraftVisibilityFlush);
  if (proctorFullscreen) {
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onProctorVisibilityChange);
  }
  const compactLayoutQuery = window.matchMedia(COMPACT_PRACTICE_MEDIA);
  const onCompactLayoutChange = () => renderRoom();
  compactLayoutQuery.addEventListener('change', onCompactLayoutChange);

  function cleanupListeners() {
    if (clockInterval) clearInterval(clockInterval);
    if (draftTimer) clearTimeout(draftTimer);
    if (pendingAutoSubmitTimer) {
      clearTimeout(pendingAutoSubmitTimer);
      pendingAutoSubmitTimer = null;
    }
    closeFsModal();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('visibilitychange', onDraftVisibilityFlush);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    document.removeEventListener('visibilitychange', onProctorVisibilityChange);
    compactLayoutQuery.removeEventListener('change', onCompactLayoutChange);
  }

  function closeRoomToLobby() {
    cleanupListeners();
    overlay.remove();
    document.body.classList.remove('mc-exam-body-lock');
    if (typeof onExitLobby === 'function') onExitLobby();
  }

  function closeAndSwitchMode() {
    cleanupListeners();
    overlay.remove();
    document.body.classList.remove('mc-exam-body-lock');
    if (typeof onSwitchMode === 'function') onSwitchMode();
    else if (typeof onExitLobby === 'function') onExitLobby();
  }

  const enrichSubmittedPayload = (res) => ({
    ...res,
    examId: res?.examId || state.examId,
    examTitle: res?.examTitle || state.examTitle,
    examCode: res?.examCode ?? state.examCode ?? '',
    examType: res?.examType || state.examType,
    practiceMode: res?.practiceMode || state.practiceMode
  });

  async function submitFullExam({ submissionReason = 'manual' } = {}) {
    if (isSubmitting) return false;
    if (pendingAutoSubmitTimer) {
      clearTimeout(pendingAutoSubmitTimer);
      pendingAutoSubmitTimer = null;
    }
    isSubmitting = true;
    try {
      await pauseAndAwaitDraftSync({ clearDirty: true });
      status('Đang nộp bài và chấm điểm...', false, 'loading');
      const res = await api(`/api/exams/${state.examId}/submit`, {
        method: 'POST',
        body: {
          attemptId: state.attemptId,
          activeDeviceToken,
          responses,
          submissionReason,
          draftMeta: { flagged: [...flaggedSet], fullscreenExitCount: fsWarningCount }
        }
      });
      try {
        localStorage.removeItem(localStorageKey);
      } catch {}
      status('Đã nộp bài thành công!', false, 'success');
      fsExitAllowed = true;
      fsSessionActive = false;
      cleanupListeners();
      overlay.remove();
      document.body.classList.remove('mc-exam-body-lock');
      if (typeof onSubmitted === 'function') {
        onSubmitted(enrichSubmittedPayload(res), { showHsaSummaryFirst: false });
      }
      if (proctorFullscreen) {
        await exitPracticeFullscreen();
      }
      return true;
    } catch (err) {
      isSubmitting = false;
      status(err?.message || 'Chưa thể nộp bài. Hệ thống đã lưu nháp của bạn, vui lòng thử lại.', true);
      return false;
    }
  }

  async function startCurrentSection(selectedCombo = null) {
    if (startingSection) return;
    startingSection = true;
    try {
      await pauseAndAwaitDraftSync();
      status('Đang mở phần thi...', false, 'loading');
      const res = await api(`/api/exams/${state.examId}/section`, {
        method: 'POST',
        body: {
          attemptId: state.attemptId,
          activeDeviceToken,
          action: 'start_section',
          sectionKey: state.currentSection,
          ...(selectedCombo ? { selectedCombination: selectedCombo } : {})
        }
      });
      status('');
      state = { ...state, ...res };
      if (res.serverNow) serverOffsetMs = Number(res.serverNow) - Date.now();
      currentQuestionIndex = 0;
      renderRoom();
    } catch (err) {
      status(err?.message || 'Không thể bắt đầu phần thi.', true);
    } finally {
      startingSection = false;
    }
  }

  async function submitCurrentSection() {
    if (isSubmitting) return;
    if (pendingAutoSubmitTimer) {
      clearTimeout(pendingAutoSubmitTimer);
      pendingAutoSubmitTimer = null;
    }
    isSubmitting = true;
    try {
      await pauseAndAwaitDraftSync({ clearDirty: true });
      status('Đang hoàn tất phần thi...', false, 'loading');
      const res = await api(`/api/exams/${state.examId}/section`, {
        method: 'POST',
        body: {
          attemptId: state.attemptId,
          activeDeviceToken,
          action: 'submit_section',
          sectionKey: state.currentSection,
          responses
        }
      });
      status('');
      isSubmitting = false;
      if (res.completedAllSections || res.status === 'submitted') {
        try {
          localStorage.removeItem(localStorageKey);
        } catch {}
        fsExitAllowed = true;
        fsSessionActive = false;
        cleanupListeners();
        overlay.remove();
        document.body.classList.remove('mc-exam-body-lock');
        if (typeof onSubmitted === 'function') {
          onSubmitted(enrichSubmittedPayload(res), { showHsaSummaryFirst: false });
        }
        if (proctorFullscreen) {
          await exitPracticeFullscreen();
        }
        return;
      }
      state = { ...state, ...res };
      if (res.serverNow) serverOffsetMs = Number(res.serverNow) - Date.now();
      currentQuestionIndex = 0;
      if (state.examType === 'hsa' && state.currentSection === 'part_3') {
        hsaComboConfirmed = false;
      }
      if (state.examType === 'tsa') {
        tsaSectionGateOpen = true;
      }
      renderRoom();
    } catch (err) {
      isSubmitting = false;
      if (err?.status === 409 && err?.code !== 'DEVICE_SUPERSEDED' && getRemainingSeconds() <= 0) {
        await submitFullExam();
        return;
      }
      status(err?.message || 'Không thể nộp phần thi. Vui lòng thử lại.', true);
    }
  }

  function getActiveSectionDeadlineMs() {
    const curSec = state.currentSection || 'all';
    const st = state.sectionStates?.[curSec];
    if (st?.status === 'waiting' && st.waitExpiresAt) return Number(st.waitExpiresAt);
    if (st?.expiresAt) return Number(st.expiresAt);
    return Number(state.expiresAt) || Date.now() + 3600_000;
  }

  function getRemainingSeconds() {
    const nowServer = Date.now() + serverOffsetMs;
    return Math.max(0, Math.floor((getActiveSectionDeadlineMs() - nowServer) / 1000));
  }

  let timerDisplayNodes = [];
  let questionTimerNodes = [];

  function formatQuestionElapsed(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m} : ${String(r).padStart(2, '0')}`;
  }

  function startClockTicker() {
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(() => {
      const rem = getRemainingSeconds();
      const formatted = formatDurationClock(rem);
      const spacedFormatted = formatted.replace(/:/g, ' : ');
      for (const node of timerDisplayNodes) {
        if (!node.isConnected) continue;
        const mode = node.dataset?.timerMode || 'clock';
        if (mode === 'seconds') node.textContent = String(rem);
        else if (mode === 'spaced') node.textContent = spacedFormatted;
        else node.textContent = formatted;
      }

      if (activeTsaElapsedKey && !tsaSectionGateOpen) {
        questionElapsedMap[activeTsaElapsedKey] = (questionElapsedMap[activeTsaElapsedKey] || 0) + 1;
        const elapsedText = formatQuestionElapsed(questionElapsedMap[activeTsaElapsedKey]);
        for (const qNode of questionTimerNodes) {
          if (qNode.isConnected) qNode.textContent = elapsedText;
        }
      }

      if (rem <= 0 && !isSubmitting && !pendingAutoSubmitTimer) {
        const curSt = state.sectionStates?.[state.currentSection];
        if (curSt?.status === 'waiting') {
          if (state.examType !== 'hsa' || state.currentSection !== 'part_3' || hsaComboConfirmed) {
            startCurrentSection(state.selectedCombination || pendingHsaCombo || 'Q01');
          }
        } else {
          // Phân tán ngẫu nhiên 0–2,5 giây (nằm trong 10 giây ân hạn GRACE_PERIOD_MS)
          // để tránh 1.000 trình duyệt nộp bài tự động vào đúng cùng 1 mili-giây.
          const spreadMs = Math.floor(Math.random() * 2500);
          pendingAutoSubmitTimer = setTimeout(() => {
            pendingAutoSubmitTimer = null;
            if (isSubmitting) return;
            if (state.examType === 'hsa' || (state.examType === 'tsa' && state.practiceMode === 'full')) {
              submitCurrentSection();
            } else {
              submitFullExam({ submissionReason: 'time_expired' });
            }
          }, spreadMs);
        }
      }
    }, 1000);
  }

  function updateOfflineBanner() {
    const banner = overlay.querySelector('.mc-offline-banner');
    if (banner) banner.hidden = !isOffline;
  }

  function updatePaletteAndProgressIndicators() {
    const visibleQs = state.visibleQuestions || [];
    const answeredCount = visibleQs.filter((q) => isQuestionAnswered(q, responses[q.id])).length;
    const unansweredCount = Math.max(0, visibleQs.length - answeredCount);
    const pct = visibleQs.length > 0 ? Math.round((answeredCount / visibleQs.length) * 100) : 0;
    overlay.querySelectorAll('[data-compact-progress]').forEach((node) => {
      node.textContent = `${answeredCount}/${visibleQs.length} câu`;
    });

    const progText = overlay.querySelector('[data-mc-progress-text]');
    if (progText) {
      progText.textContent =
        state.examType === 'tsa'
          ? `${answeredCount}/${visibleQs.length}`
          : `Đã làm: ${answeredCount}/${visibleQs.length} câu`;
    }
    const progPct = overlay.querySelector('[data-mc-progress-pct]');
    if (progPct) progPct.textContent = `${pct}%`;
    const progBar = overlay.querySelector('[data-mc-progress-bar]');
    if (progBar && visibleQs.length > 0) {
      const baseClass = progBar.dataset.baseClass || 'mc-progress-fill';
      progBar.className = `${baseClass} ${pctWidthClass(pct)}`;
    }
    const indUnans = overlay.querySelector('[data-tsa-ind-unanswered]');
    if (indUnans) indUnans.textContent = String(unansweredCount);
    const indAns = overlay.querySelector('[data-tsa-ind-answered]');
    if (indAns) indAns.textContent = String(answeredCount);

    for (const q of visibleQs) {
      const btnNode = overlay.querySelector(`[data-palette-qid="${q.id}"]`);
      if (!btnNode) continue;
      const ans = isQuestionAnswered(q, responses[q.id]);
      const partial = !ans && isQuestionPartiallyAnswered(q, responses[q.id]);
      const flagged = flaggedSet.has(q.id);
      btnNode.classList.toggle('is-answered', ans);
      btnNode.classList.toggle('is-partial', partial);
      btnNode.classList.toggle('is-flagged', flagged);
    }
  }

  // Compact controls share the same draft, clock and submit flow as desktop.
  // The palette expands in the layout, so it never covers an answer or traps focus.
  function setCompactPaletteOpen(open) {
    compactPaletteOpen = open;
    overlay.classList.toggle('is-compact-palette-open', open);
    overlay.querySelector('[data-compact-palette-toggle]')?.setAttribute('aria-expanded', String(open));
  }

  function createCompactControls(questions, palette, isSectionEnd = false) {
    palette.id = 'practice-compact-palette';
    palette.setAttribute('aria-label', 'Bảng câu hỏi');
    palette.prepend(h('button', {
      type: 'button', class: 'mc-compact-palette-close', text: 'Đóng bảng câu hỏi',
      onclick: () => {
        setCompactPaletteOpen(false);
        overlay.querySelector('[data-compact-palette-toggle]')?.focus();
      }
    }));
    overlay.classList.toggle('is-compact-palette-open', compactPaletteOpen);
    const compactTimer = h('strong', {
      class: 'mc-compact-timer', text: formatDurationClock(getRemainingSeconds()),
      'aria-label': 'Thời gian còn lại'
    });
    timerDisplayNodes.push(compactTimer);
    return h('div', {class: 'mc-compact-room-controls'},
      h('div', {class: 'mc-compact-clock'},
        h('span', {text: 'Còn lại'}), compactTimer),
      h('button', {
        type: 'button', class: 'mc-compact-palette-toggle',
        'data-compact-palette-toggle': '1', 'aria-controls': palette.id,
        'aria-expanded': String(compactPaletteOpen), onclick: () => setCompactPaletteOpen(!compactPaletteOpen)
      }, h('span', {text: 'Bảng câu hỏi'}),
      h('strong', {'data-compact-progress': '1', text: `${questions.filter(q => isQuestionAnswered(q, responses[q.id])).length}/${questions.length} câu`})),
      h('button', {
        type: 'button', class: 'mc-btn mc-btn-primary mc-compact-submit',
        text: isSectionEnd ? 'Nộp phần' : 'Nộp bài',
        onclick: () => openConfirmSubmitModal({isSectionEnd})
      })
    );
  }

  // Render nội dung tương tác của 1 câu hỏi (chuẩn 9Study cho HSA & TSA, chuẩn Bộ GD cho THPTQG)
  function renderInteractiveQuestionBody(q, examType, { badgeNode = null, actionsNode = null } = {}) {
    const curVal = responses[q.id];
    const wrap = h('div', { class: `mc-q-interactive-area is-${examType}` });

    const appendPromptWithOptionalBadge = (promptBox) => {
      if (badgeNode || actionsNode) {
        wrap.append(h('div', { class: 'mc-tsa-q-prompt-row' }, badgeNode, promptBox, actionsNode));
      } else {
        wrap.append(promptBox);
      }
    };

    // 1. Điền khuyết (fill_blank) có {{1}}, {{2}} trong câu
    if (q.type === 'fill_blank') {
      const promptBox = h('div', { class: 'mc-q-prompt is-fill-blank' });
      renderInteractivePromptWithBlanks(promptBox, q, curVal, (nextArr) => {
        updateResponse(q.id, nextArr);
      });
      appendPromptWithOptionalBadge(promptBox);
      wrap.append(
        h('p', {
          class: 'mc-tsa-helper-note',
          text: 'Điền lần lượt vào từng ô trống trong đề bài.'
        })
      );
      return wrap;
    }

    // 2. Kéo thả (drag_drop): chuẩn 9Study hiển thị đề có ô trống ở trên, kho thẻ CÁC ĐÁP ÁN ở dưới
    if (q.type === 'drag_drop') {
      const cards = Array.isArray(q.cards) ? q.cards : [];
      const usedTokens = new Set(Array.isArray(curVal) ? curVal.filter(Boolean) : []);

      const promptBox = h('div', { class: 'mc-q-prompt is-drag-drop' });
      const activeTokenForQ = selectedDragCardQId === q.id ? selectedDragCardToken : null;
      renderInteractivePromptWithBlanks(
        promptBox,
        q,
        curVal,
        (nextArr) => {
          selectedDragCardToken = null;
          selectedDragCardQId = null;
          updateResponse(q.id, nextArr, { rerender: true });
        },
        {
          activeCardToken: activeTokenForQ,
          getSelectedCardToken: () => (selectedDragCardQId === q.id ? selectedDragCardToken : null),
          clearSelectedCardToken: () => {
            selectedDragCardToken = null;
            selectedDragCardQId = null;
          }
        }
      );

      const bankBar = h(
        'div',
        { class: 'mc-drag-bank-box' },
        h(
          'div',
          { class: 'mc-drag-bank-title' },
          h('span', { text: '✋ CÁC ĐÁP ÁN' })
        ),
        h(
          'div',
          { class: 'mc-drag-cards-list' },
          ...cards.map((cardText, cIdx) => {
            const token = `T${cIdx + 1}`;
            const isUsed = usedTokens.has(token);
            const isSelected = selectedDragCardToken === token && selectedDragCardQId === q.id;
            const cardContent = h('span', { class: 'mc-drag-card-text' });
            appendFormattedInlineMath(cardContent, cardText, q.media || [], null, { allowImageZoom: false });

            return h(
              'button',
              {
                type: 'button',
                draggable: !isUsed ? 'true' : 'false',
                class: `mc-drag-card-pill${isUsed ? ' is-used' : ''}${isSelected ? ' is-selected' : ''}`,
                ondragstart: (e) => {
                  if (isUsed) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer?.setData('text/plain', token);
                },
                onclick: () => {
                  if (isUsed) return;
                  if (selectedDragCardToken === token && selectedDragCardQId === q.id) {
                    selectedDragCardToken = null;
                    selectedDragCardQId = null;
                  } else {
                    selectedDragCardToken = token;
                    selectedDragCardQId = q.id;
                  }
                  renderRoom();
                }
              },
              h('span', { class: 'mc-drag-card-grip', 'aria-hidden': 'true', text: '⋮⋮' }),
              cardContent
            );
          })
        ),
        h('p', {
          class: 'mc-tsa-helper-note',
          text: 'Kéo vào chỗ trống, hoặc bấm từ rồi bấm ô. Bấm lại ô đã điền để gỡ.'
        })
      );

      appendPromptWithOptionalBadge(promptBox);
      wrap.append(bankBar);
      return wrap;
    }

    // Các dạng còn lại: hiển thị lời dẫn câu hỏi trước
    const promptBox = h('div', { class: 'mc-q-prompt' });
    renderRichMathBlock(promptBox, q.prompt, q.media || [], { otherMediaFields: [...(q.options || []), ...(q.statements || [])] });
    appendPromptWithOptionalBadge(promptBox);

    // 3. Trắc nghiệm 1 đáp án đúng (single)
    if (q.type === 'single') {
      const opts = Array.isArray(q.options) ? q.options : [];
      const letters = ['A', 'B', 'C', 'D'];
      const optList = h('div', { class: `mc-options-list is-${examType}` });

      opts.forEach((optText, idx) => {
        const letter = letters[idx] || String(idx + 1);
        const isChecked = String(curVal || '').toUpperCase() === letter;
        const textSpan = h('div', { class: 'mc-option-content' });
        renderRichMathBlock(textSpan, optText, q.media || [], { appendUnreferenced: false, allowImageZoom: false });

        if (examType === 'hsa') {
          const row = h(
            isCompactPracticeLayout() ? 'button' : 'div',
            {
              type: 'button', 'aria-pressed': String(isChecked), 'data-answer-key': `${q.id}-option-${letter}`,
              class: `mc-option-row is-hsa-9s${isChecked ? ' is-selected' : ''}`,
              onclick: () => {
                const nextVal = isChecked ? '' : letter;
                updateResponse(q.id, nextVal, { rerender: true });
              }
            },
            h('span', { class: 'mc-hsa-opt-letter', text: `(${letter})` }),
            h('span', { class: 'mc-hsa-opt-radio' }),
            textSpan
          );
          optList.append(row);
        } else if (examType === 'tsa') {
          const row = h(
            isCompactPracticeLayout() ? 'button' : 'div',
            {
              type: 'button', 'aria-pressed': String(isChecked), 'data-answer-key': `${q.id}-option-${letter}`,
              class: `mc-option-row is-tsa-card${isChecked ? ' is-selected' : ''}`,
              onclick: () => {
                updateResponse(q.id, letter, { rerender: true });
              }
            },
            h('span', { class: 'mc-tsa-opt-radio' }),
            textSpan
          );
          optList.append(row);
        } else {
          const row = h(
            isCompactPracticeLayout() ? 'button' : 'div',
            {
              type: 'button', 'aria-pressed': String(isChecked), 'data-answer-key': `${q.id}-option-${letter}`,
              class: `mc-option-row${isChecked ? ' is-selected' : ''}`,
              onclick: () => {
                updateResponse(q.id, letter, { rerender: true });
              }
            },
            h('span', { class: 'mc-option-radio-circle', text: letter }),
            textSpan
          );
          optList.append(row);
        }
      });

      wrap.append(optList);
      return wrap;
    }

    // 4. Trắc nghiệm nhiều lựa chọn (multiple)
    if (q.type === 'multiple') {
      const opts = Array.isArray(q.options) ? q.options : [];
      const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
      const chosenSet = new Set((Array.isArray(curVal) ? curVal : []).map((x) => String(x).toUpperCase()));
      wrap.append(
        h('p', {
          class: 'mc-multi-hint',
          text: `Chọn nhiều đáp án đúng (đã chọn ${chosenSet.size})`
        })
      );

      const optList = h('div', { class: `mc-options-list is-multiple is-${examType}` });
      opts.forEach((optText, idx) => {
        const letter = letters[idx] || String(idx + 1);
        const isChecked = chosenSet.has(letter);
        const textSpan = h('div', { class: 'mc-option-content' });
        renderRichMathBlock(textSpan, optText, q.media || [], { appendUnreferenced: false, allowImageZoom: false });

        const row = h(
          isCompactPracticeLayout() ? 'button' : 'div',
          {
            type: 'button', 'aria-pressed': String(isChecked), 'data-answer-key': `${q.id}-option-${letter}`,
            class: `mc-option-row is-checkbox${isChecked ? ' is-selected' : ''}`,
            onclick: () => {
              const nextSet = new Set(chosenSet);
              if (nextSet.has(letter)) nextSet.delete(letter);
              else nextSet.add(letter);
              updateResponse(q.id, [...nextSet].sort(), { rerender: true });
            }
          },
          h('span', { class: 'mc-option-check-box', text: isChecked ? '✓' : '' }),
          textSpan
        );
        optList.append(row);
      });
      wrap.append(optList);
      return wrap;
    }

    // 5. Đúng / Sai (true_false)
    if (q.type === 'true_false') {
      const statements = Array.isArray(q.statements) ? q.statements : [q.prompt];
      const curArr = Array.isArray(curVal)
        ? [...curVal]
        : Array.from({ length: statements.length }, () => null);
      while (curArr.length < statements.length) curArr.push(null);

      if (examType === 'tsa') {
        const tbl = h(
          'table',
          { class: 'mc-tf-interactive-table is-tsa' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { class: 'col-stmt', text: '' }),
              h('th', { class: 'col-tf', text: 'Đúng' }),
              h('th', { class: 'col-tf', text: 'Sai' })
            )
          )
        );
        const tbody = h('tbody');
        statements.forEach((stmtText, sIdx) => {
          const prefix = statements.length > 1 ? `${String.fromCharCode(65 + sIdx)}. ` : '';
          const stmtCell = h('td', { class: 'col-stmt' });
          renderRichMathBlock(stmtCell, `${prefix}${stmtText}`, q.media || [], { appendUnreferenced: false });

          const val = curArr[sIdx];
          const trueRadio = h('button', {
            type: 'button',
            class: `mc-tsa-tf-radio is-true${val === true ? ' is-active' : ''}`,
            'aria-label': `Phát biểu ${sIdx + 1} Đúng`,
            'aria-pressed': String(val === true), 'data-answer-key': `${q.id}-tf-${sIdx}-true`,
            onclick: () => {
              const next = [...curArr];
              next[sIdx] = true;
              updateResponse(q.id, next, { rerender: true });
            }
          });
          const falseRadio = h('button', {
            type: 'button',
            class: `mc-tsa-tf-radio is-false${val === false ? ' is-active' : ''}`,
            'aria-label': `Phát biểu ${sIdx + 1} Sai`,
            'aria-pressed': String(val === false), 'data-answer-key': `${q.id}-tf-${sIdx}-false`,
            onclick: () => {
              const next = [...curArr];
              next[sIdx] = false;
              updateResponse(q.id, next, { rerender: true });
            }
          });

          tbody.append(
            h('tr', {}, stmtCell, h('td', { class: 'col-tf' }, trueRadio), h('td', { class: 'col-tf' }, falseRadio))
          );
        });
        tbl.append(tbody);
        wrap.append(tbl);
        return wrap;
      }

      const tbl = h(
        'table',
        { class: 'mc-tf-interactive-table' },
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', { class: 'col-stmt', text: 'Mệnh đề a, b, c, d' }),
            h('th', { class: 'col-tf', text: 'ĐÚNG' }),
            h('th', { class: 'col-tf', text: 'SAI' })
          )
        )
      );
      const tbody = h('tbody');
      statements.forEach((stmtText, sIdx) => {
        const prefix = statements.length > 1 ? `${String.fromCharCode(97 + sIdx)}) ` : '';
        const stmtCell = h('td', { class: 'col-stmt' });
        renderRichMathBlock(stmtCell, `${prefix}${stmtText}`, q.media || [], { appendUnreferenced: false });

        const val = curArr[sIdx];
        const trueBtn = h(
          'button',
          {
            type: 'button',
            class: `mc-tf-choice-btn is-true${val === true ? ' is-active' : ''}`,
            'aria-pressed': String(val === true), 'data-answer-key': `${q.id}-tf-${sIdx}-true`,
            onclick: () => {
              const next = [...curArr];
              next[sIdx] = true;
              updateResponse(q.id, next, { rerender: true });
            }
          },
          'Đúng'
        );
        const falseBtn = h(
          'button',
          {
            type: 'button',
            class: `mc-tf-choice-btn is-false${val === false ? ' is-active' : ''}`,
            'aria-pressed': String(val === false), 'data-answer-key': `${q.id}-tf-${sIdx}-false`,
            onclick: () => {
              const next = [...curArr];
              next[sIdx] = false;
              updateResponse(q.id, next, { rerender: true });
            }
          },
          'Sai'
        );

        tbody.append(
          h('tr', {}, stmtCell, h('td', { class: 'col-tf' }, trueBtn), h('td', { class: 'col-tf' }, falseBtn))
        );
      });
      tbl.append(tbody);
      wrap.append(tbl);
      return wrap;
    }

    // 6. Trả lời ngắn (short)
    if (q.type === 'short') {
      const inp = h('input', {
        type: 'text',
        class: `mc-short-answer-input is-${examType}`,
        'aria-label': `Đáp án câu ${q.displayNumber || ''}`.trim(),
        value: curVal !== undefined && curVal !== null ? String(curVal) : '',
        placeholder:
          examType === 'thptqg'
            ? 'Nhập đáp án (vd: 12 hoặc -3,5)...'
            : examType === 'hsa'
              ? 'Nhập đáp án...'
              : 'Nhập câu trả lời (dùng ; để tách ô)...',
        oninput: (e) => {
          updateResponse(q.id, e.target.value);
        }
      });

      if (examType === 'hsa' || examType === 'tsa') {
        wrap.append(
          h(
            'div',
            { class: `mc-short-answer-box is-${examType}` },
            inp,
            h('p', {
              class: 'mc-tsa-helper-note',
              text: 'Phân số: 3/8 · Thập phân: 1,5 hoặc 1.5 · Nhiều đáp án: dùng dấu ; hoặc Enter.'
            })
          )
        );
        return wrap;
      }

      wrap.append(
        h(
          'div',
          { class: 'mc-short-answer-box' },
          h('label', { class: 'mc-short-label', text: 'Đáp án trả lời ngắn:' }),
          inp
        )
      );
      return wrap;
    }

    return wrap;
  }

  // Modal xác nhận nộp bài chuẩn 9Study cho HSA & TSA, chuẩn Bộ GD cho THPTQG
  function openConfirmSubmitModal({ isSectionEnd = false } = {}) {
    const orderedKeysForModal = ['part_1', 'part_2', 'part_3'].filter((k) => state.sectionStates?.[k]);
    const visibleQs = renumberClientExamQuestions(state.visibleQuestions || [], {
      examType: state.examType,
      practiceMode: orderedKeysForModal.length > 1 ? 'full' : state.practiceMode
    });
    const unansweredNums = visibleQs
      .filter((q) => !isQuestionAnswered(q, responses[q.id]))
      .map((q, idx) => q.displayNumber || idx + 1);
    const answeredCount = visibleQs.length - unansweredNums.length;
    const modalExamType = String(state.examType || 'thptqg').toLowerCase();

    const backdrop = h('div', { class: 'mc-modal-backdrop' });

    if (modalExamType === 'hsa') {
      // Hộp thoại xác nhận kết thúc phần / nộp bài chuẩn 9Study HSA
      const hsaCard = h(
        'div',
        { class: 'mc-modal-card mc-hsa-9s-confirm-modal' },
        unansweredNums.length > 0
          ? h('p', {
              class: 'mc-hsa-9s-unanswered-line',
              text: `Bạn chưa làm câu: ${unansweredNums.join(', ')}`
            })
          : null,
        h('p', {
          class: 'mc-hsa-9s-confirm-desc',
          text: isSectionEnd
            ? 'Khi đã kết thúc phần thi, bạn sẽ không quay lại phần thi được nữa.'
            : 'Khi đã nộp bài thi, bạn sẽ không thể sửa lại đáp án được nữa.'
        }),
        h('p', {
          class: 'mc-hsa-9s-confirm-question',
          text: isSectionEnd
            ? 'Bạn chắc chắn KẾT THÚC phần thi này?'
            : 'Bạn chắc chắn NỘP BÀI thi này?'
        }),
        h(
          'div',
          { class: 'mc-hsa-9s-confirm-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-hsa-9s-btn-yes',
              onclick: () => {
                backdrop.remove();
                if (isSectionEnd) submitCurrentSection();
                else submitFullExam();
              }
            },
            'Có'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-hsa-9s-btn-no',
              onclick: () => backdrop.remove()
            },
            'Không'
          )
        )
      );
      backdrop.append(hsaCard);
      document.body.append(backdrop);
      return;
    }

    if (modalExamType === 'tsa') {
      // Hộp thoại xác nhận nộp phần / nộp bài chuẩn 9Study TSA (vòng tròn vàng cam)
      const tsaCard = h(
        'div',
        { class: 'mc-modal-card mc-tsa-9s-confirm-modal' },
        h(
          'div',
          { class: 'mc-tsa-9s-amber-circle' },
          h('strong', { text: `${answeredCount}/${visibleQs.length}` }),
          h('span', { text: 'câu' })
        ),
        h('p', {
          class: 'mc-tsa-9s-confirm-text',
          text: isSectionEnd
            ? 'Bạn vẫn còn thời gian làm phần này, bạn có chắc muốn kết thúc phần thi?'
            : 'Bạn vẫn còn thời gian làm bài, bạn có chắc muốn nộp bài thi?'
        }),
        h(
          'div',
          { class: 'mc-tsa-9s-confirm-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-tsa-9s-btn-continue',
              onclick: () => backdrop.remove()
            },
            'Làm bài tiếp'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-tsa-9s-btn-submit',
              onclick: () => {
                backdrop.remove();
                if (isSectionEnd) submitCurrentSection();
                else submitFullExam();
              }
            },
            isSectionEnd ? 'Nộp phần thi' : 'Nộp bài thi'
          )
        )
      );
      backdrop.append(tsaCard);
      document.body.append(backdrop);
      return;
    }

    // Mặc định THPTQG
    const modalCard = h(
      'div',
      { class: `mc-modal-card mc-confirm-submit-modal is-${modalExamType}` },
      h(
        'div',
        { class: 'mc-modal-header' },
        h('h3', {
          text: isSectionEnd ? 'Xác nhận kết thúc phần thi hiện tại?' : 'Xác nhận nộp bài thi?'
        }),
        h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại', onclick: () => backdrop.remove(), text: '×' })
      ),
      h(
        'div',
        { class: 'mc-modal-body' },
        h('p', {
          class: 'mc-submit-summary-text',
          text: `Bạn đã hoàn thành ${answeredCount}/${visibleQs.length} câu hỏi trong phần này.`
        }),
        unansweredNums.length > 0
          ? h(
              'div',
              { class: 'mc-unanswered-warning-box' },
              h('strong', { text: `Còn ${unansweredNums.length} câu chưa trả lời:` }),
              h('div', {
                class: 'mc-unanswered-nums',
                text: unansweredNums.join(', ')
              })
            )
          : h('div', { class: 'mc-all-answered-box' }, '✓ Bạn đã trả lời đầy đủ tất cả các câu hỏi.')
      ),
      h(
        'div',
        { class: 'mc-modal-footer' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline',
            onclick: () => backdrop.remove()
          },
          'Quay lại làm tiếp'
        ),
        h(
          'button',
          {
            type: 'button',
            class: `mc-btn mc-btn-primary is-${modalExamType}`,
            'aria-label': isSectionEnd ? 'Xác nhận kết thúc phần thi' : 'Xác nhận nộp bài thi',
            onclick: () => {
              backdrop.remove();
              if (isSectionEnd) submitCurrentSection();
              else submitFullExam();
            }
          },
          'Xác nhận'
        )
      )
    );

    backdrop.append(modalCard);
    document.body.append(backdrop);
  }

  // Helper tạo thanh Top Bar chuẩn 9Study HSA
  function buildHsa9StudyTopBar({
    showChevrons = false,
    secOrderNum = 1,
    totalSecs = 1,
    partPillText = '',
    timerNode = null,
    submitNode = null
  } = {}) {
    const leftGroup = h(
      'div',
      { class: 'mc-hsa-9s-topbar-left' },
      h(
        'button',
        {
          type: 'button',
          class: 'mc-hsa-9s-top-exit-btn',
          'aria-label': 'Thoát',
          title: 'Thoát',
          onclick: () => handleRoomExitAttempt(closeAndSwitchMode)
        },
        uiIcon('arrowLeft', 18),
        h('span', { class: 'mc-hsa-exit-label', text: 'Thoát' })
      )
    );

    if (showChevrons) {
      const chevronsWrap = h('div', { class: 'mc-hsa-9s-top-chevrons', 'aria-hidden': 'true' });
      const count = totalSecs > 1 ? 3 : 1;
      for (let i = 1; i <= count; i++) {
        chevronsWrap.append(
          h('span', {
            class: `mc-hsa-9s-top-chevron${i <= secOrderNum ? ' is-done' : ''}`,
            text: '»'
          })
        );
      }
      chevronsWrap.append(h('span', { class: 'mc-hsa-9s-top-secnum', text: String(secOrderNum) }));
      leftGroup.append(chevronsWrap);
    }

    const centerGroup = h(
      'div',
      { class: 'mc-hsa-9s-topbar-center' },
      h('div', {
        class: 'mc-hsa-9s-top-title',
        text: (formatExamTitleDisplay(state.examTitle) || 'ĐỀ THI THỬ ĐÁNH GIÁ NĂNG LỰC HSA').toUpperCase()
      }),
      partPillText
        ? h(
            'div',
            { class: 'mc-hsa-9s-part-pill-wrap' },
            h('span', { class: 'mc-hsa-9s-part-pill', text: partPillText })
          )
        : null
    );

    const rightGroup = h('div', { class: 'mc-hsa-9s-topbar-right' });
    if (timerNode) rightGroup.append(timerNode);
    if (submitNode) rightGroup.append(submitNode);

    return h(
      'header',
      {
        class: 'mc-hsa-9s-topbar'
      },
      leftGroup,
      centerGroup,
      rightGroup
    );
  }

  // Render toàn bộ phòng thi theo examType
  function renderRoom() {
    const focusedAnswerKey = isCompactPracticeLayout() && document.activeElement?.getAttribute('data-answer-key');
    if (focusedAnswerKey) queueMicrotask(() => {
      const next = [...overlay.querySelectorAll('[data-answer-key]')].find(node => node.getAttribute('data-answer-key') === focusedAnswerKey);
      next?.focus({preventScroll: true});
    });
    const prevThptScroll = overlay.querySelector('.mc-thptqg-questions-stream')?.scrollTop ?? 0;
    const prevHsaScroll = overlay.querySelector('.mc-hsa-stream')?.scrollTop ?? 0;
    const prevHsaPaletteScroll = overlay.querySelector('.mc-hsa-top-palette')?.scrollLeft ?? 0;
    const prevTsaPassageScroll = overlay.querySelector('.mc-tsa-passage-pane')?.scrollTop ?? 0;
    const prevTsaQuestionScroll = overlay.querySelector('.mc-tsa-question-pane')?.scrollTop ?? 0;

    timerDisplayNodes = [];
    questionTimerNodes = [];
    overlay.replaceChildren();
    overlay.append(createWatermarkLayer(access));

    const offlineBanner = h(
      'div',
      { class: 'mc-offline-banner', hidden: !isOffline },
      '⚠ Mất kết nối mạng — Hệ thống đang tự động lưu bài làm trên thiết bị của bạn và sẽ đồng bộ ngay khi có mạng lại.'
    );
    overlay.append(offlineBanner);

    const examType = String(state.examType || 'thptqg').toLowerCase();
    const curSec = state.currentSection || 'all';
    const curSecState = state.sectionStates?.[curSec];
    const orderedKeys = ['part_1', 'part_2', 'part_3'].filter((k) => state.sectionStates?.[k]);
    const isFullMultiSection = orderedKeys.length > 1;
    const secOrderNum = Math.max(1, orderedKeys.indexOf(curSec) + 1);

    // ========================================================================
    // MÀN HÌNH CHỌN TỔ HỢP PHẦN 3 & MÀN HÌNH CHỜ 120 GIÂY CHUẨN 9STUDY HSA
    // ========================================================================
    if (examType === 'hsa' && curSecState?.status === 'waiting') {
      // Màn 1: Chọn tổ hợp Phần 3 (11 dòng xanh nhạt / vàng kem + 9 hình thoi xanh lá)
      if (curSec === 'part_3' && !hsaComboConfirmed) {
        const shortNames = { physics: 'LÍ', chemistry: 'HÓA', biology: 'SINH', history: 'SỬ', geography: 'ĐỊA' };
        const comboList = HSA_COMBINATIONS.map(({ code, subjects }) => ({
          code,
          label: code === 'english'
            ? 'TIẾNG ANH'
            : code + ': ' + subjects.map(subject => shortNames[subject]).join(' - ') + ' (TỰ CHỌN)'
        }));

        const comboScreen = h(
          'div',
          { class: 'mc-hsa-waiting-screen is-combo-picker' },
          buildHsa9StudyTopBar({ showChevrons: false }),
          h(
            'div',
            { class: 'mc-hsa-9s-combo-screen' },
            createRoomDeviceNotice(),
            h(
              'div',
              { class: 'mc-hsa-9s-diamonds-row', 'aria-hidden': 'true' },
              ...Array.from({ length: 9 }, () => h('span', { class: 'mc-hsa-9s-diamond' }))
            ),
            h('h2', {
              class: 'mc-hsa-9s-combo-title',
              text: 'Kích chọn một trong các phần thi sau đây'
            }),
            h('p', {
              class: 'mc-hsa-9s-combo-sub',
              text: '(Phần thi được chọn có nền màu kem, phần thi không được chọn có nền màu xanh)'
            }),
            h(
              'div',
              { class: 'mc-hsa-9s-combo-list' },
              ...comboList.map((item) => {
                const isSel = String(pendingHsaCombo || 'Q01').toUpperCase() === item.code.toUpperCase();
                return h(
                  'button',
                  {
                    type: 'button',
                    class: `mc-hsa-9s-combo-row${isSel ? ' is-selected' : ''}`,
                    onclick: () => {
                      pendingHsaCombo = item.code;
                      state.selectedCombination = item.code;
                      renderRoom();
                    }
                  },
                  item.label
                );
              })
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mc-hsa-9s-confirm-btn',
                onclick: () => {
                  state.selectedCombination = pendingHsaCombo || 'Q01';
                  hsaComboConfirmed = true;
                  renderRoom();
                }
              },
              'XÁC NHẬN'
            )
          )
        );

        overlay.append(comboScreen);
        startClockTicker();
        return;
      }

      // Màn 2: Màn hình chờ 120 giây chuẩn 9Study HSA
      const chosenCombo = state.selectedCombination || pendingHsaCombo || 'Q01';
      const comboObj = HSA_COMBINATIONS.find((c) => c.code.toUpperCase() === chosenCombo.toUpperCase());
      const waitHeadingText =
        curSec === 'part_1'
          ? 'TƯ DUY ĐỊNH LƯỢNG'
          : curSec === 'part_2'
            ? 'NGÔN NGỮ - VĂN HỌC'
            : chosenCombo.toLowerCase() === 'english'
              ? 'TIẾNG ANH'
              : `KHOA HỌC: ${comboObj?.subjects.map(subject => SUBJECT_LABELS[subject].toUpperCase()).join(' - ') || 'TỰ CHỌN'}`;

      const singleIntroPartText =
        curSec === 'part_1'
          ? 'TƯ DUY ĐỊNH LƯỢNG'
          : curSec === 'part_2'
            ? 'NGÔN NGỮ - VĂN HỌC (TƯ DUY ĐỊNH TÍNH)'
            : chosenCombo.toLowerCase() === 'english'
              ? 'TIẾNG ANH'
              : 'KHOA HỌC (TỰ CHỌN)';

      const durMinutes = curSecState.durationMinutes || (curSec === 'part_1' ? 75 : 60);

      const timerNode = h('strong', {
        class: 'mc-hsa-wait-timer',
        'data-timer-mode': 'seconds',
        text: String(getRemainingSeconds())
      });
      timerDisplayNodes.push(timerNode);

      const totalChevrons = isFullMultiSection ? 9 : 3;
      const activeChevrons = isFullMultiSection ? secOrderNum * 3 : 3;

      const waitScreen = h(
        'div',
        { class: 'mc-hsa-waiting-screen' },
        buildHsa9StudyTopBar({ showChevrons: false }),
        h(
          'div',
          { class: 'mc-hsa-waiting-card' },
          createRoomDeviceNotice(),
          isFullMultiSection
            ? h(
                'div',
                { class: 'mc-hsa-9s-wait-intro' },
                h('p', { class: 'mc-hsa-9s-wait-lead', text: 'Bài thi bao gồm các phần:' }),
                h('p', {
                  class: 'mc-hsa-9s-wait-partline',
                  text: 'TƯ DUY ĐỊNH LƯỢNG'
                }),
                h('p', {
                  class: 'mc-hsa-9s-wait-partline',
                  text: 'NGÔN NGỮ - VĂN HỌC (TƯ DUY ĐỊNH TÍNH)'
                }),
                h('p', {
                  class: 'mc-hsa-9s-wait-partline',
                  text: 'KHOA HỌC hoặc TIẾNG ANH'
                }),
                h('p', {
                  class: 'mc-hsa-9s-wait-seqnote',
                  text: 'Bạn phải làm tuần tự các phần thi ở trên và không thể quay lại phần thi đã làm trước đó.'
                })
              )
            : h(
                'div',
                { class: 'mc-hsa-9s-wait-intro' },
                h('p', { class: 'mc-hsa-9s-wait-lead', text: 'Bài thi gồm phần:' }),
                h('p', { class: 'mc-hsa-9s-wait-partline', text: singleIntroPartText })
              ),
          h(
            'div',
            { class: 'mc-hsa-arrows-row', 'aria-hidden': 'true' },
            ...Array.from({ length: totalChevrons }, (_, i) =>
              h('span', {
                class: `mc-hsa-9s-wait-chevron${i < activeChevrons ? ' is-active' : ' is-muted'}`,
                text: '»'
              })
            )
          ),
          h('h2', { class: 'mc-hsa-waiting-part', text: waitHeadingText }),
          h(
            'div',
            { class: 'mc-hsa-9s-wait-meta' },
            h(
              'p',
              {},
              isFullMultiSection
                ? `Thời gian hoàn thành phần thi thứ ${secOrderNum}: `
                : 'Thời gian hoàn thành bài thi: ',
              h('strong', { text: `${durMinutes} phút` })
            ),
            h('p', {}, 'Tổng điểm phần thi này: ', h('strong', { text: '50 điểm' }))
          ),
          h(
            'div',
            { class: 'mc-hsa-9s-logo-blocks', 'aria-hidden': 'true' },
            h('span', { class: 'mc-hsa-9s-logo-block is-h', text: 'H' }),
            h('span', { class: 'mc-hsa-9s-logo-block is-s', text: 'S' }),
            h('span', { class: 'mc-hsa-9s-logo-block is-a', text: 'A' })
          ),
          h(
            'div',
            { class: 'mc-hsa-9s-wait-note' },
            h('p', {
              text: isFullMultiSection
                ? `Phần ${secOrderNum} tự động bắt đầu sau 120 giây.`
                : 'Bài thi tự động bắt đầu sau 120 giây.'
            }),
            h('p', {
              text: 'Nếu đã sẵn sàng, bạn có thể bấm nút <BẮT ĐẦU> dưới đây để bắt đầu phần thi.'
            })
          ),
          h('div', { class: 'mc-hsa-wait-countdown-box' }, timerNode),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-hsa-start',
              onclick: () => startCurrentSection(chosenCombo)
            },
            'BẮT ĐẦU'
          ),
          isFullMultiSection
            ? h('div', { class: 'mc-hsa-9s-wait-step', text: `Phần ${secOrderNum}/${orderedKeys.length}` })
            : null
        )
      );

      overlay.append(waitScreen);
      startClockTicker();
      return;
    }

    const visibleQs = renumberClientExamQuestions(state.visibleQuestions || [], {
      examType,
      practiceMode: isFullMultiSection ? 'full' : state.practiceMode
    });
    state.visibleQuestions = visibleQs;

    // ========================================================================
    // PHÒNG THI 1: THPTQG (BỐ CỤC 2 CỘT - TRÁI ĐỀ THEO PHẦN I, II, III - PHẢI BẢNG 22 CÂU)
    // ========================================================================
    if (examType === 'thptqg') {
      const timerNode = h('strong', {
        class: 'mc-thptqg-timer-digits',
        text: formatDurationClock(getRemainingSeconds())
      });
      timerDisplayNodes.push(timerNode);

      const header = h(
        'header',
        { class: 'mc-room-header is-thptqg' },
        h(
          'div',
          { class: 'mc-room-header-left' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-ghost mc-room-back-btn',
              'aria-label': 'Quay lại',
              title: 'Quay lại',
              onclick: () => handleRoomExitAttempt(closeRoomToLobby)
            },
            uiIcon('arrowLeft', 18),
            h('span', { class: 'mc-room-back-label', text: 'Quay lại' })
          ),
          h('h1', { class: 'mc-room-title', text: formatExamTitleDisplay(state.examTitle) || 'Đề thi thử THPTQG môn Toán' })
        ),
        h(
          'div',
          { class: 'mc-room-header-right' },
          state.isPreview ? h('span', { class: 'badge badge-warning', text: 'Chế độ Giáo viên làm thử' }) : null,
          h('span', { class: 'mc-candidate-tag', text: `Thí sinh: ${access?.displayName || 'Học sinh'}` })
        )
      );

      const leftStream = h('main', { class: 'mc-thptqg-questions-stream' });
      const sections = [
        ['part_1', 'Phần I. Câu trắc nghiệm nhiều phương án lựa chọn'],
        ['part_2', 'Phần II. Câu trắc nghiệm Đúng / Sai'],
        ['part_3', 'Phần III. Câu trắc nghiệm trả lời ngắn']
      ];

      for (const [secKey, secHeading] of sections) {
        const secQs = visibleQs.filter((q) => (q.section || 'part_1') === secKey);
        if (!secQs.length) continue;
        leftStream.append(h('div', { class: 'mc-thptqg-section-banner', text: secHeading }));

        for (const q of secQs) {
          const num = q.displayNumber || 1;
          const isFlagged = flaggedSet.has(q.id);
          const card = h(
            'article',
            { id: `mc-exam-q-${q.id}`, class: 'mc-exam-q-card' },
            h(
              'div',
              { class: 'mc-exam-q-card-head' },
              h(
                'div',
                { class: 'mc-exam-q-head-left' },
                h('span', { class: 'mc-q-number-badge', text: `Câu ${num}` }),
                q.questionCode ? h('span', { class: 'mc-q-code-badge', text: `#${q.questionCode}` }) : null
              ),
              h(
                'div',
                { class: 'mc-exam-q-head-right' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: `mc-flag-btn${isFlagged ? ' is-flagged' : ''}`,
                    title: isFlagged ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu câu hỏi',
                    'aria-label': isFlagged ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu câu hỏi',
                    'aria-pressed': String(isFlagged),
                    onclick: () => toggleFlagQuestion(q.id)
                  },
                  uiIcon('flag', 16),
                  h('span', { class: 'mc-q-action-label', text: isFlagged ? 'Đã đánh dấu' : 'Đánh dấu' })
                ),
                (() => {
                  const qKey = q.questionCode || q.id;
                  const isRep = reportedQuestionSet.has(qKey) || reportedQuestionSet.has(q.id);
                  const btn = h(
                    'button',
                    {
                      type: 'button',
                      class: `mc-report-btn${isRep ? ' is-reported' : ''}`,
                      title: isRep ? 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)' : 'Báo lỗi câu hỏi',
                      'aria-label': isRep ? 'Đã báo lỗi câu hỏi' : 'Báo lỗi câu hỏi',
                      onclick: () =>
                        openReportQuestionModal({
                          api,
                          status,
                          attemptId: state.attemptId,
                          examId: state.examId,
                          question: q,
                          onReported: () => {
                            if (qKey) reportedQuestionSet.add(qKey);
                            if (q.id) reportedQuestionSet.add(q.id);
                            markExamReportedBtn(btn);
                          }
                        })
                    },
                    uiIcon(isRep ? 'check' : 'alertTriangle', 16),
                    h('span', { class: 'mc-q-action-label', text: isRep ? 'Đã báo lỗi' : 'Báo lỗi' })
                  );
                  return btn;
                })()
              )
            ),
            renderInteractiveQuestionBody(q, 'thptqg')
          );
          leftStream.append(card);
        }
      }

      const answeredCount = visibleQs.filter((q) => isQuestionAnswered(q, responses[q.id])).length;
      const pct = visibleQs.length > 0 ? Math.round((answeredCount / visibleQs.length) * 100) : 0;

      const paletteGrid = h('div', { class: 'mc-thptqg-palette-grid' });
      visibleQs.forEach((q, idx) => {
        const num = q.displayNumber || idx + 1;
        const ans = isQuestionAnswered(q, responses[q.id]);
        const partial = !ans && isQuestionPartiallyAnswered(q, responses[q.id]);
        const flagged = flaggedSet.has(q.id);
        paletteGrid.append(
          h(
            'button',
            {
              type: 'button',
              'data-palette-qid': q.id,
              class: `mc-palette-cell${ans ? ' is-answered' : ''}${partial ? ' is-partial' : ''}${flagged ? ' is-flagged' : ''}`,
              text: String(num),
              onclick: () => {
                setCompactPaletteOpen(false);
                const target = document.getElementById(`mc-exam-q-${q.id}`);
                focusQuestionCard(target);
              }
            }
          )
        );
      });

      const rightSidebar = h(
        'aside',
        { class: 'mc-thptqg-sidebar' },
        h(
          'div',
          { class: 'mc-thptqg-timer-card' },
          h('span', { class: 'mc-timer-caption', text: 'Thời gian còn lại' }),
          timerNode,
          h(
            'div',
            { class: 'mc-progress-block' },
            h('span', {
              'data-mc-progress-text': '1',
              text: `Đã làm: ${answeredCount}/${visibleQs.length} câu`
            }),
            h(
              'div',
              { class: 'mc-progress-track' },
              h('div', {
                'data-mc-progress-bar': '1',
                'data-base-class': 'mc-progress-fill',
                class: `mc-progress-fill ${pctWidthClass(pct)}`
              })
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-primary mc-btn-wide',
              onclick: () => openConfirmSubmitModal({ isSectionEnd: false })
            },
            'Nộp bài'
          )
        ),
        h(
          'div',
          { class: 'mc-thptqg-palette-card' },
          h('h2', { class: 'mc-thptqg-palette-title', text: 'Bảng câu hỏi' }),
          h(
            'div',
            { class: 'mc-palette-legend' },
            h('span', { class: 'legend-item is-unanswered', text: 'Chưa làm' }),
            h('span', { class: 'legend-item is-answered', text: 'Đã làm' }),
            h('span', { class: 'legend-item is-flagged', text: 'Đánh dấu' })
          ),
          paletteGrid
        )
      );

      overlay.append(header, createCompactControls(visibleQs, rightSidebar), h('div', { class: 'mc-thptqg-layout' }, leftStream, rightSidebar));
      if (prevThptScroll > 0) leftStream.scrollTop = prevThptScroll;
      startClockTicker();
      return;
    }

    // ========================================================================
    // PHÒNG THI 2: HSA CHUẨN 9STUDY (TOP BAR XÁM + PALETTE TRÒN + CHÙM 2 CỘT TÍM LAVENDER)
    // ========================================================================
    if (examType === 'hsa') {
      const timerNode = h('strong', {
        class: 'mc-hsa-timer-pill',
        text: formatDurationClock(getRemainingSeconds())
      });
      timerDisplayNodes.push(timerNode);

      const hasNextLockedSection = orderedKeys.some((k) => state.sectionStates?.[k]?.status === 'locked');

      const partPillText =
        curSec === 'part_1'
          ? 'TƯ DUY ĐỊNH LƯỢNG'
          : curSec === 'part_2'
            ? 'NGÔN NGỮ - VĂN HỌC (TƯ DUY ĐỊNH TÍNH)'
            : String(state.selectedCombination || '').toLowerCase() === 'english'
              ? 'TIẾNG ANH'
              : 'KHOA HỌC (TỰ CHỌN)';

      const topPaletteRow = h('div', { class: 'mc-hsa-top-palette' });
      visibleQs.forEach((q, idx) => {
        const num = q.displayNumber || idx + 1;
        const ans = isQuestionAnswered(q, responses[q.id]);
        topPaletteRow.append(
          h(
            'button',
            {
              type: 'button',
              'data-palette-qid': q.id,
              class: `mc-hsa-top-pill${ans ? ' is-answered' : ''}`,
              text: String(num),
              onclick: () => {
                const target = document.getElementById(`mc-exam-q-${q.id}`);
                focusQuestionCard(target);
              }
            }
          )
        );
      });

      const topSubmitBtn = h(
        'button',
        {
          type: 'button',
          class: 'mc-btn mc-btn-hsa-submit is-topbar',
          onclick: () => openConfirmSubmitModal({ isSectionEnd: hasNextLockedSection })
        },
        hasNextLockedSection ? 'KẾT THÚC PHẦN' : 'NỘP BÀI'
      );

      const hsaHeader = h(
        'div',
        { class: 'mc-hsa-sticky-header' },
        buildHsa9StudyTopBar({
          showChevrons: true,
          secOrderNum,
          totalSecs: orderedKeys.length || 1,
          partPillText,
          timerNode,
          submitNode: topSubmitBtn
        }),
        h(
          'div',
          { class: 'mc-hsa-9s-palette-bar' },
          topPaletteRow
        )
      );

      const stream = h('main', {
        class: 'mc-hsa-stream'
      });
      const deviceNotice = createRoomDeviceNotice();
      if (deviceNotice) stream.append(deviceNotice);

      const buildHsaQuestionItem = (q, idx) => {
        const num = q.displayNumber || idx + 1;
        return h(
          'article',
          { id: `mc-exam-q-${q.id}`, class: 'mc-hsa-question-card' },
          h(
            'div',
            { class: 'mc-hsa-q-header' },
            h(
              'div',
              { class: 'mc-hsa-q-header-left' },
              h('strong', { class: 'mc-hsa-q-num', text: `Câu ${num}.` })
            ),
            (() => {
              const qKey = q.questionCode || q.id;
              const isRep = reportedQuestionSet.has(qKey) || reportedQuestionSet.has(q.id);
              const btn = h(
                'button',
                {
                  type: 'button',
                  class: `mc-report-btn is-hsa-9s${isRep ? ' is-reported' : ''}`,
                  title: isRep ? 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)' : 'Báo lỗi câu hỏi',
                  'aria-label': isRep ? 'Đã báo lỗi câu hỏi' : 'Báo lỗi câu hỏi',
                  onclick: () =>
                    openReportQuestionModal({
                      api,
                      status,
                      attemptId: state.attemptId,
                      examId: state.examId,
                      question: q,
                      onReported: () => {
                        if (qKey) reportedQuestionSet.add(qKey);
                        if (q.id) reportedQuestionSet.add(q.id);
                        markExamReportedBtn(btn);
                      }
                    })
                },
                uiIcon(isRep ? 'check' : 'alertTriangle', 16),
                h('span', { class: 'mc-q-action-label', text: isRep ? 'Đã báo lỗi' : 'Báo lỗi' })
              );
              return btn;
            })()
          ),
          renderInteractiveQuestionBody(q, 'hsa')
        );
      };

      // Gom các câu hỏi cùng ngữ liệu (passage) thành khung 2 cột (Trái: Ngữ liệu nền tím lavender, Phải: Chùm câu hỏi)
      let i = 0;
      while (i < visibleQs.length) {
        const q = visibleQs[i];
        const pKey = q.passageContent ? q.passageId || q.clusterId || q.passageContent.slice(0, 120) : '';
        if (pKey) {
          const clusterGroup = [];
          while (
            i < visibleQs.length &&
            (visibleQs[i].passageContent
              ? visibleQs[i].passageId || visibleQs[i].clusterId || visibleQs[i].passageContent.slice(0, 120)
              : '') === pKey
          ) {
            clusterGroup.push({ q: visibleQs[i], idx: i });
            i++;
          }
          const firstNum = clusterGroup[0].q.displayNumber || clusterGroup[0].idx + 1;
          const lastNum =
            clusterGroup[clusterGroup.length - 1].q.displayNumber ||
            clusterGroup[clusterGroup.length - 1].idx + 1;

          const passageBox = h('div', { class: 'mc-hsa-passage-cluster' });
          const passageBody = h('div', { class: 'mc-passage-body' });
          renderRichMathBlock(passageBody, q.passageContent, q.passageMedia || []);
          passageBox.append(
            h('div', {
              class: 'mc-hsa-passage-title',
              text: firstNum !== lastNum ? `Câu ${firstNum} - ${lastNum}:` : `Câu ${firstNum}:`
            }),
            passageBody
          );

          const rightCol = h(
            'div',
            { class: 'mc-hsa-cluster-questions' },
            ...clusterGroup.map((item) => buildHsaQuestionItem(item.q, item.idx))
          );

          stream.append(h('div', { class: 'mc-hsa-cluster-row' }, passageBox, rightCol));
        } else {
          stream.append(
            h('div', { class: 'mc-hsa-standalone-wrap' }, buildHsaQuestionItem(q, i))
          );
          i++;
        }
      }

      stream.append(
        h(
          'div',
          { class: 'mc-hsa-bottom-submit-wrap' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-hsa-submit is-bottom',
              onclick: () => openConfirmSubmitModal({ isSectionEnd: hasNextLockedSection })
            },
            hasNextLockedSection ? 'KẾT THÚC PHẦN' : 'NỘP BÀI'
          )
        )
      );

      overlay.append(hsaHeader, stream);
      topPaletteRow.scrollLeft = prevHsaPaletteScroll;
      if (prevHsaScroll > 0) stream.scrollTop = prevHsaScroll;
      startClockTicker();
      return;
    }

    // ========================================================================
    // PHÒNG THI 3: TSA CHUẨN 9STUDY (HEADER TRẮNG + FOOTER NAVY + SIDEBAR 3 CARD)
    // ========================================================================
    const safeIdx = Math.max(0, Math.min(currentQuestionIndex, Math.max(0, visibleQs.length - 1)));
    currentQuestionIndex = safeIdx;
    const activeQ = visibleQs[safeIdx] || null;
    if (activeQ) viewedSet.add(activeQ.id);

    const timerNode = h('strong', {
      class: 'mc-tsa-timer-digits',
      'data-timer-mode': 'spaced',
      text: formatDurationClock(getRemainingSeconds()).replace(/:/g, ' : ')
    });
    timerDisplayNodes.push(timerNode);

    const hasNextLockedSection = orderedKeys.some((k) => state.sectionStates?.[k]?.status === 'locked');

    const tsaSectionTitleMap = {
      part_1: isFullMultiSection ? 'TSA – Phần 1/3: Tư duy Toán học' : 'TSA – Phần thi Tư duy Toán học',
      part_2: isFullMultiSection ? 'TSA – Phần 2/3: Đọc hiểu' : 'TSA – Phần thi Đọc hiểu',
      part_3: isFullMultiSection ? 'TSA – Phần 3/3: Giải quyết vấn đề' : 'TSA – Phần thi Giải quyết vấn đề'
    };
    const activeQNum = activeQ ? activeQ.displayNumber || safeIdx + 1 : 1;
    const formattedCode5 = String(activeQNum).padStart(5, '0');

    const tsaHeader = h(
      'header',
      { class: 'mc-tsa-header' },
      h(
        'div',
        { class: 'mc-tsa-header-left' },
        h('span', { class: 'mc-tsa-9s-logo', text: 'TSA' }),
        h('span', { class: 'mc-tsa-9s-header-sep', 'aria-hidden': 'true', text: '|' }),
        h('span', {
          class: 'mc-tsa-part-title',
          text: tsaSectionTitleMap[curSec] || SECTION_LABELS.tsa[curSec] || 'TSA – Phần thi Đánh giá tư duy'
        }),
        h('span', { class: 'mc-tsa-9s-qcode', text: formattedCode5 })
      ),
      h(
        'div',
        { class: 'mc-tsa-header-right' },
        h('span', {
          class: 'mc-tsa-9s-exam-name',
          text: formatExamTitleDisplay(state.examTitle) || 'ĐỀ THI THỬ ĐÁNH GIÁ TƯ DUY TSA'
        }),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-tsa-9s-exit-btn',
            'aria-label': 'Thoát hoặc đổi phần thi',
            title: 'Thoát / Đổi phần thi',
            onclick: () => handleRoomExitAttempt(closeAndSwitchMode)
          },
          h('span', { class: 'mc-tsa-exit-icon', 'aria-hidden': 'true', text: '←' }),
          h('span', {class: 'mc-exit-label-long', text: '← Thoát / Đổi phần thi'}),
          h('span', {class: 'mc-exit-label-short', text: '← Thoát'})
        )
      )
    );

    const hasSplitPassage = Boolean(
      activeQ && (activeQ.passageContent || curSec === 'part_2' || curSec === 'part_3') && activeQ.passageContent
    );

    const getClusterKey = (q) =>
      q ? q.passageId || q.clusterId || (q.passageContent ? q.passageContent.slice(0, 120) : '') : '';
    const activeClusterKey = hasSplitPassage ? getClusterKey(activeQ) : '';
    const clusterQuestions =
      hasSplitPassage && activeClusterKey
        ? visibleQs.filter((q) => getClusterKey(q) === activeClusterKey)
        : activeQ
          ? [activeQ]
          : [];
    clusterQuestions.forEach((q) => viewedSet.add(q.id));

    activeTsaElapsedKey =
      curSec === 'part_2' && activeClusterKey
        ? `passage_${activeClusterKey}`
        : activeQ
          ? `q_${activeQ.id}`
          : '';

    const centerWorkspace = h('div', {
      class: `mc-tsa-center-workspace${hasSplitPassage ? ' is-split-pane' : ''}`
    });

    if (hasSplitPassage) {
      overlay.classList.toggle('is-compact-reading', compactPassageOpen);
      const tabs = h('div', {class: 'mc-compact-passage-tabs', role: 'group', 'aria-label': 'Vùng đọc và trả lời'});
      for (const [reading, label] of [[true, 'Ngữ liệu'], [false, 'Câu hỏi']]) {
        tabs.append(h('button', {
          type: 'button', text: label, 'aria-pressed': String(compactPassageOpen === reading),
          onclick: () => {
            compactPassageOpen = reading;
            overlay.classList.toggle('is-compact-reading', reading);
            tabs.querySelectorAll('button').forEach((btn, idx) => btn.setAttribute('aria-pressed', String(reading === (idx === 0))));
          }
        }));
      }
      centerWorkspace.append(tabs);
    }

    let passagePaneEl = null;
    if (hasSplitPassage && activeQ) {
      const firstClusterNum = clusterQuestions[0]?.displayNumber || activeQNum;
      const lastClusterNum =
        clusterQuestions[clusterQuestions.length - 1]?.displayNumber || activeQNum;
      const tsaPassageHeading =
        firstClusterNum !== lastClusterNum
          ? `NGỮ LIỆU (CÂU ${firstClusterNum} – ${lastClusterNum})`
          : `NGỮ LIỆU (CÂU ${firstClusterNum})`;
      passagePaneEl = h('div', { class: 'mc-tsa-passage-pane' });
      const passageBody = h('div', { class: 'mc-passage-body' });
      renderRichMathBlock(passageBody, activeQ.passageContent, activeQ.passageMedia || []);
      passagePaneEl.append(
        h('div', { class: 'mc-tsa-pane-label', text: tsaPassageHeading }),
        passageBody
      );
      centerWorkspace.append(passagePaneEl);
    }

    const questionPane = h('div', { class: 'mc-tsa-question-pane' });
    const deviceNotice = createRoomDeviceNotice();
    if (deviceNotice) questionPane.append(deviceNotice);
    if (clusterQuestions.length > 0) {
      clusterQuestions.forEach((q) => {
        const qIdx = visibleQs.indexOf(q);
        const num = q.displayNumber || qIdx + 1;
        const isQFlagged = flaggedSet.has(q.id);
        const isQActive = activeQ && q.id === activeQ.id;

        const bookmarkIcon = h('span', { class: 'mc-tsa-bookmark-svg', 'aria-hidden': 'true' });
        bookmarkIcon.innerHTML =
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';

        const circleBadge = h('span', {
          class: `mc-tsa-9s-q-circle${isQActive ? ' is-active' : ''}`,
          text: String(num)
        });

        const bookmarkBtn = h(
          'button',
          {
            type: 'button',
            class: `mc-flag-btn is-tsa-bookmark${isQFlagged ? ' is-flagged' : ''}`,
            title: isQFlagged ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu câu hỏi',
            'aria-label': isQFlagged ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu câu hỏi',
            'aria-pressed': String(isQFlagged),
            onclick: (e) => {
              e.stopPropagation();
              toggleFlagQuestion(q.id);
            }
          },
          bookmarkIcon
        );

        const qRepKey = q.questionCode || q.id;
        const isQRep = reportedQuestionSet.has(qRepKey) || reportedQuestionSet.has(q.id);
        const reportBtn = h(
          'button',
          {
            type: 'button',
            class: `mc-report-btn is-tsa-9s${isQRep ? ' is-reported' : ''}`,
            title: isQRep ? 'Đã gửi báo lỗi cho câu này (bấm để bổ sung)' : 'Báo lỗi câu hỏi',
            'aria-label': isQRep ? 'Đã báo lỗi câu hỏi' : 'Báo lỗi câu hỏi',
            onclick: (e) => {
              e.stopPropagation();
              openReportQuestionModal({
                api,
                status,
                attemptId: state.attemptId,
                examId: state.examId,
                question: q,
                onReported: () => {
                  if (qRepKey) reportedQuestionSet.add(qRepKey);
                  if (q.id) reportedQuestionSet.add(q.id);
                  markExamReportedBtn(reportBtn);
                }
              });
            }
          },
          uiIcon(isQRep ? 'check' : 'alertTriangle', 16),
          h('span', { class: 'mc-q-action-label', text: isQRep ? 'Đã báo lỗi' : 'Báo lỗi' })
        );

        const qActions = h('div', { class: 'mc-tsa-q-head-right' }, bookmarkBtn, reportBtn);

        const qCard = h(
          'article',
          {
            id: `mc-tsa-q-${q.id}`,
            class: `mc-tsa-q-card${isQActive ? ' is-active-q' : ''}`,
            onclick: () => {
              if (currentQuestionIndex !== qIdx) {
                currentQuestionIndex = qIdx;
                renderRoom();
              }
            }
          },
          renderInteractiveQuestionBody(q, 'tsa', { badgeNode: circleBadge, actionsNode: qActions })
        );
        questionPane.append(qCard);
      });
    } else {
      questionPane.append(h('p', { class: 'meta', text: 'Không có câu hỏi trong phần này.' }));
    }
    centerWorkspace.append(questionPane);

    // Thanh điều hướng dưới cùng của vùng làm bài (Footer: < | Câu tiếp > | Thời gian làm câu hiện tại | ☾)
    const elapsedDigitsNode = h('strong', {
      class: 'mc-tsa-9s-elapsed-digits',
      text: formatQuestionElapsed(questionElapsedMap[activeTsaElapsedKey] || 0)
    });
    questionTimerNodes.push(elapsedDigitsNode);

    const tsaFooter = h(
      'footer',
      { class: 'mc-tsa-footer' },
      h(
        'div',
        { class: 'mc-tsa-footer-nav' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-tsa-9s-prev-btn',
            disabled: safeIdx <= 0,
            title: 'Câu trước',
            'aria-label': 'Câu trước',
            onclick: () => {
              if (safeIdx > 0) {
                currentQuestionIndex = safeIdx - 1;
                selectedDragCardToken = null;
                selectedDragCardQId = null;
                pendingTsaScrollToQId = visibleQs[currentQuestionIndex]?.id || null;
                renderRoom();
              }
            }
          },
          '‹'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-tsa-9s-next-btn',
            disabled: safeIdx >= visibleQs.length - 1,
            onclick: () => {
              if (safeIdx < visibleQs.length - 1) {
                currentQuestionIndex = safeIdx + 1;
                selectedDragCardToken = null;
                selectedDragCardQId = null;
                pendingTsaScrollToQId = visibleQs[currentQuestionIndex]?.id || null;
                renderRoom();
              }
            }
          },
          'Câu tiếp  ›'
        ),
        h(
          'span',
          { class: 'mc-tsa-9s-elapsed-wrap' },
          h('span', {
            text:
              curSec === 'part_2'
                ? 'Thời gian làm bài đọc hiện tại '
                : 'Thời gian làm câu hiện tại '
          }),
          elapsedDigitsNode
        )
      )
    );

    const mainLeftCol = h('div', { class: 'mc-tsa-main-col' }, centerWorkspace, tsaFooter);

    // Sidebar phải 3 Card chuẩn 9Study TSA
    const answeredCount = visibleQs.filter((q) => isQuestionAnswered(q, responses[q.id])).length;
    const unansweredCount = Math.max(0, visibleQs.length - answeredCount);
    const flaggedCount = visibleQs.filter((q) => flaggedSet.has(q.id)).length;
    const pct = visibleQs.length > 0 ? Math.round((answeredCount / visibleQs.length) * 100) : 0;

    const tsaGrid = h('div', { class: 'mc-tsa-palette-grid' });
    visibleQs.forEach((q, idx) => {
      const num = q.displayNumber || idx + 1;
      const ans = isQuestionAnswered(q, responses[q.id]);
      const flagged = flaggedSet.has(q.id);
      const isCurrent = idx === safeIdx;
      tsaGrid.append(
        h(
          'button',
          {
            type: 'button',
            'data-palette-qid': q.id,
            class: `mc-tsa-grid-btn${isCurrent ? ' is-current' : ''}${ans ? ' is-answered' : ''}${flagged ? ' is-flagged' : ''}`,
            text: String(num),
            onclick: () => {
              compactPassageOpen = false;
              setCompactPaletteOpen(false);
              currentQuestionIndex = idx;
              selectedDragCardToken = null;
              selectedDragCardQId = null;
              pendingTsaScrollToQId = q.id;
              renderRoom();
            }
          }
        )
      );
    });

    const tsaSidebar = h(
      'aside',
      { class: 'mc-tsa-sidebar' },
      h(
        'div',
        { class: 'mc-tsa-candidate-card' },
        h('h4', { class: 'mc-tsa-9s-card-title', text: 'Thông tin thí sinh' }),
        h(
          'div',
          { class: 'mc-tsa-9s-info-row' },
          h('span', { text: 'Họ tên' }),
          h('strong', { text: access?.displayName || 'Học sinh' })
        ),
        h(
          'div',
          { class: 'mc-tsa-9s-info-row' },
          h('span', { text: 'Ngày sinh' }),
          h('strong', { text: access?.birthDate || access?.studentCode || '04/06/2008' })
        ),
        h(
          'div',
          { class: 'mc-tsa-9s-timer-block' },
          h('span', { class: 'mc-tsa-9s-timer-label', text: '🕒 THỜI GIAN CÒN LẠI' }),
          timerNode
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-tsa-submit',
            onclick: () => openConfirmSubmitModal({ isSectionEnd: hasNextLockedSection })
          },
          hasNextLockedSection ? 'Nộp phần' : 'Nộp bài'
        )
      ),
      h(
        'div',
        { class: 'mc-tsa-color-indicator-card' },
        h('span', { class: 'mc-tsa-9s-ind-label', text: 'Chỉ thị màu sắc:' }),
        h(
          'div',
          { class: 'mc-tsa-9s-ind-badges' },
          h('span', {
            class: 'mc-tsa-9s-ind-dot is-unanswered',
            'data-tsa-ind-unanswered': '1',
            title: 'Chưa trả lời',
            text: String(unansweredCount)
          }),
          h('span', {
            class: 'mc-tsa-9s-ind-dot is-answered',
            'data-tsa-ind-answered': '1',
            title: 'Đã trả lời',
            text: String(answeredCount)
          }),
          h('span', {
            class: 'mc-tsa-9s-ind-dot is-current',
            title: 'Đang làm',
            text: '1'
          }),
          h('span', {
            class: 'mc-tsa-9s-ind-dot is-flagged',
            title: 'Đánh dấu',
            text: String(flaggedCount)
          })
        )
      ),
      h('div', { class: 'mc-tsa-palette-card' }, tsaGrid),
      h(
        'div',
        { class: 'mc-tsa-sidebar-footer' },
        h(
          'div',
          { class: 'mc-tsa-9s-prog-head' },
          h('span', { text: 'Bạn đã hoàn thành' }),
          h(
            'span',
            {},
            h('strong', { 'data-mc-progress-text': '1', text: `${answeredCount}/${visibleQs.length}` }),
            ' câu'
          )
        ),
        h(
          'div',
          { class: 'mc-tsa-9s-prog-row' },
          h(
            'div',
            { class: 'mc-progress-track is-tsa-9s' },
            h('div', {
              'data-mc-progress-bar': '1',
              'data-base-class': 'mc-progress-fill is-tsa-9s',
              class: `mc-progress-fill is-tsa-9s ${pctWidthClass(pct)}`
            })
          ),
          h('span', { 'data-mc-progress-pct': '1', class: 'mc-tsa-9s-prog-pct', text: `${pct}%` })
        ),
        h('div', { class: 'mc-tsa-9s-conn-status', text: '● Đã kết nối' })
      )
    );

    overlay.append(
      tsaHeader,
      createCompactControls(visibleQs, tsaSidebar, hasNextLockedSection),
      h('div', { class: 'mc-tsa-body-layout' }, mainLeftCol, tsaSidebar)
    );

    // Nếu vừa chuyển phần trong bài thi TSA 3 phần -> Hiển thị bảng "Thông tin bài thi" chuẩn 9Study TSA
    if (tsaSectionGateOpen) {
      const partMetaList = [
        { key: 'part_1', title: '1. TSA – Phần thi Tư duy Toán học', dur: 60 },
        { key: 'part_2', title: '2. TSA – Phần thi Đọc hiểu', dur: 30 },
        { key: 'part_3', title: '3. TSA – Phần thi Giải quyết vấn đề', dur: 60 }
      ];
      const gateBackdrop = h(
        'div',
        { class: 'mc-modal-backdrop mc-practice-entry-backdrop is-tsa-gate' },
        createPracticeEntryModal([
          h('div', { class: 'mc-tsa-9s-modal-logo', text: 'TSA' }),
          h('div', { class: 'mc-tsa-9s-modal-subtitle', text: 'KỲ THI ĐÁNH GIÁ TƯ DUY' }),
          h('h3', { class: 'mc-tsa-9s-modal-heading', text: 'Thông tin bài thi' }),
          h(
            'div',
            { class: 'mc-tsa-9s-meta-table' },
            h(
              'div',
              { class: 'mc-tsa-9s-meta-row' },
              h('span', { text: 'Họ tên' }),
              h('strong', { text: access?.displayName || 'Học sinh' })
            ),
            h(
              'div',
              { class: 'mc-tsa-9s-meta-row' },
              h('span', { text: 'Ngày sinh' }),
              h('strong', { text: access?.birthDate || access?.studentCode || '04/06/2008' })
            ),
            h(
              'div',
              { class: 'mc-tsa-9s-meta-row' },
              h('span', { text: 'Môn thi' }),
              h('strong', { text: formatExamTitleDisplay(state.examTitle) || 'Đề thi Đánh giá tư duy TSA' })
            ),
            h(
              'div',
              { class: 'mc-tsa-9s-meta-row' },
              h('span', { text: 'Phần thi' }),
              h('strong', {
                text:
                  curSec === 'part_1'
                    ? 'TSA - Tư duy Toán học'
                    : curSec === 'part_2'
                      ? 'TSA - Đọc hiểu'
                      : 'TSA - Khoa học/Giải quyết vấn đề'
              })
            ),
            h(
              'div',
              { class: 'mc-tsa-9s-meta-row' },
              h('span', { text: 'Thời gian' }),
              h('strong', { text: `${curSecState?.durationMinutes || (curSec === 'part_2' ? 30 : 60)} phút` })
            )
          ),
          h('h4', { class: 'mc-tsa-9s-sec-heading', text: 'Chọn phần thi' }),
          h(
            'div',
            { class: 'mc-tsa-9s-sec-list' },
            ...partMetaList.map((pm) => {
              const stObj = state.sectionStates?.[pm.key];
              const stStatus = stObj?.status || 'locked';
              const isCurrentSec = pm.key === curSec;
              const isDoneSec = stStatus === 'submitted';
              return h(
                'div',
                { class: `mc-tsa-9s-sec-item${isCurrentSec ? ' is-active' : ''}${isDoneSec ? ' is-done' : ''}` },
                h('div', { class: 'mc-tsa-9s-sec-title', text: pm.title }),
                h(
                  'div',
                  { class: 'mc-tsa-9s-sec-bottom' },
                  h('span', { class: 'mc-tsa-9s-sec-dur', text: `Thời gian: ${stObj?.durationMinutes || pm.dur} phút` }),
                  h(
                    'div',
                    { class: 'mc-tsa-9s-sec-actions' },
                    h('span', {
                      class: `mc-tsa-9s-sec-status${isDoneSec ? ' is-done' : ''}`,
                      text: isDoneSec ? 'Đã làm' : isCurrentSec ? 'Chưa thi' : 'Chưa mở'
                    }),
                    isCurrentSec
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'mc-tsa-9s-sec-btn is-red',
                            onclick: () => {
                              tsaSectionGateOpen = false;
                              renderRoom();
                            }
                          },
                          'Làm phần này'
                        )
                      : h(
                          'span',
                          { class: 'mc-tsa-9s-sec-btn is-disabled' },
                          isDoneSec ? 'Đã nộp' : 'Chưa mở'
                        )
                  )
                )
              );
            })
          )
        ], [
          h(
            'button',
            {
              type: 'button',
              class: 'mc-tsa-9s-home-link',
              onclick: () => handleRoomExitAttempt(closeRoomToLobby)
            },
            'Đóng'
          )
        ])
      );
      overlay.append(gateBackdrop);
    }

    const curClusterKey = activeClusterKey || (activeQ ? `single_${activeQ.id}` : '');
    if (prevTsaClusterKey === curClusterKey) {
      if (passagePaneEl && prevTsaPassageScroll > 0) {
        passagePaneEl.scrollTop = prevTsaPassageScroll;
      }
      if (prevTsaQuestionScroll > 0) {
        questionPane.scrollTop = prevTsaQuestionScroll;
      }
    }
    prevTsaClusterKey = curClusterKey;

    if (pendingTsaScrollToQId) {
      const targetId = `mc-tsa-q-${pendingTsaScrollToQId}`;
      pendingTsaScrollToQId = null;
      const targetCard = document.getElementById(targetId);
      if (targetCard && clusterQuestions.length > 1) {
        requestAnimationFrame(() => {
          focusQuestionCard(targetCard);
        });
      }
    }

    startClockTicker();
  }

  renderRoom();
  if (proctorFullscreen) {
    if (!fsApiSupported) {
      fsWasEntered = true;
      if (!fsFallbackLogged) {
        fsFallbackLogged = true;
        sendProctorEvent('fullscreen_unsupported_fallback', { source: 'mount_fallback' });
      }
    } else if (getFullscreenElement()) {
      fsWasEntered = true;
      sendProctorEvent('fullscreen_enter', { source: 'exam_start' });
    } else {
      showEntryFullscreenGate();
    }
  }
  return () => {
    fsExitAllowed = true;
    fsSessionActive = false;
    cleanupListeners();
    overlay.remove();
    document.body.classList.remove('mc-exam-body-lock');
  };
}

async function readFileAsBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength)));
  }
  return btoa(binary);
}

async function uploadAndSavePracticeExam({
  api,
  action = 'save_draft',
  allowPartialStructure = false,
  examId = null,
  isNewExam = true,
  examType = 'thptqg',
  examMode = 'full',
  targetGrade = 12,
  schoolYearId = null,
  examCode = '01',
  title,
  durationMinutes = 90,
  scheduledOpensAt = undefined,
  scheduledClosesAt = undefined,
  uploadedSourceFiles = [],
  stagedSourceFiles = [],
  questions = [],
  onProgress = null,
  signal = null
}) {
  const createAbortError = () => {
    const err = new Error('Đã hủy tải lên bộ đề.');
    err.name = 'AbortError';
    return err;
  };
  if (signal?.aborted) throw createAbortError();

  let nextExamId = examId;
  let nextIsNew = isNewExam;
  if (nextIsNew && nextExamId && !nextExamId.startsWith(`exam_${examType}_`)) {
    nextExamId = null;
  }

  let stagedAnyDriveBatch = false;
  const rollbackStagedExamSafe = async () => {
    if (!nextIsNew || !nextExamId || !stagedAnyDriveBatch) return;
    try {
      await api('/api/admin/practice/exams', {
        method: 'POST',
        body: {
          action: 'abort_staged_exam',
          examId: nextExamId,
          examType,
          targetGrade
        }
      });
    } catch {}
  };

  const pendingAssets = [];
  for (let idx = 0; idx < uploadedSourceFiles.length; idx++) {
    const sf = uploadedSourceFiles[idx];
    if (sf.size > 10 * 1024 * 1024) {
      throw new Error(`Tệp "${sf.name}" vượt quá giới hạn 10 MB khi lưu trữ.`);
    }
    pendingAssets.push({
      key: `source_${idx}_${sf.name}`,
      kind: 'source',
      name: sf.name,
      mimeType: /\.pdf$/i.test(sf.name)
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      rawBytesEstimate: sf.size || 1024,
      file: sf
    });
  }

  const uniqueImagesByDataUrl = new Map();
  for (const q of questions) {
    for (const m of [...(q.media || []), ...(q.passageMedia || [])]) {
      if (m?.dataUrl && !m.driveFileId && !uniqueImagesByDataUrl.has(m.dataUrl)) {
        const idx = uniqueImagesByDataUrl.size;
        uniqueImagesByDataUrl.set(m.dataUrl, {
          key: `img_${idx}`,
          kind: 'image',
          id: m.id,
          name: `${m.id || `img_${idx}`}.png`,
          rawBytesEstimate: Math.ceil(m.dataUrl.length * 0.75),
          dataUrl: m.dataUrl
        });
      }
    }
  }
  for (const imgAsset of uniqueImagesByDataUrl.values()) {
    pendingAssets.push(imgAsset);
  }

  let nextStagedSources = [...stagedSourceFiles];
  let nextQuestions = questions;

  if (pendingAssets.length > 0) {
    if (!nextExamId) {
      const rand = (globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).slice(0, 8);
      nextExamId = `exam_${examType}_${rand}`;
      nextIsNew = true;
    }

    const batches = [];
    let currentBatch = [];
    let currentBytes = 0;
    for (const item of pendingAssets) {
      const batchLimit = batches.length === 0 ? 2 : 4;
      if (
        currentBatch.length > 0 &&
        (currentBatch.length >= batchLimit || currentBytes + item.rawBytesEstimate > 3_500_000)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(item);
      currentBytes += item.rawBytesEstimate;
    }
    if (currentBatch.length > 0) batches.push(currentBatch);

    const stagedByKey = new Map();
    let completedCount = 0;
    try {
      for (const batch of batches) {
        if (signal?.aborted) throw createAbortError();
        if (typeof onProgress === 'function') {
          onProgress({ stage: 'staging', completedCount, totalCount: pendingAssets.length });
        }
        const payloadAssets = [];
        for (const item of batch) {
          if (signal?.aborted) throw createAbortError();
          if (item.kind === 'source') {
            payloadAssets.push({
              key: item.key,
              kind: 'source',
              name: item.name,
              mimeType: item.mimeType,
              dataBase64: await readFileAsBase64(item.file)
            });
          } else {
            payloadAssets.push({
              key: item.key,
              kind: 'image',
              id: item.id,
              name: item.name,
              dataUrl: item.dataUrl
            });
          }
        }
        if (signal?.aborted) throw createAbortError();
        if (nextIsNew) stagedAnyDriveBatch = true;
        const stageRes = await api('/api/admin/practice/exams', {
          method: 'POST',
          signal,
          body: {
            action: 'stage_drive_assets',
            examId: nextExamId,
            examType,
            targetGrade,
            title: title.trim(),
            assets: payloadAssets
          }
        });
        for (const desc of stageRes.assets || []) {
          stagedByKey.set(desc.key, desc);
        }
        completedCount += batch.length;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        await rollbackStagedExamSafe();
        throw createAbortError();
      }
      throw err;
    }

    const mergedSources = [...stagedSourceFiles];
    for (const item of pendingAssets) {
      if (item.kind !== 'source') continue;
      const desc = stagedByKey.get(item.key);
      if (!desc?.driveFileId) continue;
      const entry = {
        name: desc.name,
        driveFileId: desc.driveFileId,
        mimeType: desc.mimeType,
        size: desc.size,
        sha256: desc.sha256
      };
      const existingIdx = mergedSources.findIndex((s) => s.name === entry.name);
      if (existingIdx >= 0) mergedSources[existingIdx] = entry;
      else mergedSources.push(entry);
    }
    nextStagedSources = mergedSources.slice(0, 20);

    const stagedImageByDataUrl = new Map();
    for (const [dataUrl, imgItem] of uniqueImagesByDataUrl.entries()) {
      const desc = stagedByKey.get(imgItem.key);
      if (desc?.driveFileId) stagedImageByDataUrl.set(dataUrl, desc);
    }

    const replaceMediaList = (list) => {
      if (!Array.isArray(list) || !list.length) return list;
      return list.map((m) => {
        if (!m?.dataUrl || m.driveFileId) return m;
        const desc = stagedImageByDataUrl.get(m.dataUrl);
        if (!desc) return m;
        const clean = {
          id: m.id,
          driveFileId: desc.driveFileId,
          mimeType: desc.mimeType,
          size: desc.size,
          sha256: desc.sha256
        };
        if (desc.url) clean.url = desc.url;
        if (m.width) clean.width = m.width;
        if (m.height) clean.height = m.height;
        if (m.inSolution) clean.inSolution = true;
        return clean;
      });
    };

    nextQuestions = questions.map((q) => ({
      ...q,
      ...(Array.isArray(q.media) ? { media: replaceMediaList(q.media) } : {}),
      ...(Array.isArray(q.passageMedia) ? { passageMedia: replaceMediaList(q.passageMedia) } : {})
    }));
  }

  if (signal?.aborted) {
    await rollbackStagedExamSafe();
    throw createAbortError();
  }

  if (typeof onProgress === 'function') {
    onProgress({ stage: 'saving', completedCount: pendingAssets.length, totalCount: pendingAssets.length });
  }
  const res = await api('/api/admin/practice/exams', {
    method: 'POST',
    body: {
      action,
      allowPartialStructure,
      examId: nextExamId,
      isNewExam: nextIsNew,
      examType,
      examMode,
      targetGrade,
      schoolYearId,
      examCode,
      title: title.trim(),
      durationMinutes: Number(durationMinutes) || 90,
      ...(scheduledOpensAt !== undefined ? { scheduledOpensAt } : {}),
      ...(scheduledClosesAt !== undefined ? { scheduledClosesAt } : {}),
      sourceFiles: nextStagedSources,
      questions: nextQuestions
    }
  });

  return {
    examId: res.examId,
    questions: Array.isArray(res.questions) ? res.questions : nextQuestions,
    stagedSourceFiles: nextStagedSources
  };
}

// ============================================================================
// CHẶNG 3: TRÌNH ĐĂNG TẢI FILE WORD (.DOCX) & RÀ SOÁT / CHỈNH SỬA CÂU HỎI (KHAOTHI.ONLINE STYLE)
// ============================================================================
export function openWordExamUploadWorkspace({
  initialExam = null,
  initialOpenReports = [],
  focusQuestionId = null,
  focusQuestionCode = null,
  focusQuestionOrder = null,
  onReportsUpdated = null,
  defaultExamType = 'thptqg',
  defaultTargetGrade = 12,
  lockedClassGrade = null,
  access,
  api,
  status,
  onSaved,
  onStartPreview
}) {
  const existing = document.getElementById('mc-practice-fullscreen-root');
  if (existing) existing.remove();

  const overlay = h('div', {
    id: 'mc-practice-fullscreen-root',
    class: 'mc-exam-fullscreen-overlay is-upload-workspace'
  });
  document.body.append(overlay);
  document.body.classList.add('mc-exam-body-lock');

  let importing = false;
  let saving = false;
  let singleAbortController = null;
  let closeAfterSingleStop = false;
  let activeConfirmDialog = null;

  const onWorkspaceBeforeUnload = (e) => {
    if (!importing && !saving) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', onWorkspaceBeforeUnload);

  const destroyWorkspace = () => {
    activeConfirmDialog?.close?.();
    activeConfirmDialog = null;
    window.removeEventListener('beforeunload', onWorkspaceBeforeUnload);
    overlay.remove();
    document.body.classList.remove('mc-exam-body-lock');
  };

  const closeWorkspace = () => {
    if (!importing && !saving) {
      destroyWorkspace();
      return;
    }
    if (activeConfirmDialog) return;
    activeConfirmDialog = openUploadInterruptConfirmModal({
      title: importing ? 'Dừng đọc tệp & đóng trình đăng tải?' : 'Dừng lưu bộ đề & đóng trình đăng tải?',
      subtitle: importing
        ? 'Hệ thống đang phân tích tệp bộ đề vừa chọn.'
        : 'Hệ thống đang tải tệp và lưu bộ đề lên hệ thống.',
      detailLines: importing
        ? ['Nếu đóng ngay, tiến trình đọc tệp sẽ dừng tức thì và chưa có dữ liệu nào được lưu.']
        : [
            'Nếu bộ đề đang ở bước tải tệp lên Google Drive, hệ thống sẽ tự dừng và dọn sạch tệp tạm.',
            'Nếu bộ đề đang ở bước lưu chỉ mục cuối cùng, hệ thống sẽ hoàn tất gọn trước khi đóng để không tạo đề lỗi.'
          ],
      stayLabel: 'Tiếp tục chờ',
      closeLabel: 'Dừng & Đóng',
      onStay: () => {
        activeConfirmDialog = null;
      },
      onConfirmClose: () => {
        activeConfirmDialog = null;
        closeAfterSingleStop = true;
        if (singleAbortController) {
          try { singleAbortController.abort(); } catch {}
        }
        status('Đang dừng an toàn và dọn tệp tạm…', false, 'loading');
      }
    });
  };

  let examId = initialExam?.id || null;
  let isNewExam = !initialExam?.id;
  let examType = String(initialExam?.exam_type || initialExam?.examType || defaultExamType || 'thptqg').toLowerCase();
  const initialDefaultGrade = [10, 11, 12].includes(Number(defaultTargetGrade)) ? Number(defaultTargetGrade) : 12;
  let targetGrade = Number(initialExam?.target_grade || initialExam?.targetGrade || initialDefaultGrade);
  let examMode = initialExam?.exam_mode || initialExam?.examMode || 'full';
  let schoolYearId = initialExam?.school_year_id || initialExam?.schoolYearId || access?.currentSchoolYearId || 'year-2026-2027';
  let examCode = initialExam?.exam_code || initialExam?.examCode || '01';
  let title = formatExamTitleDisplay(initialExam?.title) || `Đề thi thử ${examType.toUpperCase()} năm ${access?.examYear || 2027} - Mã đề 01`;
  const defaultDuration = { thptqg: 90, hsa: 195, tsa: 150 };
  let durationMinutes =
    Number(initialExam?.duration_minutes || initialExam?.durationMinutes) ||
    defaultDuration[examType];
  let scheduledOpensAtValue = timestampToDatetimeLocalValue(
    initialExam?.scheduled_opens_at ?? initialExam?.scheduledOpensAt ?? null
  );
  let scheduledClosesAtValue = timestampToDatetimeLocalValue(
    initialExam?.scheduled_closes_at ?? initialExam?.scheduledClosesAt ?? null
  );
  let questions = Array.isArray(initialExam?.questions)
    ? JSON.parse(JSON.stringify(initialExam.questions)).map(sanitizeQuestionMathFields)
    : [];
  let uploadedSourceFiles = [];
  let stagedSourceFiles = Array.isArray(initialExam?._examMeta?.sourceFiles)
    ? [...initialExam._examMeta.sourceFiles]
    : [];
  let parseErrors = [];
  let parseWarnings = [];
  let fileCounts = [];
  let lastParseMode = null;
  let lastDetectedRoles = null;
  let openReports = Array.isArray(initialOpenReports) ? [...initialOpenReports] : [];
  let questionSearchQuery = '';
  let onlyReportedFilter = false;
  const focusedIdx = questions.length
    ? findQuestionIndexByFocus(questions, {
        questionId: focusQuestionId,
        questionCode: focusQuestionCode,
        questionOrder: focusQuestionOrder
      })
    : -1;
  let selectedIdx = focusedIdx >= 0 ? focusedIdx : 0;
  let pendingScrollToSelected = focusedIdx >= 0;
  let allowPartialStructure = examMode === 'section';
  let metaExpanded = questions.length === 0;
  let repairFiles = [];
  let aiSourceMode = 'separate';
  let titleManuallyEdited = Boolean(initialExam?.title);
  let activeAiGuideRef = null;

  const getAiGuideContext = () => ({
    examType,
    targetGrade,
    schoolYear: normalizeSchoolYearLabel(schoolYearId),
    examCode,
    title,
    sourceMode: aiSourceMode
  });

  const openAiGuideFromWorkspace = () => {
    openAiExamGuideModal({
      ...getAiGuideContext(),
      onSyncOptions: (nextOpts) => {
        if (questions.length > 0) return;
        let changed = false;
        if (nextOpts.targetGrade && Number(nextOpts.targetGrade) !== targetGrade) {
          targetGrade = Number(nextOpts.targetGrade);
          changed = true;
        }
        if (nextOpts.sourceMode && nextOpts.sourceMode !== aiSourceMode) {
          aiSourceMode = nextOpts.sourceMode;
          changed = true;
        }
        if (changed) render();
      },
      status
    });
  };

  async function restoreImages() {
    if (!examId || !repairFiles.length || importing || saving) return;
    saving = true;
    try {
      const missing = missingPracticeImageIds(questions);
      const images = [];
      const seen = new Set();
      for (const file of repairFiles) {
        const match = /^([A-Za-z0-9_-]+)\.(png|jpe?g)$/i.exec(file.name);
        if (!match || !missing.has(match[1]) || seen.has(match[1]) || file.size > 2 * 1024 * 1024) {
          throw new Error(`Ảnh "${file.name}" phải đúng mã đang thiếu, là PNG/JPG và tối đa 2 MB.`);
        }
        seen.add(match[1]);
        const mime = match[2].toLowerCase() === 'png' ? 'image/png' : 'image/jpeg';
        const url = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error(`Không đọc được ảnh "${file.name}".`));
          reader.readAsDataURL(new Blob([file], { type: mime }));
        });
        images.push({ id: match[1], dataUrl: url });
      }
      let restoredQuestions = questions;
      for (let i = 0; i < images.length; i += 4) {
        const chunk = images.slice(i, i + 4);
        status(`Đang lưu hình minh họa (${Math.min(i + chunk.length, images.length)}/${images.length})…`, false, 'loading');
        const res = await api('/api/admin/practice/exams', { method: 'POST', body: { action: 'restore_media', examId, images: chunk } });
        restoredQuestions = Array.isArray(res?.questions)
          ? res.questions
          : restorePracticeImages(restoredQuestions, new Map(chunk.map(image => [image.id, image.dataUrl])));
      }
      questions = restoredQuestions;
      repairFiles = [];
      status(`Đã lưu ${images.length} hình minh họa vào đề.`, false, 'success');
      render();
    } catch (error) {
      status(error.message, true);
    } finally {
      saving = false;
    }
  }

  async function handleDocxFiles(files) {
    if (!files.length || importing || saving) return;
    const cleanFiles = files.filter((f) => {
      const name = String(f?.name || '').trim();
      return Boolean(name && !name.startsWith('~$'));
    });
    if (!cleanFiles.length) return;

    const docxFiles = cleanFiles.filter((f) => /\.docx$/i.test(f.name));
    const pdfFiles = cleanFiles.filter((f) => isPdfFileName(f.name));
    const invalidFiles = cleanFiles.filter((f) => !/\.docx$/i.test(f.name) && !isPdfFileName(f.name));

    if (invalidFiles.length) {
      status(`Trình đăng tải chỉ nhận tệp Word (.docx) hoặc tệp PDF đề / hướng dẫn giải (.pdf): ${invalidFiles.map((f) => f.name).join(', ')}`, true);
      return;
    }
    if (docxFiles.length && pdfFiles.length) {
      status('Vui lòng không chọn lẫn tệp .docx và .pdf trong cùng một lượt.', true);
      return;
    }

    const isPdfImport = pdfFiles.length > 0;
    let targetFiles = isPdfImport ? pdfFiles : docxFiles;

    if (!isPdfImport && docxFiles.length > 1) {
      status('Mỗi bộ đề là 1 tệp Word (.docx) duy nhất. Để đăng tải nhiều bộ đề thuộc cùng phương thức cùng lúc, vui lòng dùng nút "Đăng tải nhiều đề".', true);
      return;
    }
    if (isPdfImport) {
      if (examType !== 'hsa' && examType !== 'tsa') {
        status('Tính năng nhận diện trực tiếp tệp PDF (Đề thi / Hướng dẫn giải) hiện hỗ trợ cho phòng luyện HSA và TSA. Với THPTQG, vui lòng dùng tệp Word (.docx).', true);
        return;
      }
      // Ghép cặp cộng dồn thông minh: nếu trước đó đã tải 1 tệp PDF lẻ (Đề hoặc Hướng dẫn giải) và giờ người dùng chọn tệp còn lại cùng cặp
      if (
        pdfFiles.length === 1 &&
        uploadedSourceFiles.length === 1 &&
        isPdfFileName(uploadedSourceFiles[0]?.name) &&
        !lastDetectedRoles?.isCombined
      ) {
        const prevInfo = classifyHsaPdfFileName(uploadedSourceFiles[0].name);
        const prevRole = lastDetectedRoles?.isCombined
          ? 'combined'
          : (lastDetectedRoles?.isSolutionOnly || lastDetectedRoles?.isKeyWithoutStems)
            ? 'solution'
            : (lastDetectedRoles?.hasExam && !lastDetectedRoles?.hasSolution)
              ? 'exam'
              : prevInfo.role;
        const nextInfo = classifyHsaPdfFileName(pdfFiles[0].name);
        const sameNum = prevInfo.examNum == null || nextInfo.examNum == null || prevInfo.examNum === nextInfo.examNum;
        if (prevRole !== 'combined' && nextInfo.role !== 'combined' && prevRole !== nextInfo.role && sameNum) {
          targetFiles = prevRole === 'exam' ? [uploadedSourceFiles[0], pdfFiles[0]] : [pdfFiles[0], uploadedSourceFiles[0]];
        }
      }
      if (targetFiles.length > 2) {
        status('Mỗi bộ đề PDF gồm 1 tệp Hướng dẫn giải độc lập, 1 tệp Đề+Giải gộp, hoặc tối đa 2 tệp (1 tệp Đề thi và 1 tệp Hướng dẫn giải). Để đăng tải nhiều đề cùng lúc, vui lòng dùng nút "Đăng tải nhiều đề".', true);
        return;
      }
    }

    const oversized = targetFiles.find((f) => f.size > 10 * 1024 * 1024);
    if (oversized) {
      status(`Tệp "${oversized.name}" vượt quá giới hạn 10 MB khi lưu trữ.`, true);
      return;
    }
    if (!targetFiles.length) {
      status('Vui lòng chọn tệp đề (.pdf hoặc .docx).', true);
      return;
    }

    importing = true;
    closeAfterSingleStop = false;
    singleAbortController = new AbortController();
    try {
      status(
        isPdfImport ? `Đang đọc và nhận diện cấu trúc bộ đề PDF ${examType.toUpperCase()}…` : 'Đang phân tích tệp Word…',
        false,
        'loading'
      );
      const parsed = isPdfImport
        ? await parseHsaPdfExamFiles(targetFiles, {
            expectedExamType: examType,
            signal: singleAbortController.signal,
            onProgress: ({ stage, page, total, isCombined }) => {
              if (!overlay.isConnected) return;
              const label = isCombined
                ? (stage === 'solution_pages' ? 'Bộ đề full PDF – Phần Hướng dẫn giải' : 'Bộ đề full PDF – Phần Đề thi')
                : (stage === 'solution_pages' ? 'Hướng dẫn giải PDF' : 'Đề thi PDF');
              status(`Đang phân tích ${label} (trang ${page}/${total})…`, false, 'loading');
            }
          })
        : await parseWordExamFiles(targetFiles, { expectedExamType: examType });
      if (!overlay.isConnected || singleAbortController.signal.aborted) {
        status('');
        return;
      }

      const originalExamType = examType;
      if (parsed.hasExamTypeCommand && parsed.meta?.examType && parsed.meta.examType !== examType) {
        status(
          `Tệp khai báo [KỲ THI] ${parsed.meta.examType.toUpperCase()}, không thuộc phòng luyện ${examType.toUpperCase()} đang mở. Vui lòng vào đúng phòng luyện để đăng tải.`,
          true
        );
        return;
      }

      // Chế độ gộp thông minh: khi đang mở một bộ đề đã lưu có sẵn câu hỏi và người dùng chọn thêm 1 tệp PDF Hướng dẫn giải
      const isSolutionAttachMerge =
        isPdfImport &&
        pdfFiles.length === 1 &&
        uploadedSourceFiles.length === 0 &&
        !isNewExam &&
        Array.isArray(questions) &&
        questions.length > 0 &&
        !parsed.detectedRoles?.isCombined &&
        Boolean(parsed.detectedRoles?.isSolutionOnly || classifyHsaPdfFileName(pdfFiles[0].name).role === 'solution');

      if (isSolutionAttachMerge && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        const curNum = /^\d+$/.test(String(examCode || '').trim()) ? Number(examCode) : null;
        const solNum = /^\d+$/.test(String(parsed.meta?.examCode || '').trim()) ? Number(parsed.meta.examCode) : null;
        if (curNum != null && solNum != null && curNum !== solNum) {
          status(
            `Tệp Hướng dẫn giải "${pdfFiles[0].name}" thuộc Đề số ${parsed.meta.examCode}, không khớp với Mã đề ${examCode} đang mở.`,
            true
          );
          return;
        }
        const solByOrig = new Map();
        for (const sq of parsed.questions) {
          if (sq?.origQNum != null) solByOrig.set(Number(sq.origQNum), sq);
        }
        const sameLen = parsed.questions.length === questions.length;
        let matchedCount = 0;
        const mergeErrors = [];
        questions = questions.map((eq, idx) => {
          const sq =
            (eq?.origQNum != null ? solByOrig.get(Number(eq.origQNum)) : null) ||
            (sameLen ? parsed.questions[idx] : null);
          if (!sq) return eq;
          matchedCount++;
          const applied = applySolutionQuestionToExamQuestion(eq, sq, { examType });
          if (applied.error) mergeErrors.push(applied.error);
          return applied.question;
        });
        if (matchedCount > 0) {
          uploadedSourceFiles = [pdfFiles[0]];
          parseErrors = mergeErrors;
          parseWarnings = (parsed.warnings || []).filter((w) => !/không lặp lại đề bài/i.test(w));
          fileCounts = parsed.counts;
          lastParseMode = parsed.parseMode || (examType === 'tsa' ? 'tsa_pdf' : 'hsa_pdf');
          lastDetectedRoles = {
            ...(lastDetectedRoles || {}),
            hasExam: true,
            hasSolution: true,
            isCombined: false,
            isSolutionOnly: false,
            isKeyWithoutStems: false,
            solutionFileName: pdfFiles[0].name
          };
          metaExpanded = false;
          status(
            mergeErrors.length
              ? `Đã ghép ${matchedCount}/${questions.length} câu từ "${pdfFiles[0].name}" nhưng còn ${mergeErrors.length} lưu ý cần kiểm tra.`
              : `Đã cập nhật đáp án và hướng dẫn giải cho ${matchedCount}/${questions.length} câu hỏi từ "${pdfFiles[0].name}".`,
            mergeErrors.length > 0,
            mergeErrors.length ? 'warning' : 'success'
          );
          render();
          return;
        }
      }
      if (parsed.meta?.grade && [10, 11, 12].includes(Number(parsed.meta.grade))) {
        targetGrade = Number(parsed.meta.grade);
      }
      if (parsed.meta?.examCode) examCode = parsed.meta.examCode;
      if (parsed.meta?.title) {
        title = formatExamTitleDisplay(parsed.meta.title) || parsed.meta.title;
      }
      if (isPdfImport && parsed.meta?.examMode && ['full', 'section'].includes(parsed.meta.examMode)) {
        examMode = parsed.meta.examMode;
        allowPartialStructure = examMode === 'section';
      }

      const prevBySlotId = new Map();
      if (!isNewExam && Array.isArray(questions) && (!parsed.meta?.examType || parsed.meta.examType === originalExamType)) {
        questions.forEach((pq, idx) => {
          const slotKey = pq?.id || `q_${idx + 1}`;
          const qCode = pq?.questionCode || pq?.question_code;
          if (qCode && !prevBySlotId.has(slotKey)) {
            prevBySlotId.set(slotKey, { questionCode: qCode, version: Number(pq?.version) || 1 });
          }
        });
      }
      questions = (parsed.questions || []).map((nq, idx) => {
        if (nq?.questionCode || nq?.question_code) return nq;
        const slotKey = nq?.id || `q_${idx + 1}`;
        const inherited = prevBySlotId.get(slotKey);
        return inherited ? { ...nq, questionCode: inherited.questionCode, version: inherited.version } : nq;
      });
      uploadedSourceFiles = targetFiles.slice(0, 20);
      stagedSourceFiles = [];
      parseErrors = parsed.errors || [];
      parseWarnings = [...(parsed.warnings || [])];
      if (
        lockedClassGrade &&
        examType === 'thptqg' &&
        parsed.meta?.grade &&
        [10, 11, 12].includes(Number(parsed.meta.grade)) &&
        Number(parsed.meta.grade) !== Number(lockedClassGrade)
      ) {
        parseWarnings.push(
          `Tệp Word khai báo [KHỐI] ${parsed.meta.grade}, khác với Lớp ${lockedClassGrade} đang mở (đề sẽ lưu vào kho Khối ${parsed.meta.grade}).`
        );
      }
      fileCounts = parsed.counts;
      lastParseMode = parsed.parseMode || 'template';
      lastDetectedRoles = isPdfImport ? (parsed.detectedRoles || null) : null;
      selectedIdx = 0;

      if (questions.length > 0) {
        metaExpanded = false;
        const modeLabel =
          (lastParseMode === 'hsa_pdf' || lastParseMode === 'tsa_pdf')
            ? (parsed.detectedRoles?.isCombined
                ? `Bộ đề full Đề + Giải PDF ${examType.toUpperCase()}`
                : parsed.detectedRoles?.isSolutionOnly
                  ? `Hướng dẫn giải PDF ${examType.toUpperCase()}`
                  : `Nhận diện trực tiếp PDF ${examType.toUpperCase()}`)
            : lastParseMode === 'auto'
              ? 'Tự động nhận diện đề thường'
              : 'Theo mẫu chuẩn MC';
        if (parseErrors.length) {
          status(`Đã đọc ${questions.length} câu (${modeLabel}). Xem lưu ý nhận diện bên dưới.`, true);
        } else {
          const sourceLabel = targetFiles.map((f) => f.name).join(' + ');
          status(`Đã nhận diện ${questions.length} câu (${modeLabel}) từ "${sourceLabel}".`, false, 'success');
        }
      } else {
        metaExpanded = true;
        status('Không tìm thấy câu hỏi nào trong tệp đã chọn. Hãy kiểm tra lại định dạng đề.', true);
      }
      render();
    } catch (err) {
      if (err?.name === 'AbortError' || singleAbortController?.signal?.aborted) {
        status('Đã dừng đọc tệp đề.', false);
      } else {
        status(err?.message || 'Không thể đọc tệp đề đã chọn. Hãy kiểm tra lại định dạng file.', true);
      }
    } finally {
      importing = false;
      singleAbortController = null;
      if (closeAfterSingleStop) {
        closeAfterSingleStop = false;
        destroyWorkspace();
      }
    }
  }

  async function saveExam(action = 'save_draft', { openPreviewAfter = false } = {}) {
    if (saving || importing) return;
    if (!title.trim()) {
      status('Vui lòng nhập Tên đề thi.', true);
      return;
    }
    if (!questions.length) {
      status('Đề thi cần có ít nhất 1 câu hỏi.', true);
      return;
    }
    const parsedSchedOpen = parseDatetimeLocalValue(scheduledOpensAtValue);
    const parsedSchedClose = parseDatetimeLocalValue(scheduledClosesAtValue);
    if (Number.isNaN(parsedSchedOpen) || Number.isNaN(parsedSchedClose)) {
      status('Thời điểm hẹn giờ phát hành hoặc đóng đề không hợp lệ.', true);
      return;
    }
    if (parsedSchedOpen && parsedSchedClose && parsedSchedClose <= parsedSchedOpen) {
      status('Thời điểm đóng đề phải sau thời điểm phát hành đề.', true);
      return;
    }
    saving = true;
    closeAfterSingleStop = false;
    singleAbortController = new AbortController();
    let shouldCloseNow = false;
    try {
      const saved = await uploadAndSavePracticeExam({
        api,
        action,
        allowPartialStructure,
        examId,
        isNewExam,
        examType,
        examMode,
        targetGrade,
        schoolYearId,
        examCode,
        title,
        durationMinutes,
        scheduledOpensAt: parsedSchedOpen,
        scheduledClosesAt: parsedSchedClose,
        uploadedSourceFiles,
        stagedSourceFiles,
        questions,
        signal: singleAbortController.signal,
        onProgress: ({ stage, completedCount, totalCount }) => {
          if (stage === 'staging') {
            status(`Đang tải dữ liệu bộ đề (${completedCount}/${totalCount} tệp)…`, false, 'loading');
          } else {
            status(action === 'publish' ? 'Đang kiểm tra và phát hành đề thi...' : 'Đang lưu bản nháp...', false, 'loading');
          }
        }
      });
      isNewExam = false;
      examId = saved.examId;
      stagedSourceFiles = saved.stagedSourceFiles;
      uploadedSourceFiles = [];
      questions = saved.questions;
      const isFuturePublish = action === 'publish' && parsedSchedOpen && parsedSchedOpen > Date.now();
      status(
        isFuturePublish
          ? `Đã hẹn giờ phát hành đề lúc ${formatScheduleShortVi(parsedSchedOpen)}!`
          : action === 'publish'
            ? 'Đã phát hành đề thi lên Sảnh Phòng luyện!'
            : 'Đã lưu bản nháp đề thi thành công.',
        false,
        'success'
      );
      if (typeof onSaved === 'function') await onSaved();
      if (openPreviewAfter && typeof onStartPreview === 'function') {
        shouldCloseNow = true;
        destroyWorkspace();
        onStartPreview(examId, examType);
      } else if (action === 'publish' || closeAfterSingleStop) {
        shouldCloseNow = true;
        destroyWorkspace();
      } else {
        render();
      }
    } catch (err) {
      if (err?.name === 'AbortError' || singleAbortController?.signal?.aborted) {
        status('Đã dừng lưu đề và tự động dọn sạch tệp tạm.', false);
      } else {
        status(err?.message || 'Không thể lưu đề thi. Hãy kiểm tra lại các câu báo đỏ.', true);
      }
    } finally {
      saving = false;
      singleAbortController = null;
      if (closeAfterSingleStop && !shouldCloseNow) {
        closeAfterSingleStop = false;
        destroyWorkspace();
      } else {
        closeAfterSingleStop = false;
      }
    }
  }

  function addNewBlankQuestion() {
    const nextNum = questions.length + 1;
    const defaultSection = questions[questions.length - 1]?.section || 'part_1';
    questions.push({
      id: `q_${Date.now()}_${nextNum}`,
      order: nextNum,
      section: defaultSection,
      subject: examType === 'hsa' && defaultSection === 'part_3' ? 'physics' : '',
      type: 'single',
      prompt: `Nội dung câu hỏi ${nextNum}...`,
      options: ['Phương án A', 'Phương án B', 'Phương án C', 'Phương án D'],
      answer: 'A',
      points: examType === 'thptqg' ? 0.25 : 1,
      solution: ''
    });
    selectedIdx = questions.length - 1;
    render();
  }

  function render() {
    overlay.replaceChildren();
    const structure = checkExamStructure(examType, questions, { requireFull: examMode === 'full' && !allowPartialStructure });
    const missingImages = missingPracticeImageIds(questions);
    const repairInput = h('input', {
      type: 'file', accept: '.png,.jpg,.jpeg', multiple: true, hidden: true,
      onchange: event => {
        repairFiles = Array.from(event.target.files || []);
        render();
      }
    });

    const topHeader = h(
      'header',
      { class: 'mc-upload-header' },
      h(
        'div',
        { class: 'mc-upload-header-left' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-ghost mc-upload-back-btn',
            'aria-label': 'Đóng trình đăng tải đề',
            title: 'Đóng',
            onclick: closeWorkspace
          },
          h('span', { class: 'mc-upload-back-arrow', 'aria-hidden': 'true', text: '←' }),
          h('span', { class: 'mc-upload-back-label', text: 'Đóng' })
        ),
        h(
          'h2',
          {},
          h('span', {
            class: 'mc-label-full',
            text: !isNewExam
              ? 'Chỉnh sửa & Rà soát Bộ đề'
              : (examType === 'hsa' || examType === 'tsa')
                ? `Đăng tải Đề thi ${examType.toUpperCase()} (PDF / Word)`
                : 'Đăng tải Đề thi từ File Word (.docx)'
          }),
          h('span', {
            class: 'mc-label-short',
            'aria-hidden': 'true',
            text: !isNewExam ? 'Sửa bộ đề' : (examType === 'hsa' || examType === 'tsa') ? `Đăng đề ${examType.toUpperCase()}` : 'Đăng đề Word'
          })
        )
      ),
      h(
        'div',
        { class: 'mc-upload-header-actions' },
        initialExam?.id
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-danger-outline',
                onclick: () =>
                  openDeleteExamConfirmModal({ title: title.trim() || initialExam.title || 'Đề thi này' }, async () => {
                    await api('/api/admin/practice/exams', {
                      method: 'POST',
                      body: { action: 'delete_exam', examId }
                    });
                    status('Đã xóa đề thi khỏi phòng luyện.', false, 'success');
                    closeWorkspace();
                    if (typeof onSaved === 'function') await onSaved();
                  })
              },
              'Xóa đề'
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline',
            'aria-label': 'Lưu bản nháp',
            title: 'Lưu bản nháp',
            onclick: () => saveExam('save_draft', { openPreviewAfter: false })
          },
          h('span', { class: 'mc-label-full', text: 'Lưu bản nháp' }),
          h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Lưu nháp' })
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline',
            'aria-label': 'Làm thử như học sinh',
            title: 'Làm thử như học sinh',
            onclick: () => saveExam('save_draft', { openPreviewAfter: true })
          },
          h('span', { class: 'mc-label-full', text: 'Làm thử như học sinh' }),
          h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Làm thử' })
        ),
        (() => {
          const parsedOpenPreview = parseDatetimeLocalValue(scheduledOpensAtValue);
          const isScheduledFuture = Boolean(parsedOpenPreview && !Number.isNaN(parsedOpenPreview) && parsedOpenPreview > Date.now());
          return h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-primary',
              'aria-label': isScheduledFuture ? 'Hẹn giờ phát hành' : 'Phát hành chính thức',
              title: isScheduledFuture ? 'Hẹn giờ phát hành' : 'Phát hành chính thức',
              onclick: () => saveExam('publish', { openPreviewAfter: false })
            },
            h('span', { class: 'mc-label-full', text: isScheduledFuture ? 'Hẹn giờ phát hành' : 'Phát hành chính thức' }),
            h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: isScheduledFuture ? 'Hẹn phát hành' : 'Phát hành' })
          );
        })()
      )
    );

    // Thanh cấu hình thông tin đề & Tải tệp nguồn (.pdf / .docx)
    const fileInput = h('input', {
      type: 'file',
      accept:
        (examType === 'hsa' || examType === 'tsa')
          ? '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      multiple: examType === 'hsa' || examType === 'tsa',
      hidden: true,
      onchange: (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleDocxFiles(files);
      }
    });

    const summaryTitleText = title.trim() || `Đề thi ${examType.toUpperCase()} mới`;
    const summaryScopeLabel =
      examType === 'thptqg'
        ? `Khối ${targetGrade}`
        : examMode === 'section'
          ? 'Đề lẻ'
          : 'Đề chung';
    const summaryCodeLabel = `Mã ${(examCode || '').trim() || '01'}`;
    const summaryDurationLabel = `${durationMinutes} phút`;
    const summaryScheduleLabel =
      scheduledOpensAtValue && scheduledClosesAtValue
        ? 'Đã hẹn mở & đóng'
        : scheduledOpensAtValue
          ? 'Đã hẹn giờ mở'
          : scheduledClosesAtValue
            ? 'Đã hẹn giờ đóng'
            : '';

    const metaBar = h(
      'section',
      { class: `mc-upload-meta-bar${!metaExpanded ? ' is-collapsed' : ''}` },
      h(
        'div',
        { class: 'mc-upload-meta-summary-row' },
        h(
          'div',
          { class: 'mc-upload-meta-summary-info' },
          h('strong', {
            class: 'mc-upload-meta-summary-title',
            text: summaryTitleText,
            title: summaryTitleText
          }),
          h(
            'div',
            { class: 'mc-upload-meta-summary-pills' },
            h('span', { class: 'mc-struct-pill', text: summaryScopeLabel }),
            h('span', { class: 'mc-struct-pill', text: summaryCodeLabel }),
            h('span', { class: 'mc-struct-pill', text: summaryDurationLabel }),
            summaryScheduleLabel
              ? h('span', { class: 'mc-struct-pill is-ok', text: summaryScheduleLabel })
              : null,
            allowPartialStructure
              ? h('span', { class: 'mc-struct-pill', text: 'Đề rút gọn' })
              : null
          )
        ),
        h(
          'div',
          { class: 'mc-upload-meta-summary-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-primary mc-btn-sm',
              'aria-label': (examType === 'hsa' || examType === 'tsa') ? 'Chọn đề PDF / Word (.pdf, .docx)' : 'Chọn tệp Word (.docx)',
              onclick: () => fileInput.click()
            },
            uiIcon('fileText', 15),
            h('span', { text: (examType === 'hsa' || examType === 'tsa') ? 'Chọn đề PDF / Word' : 'Chọn tệp Word (.docx)' })
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline mc-btn-sm',
              'aria-label': 'Thêm câu thủ công',
              onclick: addNewBlankQuestion
            },
            h('span', { text: '+ Thêm câu thủ công' })
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline mc-btn-sm mc-meta-expand-btn',
              'aria-expanded': 'false',
              'aria-label': 'Mở rộng cấu hình thông tin đề',
              title: 'Mở rộng cấu hình thông tin đề',
              onclick: () => {
                metaExpanded = true;
                render();
              }
            },
            h('span', { text: 'Mở rộng' }),
            uiIcon('chevronDown', 16)
          )
        )
      ),
      h(
        'div',
        { class: 'mc-upload-meta-expanded-body' },
        h(
          'div',
          { class: 'mc-upload-meta-grid' },
        examType === 'thptqg'
          ? h(
              'label',
              { class: 'mc-field-label' },
              h('span', { text: 'Khối lớp' }),
              h(
                'select',
                {
                  class: 'mc-select',
                  onchange: (e) => {
                    targetGrade = Number(e.target.value);
                    activeAiGuideRef?.refreshPrompt?.();
                  }
                },
                h('option', { value: '12', selected: targetGrade === 12, text: 'Khối 12' }),
                h('option', { value: '11', selected: targetGrade === 11, text: 'Khối 11' }),
                h('option', { value: '10', selected: targetGrade === 10, text: 'Khối 10' })
              )
            )
          : h(
              'label',
              { class: 'mc-field-label' },
              h('span', { text: 'Loại đề' }),
              h(
                'select',
                {
                  class: 'mc-select',
                  onchange: (e) => {
                    examMode = e.target.value;
                    allowPartialStructure = examMode === 'section';
                    render();
                  }
                },
                h('option', { value: 'full', selected: examMode === 'full', text: 'Đề chung (Đủ 3 phần)' }),
                h('option', { value: 'section', selected: examMode === 'section', text: 'Đề lẻ (Luyện từng phần)' })
              )
            ),
        h(
          'label',
          { class: 'mc-field-label' },
          h('span', { text: 'Mã đề' }),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: examCode,
            oninput: (e) => {
              examCode = e.target.value;
              activeAiGuideRef?.refreshPrompt?.();
            }
          })
        ),
        h(
          'label',
          { class: 'mc-field-label is-wide' },
          h('span', { text: 'Tên hiển thị của Bộ đề' }),
          h('input', {
            type: 'text',
            class: 'mc-input',
            value: title,
            oninput: (e) => {
              title = e.target.value;
              titleManuallyEdited = true;
              activeAiGuideRef?.refreshPrompt?.();
            }
          })
        ),
        h(
          'label',
          { class: 'mc-field-label' },
          h('span', { text: 'Thời gian (phút)' }),
          h('input', {
            type: 'number',
            class: 'mc-input',
            min: 5,
            max: 300,
            value: String(durationMinutes),
            oninput: (e) => {
              durationMinutes = Number(e.target.value) || 90;
            }
          })
        )
      ),
      h(
        'div',
        { class: 'mc-upload-schedule-grid' },
        h(
          'div',
          { class: 'mc-field-label' },
          h('label', { class: 'mc-schedule-label', for: 'sched-upload-open', text: 'Hẹn giờ phát hành (tuỳ chọn · để trống = mở ngay)' }),
          h(
            'div',
            { class: 'mc-schedule-input-row' },
            h('input', {
              id: 'sched-upload-open',
              type: 'datetime-local',
              class: 'mc-input',
              value: scheduledOpensAtValue,
              onchange: (e) => {
                scheduledOpensAtValue = e.target.value;
                render();
              }
            }),
            scheduledOpensAtValue
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
                    onclick: () => {
                      scheduledOpensAtValue = '';
                      render();
                    }
                  },
                  'Xóa'
                )
              : null
          )
        ),
        h(
          'div',
          { class: 'mc-field-label' },
          h('label', { class: 'mc-schedule-label', for: 'sched-upload-close', text: 'Hẹn giờ đóng đề (tuỳ chọn · để trống = không đóng)' }),
          h(
            'div',
            { class: 'mc-schedule-input-row' },
            h('input', {
              id: 'sched-upload-close',
              type: 'datetime-local',
              class: 'mc-input',
              value: scheduledClosesAtValue,
              onchange: (e) => {
                scheduledClosesAtValue = e.target.value;
                render();
              }
            }),
            scheduledClosesAtValue
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
                    onclick: () => {
                      scheduledClosesAtValue = '';
                      render();
                    }
                  },
                  'Xóa'
                )
              : null
          )
        )
      ),
      h(
        'label',
        {
          class: 'mc-inline-check mc-upload-partial-card',
          title: 'Cho phép phát hành đề rút gọn / đề chuyên đề (không bắt buộc đủ số câu chuẩn)'
        },
        h('input', {
          type: 'checkbox',
          checked: allowPartialStructure,
          onchange: (e) => {
            allowPartialStructure = e.target.checked;
            render();
          }
        }),
        h('span', {
          class: 'mc-label-full',
          text: 'Cho phép phát hành đề rút gọn / đề chuyên đề (không bắt buộc đủ số câu chuẩn)'
        }),
        h('span', {
          class: 'mc-label-short',
          'aria-hidden': 'true',
          text: 'Cho phép phát hành đề rút gọn / chuyên đề'
        })
      ),
      h(
        'div',
        { class: 'mc-upload-template-strip' },
        h(
          'div',
          { class: 'mc-upload-drop-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-primary',
              'aria-label': (examType === 'hsa' || examType === 'tsa') ? 'Chọn đề PDF / Word (.pdf, .docx)' : 'Chọn tệp Word (.docx)',
              title: (examType === 'hsa' || examType === 'tsa') ? 'Chọn tệp PDF (Hướng dẫn giải độc lập, Đề+Giải gộp, hoặc cặp Đề + Giải) hoặc tệp Word (.docx)' : 'Chọn tệp Word (.docx)',
              onclick: () => fileInput.click()
            },
            uiIcon('fileText'),
            h('span', { class: 'mc-label-full', text: (examType === 'hsa' || examType === 'tsa') ? 'Chọn đề PDF / Word' : 'Chọn tệp Word (.docx)' }),
            h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: (examType === 'hsa' || examType === 'tsa') ? 'Chọn PDF/Word' : 'Chọn file Word' })
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline',
              'aria-label': 'Thêm câu thủ công',
              title: 'Thêm câu thủ công',
              onclick: addNewBlankQuestion
            },
            h('span', { class: 'mc-label-full', text: '+ Thêm câu thủ công' }),
            h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: '+ Thêm câu' })
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline mc-meta-collapse-btn',
            'aria-expanded': 'true',
            'aria-label': 'Thu gọn cấu hình thông tin đề',
            title: 'Thu gọn cấu hình thông tin đề',
            onclick: () => {
              metaExpanded = false;
              render();
            }
          },
          h('span', { text: 'Thu gọn' }),
          uiIcon('chevronUp', 16)
        )
      )
      )
    );

    const rawPart3 = structure.counts?.part_3;
    const part3Count =
      rawPart3 && typeof rawPart3 === 'object'
        ? Object.values(rawPart3).reduce((sum, n) => sum + (Number(n) || 0), 0)
        : Number(rawPart3) || 0;
    const structureErrors =
      questions.length > 0 && !allowPartialStructure && !structure.valid ? structure.errors || [] : [];
    const showStatusStrip =
      questions.length > 0 ||
      parseErrors.length > 0 ||
      parseWarnings.length > 0 ||
      missingImages.size > 0;

    // Thanh trạng thái cấu trúc câu hỏi, nút thu gọn/mở rộng thông tin đề & cảnh báo
    const statusStrip = h(
      'div',
      { class: 'mc-upload-structure-strip' },
      h(
        'div',
        { class: 'mc-upload-structure-row' },
        h(
          'div',
          { class: 'mc-structure-pills' },
          h('strong', { text: `Tổng: ${questions.length} câu` }),
          h('span', {
            class: 'mc-struct-pill',
            text: `Phần 1: ${structure.counts?.part_1 || 0} câu`
          }),
          h('span', {
            class: 'mc-struct-pill',
            text: `Phần 2: ${structure.counts?.part_2 || 0} câu`
          }),
          h('span', {
            class: 'mc-struct-pill',
            text: `Phần 3: ${part3Count} câu`
          })
        ),
        questions.length > 0
          ? h(
              'div',
              { class: 'mc-structure-quick-actions' },
              h(
                'button',
                {
                  type: 'button',
                  class: `mc-btn mc-btn-outline mc-btn-sm mc-status-meta-toggle-btn${metaExpanded ? ' is-active is-expanded-state' : ''}`,
                  'aria-expanded': String(metaExpanded),
                  onclick: () => {
                    metaExpanded = !metaExpanded;
                    render();
                  }
                },
                ...(metaExpanded
                  ? [
                      h('span', { class: 'mc-label-full', text: 'Thu gọn thông tin đề' }),
                      h('span', { class: 'mc-label-short', text: 'Thu gọn' }),
                      uiIcon('chevronUp', 15)
                    ]
                  : [
                      h('span', {
                        class: 'mc-label-full',
                        text: `Thông tin đề (${examType.toUpperCase()} · Mã ${examCode || '01'} · ${durationMinutes}p)`
                      }),
                      h('span', { class: 'mc-label-short', text: 'Thông tin đề' }),
                      uiIcon('chevronDown', 15)
                    ])
              ),
              !metaExpanded
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: `mc-btn mc-btn-sm ${(examType === 'hsa' || examType === 'tsa') && ((lastDetectedRoles?.hasExam && !lastDetectedRoles?.hasSolution) || lastDetectedRoles?.isKeyWithoutStems) ? 'mc-btn-primary' : 'mc-btn-outline'}`,
                      onclick: () => fileInput.click()
                    },
                    uiIcon('fileText', 15),
                    h('span', {
                      text:
                        (examType === 'hsa' || examType === 'tsa')
                          ? (lastDetectedRoles?.hasExam && !lastDetectedRoles?.hasSolution
                              ? '+ Chọn thêm file Key (.pdf)'
                              : lastDetectedRoles?.isKeyWithoutStems
                                ? '+ Chọn thêm file Đề (.pdf)'
                                : 'Nhập PDF / Word')
                          : 'Nhập Word'
                    })
                  )
                : null,
              !metaExpanded
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-outline mc-btn-sm',
                      onclick: addNewBlankQuestion
                    },
                    '+ Thêm câu'
                  )
                : null,
              !metaExpanded
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-outline mc-btn-sm',
                      onclick: openAiGuideFromWorkspace
                    },
                    uiIcon('sparkle', 15),
                    h('span', { text: 'Hướng dẫn AI' })
                  )
                : null
            )
          : null
      ),
      fileCounts.length > 1
        ? h('div', { class: 'mc-structure-pills' }, ...fileCounts.map(({ name, count }) =>
            h('span', { class: 'mc-struct-pill', text: `${name} · ${count} câu` })
          ))
        : null,
      examType === 'hsa' && part3Count
        ? h('div', { class: 'mc-structure-pills', 'aria-label': 'Số câu từng môn HSA' },
            ...Object.entries(SUBJECT_LABELS).map(([key, label]) =>
              h('span', { class: 'mc-struct-pill', text: `${label}: ${rawPart3?.[key] || 0}/${key === 'english' ? 50 : 17}` })
            ))
        : null,
      parseErrors.length > 0 || structureErrors.length > 0
        ? h(
            'div',
            { class: 'mc-upload-errors-box' },
            ...[...parseErrors, ...structureErrors].map((errText) =>
              h('div', { class: 'mc-upload-err-item', text: `• ${errText}` })
            )
          )
        : null,
      missingImages.size
        ? h('div', { class: 'mc-upload-errors-box' },
            h('strong', { text: `Thiếu ${missingImages.size} hình minh họa` }),
            h('div', { text: [...missingImages].join(', ') }),
            examId && h('p', { class: 'meta', text: 'Đặt tên tệp PNG/JPG theo mã hình cần bổ sung, ví dụ img_1.png.' }),
            examId && repairInput,
            examId && h('button', { type: 'button', class: 'mc-btn mc-btn-outline mc-btn-sm', onclick: () => repairInput.click() }, 'Chọn ảnh bổ sung'),
            examId && repairFiles.length > 0 && h('button', { type: 'button', class: 'mc-btn mc-btn-primary mc-btn-sm', onclick: restoreImages }, `Lưu ${repairFiles.length} ảnh`))
        : null,
      parseWarnings.length
        ? h('details', { class: 'mc-upload-errors-box' },
            h('summary', { text: `${parseWarnings.length} cảnh báo nhận diện đề` }),
            ...parseWarnings.map(message => h('div', { text: message })))
        : null
    );

    if (!questions.length) {
      const emptyDrop = h(
        'div',
        {
          class: 'mc-upload-empty-dropzone',
          ondragover: (e) => {
            e.preventDefault();
            e.currentTarget.classList.add('is-dragover');
          },
          ondragleave: (e) => {
            e.currentTarget.classList.remove('is-dragover');
          },
          ondrop: (e) => {
            e.preventDefault();
            e.currentTarget.classList.remove('is-dragover');
            handleDocxFiles(Array.from(e.dataTransfer?.files || []));
          },
          onclick: () => fileInput.click()
        },
        h('div', { class: 'mc-dropzone-icon' }, uiIcon('uploadCloud', 34)),
        h('h3', {
          text:
            examType === 'hsa' || examType === 'tsa'
              ? `Kéo thả hoặc chọn tệp PDF Bộ đề ${examType.toUpperCase()} (Full đề + Key, cặp Full đề + Key, hoặc file Key) / Word (.docx)`
              : 'Kéo thả hoặc chọn tệp Word (.docx) đề thi'
        }),
        h(
          'div',
          { class: 'mc-dropzone-methods-box' },
          examType === 'hsa'
            ? h(
                'div',
                { class: 'mc-dropzone-method-item is-recommended' },
                h('strong', { text: 'Cách 1 · Đăng trực tiếp PDF HSA (Full đề + Key / Cặp Full đề + Key / File Key)' }),
                h('span', { text: 'Chọn 1 tệp Full đề + Key, cặp Full đề + Hướng dẫn giải, hoặc 1 tệp Hướng dẫn giải (.pdf) — tự nhận diện đủ 235 câu, LaTeX, bảng, hình vẽ, đáp án và lời giải.' })
              )
            : examType === 'tsa'
              ? h(
                  'div',
                  { class: 'mc-dropzone-method-item is-recommended' },
                  h('strong', { text: 'Cách 1 · Đăng trực tiếp PDF TSA (Full đề + Key / Cặp Full đề + Key)' }),
                  h('span', { text: 'Chọn 1 tệp Full đề + Key hoặc cặp Full đề + Hướng dẫn giải (.pdf) — tự nhận diện đủ 100 câu, 8 ngữ liệu, bảng/biểu đồ, 5 dạng câu hỏi (Chọn 1, Chọn nhiều, Đúng/Sai, Điền đáp án, Kéo thả) và lời giải.' })
                )
              : h(
                  'div',
                  { class: 'mc-dropzone-method-item is-recommended' },
                  h('strong', { text: 'Cách 1 · Trợ lý soạn đề bằng AI' }),
                  h('span', { text: 'Chuẩn hóa công thức LaTeX $...$, bảng biểu và đủ 6 dạng câu hỏi.' })
                ),
          h(
            'div',
            { class: 'mc-dropzone-method-item' },
            h('strong', { text: 'Cách 2 · Tệp Word (.docx) theo mẫu MC hoặc đề thường' }),
            h('span', { text: 'Tải trực tiếp .docx sẵn có (Câu 1, A/B/C/D, đáp án cuối đề hoặc mẫu lệnh [CÂU]).' })
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-primary',
            onclick: (e) => {
              e.stopPropagation();
              fileInput.click();
            }
          },
          uiIcon('fileText', 16),
          h('span', {
            text:
              examType === 'hsa' || examType === 'tsa'
                ? `Chọn PDF ${examType.toUpperCase()} / tệp Word`
                : 'Chọn tệp Word (.docx)'
          })
        )
      );

      activeAiGuideRef = createAiExamGuideCard({
        getContext: getAiGuideContext,
        onChangeSourceMode: (nextMode) => {
          aiSourceMode = nextMode;
          activeAiGuideRef?.render?.();
        },
        onOpenFullModal: () => openAiGuideFromWorkspace(),
        status
      });

      const emptyBody = h(
        'div',
        { class: 'mc-upload-empty-body' },
        h('div', { class: 'mc-upload-onboarding-grid' }, emptyDrop, activeAiGuideRef.element)
      );
      overlay.append(
        ...[fileInput, topHeader, metaBar, showStatusStrip ? statusStrip : null, emptyBody].filter(Boolean)
      );
      return;
    }
    activeAiGuideRef = null;

    // Bố cục 2 cột: Cột trái danh sách câu hỏi - Cột phải Xem trước KaTeX + Chỉnh sửa trực tiếp
    const safeIdx = Math.max(0, Math.min(selectedIdx, questions.length - 1));
    selectedIdx = safeIdx;
    const activeQ = questions[safeIdx];

    const getOpenReportsForQuestion = (q, qIndex) => {
      if (!openReports.length || !q) return [];
      const code = q.questionCode || q.question_code || '';
      const ord = Number(q.order || q.displayNumber || qIndex + 1);
      return openReports.filter(
        (r) =>
          (q.id && r.questionId === q.id) ||
          (code && r.question_code === code) ||
          (!r.question_code && ord > 0 && Number(r.question_order) === ord)
      );
    };

    const reportedQuestionCount = questions.filter((q, idx) => getOpenReportsForQuestion(q, idx).length > 0).length;
    const qNormQuery = questionSearchQuery.trim().toLowerCase();
    const visibleItems = [];
    questions.forEach((q, idx) => {
      const qReports = getOpenReportsForQuestion(q, idx);
      if (onlyReportedFilter && !qReports.length) return;
      if (qNormQuery) {
        const numStr = `câu ${idx + 1}`;
        const codeStr = String(q.questionCode || q.question_code || '').toLowerCase();
        const promptStr = String(q.prompt || '').toLowerCase();
        const matchNum =
          String(idx + 1) === qNormQuery ||
          numStr.includes(qNormQuery) ||
          codeStr.includes(qNormQuery) ||
          promptStr.includes(qNormQuery);
        if (!matchNum) return;
      }
      visibleItems.push({ q, idx, qReports });
    });

    const searchInput = h('input', {
      type: 'search',
      class: 'mc-input mc-upload-q-search-input',
      value: questionSearchQuery,
      placeholder: 'Tìm câu số, #MC, nội dung...',
      'aria-label': 'Tìm câu hỏi trong đề',
      oninput: (e) => {
        const caret = e.target.selectionStart;
        questionSearchQuery = e.target.value;
        renderListOnly();
      }
    });

    const leftNav = h('aside', { class: 'mc-upload-q-list' });
    const renderListOnly = () => {
      leftNav.replaceChildren();
      const normQ = questionSearchQuery.trim().toLowerCase();
      let matchCount = 0;
      questions.forEach((q, idx) => {
        const qReports = getOpenReportsForQuestion(q, idx);
        if (onlyReportedFilter && !qReports.length) return;
        if (normQ) {
          const codeStr = String(q.questionCode || q.question_code || '').toLowerCase();
          const promptStr = String(q.prompt || '').toLowerCase();
          const match =
            String(idx + 1) === normQ ||
            `câu ${idx + 1}`.includes(normQ) ||
            codeStr.includes(normQ) ||
            promptStr.includes(normQ);
          if (!match) return;
        }
        matchCount++;
        const isSelected = idx === safeIdx;
        const secBadge = (q.section || 'part_1').replace('part_', 'P');
        const subjBadge = q.subject ? ` · ${SUBJECT_LABELS[q.subject] || q.subject}` : '';
        const qCodeBadge = q.questionCode ? ` · #${q.questionCode}` : '';
        const itemBtn = h(
          'button',
          {
            type: 'button',
            class: `mc-upload-q-item${isSelected ? ' is-active' : ''}${qReports.length ? ' has-open-report' : ''}`,
            'data-q-idx': String(idx),
            onclick: () => {
              selectedIdx = idx;
              pendingScrollToSelected = false;
              render();
            }
          },
          h(
            'div',
            { class: 'mc-upload-q-item-top' },
            h(
              'span',
              { class: 'mc-upload-q-title-wrap' },
              h('strong', { text: `Câu ${idx + 1}` }),
              qReports.length
                ? h('span', {
                    class: 'mc-upload-q-report-pill',
                    title: `${qReports.length} báo lỗi đang mở`,
                    text: `${qReports.length} lỗi`
                  })
                : null
            ),
            h('span', { class: 'mc-upload-q-meta', text: `${secBadge}${subjBadge}${qCodeBadge}` })
          ),
          h('div', {
            class: 'mc-upload-q-snippet',
            text: formatQuestionPreviewSnippet(q.prompt).slice(0, 90)
          })
        );
        leftNav.append(itemBtn);
      });
      if (matchCount === 0) {
        leftNav.append(
          h('p', {
            class: 'meta mc-upload-q-empty',
            text: onlyReportedFilter ? 'Không còn câu hỏi nào đang có báo lỗi mở.' : 'Không tìm thấy câu hỏi phù hợp.'
          })
        );
      }
    };
    renderListOnly();

    const searchWrap = h(
      'div',
      { class: 'mc-upload-q-search-wrap' },
      h(
        'div',
        { class: 'mc-upload-q-search-field' },
        uiIcon('search', 15),
        searchInput
      ),
      reportedQuestionCount > 0 || onlyReportedFilter
        ? h(
            'button',
            {
              type: 'button',
              class: `mc-btn mc-btn-outline mc-btn-xs mc-upload-q-filter-btn${onlyReportedFilter ? ' is-active' : ''}`,
              onclick: () => {
                onlyReportedFilter = !onlyReportedFilter;
                renderListOnly();
              }
            },
            uiIcon('flag', 13),
            h('span', { text: `Báo lỗi (${reportedQuestionCount})` })
          )
        : null
    );
    const leftSidebar = h('div', { class: 'mc-upload-q-sidebar' }, searchWrap, leftNav);

    // Khung Xem trước & Chỉnh sửa câu hỏi đang chọn
    const previewBox = h('div', { class: 'mc-upload-live-preview' });
    const renderLivePreview = () => renderSingleQuestionPreview(previewBox, activeQ, safeIdx + 1);

    const promptTextarea = h('textarea', {
      class: 'mc-input mc-textarea',
      rows: 4,
      value: activeQ.prompt || '',
      oninput: (e) => {
        activeQ.prompt = e.target.value;
        renderLivePreview();
      }
    });
    const promptMathBar = createQuestionMathEditor(promptTextarea, {
      variant: 'question',
      label: 'Nội dung câu hỏi'
    });

    const solutionTextarea = h('textarea', {
      class: 'mc-input mc-textarea mc-solution-textarea',
      rows: 9,
      value: activeQ.solution || '',
      oninput: (e) => {
        activeQ.solution = e.target.value;
        renderLivePreview();
      }
    });

    const typeSpecificEditor = createQuestionTypeSpecificEditor(activeQ, renderLivePreview);

    renderLivePreview();

    const activeOpenReports = getOpenReportsForQuestion(activeQ, safeIdx);
    const reportBanner = activeOpenReports.length
      ? h(
          'div',
          { class: 'mc-editor-report-banner', role: 'status' },
          h(
            'div',
            { class: 'mc-editor-report-banner-head' },
            h(
              'div',
              { class: 'mc-editor-report-banner-title' },
              uiIcon('flag', 15),
              h('strong', {
                text: `Câu ${safeIdx + 1} (#${activeQ.questionCode || activeOpenReports[0].question_code}) đang có ${activeOpenReports.length} báo lỗi từ học sinh`
              })
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-primary mc-btn-xs',
                onclick: async (e) => {
                  const btn = e.currentTarget;
                  btn.disabled = true;
                  btn.textContent = 'Đang xử lý...';
                  try {
                    const targetIds = activeOpenReports.map((r) => r.id).filter(Boolean);
                    await api('/api/admin/practice/reports', {
                      method: 'POST',
                      body: {
                        reportIds: targetIds,
                        status: 'resolved',
                        resolutionNote: 'Đã kiểm tra và xử lý trực tiếp trong trình sửa đề.'
                      }
                    });
                    const closedSet = new Set(targetIds);
                    openReports = openReports.filter((r) => !closedSet.has(r.id));
                    if (typeof onReportsUpdated === 'function') {
                      onReportsUpdated(openReports.length);
                    }
                    status('Đã đánh dấu xử lý báo lỗi cho câu hỏi này.', false, 'success');
                    render();
                  } catch (err) {
                    status(err?.message || 'Không thể đánh dấu xử lý báo lỗi.', true);
                    btn.disabled = false;
                    btn.textContent = '✓ Đánh dấu đã xử lý';
                  }
                }
              },
              '✓ Đánh dấu đã xử lý'
            )
          ),
          h(
            'div',
            { class: 'mc-editor-report-banner-list' },
            ...activeOpenReports.slice(0, 4).map((rep) =>
              h(
                'div',
                { class: 'mc-editor-report-banner-item' },
                h('span', {
                  class: 'mc-report-cat-tag',
                  text: REPORT_CATEGORY_LABELS[rep.category] || 'Khác'
                }),
                h('span', {
                  class: 'mc-editor-report-who',
                  text: `${rep.reporterName || 'Học sinh'}${rep.reporterStudentCode ? ` (${rep.reporterStudentCode})` : ''}:`
                }),
                h('span', { class: 'mc-editor-report-msg', text: `"${rep.note || ''}"` })
              )
            )
          )
        )
      : null;

    const rightEditorPane = h(
      'main',
      { class: 'mc-upload-editor-pane' },
      reportBanner,
      previewBox,
      h(
        'div',
        { class: 'mc-upload-edit-form' },
        h(
          'div',
          { class: 'mc-upload-edit-top-row' },
          h(
            'label',
            { class: 'mc-field-label' },
            h('span', { text: 'Phần thi' }),
            h(
              'select',
              {
                class: 'mc-select',
                onchange: (e) => {
                  activeQ.section = e.target.value;
                  render();
                }
              },
              h('option', { value: 'part_1', selected: (activeQ.section || 'part_1') === 'part_1', text: 'Phần 1 / Phần I' }),
              h('option', { value: 'part_2', selected: activeQ.section === 'part_2', text: 'Phần 2 / Phần II' }),
              h('option', { value: 'part_3', selected: activeQ.section === 'part_3', text: 'Phần 3 / Phần III' })
            )
          ),
          examType === 'hsa' && activeQ.section === 'part_3'
            ? h(
                'label',
                { class: 'mc-field-label' },
                h('span', { text: 'Môn Phần 3 HSA' }),
                h(
                  'select',
                  {
                    class: 'mc-select',
                    onchange: (e) => {
                      activeQ.subject = e.target.value;
                      render();
                    }
                  },
                  ...Object.entries(SUBJECT_LABELS).map(([sKey, sLabel]) =>
                    h('option', { value: sKey, selected: activeQ.subject === sKey, text: sLabel })
                  )
                )
              )
            : null,
          h(
            'label',
            { class: 'mc-field-label' },
            h('span', { text: 'Dạng câu hỏi' }),
            h(
              'select',
              {
                class: 'mc-select',
                onchange: (e) => {
                  activeQ.type = e.target.value;
                  render();
                }
              },
              ...Object.entries(QUESTION_TYPE_LABELS).map(([tKey, tLabel]) =>
                h('option', { value: tKey, selected: activeQ.type === tKey, text: tLabel })
              )
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-danger-ghost mc-upload-delete-q-btn',
              disabled: questions.length <= 1,
              title: questions.length <= 1 ? 'Đề thi cần có ít nhất 1 câu hỏi' : 'Xóa câu hỏi đang chọn',
              onclick: () => {
                if (questions.length <= 1) return;
                questions.splice(safeIdx, 1);
                selectedIdx = Math.max(0, safeIdx - 1);
                render();
              }
            },
            uiIcon('trash', 15),
            h('span', { text: 'Xóa câu này' })
          )
        ),
        activeQ.passageContent !== undefined && (examType === 'hsa' || examType === 'tsa')
          ? h(
              'label',
              { class: 'mc-field-label' },
              h('span', { text: 'Ngữ liệu dùng chung [NGỮ LIỆU] (nếu câu thuộc chùm ngữ liệu)' }),
              h('textarea', {
                class: 'mc-input mc-textarea',
                rows: 5,
                value: activeQ.passageContent || '',
                oninput: (e) => {
                  activeQ.passageContent = e.target.value;
                  if (e.target.value.trim() && !activeQ.passageId) {
                    activeQ.passageId = `passage_${safeIdx + 1}`;
                    activeQ.clusterId = `cluster_${safeIdx + 1}`;
                  }
                  renderLivePreview();
                }
              })
            )
          : null,
        h('label', { class: 'mc-field-label' }, h('span', { text: 'Lời dẫn câu hỏi [CÂU] (gõ công thức bằng $...$)' }), promptTextarea),
        promptMathBar,
        typeSpecificEditor,
        h('label', { class: 'mc-field-label' }, h('span', { text: 'Lời giải chi tiết [LỜI GIẢI]' }), solutionTextarea)
      )
    );

    const showMetaBar = metaExpanded;
    overlay.append(
      ...[
        fileInput,
        topHeader,
        showMetaBar ? metaBar : null,
        statusStrip,
        h('div', { class: 'mc-upload-2col-body' }, leftSidebar, rightEditorPane)
      ].filter(Boolean)
    );

    if (pendingScrollToSelected) {
      pendingScrollToSelected = false;
      requestAnimationFrame(() => {
        const activeBtn = leftNav.querySelector('.mc-upload-q-item.is-active');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
          activeBtn.scrollIntoView({ block: 'center', inline: 'center' });
        }
      });
    }
  }

  render();
}

// Hộp thoại quản lý Báo lỗi câu hỏi của học sinh (#MC-xxxx)
export function openErrorReportsManagerModal({ api, status, onOpenExamEditor, onOpenCountChange = null }) {
  const existingBackdrop = document.getElementById('mc-report-manager-backdrop');
  if (existingBackdrop) existingBackdrop.remove();

  const backdrop = h('div', { id: 'mc-report-manager-backdrop', class: 'mc-modal-backdrop mc-report-manager-backdrop' });
  const bodyBox = h('div', { class: 'mc-report-manager-body' });
  const footerBox = h('div', { class: 'mc-report-inspect-footer', hidden: true });
  const headerTitle = h('h3', {
    id: 'mc-report-manager-title',
    class: 'mc-report-manager-title',
    text: 'Quản lý Báo lỗi Câu hỏi'
  });

  let inspectSaving = false;
  const closeModal = () => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && !inspectSaving) closeModal();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && !inspectSaving) closeModal();
  });
  document.addEventListener('keydown', onKeyDown);

  const card = h(
    'div',
    {
      class: 'mc-report-manager-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'mc-report-manager-title'
    },
    h(
      'div',
      { class: 'mc-report-manager-header' },
      headerTitle,
      h('button', { type: 'button', class: 'mc-modal-close', 'aria-label': 'Đóng hộp thoại', onclick: closeModal, text: '×' })
    ),
    bodyBox,
    footerBox
  );
  backdrop.append(card);
  document.body.append(backdrop);

  let allItems = [];
  let listLoading = true;
  let listError = '';
  let statusFilter = 'open'; // 'open' | 'resolved' | 'dismissed' | 'all'
  let examTypeFilter = 'all'; // 'all' | 'thptqg' | 'hsa' | 'tsa'
  let searchQuery = '';
  let activeInspectKey = null;
  let inspectLoading = false;
  let inspectError = '';
  let inspectPayload = null;
  let inspectEditableQ = null;
  let regradeChecked = true;
  let resolutionNoteText = '';

  const buildGroups = () => {
    const groupMap = new Map();
    for (const item of allItems) {
      const key = `${item.exam_id || 'none'}::${item.question_code || item.id}`;
      let g = groupMap.get(key);
      if (!g) {
        g = {
          key,
          examId: item.exam_id || null,
          examTitle: item.examTitle || (item.exam_id ? `Đề ${item.exam_id}` : 'Không rõ đề'),
          examCode: item.examCode || '',
          examType: String(item.examType || 'thptqg').toLowerCase(),
          questionId: item.questionId || null,
          questionIndex: item.questionIndex ?? null,
          questionNumber: item.questionNumber || item.question_order || null,
          section: item.section || null,
          subject: item.subject || '',
          questionCode: item.question_code || '',
          questionVersion: Number(item.question_version) || 1,
          reports: [],
          openReports: [],
          latestAt: 0,
          groupStatus: 'resolved'
        };
        groupMap.set(key, g);
      }
      g.reports.push(item);
      if (item.status === 'open') g.openReports.push(item);
      const t = Number(item.created_at) || 0;
      if (t > g.latestAt) g.latestAt = t;
      if (!g.questionNumber && item.question_order) g.questionNumber = item.question_order;
      if (!g.questionId && item.questionId) g.questionId = item.questionId;
    }
    for (const g of groupMap.values()) {
      if (g.openReports.length > 0) g.groupStatus = 'open';
      else if (g.reports.some((r) => r.status === 'resolved')) g.groupStatus = 'resolved';
      else g.groupStatus = 'dismissed';
    }
    return [...groupMap.values()].sort((a, b) => b.latestAt - a.latestAt);
  };

  const getStatusCounts = () => {
    let open = 0;
    let resolved = 0;
    let dismissed = 0;
    for (const item of allItems) {
      if (item.status === 'resolved') resolved++;
      else if (item.status === 'dismissed') dismissed++;
      else open++;
    }
    return { open, resolved, dismissed, total: allItems.length };
  };

  const notifyOpenCount = () => {
    if (typeof onOpenCountChange === 'function') {
      onOpenCountChange(getStatusCounts().open);
    }
  };

  const filterGroups = (groups) => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter((g) => {
      if (statusFilter !== 'all' && g.groupStatus !== statusFilter) return false;
      if (examTypeFilter !== 'all' && g.examType !== examTypeFilter) return false;
      if (q) {
        const hay = [
          g.examTitle,
          g.examCode,
          g.questionCode,
          g.questionNumber ? `câu ${g.questionNumber}` : '',
          ...g.reports.map((r) => `${r.note || ''} ${r.reporterName || ''} ${r.reporterStudentCode || ''}`)
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const applyLocalStatusChange = (reportIds, nextStatus, resolutionNote = '') => {
    const targetSet = new Set(reportIds);
    const ts = Date.now();
    allItems = allItems.map((item) =>
      targetSet.has(item.id)
        ? { ...item, status: nextStatus, resolution_note: resolutionNote || item.resolution_note, resolved_at: ts }
        : item
    );
    notifyOpenCount();
  };

  const openGroupInspector = async (group) => {
    if (!group?.examId) {
      status('Báo lỗi này chưa liên kết tới một đề thi hợp lệ.', true);
      return;
    }
    activeInspectKey = group.key;
    inspectLoading = true;
    inspectError = '';
    inspectPayload = null;
    inspectEditableQ = null;
    regradeChecked = true;
    resolutionNoteText = '';
    render();

    try {
      const sp = new URLSearchParams({
        detail: '1',
        examId: group.examId,
        questionCode: group.questionCode || ''
      });
      if (group.questionId) sp.set('questionId', group.questionId);
      if (group.questionNumber) sp.set('questionOrder', String(group.questionNumber));
      const attemptIds = [...new Set(group.reports.map((r) => r.attempt_id).filter(Boolean))];
      if (attemptIds.length) sp.set('attemptIds', attemptIds.join(','));
      const detail = await api(`/api/admin/practice/reports?${sp.toString()}`);
      if (activeInspectKey !== group.key) return;
      inspectPayload = detail;
      inspectEditableQ = sanitizeQuestionMathFields(JSON.parse(JSON.stringify(detail.question)));
      inspectLoading = false;
      render();
    } catch (err) {
      if (activeInspectKey !== group.key) return;
      inspectLoading = false;
      inspectError = err?.message || 'Không tải được dữ liệu câu hỏi.';
      render();
    }
  };

  const updateReportsStatus = async (reportIds, nextStatus, resolutionNote = '') => {
    const cleanIds = [...new Set((reportIds || []).filter(Boolean))];
    if (!cleanIds.length) return;
    await api('/api/admin/practice/reports', {
      method: 'POST',
      body: {
        reportIds: cleanIds,
        status: nextStatus,
        resolutionNote: resolutionNote || (nextStatus === 'dismissed' ? 'Đã kiểm tra, câu hỏi không có lỗi.' : 'Đã kiểm tra và xử lý.')
      }
    });
    applyLocalStatusChange(cleanIds, nextStatus, resolutionNote);
    status(nextStatus === 'dismissed' ? 'Đã bỏ qua nhóm báo lỗi.' : 'Đã đánh dấu xử lý xong.', false, 'success');
    render();
  };

  const renderInspectView = (allGroups, filteredGroups) => {
    const currentGroup = allGroups.find((g) => g.key === activeInspectKey);
    if (!currentGroup) {
      activeInspectKey = null;
      render();
      return;
    }
    const navPool = filteredGroups.some((g) => g.key === currentGroup.key) ? filteredGroups : allGroups;
    const navIdx = navPool.findIndex((g) => g.key === currentGroup.key);
    const prevGroup = navIdx > 0 ? navPool[navIdx - 1] : null;
    const nextGroup = navIdx >= 0 && navIdx < navPool.length - 1 ? navPool[navIdx + 1] : null;

    const qNumLabel = inspectPayload?.questionNumber || currentGroup.questionNumber || '?';
    const totalLabel = inspectPayload?.exam?.totalQuestions ? `/${inspectPayload.exam.totalQuestions}` : '';
    headerTitle.textContent = `Sửa nhanh Câu ${qNumLabel}${totalLabel} · #${currentGroup.questionCode}`;

    footerBox.hidden = true;
    footerBox.replaceChildren();
    bodyBox.replaceChildren();

    const navBar = h(
      'div',
      { class: 'mc-report-inspect-nav' },
      h(
        'button',
        {
          type: 'button',
          class: 'mc-btn mc-btn-outline mc-btn-sm',
          onclick: () => {
            activeInspectKey = null;
            inspectPayload = null;
            inspectEditableQ = null;
            render();
          }
        },
        uiIcon('arrowLeft', 14),
        h('span', { text: 'Danh sách báo lỗi' })
      ),
      h(
        'div',
        { class: 'mc-report-inspect-crumb' },
        h('span', {
          class: `mc-report-type-pill is-${currentGroup.examType}`,
          text: currentGroup.examType.toUpperCase()
        }),
        h('strong', { text: formatExamTitleDisplay(currentGroup.examTitle) })
      ),
      h(
        'div',
        { class: 'mc-report-inspect-pager' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline mc-btn-xs',
            disabled: !prevGroup || inspectSaving,
            onclick: () => prevGroup && openGroupInspector(prevGroup)
          },
          uiIcon('chevronLeft', 14),
          h('span', { text: 'Trước' })
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline mc-btn-xs',
            disabled: !nextGroup || inspectSaving,
            onclick: () => nextGroup && openGroupInspector(nextGroup)
          },
          h('span', { text: 'Tiếp' }),
          uiIcon('chevronRight', 14)
        )
      )
    );
    bodyBox.append(navBar);

    if (inspectLoading) {
      bodyBox.append(
        h(
          'div',
          { class: 'mc-report-inspect-loading' },
          h('span', { class: 'toast-spinner' }),
          h('p', { class: 'meta', text: 'Đang tải nội dung câu hỏi & bài làm liên quan...' })
        )
      );
      return;
    }

    if (inspectError || !inspectEditableQ) {
      bodyBox.append(
        h('p', { class: 'form-error', text: inspectError || 'Không tải được nội dung câu hỏi.' }),
        currentGroup.examId
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-btn-sm',
                onclick: () => {
                  closeModal();
                  onOpenExamEditor(currentGroup.examId, {
                    focusQuestionId: currentGroup.questionId,
                    focusQuestionCode: currentGroup.questionCode,
                    focusQuestionOrder: currentGroup.questionNumber
                  });
                }
              },
              'Mở trong toàn bộ đề ↗'
            )
          : null
      );
      return;
    }

    const attemptResponses = inspectPayload?.attemptResponses || {};
    const feedbackCard = h(
      'div',
      { class: 'mc-report-inspect-feedback' },
      h(
        'div',
        { class: 'mc-report-inspect-feedback-head' },
        h('strong', { text: `Phản ánh từ học sinh (${currentGroup.reports.length})` }),
        h('span', {
          class: `badge ${
            currentGroup.groupStatus === 'open'
              ? 'badge-warning'
              : currentGroup.groupStatus === 'resolved'
                ? 'badge-success'
                : 'badge-muted'
          }`,
          text:
            currentGroup.groupStatus === 'open'
              ? `${currentGroup.openReports.length} chờ xử lý`
              : currentGroup.groupStatus === 'resolved'
                ? 'Đã sửa'
                : 'Đã bỏ qua'
        })
      ),
      h(
        'div',
        { class: 'mc-report-feedback-items' },
        ...currentGroup.reports.map((rep) => {
          const resp = attemptResponses[rep.attempt_id];
          const respText = resp !== undefined ? formatStudentResponseSummary(inspectPayload.question, resp) : '';
          return h(
            'div',
            { class: `mc-report-feedback-row${rep.status !== 'open' ? ' is-done' : ''}` },
            h(
              'div',
              { class: 'mc-report-feedback-meta' },
              h('span', {
                class: 'mc-report-cat-tag',
                text: REPORT_CATEGORY_LABELS[rep.category] || 'Khác'
              }),
              h('strong', {
                text: `${rep.reporterName || 'Học sinh'}${rep.reporterStudentCode ? ` (${rep.reporterStudentCode})` : ''}`
              }),
              respText ? h('span', { class: 'mc-report-student-choice', text: respText }) : null,
              h('span', { class: 'meta', text: formatDateTimeVi(rep.created_at) })
            ),
            h('p', { class: 'mc-report-note', text: rep.note || '' })
          );
        })
      )
    );

    const previewBox = h('div', { class: 'mc-upload-live-preview mc-report-inspect-preview' });
    const renderLive = () => renderSingleQuestionPreview(previewBox, inspectEditableQ, qNumLabel);

    const promptTextarea = h('textarea', {
      class: 'mc-input mc-textarea',
      rows: 3,
      value: inspectEditableQ.prompt || '',
      oninput: (e) => {
        inspectEditableQ.prompt = e.target.value;
        renderLive();
      }
    });
    const mathBar = createQuestionMathEditor(promptTextarea, {
      variant: 'question',
      label: 'Nội dung câu hỏi'
    });
    const typeEditor = createQuestionTypeSpecificEditor(inspectEditableQ, renderLive);
    const solutionTextarea = h('textarea', {
      class: 'mc-input mc-textarea mc-solution-textarea',
      rows: 9,
      value: inspectEditableQ.solution || '',
      oninput: (e) => {
        inspectEditableQ.solution = e.target.value;
        renderLive();
      }
    });

    renderLive();

    const editFormBox = h(
      'div',
      { class: 'mc-upload-edit-form mc-report-inspect-form' },
      inspectEditableQ.passageContent !== undefined && (currentGroup.examType === 'hsa' || currentGroup.examType === 'tsa')
        ? h(
            'label',
            { class: 'mc-field-label' },
            h('span', { text: 'Ngữ liệu dùng chung [NGỮ LIỆU]' }),
            h('textarea', {
              class: 'mc-input mc-textarea',
              rows: 5,
              value: inspectEditableQ.passageContent || '',
              oninput: (e) => {
                inspectEditableQ.passageContent = e.target.value;
                renderLive();
              }
            })
          )
        : null,
      h('label', { class: 'mc-field-label' }, h('span', { text: 'Lời dẫn câu hỏi [CÂU]' }), promptTextarea),
      mathBar,
      typeEditor,
      h('label', { class: 'mc-field-label' }, h('span', { text: 'Lời giải chi tiết [LỜI GIẢI]' }), solutionTextarea)
    );

    bodyBox.append(feedbackCard, previewBox, editFormBox);

    const openIds = currentGroup.openReports.map((r) => r.id).filter(Boolean);
    const allGroupIds = currentGroup.reports.map((r) => r.id).filter(Boolean);
    const saveResolveBtn = h('button', {
      type: 'button',
      class: 'mc-btn mc-btn-primary',
      disabled: inspectSaving,
      text: inspectSaving
        ? 'Đang lưu & chấm lại...'
        : openIds.length
          ? 'Lưu câu hỏi & Đánh dấu đã sửa'
          : 'Lưu cập nhật câu hỏi',
      onclick: async () => {
        if (inspectSaving) return;
        inspectSaving = true;
        renderInspectView(allGroups, filteredGroups);
        try {
          const targetResolveIds = openIds.length ? openIds : [];
          const res = await api('/api/admin/practice/questions', {
            method: 'POST',
            body: {
              examId: currentGroup.examId,
              questionId: inspectEditableQ.id || currentGroup.questionId || '',
              questionCode: inspectEditableQ.questionCode || currentGroup.questionCode || '',
              questionOrder: Number(qNumLabel) || 0,
              question: inspectEditableQ,
              changeNote: resolutionNoteText.trim() || `Sửa câu ${qNumLabel} từ báo lỗi học sinh`,
              regradeAffectedAttempts: regradeChecked,
              resolveReportIds: targetResolveIds,
              resolutionNote: resolutionNoteText.trim()
            }
          });
          if (res?.question) {
            inspectPayload.question = res.question;
            inspectEditableQ = sanitizeQuestionMathFields(JSON.parse(JSON.stringify(res.question)));
          }
          if (targetResolveIds.length) {
            applyLocalStatusChange(targetResolveIds, 'resolved', resolutionNoteText.trim());
          }
          const regradeMsg = res?.regradedCount > 0 ? ` · Đã chấm lại ${res.regradedCount} bài đã nộp` : '';
          status(`Đã lưu câu ${qNumLabel} (v${res?.version || currentGroup.questionVersion + 1})${regradeMsg}.`, false, 'success');
        } catch (err) {
          status(err?.message || 'Không thể lưu thay đổi câu hỏi.', true);
        } finally {
          inspectSaving = false;
          render();
        }
      }
    });

    footerBox.hidden = false;
    footerBox.append(
      h(
        'div',
        { class: 'mc-report-inspect-options' },
        h(
          'label',
          { class: 'mc-check-inline' },
          h('input', {
            type: 'checkbox',
            checked: regradeChecked,
            disabled: inspectSaving,
            onchange: (e) => {
              regradeChecked = e.target.checked;
            }
          }),
          h('span', { text: 'Chấm lại điểm các bài đã nộp có câu này' })
        ),
        h('input', {
          type: 'text',
          class: 'mc-input mc-report-note-input',
          value: resolutionNoteText,
          maxLength: 300,
          disabled: inspectSaving,
          placeholder: 'Ghi chú xử lý (tùy chọn)...',
          oninput: (e) => {
            resolutionNoteText = e.target.value;
          }
        })
      ),
      h(
        'div',
        { class: 'mc-report-inspect-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline',
            disabled: inspectSaving,
            onclick: () => {
              closeModal();
              onOpenExamEditor(currentGroup.examId, {
                focusQuestionId: inspectEditableQ.id || currentGroup.questionId,
                focusQuestionCode: inspectEditableQ.questionCode || currentGroup.questionCode,
                focusQuestionOrder: Number(qNumLabel) || currentGroup.questionNumber
              });
            }
          },
          'Mở trong toàn bộ đề ↗'
        ),
        openIds.length
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline',
                disabled: inspectSaving,
                onclick: async () => {
                  try {
                    await updateReportsStatus(allGroupIds, 'dismissed', resolutionNoteText.trim());
                  } catch (err) {
                    status(err?.message || 'Không thể cập nhật báo lỗi.', true);
                  }
                }
              },
              'Bỏ qua (Không lỗi)'
            )
          : null,
        saveResolveBtn
      )
    );
  };

  const render = () => {
    const allGroups = buildGroups();
    const filteredGroups = filterGroups(allGroups);

    if (activeInspectKey) {
      renderInspectView(allGroups, filteredGroups);
      return;
    }

    const counts = getStatusCounts();
    headerTitle.textContent = listLoading
      ? 'Quản lý Báo lỗi Câu hỏi'
      : `Quản lý Báo lỗi Câu hỏi (${counts.open} chờ xử lý)`;
    footerBox.hidden = true;
    footerBox.replaceChildren();
    bodyBox.replaceChildren();

    const statusTabs = h(
      'div',
      { class: 'mc-report-status-tabs', role: 'tablist', 'aria-label': 'Lọc trạng thái báo lỗi' },
      ...[
        ['open', listLoading ? 'Chờ xử lý' : `Chờ xử lý (${counts.open})`],
        ['resolved', listLoading ? 'Đã sửa' : `Đã sửa (${counts.resolved})`],
        ['dismissed', listLoading ? 'Đã bỏ qua' : `Đã bỏ qua (${counts.dismissed})`],
        ['all', listLoading ? 'Tất cả' : `Tất cả (${counts.total})`]
      ].map(([sKey, sLabel]) =>
        h('button', {
          type: 'button',
          role: 'tab',
          disabled: listLoading,
          'aria-selected': statusFilter === sKey ? 'true' : 'false',
          class: `mc-report-status-tab${statusFilter === sKey ? ' is-active' : ''}`,
          text: sLabel,
          onclick: () => {
            if (listLoading) return;
            statusFilter = sKey;
            render();
          }
        })
      )
    );

    const searchInput = h('input', {
      type: 'search',
      class: 'mc-input mc-report-search-input',
      value: searchQuery,
      disabled: listLoading,
      placeholder: 'Tìm đề thi, câu số, #MC, học sinh...',
      'aria-label': 'Tìm báo lỗi câu hỏi',
      oninput: (e) => {
        searchQuery = e.target.value;
        renderGroupListOnly();
      }
    });

    const examTypeSelect = h(
      'select',
      {
        class: 'mc-select mc-report-type-select',
        disabled: listLoading,
        'aria-label': 'Lọc theo kỳ thi',
        onchange: (e) => {
          examTypeFilter = e.target.value;
          render();
        }
      },
      h('option', { value: 'all', selected: examTypeFilter === 'all', text: 'Tất cả kỳ thi' }),
      h('option', { value: 'thptqg', selected: examTypeFilter === 'thptqg', text: 'THPTQG' }),
      h('option', { value: 'hsa', selected: examTypeFilter === 'hsa', text: 'HSA' }),
      h('option', { value: 'tsa', selected: examTypeFilter === 'tsa', text: 'TSA' })
    );

    const toolbar = h(
      'div',
      { class: 'mc-report-toolbar' },
      statusTabs,
      h(
        'div',
        { class: 'mc-report-filter-bar' },
        h('div', { class: 'mc-report-search-box' }, uiIcon('search', 15), searchInput),
        examTypeSelect
      )
    );

    const listHost = h('div', { class: 'mc-report-groups-list' });
    const renderGroupListOnly = () => {
      listHost.replaceChildren();
      if (listLoading) {
        listHost.append(
          h(
            'div',
            { class: 'mc-report-inspect-loading' },
            h('span', { class: 'toast-spinner' }),
            h('p', { class: 'meta', text: 'Đang tải danh sách báo lỗi...' })
          )
        );
        return;
      }
      if (listError) {
        listHost.append(h('p', { class: 'form-error', text: listError }));
        return;
      }
      const currentFiltered = filterGroups(allGroups);
      if (!allGroups.length) {
        listHost.append(h('p', { class: 'meta', text: 'Hiện chưa có báo lỗi câu hỏi nào từ học sinh.' }));
        return;
      }
      if (!currentFiltered.length) {
        listHost.append(
          h(
            'div',
            { class: 'mc-report-empty-state' },
            h('p', { class: 'meta', text: 'Không có báo lỗi nào khớp bộ lọc đang chọn.' }),
            statusFilter !== 'all'
              ? h('button', {
                  type: 'button',
                  class: 'mc-btn mc-btn-outline mc-btn-sm',
                  text: 'Xem tất cả báo lỗi',
                  onclick: () => {
                    statusFilter = 'all';
                    examTypeFilter = 'all';
                    searchQuery = '';
                    render();
                  }
                })
              : null
          )
        );
        return;
      }

      for (const group of currentFiltered) {
        const isOpen = group.groupStatus === 'open';
        const secText = group.section ? ` · ${group.section.replace('part_', 'Phần ')}` : '';
        const subjText = group.subject && SUBJECT_LABELS[group.subject] ? ` (${SUBJECT_LABELS[group.subject]})` : '';
        const qLocText = group.questionNumber
          ? `Câu ${group.questionNumber}${secText}${subjText}`
          : `Mã #${group.questionCode}`;
        const openIds = group.openReports.map((r) => r.id).filter(Boolean);

        listHost.append(
          h(
            'div',
            { class: `mc-report-group-card${!isOpen ? ' is-resolved' : ''}` },
            h(
              'div',
              { class: 'mc-report-group-top' },
              h(
                'div',
                { class: 'mc-report-group-title-row' },
                h('span', {
                  class: `mc-report-type-pill is-${group.examType}`,
                  text: group.examType.toUpperCase()
                }),
                h('strong', { class: 'mc-report-exam-title', text: formatExamTitleDisplay(group.examTitle) })
              ),
              h(
                'div',
                { class: 'mc-report-group-badges' },
                h('span', {
                  class: `badge ${isOpen ? 'badge-warning' : group.groupStatus === 'resolved' ? 'badge-success' : 'badge-muted'}`,
                  text: isOpen ? `${group.openReports.length} chờ xử lý` : group.groupStatus === 'resolved' ? 'Đã sửa' : 'Đã bỏ qua'
                }),
                group.reports.length >= 2
                  ? h('span', {
                      class: 'mc-report-multi-badge',
                      text: `${group.reports.length} học sinh báo`
                    })
                  : null
              )
            ),
            h(
              'div',
              { class: 'mc-report-group-sub' },
              h('span', { class: 'mc-report-q-loc-pill', text: qLocText }),
              h('span', { class: 'mc-q-code-badge', text: `#${group.questionCode} (v${group.questionVersion})` }),
              h('span', { class: 'meta', text: formatDateTimeVi(group.latestAt) })
            ),
            h(
              'div',
              { class: 'mc-report-feedback-items' },
              ...group.reports.slice(0, 3).map((rep) =>
                h(
                  'div',
                  { class: 'mc-report-feedback-row' },
                  h(
                    'div',
                    { class: 'mc-report-feedback-meta' },
                    h('span', {
                      class: 'mc-report-cat-tag',
                      text: REPORT_CATEGORY_LABELS[rep.category] || 'Khác'
                    }),
                    h('strong', {
                      text: `${rep.reporterName || 'Học sinh'}${rep.reporterStudentCode ? ` (${rep.reporterStudentCode})` : ''}`
                    })
                  ),
                  h('p', { class: 'mc-report-note', text: rep.note || '' })
                )
              ),
              group.reports.length > 3
                ? h('p', { class: 'meta', text: `+ ${group.reports.length - 3} phản ánh khác (bấm Xem & Sửa để xem hết)` })
                : null
            ),
            h(
              'div',
              { class: 'mc-report-actions' },
              group.examId
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-primary mc-btn-sm',
                      onclick: () => openGroupInspector(group)
                    },
                    'Xem & Sửa câu này'
                  )
                : null,
              group.examId
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-outline mc-btn-sm',
                      onclick: () => {
                        closeModal();
                        onOpenExamEditor(group.examId, {
                          focusQuestionId: group.questionId,
                          focusQuestionCode: group.questionCode,
                          focusQuestionOrder: group.questionNumber
                        });
                      }
                    },
                    'Mở trong toàn bộ đề ↗'
                  )
                : null,
              isOpen && openIds.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-outline mc-btn-sm',
                      onclick: async () => {
                        try {
                          await updateReportsStatus(openIds, 'resolved');
                        } catch (err) {
                          status(err?.message || 'Không thể cập nhật báo lỗi.', true);
                        }
                      }
                    },
                    '✓ Đã xử lý'
                  )
                : null,
              isOpen && openIds.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-btn mc-btn-outline mc-btn-sm',
                      onclick: async () => {
                        try {
                          await updateReportsStatus(openIds, 'dismissed');
                        } catch (err) {
                          status(err?.message || 'Không thể bỏ qua báo lỗi.', true);
                        }
                      }
                    },
                    'Bỏ qua'
                  )
                : null
            )
          )
        );
      }
    };

    renderGroupListOnly();
    bodyBox.append(toolbar, listHost);
  };

  render();

  (async () => {
    try {
      const res = await api('/api/admin/practice/reports');
      if (!backdrop.isConnected) return;
      allItems = Array.isArray(res.items) ? res.items : [];
      listLoading = false;
      listError = '';
      const openCount = allItems.filter((r) => r.status === 'open').length;
      if (openCount === 0 && allItems.length > 0) statusFilter = 'all';
      notifyOpenCount();
      render();
    } catch (err) {
      if (!backdrop.isConnected) return;
      listLoading = false;
      listError = err?.message || 'Không tải được báo lỗi.';
      render();
    }
  })();
}

// ============================================================================
// GIAI ĐOẠN 1: SẢNH CHỌN BỘ ĐỀ (THPTQG · HSA · TSA — CHUẨN 9STUDY LIGHT MODE)
// ============================================================================
function practiceExamSequenceNumber(exam) {
  const code = String(exam.examCode || '').trim();
  if (exam.examType === 'hsa') {
    const title = normalizeCommandTag(exam.title).replace(/^\[MC\]\s*/, '');
    // The official HSA sample uses a real exam code (308).
    if (/^DE (?:THI )?MINH HOA\b|^DE THAM KHAO KY THI DANH GIA NANG LUC HSA\b/.test(title)) return 0;
  }
  // Prefixed codes such as TSA-01 belong to a separate set.
  const number = Number(code);
  return /^\d+$/.test(code) && Number.isSafeInteger(number) && number > 0
    ? number
    : Number.MAX_SAFE_INTEGER;
}

export function comparePracticeExamSequence(a, b) {
  return practiceExamSequenceNumber(a) - practiceExamSequenceNumber(b);
}

export async function renderPracticeRoomsPortal({
  container,
  api,
  status,
  classGrade = null,
  classId = null,
  className = '',
  viewerRole = null,
  canViewClassResults = false,
  initialExamType = null,
  initialGradeFilter = null,
  onNavigateExamType = null,
  onOpenExamSolution = null,
  onOpenModal = null,
  onCloseModal = null,
  autoOpenExamId = null,
  autoOpenIsPreview = false
}) {
  const effectiveGrade = [10, 11, 12].includes(Number(classGrade)) ? Number(classGrade) : null;
  const scopedClassId = classId ? String(classId).trim() : null;

  container.replaceChildren(
    h(
      'div',
      { class: 'mc-lobby-loading' },
      h('span', { class: 'toast-spinner' }),
      h('p', { class: 'meta', text: 'Đang tải Phòng luyện THPTQG · HSA · TSA...' })
    )
  );

  let lobbyState;
  try {
    const roomsQuery = new URLSearchParams();
    if (effectiveGrade) roomsQuery.set('grade', String(effectiveGrade));
    if (scopedClassId) roomsQuery.set('classId', scopedClassId);
    const roomsPath = roomsQuery.toString() ? `/api/practice/rooms?${roomsQuery.toString()}` : '/api/practice/rooms';
    lobbyState = await api(roomsPath);
  } catch (err) {
    container.replaceChildren(
      h(
        'div',
        { class: 'notice' },
        h('strong', { text: 'Chưa tải được dữ liệu Phòng luyện' }),
        h('p', { class: 'meta', text: err?.message || 'Vui lòng thử lại sau.' })
      )
    );
    return;
  }

  const access = lobbyState.access || {};
  const serverNowOffset = Number.isFinite(Number(lobbyState.serverNow)) ? Number(lobbyState.serverNow) - Date.now() : 0;
  const getServerNow = () => Date.now() + serverNowOffset;
  const allExams = Array.isArray(lobbyState.exams) ? lobbyState.exams : [];
  const attemptsByExam = lobbyState.attemptsByExam || {};
  const effectiveIsStaff = Boolean(access.isStaff && viewerRole !== 'student' && viewerRole !== 'parent');
  const effectiveCanViewClassResults = Boolean(
    effectiveIsStaff &&
      (scopedClassId
        ? canViewClassResults && access.canViewClassResults !== false
        : canViewClassResults || access.canViewClassResults)
  );

  // Nếu là cựu học sinh lớp 12 đã tốt nghiệp và không còn lớp active -> Khóa hoàn toàn
  if (access.isAlumni) {
    container.replaceChildren(
      h(
        'div',
        { class: 'mc-alumni-lock-card' },
        h('h2', { text: 'Khóa học của bạn đã hoàn thành' }),
        h('p', {
          class: 'meta',
          text: 'Khóa học lớp 12 của bạn đã hoàn thành. Kho đề luyện tập chỉ mở cho các khóa đang theo học.'
        })
      )
    );
    return;
  }

  const serverAllowedRooms = Array.isArray(access.allowedRooms) && access.allowedRooms.length
    ? access.allowedRooms
    : ['thptqg'];
  const classRoomScope =
    effectiveGrade === 10 ? ['thptqg']
    : effectiveGrade === 11 ? ['thptqg', 'tsa']
    : effectiveGrade === 12 ? ['thptqg', 'hsa', 'tsa']
    : null;
  const allowedRooms = classRoomScope
    ? serverAllowedRooms.filter((r) => classRoomScope.includes(r))
    : serverAllowedRooms;

  const matchesGradeScope = (ex, g) => {
    const gradeNum = Number(g);
    if (![10, 11, 12].includes(gradeNum)) return true;
    const t = String(ex?.examType || ex?.exam_type || '').toLowerCase();
    if (t === 'tsa') return gradeNum === 11 || gradeNum === 12;
    return (Number(ex?.targetGrade ?? ex?.target_grade) || 12) === gradeNum;
  };
  const isPortalExamVisible = (ex) => Boolean(ex && (effectiveIsStaff || ex.status === 'published'));

  const availableThptqgGrades = (() => {
    if (effectiveGrade) return [effectiveGrade];
    if (effectiveIsStaff) {
      if (access.isAdmin || access.isTeacher) return [12, 11, 10];
      const staffAllowed = [12, 11, 10].filter(
        (g) => access.manageablePools?.[`thptqg_${g}`] || (access.staffGrades || []).includes(g)
      );
      return staffAllowed.length ? staffAllowed : [12];
    }
    const active = (access.activeGrades || []).filter((g) => [10, 11, 12].includes(g));
    if (active.length) return [...active].sort((a, b) => b - a);
    return [12, 11, 10];
  })();

  const resolveThptqgMeta = (targetG) => {
    if (targetG === 10) {
      return {
        title: 'Phòng luyện Toán 10 – Theo form THPTQG',
        badge: 'THEO FORM THPTQG · MÔN TOÁN',
        subtitle: '90 phút · 22 câu hỏi (3 phần chuẩn Bộ GD&ĐT)'
      };
    }
    if (targetG === 11) {
      return {
        title: 'Phòng luyện Toán 11 – Theo form THPTQG',
        badge: 'THEO FORM THPTQG · MÔN TOÁN',
        subtitle: '90 phút · 22 câu hỏi (3 phần chuẩn Bộ GD&ĐT)'
      };
    }
    return {
      title: 'Phòng luyện THPTQG',
      badge: 'THPTQG · MÔN TOÁN',
      subtitle: '90 phút · 22 câu hỏi (3 phần chuẩn Bộ GD&ĐT)'
    };
  };

  const normalizedInitial = String(initialExamType || '').trim().toLowerCase();
  let viewingPastPool = normalizedInitial === 'past';
  let activeExamType =
    !viewingPastPool && normalizedInitial && allowedRooms.includes(normalizedInitial)
      ? normalizedInitial
      : null;

  let searchQuery = '';
  let sortMode = 'priority'; // 'priority' | 'newest' | 'popular'
  let bulkSelectMode = false;
  const selectedExamIds = new Set();
  const clearBulkSelection = ({ exitMode = false } = {}) => {
    selectedExamIds.clear();
    if (exitMode) bulkSelectMode = false;
  };
  let statusFilter = 'all'; // 'all' | 'unattempted' | 'attempted'
  let modeFilter = 'all'; // 'all' | 'full' | 'section'
  let sectionFilter = 'all'; // 'all' | 'part_1' | 'part_2' | 'part_3'
  let selectedResultsExam = null;
  let resultsTab = 'submitted'; // 'submitted' | 'missing'
  let resultsSearch = '';
  let resultsProctorFilter = 'all'; // 'all' | 'flagged' | 'auto_submitted'
  let resultsClassFilter = scopedClassId || '';
  let resultsFiltersOpen = false;
  const resultsCacheByKey = new Map();
  let viewingProctorLogs = false;
  let proctorReturnState = { activeExamType: null, viewingPastPool: false };
  let proctorClassFilter = scopedClassId || 'all';
  let proctorExamType = 'all';
  let proctorEventType = 'violations';
  let proctorHours = '168';
  let proctorSearch = '';
  let proctorOffset = 0;
  let proctorFiltersOpen = false;
  let proctorSearchDebounce = null;

  const parsedInitialGrade = Number(initialGradeFilter);
  let gradeFilter =
    effectiveGrade ||
    ([10, 11, 12].includes(parsedInitialGrade) && availableThptqgGrades.includes(parsedInitialGrade)
      ? parsedInitialGrade
      : availableThptqgGrades[0]) ||
    12;

  const reloadPortal = (extraOpts = {}) => {
    invalidateOpsPracticeStatsCache();
    return renderPracticeRoomsPortal({
      container,
      api,
      status,
      classGrade,
      classId: scopedClassId,
      className,
      viewerRole,
      canViewClassResults,
      initialExamType: viewingPastPool ? 'past' : activeExamType,
      initialGradeFilter: gradeFilter,
      onNavigateExamType,
      onOpenExamSolution,
      onOpenModal,
      onCloseModal,
      ...extraOpts
    });
  };

  // Khởi chạy bài thi (gọi POST /api/exams/:examId/start)
  async function launchExamAttempt(
    exam,
    {
      practiceMode = 'full',
      sectionKey = 'all',
      selectedCombination = null,
      isPreview = false,
      forceRestart = false
    } = {}
  ) {
    const shouldEnforceFullscreen = !isPreview && !effectiveIsStaff;
    const fullscreenPromise =
      shouldEnforceFullscreen && isFullscreenApiSupported()
        ? requestPracticeFullscreen()
        : null;

    const openOverlayForStarted = (startedPayload) => {
      mountExamTakingOverlay({
        initialAttempt: startedPayload,
        access,
        api,
        status,
        enforceFullscreen: shouldEnforceFullscreen,
        onSubmitted: (resultPayload, opts) => {
          mountResultReviewOverlay({
            resultData: resultPayload,
            access,
            api,
            status,
            showHsaSummaryFirst: opts?.showHsaSummaryFirst,
            onRetakeExam: () => reloadPortal({ autoOpenExamId: exam.id, autoOpenIsPreview: isPreview }),
            onCloseToLobby: () => reloadPortal()
          });
        },
        onExitLobby: () => reloadPortal(),
        onSwitchMode: () => reloadPortal({ autoOpenExamId: exam.id, autoOpenIsPreview: isPreview })
      });
    };

    try {
      status('Đang chuẩn bị phòng thi...', false, 'loading');
      const started = await api(`/api/exams/${exam.id}/start`, {
        method: 'POST',
        body: {
          practiceMode,
          sectionKey,
          selectedCombination,
          isPreview,
          forceRestart
        }
      });
      if (fullscreenPromise) {
        await fullscreenPromise.catch(() => false);
      }
      status('');
      openOverlayForStarted(started);
    } catch (err) {
      if (err?.status === 409 && err?.code === 'ATTEMPT_IN_PROGRESS_OTHER_MODE') {
        status('Đang chuyển sang phần thi bạn vừa chọn...', false, 'loading');
        try {
          const restarted = await api(`/api/exams/${exam.id}/start`, {
            method: 'POST',
            body: {
              practiceMode,
              sectionKey,
              selectedCombination,
              isPreview,
              forceRestart: true
            }
          });
          if (fullscreenPromise) {
            await fullscreenPromise.catch(() => false);
          }
          status('');
          openOverlayForStarted(restarted);
        } catch (retryErr) {
          if (shouldEnforceFullscreen) await exitPracticeFullscreen();
          status(retryErr?.message || 'Không thể chuyển phần thi.', true);
        }
        return;
      }
      if (shouldEnforceFullscreen) await exitPracticeFullscreen();
      status(err?.message || 'Không thể bắt đầu bài thi.', true);
    }
  }

  // Mở kết quả một lần làm bài (hoặc làm thử) trong lịch sử
  async function openAttemptResultById(exam, attemptId, { returnToClassResults = false, isPreview = false } = {}) {
    try {
      status('Đang tải kết quả & lời giải chi tiết...', false, 'loading');
      const resultData = await api(`/api/practice/exams/${exam.id}/attempts/${attemptId}`);
      status('');
      const retakePreview = Boolean(returnToClassResults || isPreview || resultData?.isPreview);
      mountResultReviewOverlay({
        resultData,
        access,
        api,
        status,
        showHsaSummaryFirst: false,
        onRetakeExam: () => openExamEntryFlow(exam, { isPreview: retakePreview }),
        onCloseToLobby: returnToClassResults ? () => renderLobby() : reloadPortal
      });
    } catch (err) {
      status(err?.message || 'Không tải được kết quả lần làm bài này.', true);
    }
  }

  function openExamClassResults(ex, { initialTab = 'submitted' } = {}) {
    if (!ex || !effectiveCanViewClassResults) return;
    clearBulkSelection({ exitMode: true });
    viewingProctorLogs = false;
    selectedResultsExam = ex;
    resultsTab = ['submitted', 'missing', 'staff_preview'].includes(initialTab) ? initialTab : 'submitted';
    resultsSearch = '';
    resultsProctorFilter = 'all';
    resultsClassFilter = scopedClassId || '';
    resultsFiltersOpen = false;
    resultsCacheByKey.clear();
    renderLobby();
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function openProctoringLogsView() {
    if (!effectiveCanViewClassResults) return;
    proctorReturnState = { activeExamType, viewingPastPool };
    selectedResultsExam = null;
    viewingProctorLogs = true;
    proctorClassFilter = scopedClassId || 'all';
    proctorExamType = !viewingPastPool && activeExamType ? activeExamType : 'all';
    proctorEventType = 'violations';
    proctorOffset = 0;
    proctorFiltersOpen = false;
    renderLobby();
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function openStudentAttemptDetailModal(ex, item) {
    const body = h('div', { class: 'ops-attempt-detail-modal mc-er-detail-modal' });
    const isSubmittedAttempt = item.status !== 'in_progress';
    const fsSummaryText =
      item.submissionReason === 'fullscreen_violation_limit'
        ? `Tự nộp (thoát ${item.fullscreenExitCount}/3 lần)`
        : item.fullscreenExitCount > 0
          ? `Thoát toàn màn hình ${item.fullscreenExitCount}/3 lần`
          : 'Không phát hiện vi phạm';

    const timeDisplay = item.timeSpentSeconds
      ? `${formatCompactDurationVi(item.timeSpentSeconds)} · ${formatCompactDateTimeVi(item.submittedAt || item.startedAt)}`
      : formatCompactDateTimeVi(item.submittedAt || item.startedAt);

    const detailGrid = h(
      'div',
      { class: 'ops-attempt-detail-grid' },
      h(
        'div',
        { class: 'ops-detail-box' },
        h('span', { text: 'Học sinh' }),
        h('strong', { text: item.studentCode ? `${item.studentName} · ${item.studentCode}` : item.studentName })
      ),
      h(
        'div',
        { class: 'ops-detail-box' },
        h('span', { text: 'Điểm số' }),
        h('strong', {
          text: isSubmittedAttempt ? `${item.score}/${item.maxScore}` : 'Đang làm bài'
        })
      ),
      h(
        'div',
        { class: 'ops-detail-box' },
        h('span', { text: isSubmittedAttempt ? 'Thời gian làm bài' : 'Thời điểm gần nhất' }),
        h('strong', { text: timeDisplay })
      ),
      h(
        'div',
        { class: 'ops-detail-box' },
        h('span', { text: 'Giám sát toàn màn hình' }),
        h('strong', { text: fsSummaryText })
      )
    );

    const timelineTitle = h('h4', { class: 'ops-detail-subtitle', text: 'Nhật ký toàn màn hình' });
    const timelineHost = h(
      'div',
      { class: 'ops-proctor-timeline' },
      h('p', { class: 'meta', text: 'Đang tải nhật ký...' })
    );

    let fallbackBackdrop = null;
    const closeModalSafe = () => {
      if (fallbackBackdrop) {
        fallbackBackdrop.remove();
        fallbackBackdrop = null;
      }
      if (typeof onCloseModal === 'function') onCloseModal();
    };

    const viewPaperBtn = isSubmittedAttempt
      ? h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-primary',
            onclick: () => {
              closeModalSafe();
              openAttemptResultById(ex, item.attemptId, { returnToClassResults: true });
            }
          },
          'Xem bài làm & đáp án'
        )
      : null;
    const closeFooterBtn = h(
      'button',
      {
        type: 'button',
        class: 'mc-btn mc-btn-outline',
        onclick: closeModalSafe
      },
      'Đóng'
    );
    const footer = h('div', { class: 'mc-modal-footer' }, closeFooterBtn, viewPaperBtn);
    body.append(detailGrid, timelineTitle, timelineHost, footer);

    if (typeof onOpenModal === 'function') {
      onOpenModal(`Chi tiết · ${formatExamTitleDisplay(ex.title)}`, body);
    } else {
      const closeBtn = h('button', {
        type: 'button',
        class: 'mc-modal-close',
        'aria-label': 'Đóng hộp thoại',
        onclick: closeModalSafe
      }, '×');
      fallbackBackdrop = h(
        'div',
        { class: 'mc-modal-backdrop', onclick: closeModalSafe },
        h(
          'div',
          { class: 'mc-modal-card', role: 'dialog', 'aria-modal': 'true', onclick: (e) => e.stopPropagation() },
          h('div', { class: 'mc-modal-header' }, h('h3', { text: `Chi tiết · ${formatExamTitleDisplay(ex.title)}` }), closeBtn),
          body
        )
      );
      document.body.append(fallbackBackdrop);
    }

    (async () => {
      try {
        const res = await api(`/api/practice/attempts/${encodeURIComponent(item.attemptId)}/proctor-events`);
        const events = Array.isArray(res?.events) ? res.events : [];
        if (!events.length) {
          timelineHost.replaceChildren(
            h('p', { class: 'meta', text: 'Không ghi nhận vi phạm hoặc thoát toàn màn hình.' })
          );
          return;
        }
        const labelMap = {
          fullscreen_enter: { label: 'Vào toàn màn hình', cls: 'is-enter' },
          fullscreen_exit_warning: { label: 'Thoát toàn màn hình', cls: 'is-warning' },
          fullscreen_return: { label: 'Quay lại bài làm', cls: 'is-return' },
          fullscreen_auto_submit: { label: 'Tự động nộp bài', cls: 'is-autosubmit' },
          fullscreen_unsupported_fallback: { label: 'Chế độ tương thích', cls: 'is-fallback' }
        };
        timelineHost.replaceChildren(
          ...events.map((ev) => {
            const meta = labelMap[ev.eventType] || { label: ev.eventType || 'Sự kiện', cls: 'is-fallback' };
            const countText =
              ev.eventType === 'fullscreen_exit_warning' || ev.eventType === 'fullscreen_auto_submit'
                ? `${ev.warningCount}/${ev.maxWarnings}`
                : '';
            return h(
              'div',
              { class: 'ops-proctor-timeline-item' },
              h(
                'div',
                { class: 'ops-timeline-left' },
                h('span', { class: `ops-proctor-badge ${meta.cls}`, text: countText ? `${meta.label} (${countText})` : meta.label }),
                ev.detail ? h('span', { class: 'meta', text: ev.detail }) : null
              ),
              h(
                'div',
                { class: 'ops-timeline-right' },
                h('strong', { text: formatCompactDateTimeVi(ev.createdAt) }),
                ev.questionNumber ? h('span', { class: 'meta', text: `Câu ${ev.questionNumber}` }) : null
              )
            );
          })
        );
      } catch (err) {
        timelineHost.replaceChildren(
          h('p', { class: 'form-error', text: err?.message || 'Không tải được nhật ký toàn màn hình.' })
        );
      }
    })();
  }

  function openExamHistoryModal(ex, historyList, { isPreview = false } = {}) {
    const list = [...(Array.isArray(historyList) ? historyList : [])].reverse();
    const eType = String(ex?.examType || 'thptqg').toLowerCase();
    const titleId = `mc-exam-history-title-${Date.now()}`;

    const cleanupAndClose = () => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cleanupAndClose();
      }
    };

    const closeBtn = h(
      'button',
      {
        type: 'button',
        class: 'mc-modal-close',
        'aria-label': 'Đóng hộp thoại',
        onclick: cleanupAndClose
      },
      '×'
    );

    const historyBody =
      list.length > 0
        ? h(
            'div',
            { class: 'mc-history-list mc-history-modal-list' },
            ...list.map((hItem, idx) => {
              const attemptNo = hItem?.attemptNo ?? list.length - idx;
              const rawWhen = hItem?.submittedAt || hItem?.completedAt || hItem?.createdAt || '';
              const formattedWhen = rawWhen && typeof formatDateTimeVi === 'function' ? formatDateTimeVi(rawWhen) : '';
              const metaParts = [`Thời gian: ${formatTimeSpentVi(hItem?.timeSpentSeconds || 0)}`];
              if (hItem?.practiceMode === 'section' && hItem?.sectionKey && hItem.sectionKey !== 'all') {
                const secLabel = hItem.sectionKey === 'part_1' ? 'Phần 1' : hItem.sectionKey === 'part_2' ? 'Phần 2' : 'Phần 3';
                metaParts.unshift(secLabel);
              }
              if (formattedWhen && formattedWhen !== '—' && formattedWhen !== '-') {
                metaParts.push(formattedWhen);
              }
              return h(
                'div',
                { class: 'mc-history-row' },
                h(
                  'div',
                  { class: 'mc-history-info' },
                  h(
                    'div',
                    { class: 'mc-history-main' },
                    h('span', { class: 'mc-history-badge', text: isPreview ? `Làm thử lần ${attemptNo}` : `Lần ${attemptNo}` }),
                    h('strong', { class: 'mc-history-score', text: `${hItem?.score ?? 0}/${hItem?.max ?? 0} điểm` })
                  ),
                  h('span', {
                    class: 'mc-history-meta',
                    text: metaParts.join(' · ')
                  })
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: `mc-history-view-btn is-${eType}`,
                    onclick: () => {
                      cleanupAndClose();
                      openAttemptResultById(ex, hItem.attemptId, { isPreview });
                    }
                  },
                  'Xem lời giải'
                )
              );
            })
          )
        : h('p', {
            class: 'mc-modal-sub',
            text: isPreview ? 'Chưa có lượt làm thử nào được lưu cho đề này.' : 'Chưa có lượt làm bài nào được lưu cho đề này.'
          });

    const card = h(
      'div',
      {
        class: 'mc-modal-card mc-exam-history-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        onclick: (e) => e.stopPropagation()
      },
      h(
        'div',
        { class: 'mc-modal-header' },
        h(
          'div',
          { class: 'mc-exam-choice-heading' },
          h('h3', {
            id: titleId,
            text: formatExamTitleDisplay(ex?.title) || (isPreview ? 'Lịch sử làm thử' : 'Lịch sử làm bài')
          })
        ),
        closeBtn
      ),
      h('p', {
        class: 'mc-modal-sub',
        text: isPreview
          ? `Tổng cộng ${list.length} lần làm thử · Chọn một lần để xem lại điểm số & lời giải chi tiết:`
          : `Tổng cộng ${list.length} lần hoàn thành · Chọn một lần làm bài để xem lại điểm số & lời giải chi tiết:`
      }),
      historyBody,
      h(
        'div',
        { class: 'mc-history-modal-footer' },
        h(
          'button',
          {
            type: 'button',
            class: `mc-btn mc-btn-primary is-${eType}`,
            onclick: () => {
              cleanupAndClose();
              openExamEntryFlow(ex, { isPreview });
            }
          },
          isPreview ? 'Làm thử lại đề' : 'Làm lại đề'
        )
      )
    );

    const backdrop = h(
      'div',
      {
        class: 'mc-modal-backdrop',
        onclick: cleanupAndClose
      },
      card
    );

    document.addEventListener('keydown', onKeyDown);
    document.body.append(backdrop);
    closeBtn.focus();
  }

  function openExamActionChoiceModal(ex) {
    const att = attemptsByExam[ex.id] || { inProgressAttempt: null, history: [], previewInProgressAttempt: null, previewHistory: [] };
    const inProg = att.inProgressAttempt;
    const history = att.history || [];
    const previewInProg = att.previewInProgressAttempt || null;
    const previewHistory = att.previewHistory || [];
    const eType = String(ex.examType || 'thptqg').toLowerCase();
    const titleId = `mc-exam-choice-title-${Date.now()}`;

    const cleanupAndClose = () => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cleanupAndClose();
      }
    };

    const closeBtn = h('button', {
      type: 'button',
      class: 'mc-modal-close',
      'aria-label': 'Đóng hộp thoại',
      onclick: cleanupAndClose
    }, '×');

    const doExamLabel = inProg
      ? '1. Tiếp tục làm đề'
      : history.length > 0
        ? '1. Làm lại đề'
        : '1. Làm đề';

    const solSummary = 'Mở trang video bài chữa & file tài liệu lời giải';

    const playIcon = h('span', { class: `mc-exam-choice-icon is-${eType}`, 'aria-hidden': 'true' });
    playIcon.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg>';

    const bookIcon = h('span', { class: `mc-exam-choice-icon is-sol-${eType}`, 'aria-hidden': 'true' });
    bookIcon.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>';

    const historyIcon = h('span', { class: `mc-exam-choice-icon is-hist-${eType}`, 'aria-hidden': 'true' });
    historyIcon.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>';

    const showClassResultsBtn = Boolean(effectiveCanViewClassResults && !viewingPastPool);
    const nowRef = getServerNow();
    const isClosedForStudent = Boolean(
      !showClassResultsBtn && ex.status === 'published' && ex.scheduledClosesAt && nowRef >= ex.scheduledClosesAt
    );
    const classResultsChoiceBtn = showClassResultsBtn
      ? h(
          'button',
          {
            type: 'button',
            class: `mc-exam-choice-card-btn is-primary is-${eType}`,
            onclick: () => {
              cleanupAndClose();
              openExamClassResults(ex);
            }
          },
          historyIcon,
          h(
            'span',
            { class: 'mc-exam-choice-copy' },
            h('strong', { class: 'mc-exam-choice-title', text: '1. Kết quả học sinh' }),
            h('span', {
              class: 'mc-exam-choice-sub',
              text: 'Xem điểm số học sinh, lượt làm thử của Ban điều hành và giám sát toàn màn hình'
            })
          )
        )
      : null;

    const doExamBtn = h(
      'button',
      {
        type: 'button',
        disabled: isClosedForStudent,
        class: `mc-exam-choice-card-btn ${showClassResultsBtn || isClosedForStudent ? 'is-secondary' : 'is-primary'} is-${eType}`,
        onclick: () => {
          if (isClosedForStudent) return;
          cleanupAndClose();
          openExamEntryFlow(ex, { isPreview: showClassResultsBtn });
        }
      },
      playIcon,
      h(
        'span',
        { class: 'mc-exam-choice-copy' },
        h('strong', {
          class: 'mc-exam-choice-title',
          text: isClosedForStudent
            ? '1. Đề đã đóng'
            : showClassResultsBtn
              ? (previewInProg ? '3. Tiếp tục làm thử đề' : '3. Làm thử đề')
              : doExamLabel
        }),
        h('span', {
          class: 'mc-exam-choice-sub',
          text: isClosedForStudent
            ? `Đề đã đóng lúc ${formatScheduleShortVi(ex.scheduledClosesAt)} · Bạn vẫn có thể xem chữa đề và lịch sử làm bài`
            : `${ex.questionCount || 0} câu · ${ex.durationMinutes || 90} phút · Bấm giờ thi trực tuyến`
        })
      )
    );

    const viewSolutionBtn = h(
      'button',
      {
        type: 'button',
        class: `mc-exam-choice-card-btn is-secondary is-${eType}`,
        onclick: () => {
          cleanupAndClose();
          if (typeof onOpenExamSolution === 'function') {
            onOpenExamSolution(ex);
          } else {
            openExamEntryFlow(ex, { isPreview: false });
          }
        }
      },
      bookIcon,
      h(
        'span',
        { class: 'mc-exam-choice-copy' },
        h('strong', { class: 'mc-exam-choice-title', text: '2. Xem chữa đề' }),
        h('span', { class: 'mc-exam-choice-sub', text: solSummary })
      )
    );

    const previewHistoryIcon = h('span', { class: `mc-exam-choice-icon is-hist-${eType}`, 'aria-hidden': 'true' });
    previewHistoryIcon.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>';

    const staffPreviewHistoryBtn =
      showClassResultsBtn && previewHistory.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: `mc-exam-choice-card-btn is-secondary is-history is-${eType}`,
              onclick: () => {
                cleanupAndClose();
                openExamHistoryModal(ex, previewHistory, { isPreview: true });
              }
            },
            previewHistoryIcon,
            h(
              'span',
              { class: 'mc-exam-choice-copy' },
              h('strong', { class: 'mc-exam-choice-title', text: '4. Lịch sử làm thử' }),
              h('span', {
                class: 'mc-exam-choice-sub',
                text: `${previewHistory.length} lần làm thử · Xem lại điểm số & lời giải chi tiết`
              })
            )
          )
        : null;

    const historyBtn =
      !showClassResultsBtn && history.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: `mc-exam-choice-card-btn is-secondary is-history is-${eType}`,
              onclick: () => {
                cleanupAndClose();
                openExamHistoryModal(ex, history);
              }
            },
            historyIcon,
            h(
              'span',
              { class: 'mc-exam-choice-copy' },
              h('strong', { class: 'mc-exam-choice-title', text: '3. Lịch sử làm bài' }),
              h('span', {
                class: 'mc-exam-choice-sub',
                text: `${history.length} lần hoàn thành · Xem lại điểm số & lời giải từng lần`
              })
            )
          )
        : null;

    const card = h(
      'div',
      {
        class: 'mc-modal-card mc-exam-choice-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        onclick: (e) => e.stopPropagation()
      },
      h(
        'div',
        { class: 'mc-modal-header' },
        h(
          'div',
          { class: 'mc-exam-choice-heading' },
          h('h3', { id: titleId, text: formatExamTitleDisplay(ex.title) || 'Chọn thao tác với đề' })
        ),
        closeBtn
      ),
      h('p', { class: 'mc-modal-sub', text: 'Chọn thao tác với đề luyện này:' }),
      h(
        'div',
        { class: 'mc-exam-choice-list' },
        ...(showClassResultsBtn
          ? [classResultsChoiceBtn, viewSolutionBtn, doExamBtn, staffPreviewHistoryBtn]
          : [doExamBtn, viewSolutionBtn, historyBtn])
      )
    );

    const backdrop = h(
      'div',
      {
        class: 'mc-modal-backdrop',
        onclick: cleanupAndClose
      },
      card
    );

    document.addEventListener('keydown', onKeyDown);
    document.body.append(backdrop);
    (classResultsChoiceBtn || doExamBtn).focus();
  }

  // Luồng chọn chế độ thi trước khi vào Phòng thi (THPTQG vào thẳng; HSA chọn Cả đề / Từng phần + Tổ hợp Q01-Q10; TSA chọn Phần 1/2/3 hoặc Cả đề)
  function openExamEntryFlow(exam, { isPreview = false } = {}) {
    const eType = String(exam.examType || 'thptqg').toLowerCase();
    const attInfo = attemptsByExam[exam.id];
    const inProg = isPreview ? attInfo?.previewInProgressAttempt || null : attInfo?.inProgressAttempt || null;

    if (eType === 'thptqg') {
      if (inProg) {
        launchExamAttempt(exam, {
          practiceMode: inProg.practiceMode,
          sectionKey: inProg.sectionKey,
          selectedCombination: inProg.selectedCombination,
          isPreview
        });
        return;
      }
      launchExamAttempt(exam, { practiceMode: 'full', sectionKey: 'all', isPreview });
      return;
    }

    const backdrop = h('div', { class: 'mc-modal-backdrop mc-practice-entry-backdrop' });

    if (eType === 'tsa') {
      // Hộp thoại Thông tin bài thi chuẩn 9Study TSA
      const partMetaList = [
        {
          key: 'part_1',
          title: '1. TSA – Phần thi Tư duy Toán học',
          dur: 60,
          count: exam.sectionCounts?.part_1 || 0
        },
        {
          key: 'part_2',
          title: '2. TSA – Phần thi Đọc hiểu',
          dur: 30,
          count: exam.sectionCounts?.part_2 || 0
        },
        {
          key: 'part_3',
          title: '3. TSA – Phần thi Giải quyết vấn đề',
          dur: 60,
          count: exam.sectionCounts?.part_3 || 0
        }
      ];

      const modalCard = createPracticeEntryModal([
        h('div', { class: 'mc-tsa-9s-modal-logo', text: 'TSA' }),
        h('div', { class: 'mc-tsa-9s-modal-subtitle', text: 'KỲ THI ĐÁNH GIÁ TƯ DUY' }),
        h('h3', { class: 'mc-tsa-9s-modal-heading', text: 'Thông tin bài thi' }),
        h(
          'div',
          { class: 'mc-tsa-9s-meta-table' },
          h(
            'div',
            { class: 'mc-tsa-9s-meta-row' },
            h('span', { text: 'Họ tên' }),
            h('strong', { text: access?.displayName || 'Học sinh' })
          ),
          h(
            'div',
            { class: 'mc-tsa-9s-meta-row' },
            h('span', { text: 'Ngày sinh' }),
            h('strong', { text: access?.birthDate || access?.studentCode || '04/06/2008' })
          ),
          h(
            'div',
            { class: 'mc-tsa-9s-meta-row' },
            h('span', { text: 'Môn thi' }),
            h('strong', { text: formatExamTitleDisplay(exam.title) || 'Đề thi Đánh giá tư duy TSA' })
          ),
          h(
            'div',
            { class: 'mc-tsa-9s-meta-row' },
            h('span', { text: 'Phần thi' }),
            h('strong', { text: 'TSA - Đánh giá tư duy (3 phần)' })
          ),
          h(
            'div',
            { class: 'mc-tsa-9s-meta-row' },
            h('span', { text: 'Thời gian' }),
            h('strong', { text: `${exam.durationMinutes || 150} phút` })
          )
        ),
        h('h4', { class: 'mc-tsa-9s-sec-heading', text: 'Chọn phần thi' }),
        h(
          'div',
          { class: 'mc-tsa-9s-sec-list' },
          ...partMetaList.map((pm) => {
            const isSecInProg =
              inProg && inProg.practiceMode === 'section' && (inProg.sectionKey || 'all') === pm.key;
            return h(
              'div',
              { class: 'mc-tsa-9s-sec-item is-active' },
              h('div', { class: 'mc-tsa-9s-sec-title', text: pm.title }),
              h(
                'div',
                { class: 'mc-tsa-9s-sec-bottom' },
                h('span', { class: 'mc-tsa-9s-sec-dur', text: `Thời gian: ${pm.dur} phút` }),
                h(
                  'div',
                  { class: 'mc-tsa-9s-sec-actions' },
                  h('span', {
                    class: 'mc-tsa-9s-sec-status',
                    text: isSecInProg ? 'Đang làm dở' : 'Chưa thi'
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'mc-tsa-9s-sec-btn is-red',
                      disabled: pm.count === 0 && exam.rawQuestionCount > 0,
                      onclick: () => {
                        backdrop.remove();
                        launchExamAttempt(exam, {
                          practiceMode: 'section',
                          sectionKey: pm.key,
                          isPreview,
                          forceRestart: Boolean(inProg && !isSecInProg)
                        });
                      }
                    },
                    isSecInProg ? 'Tiếp tục phần này' : 'Làm phần này'
                  )
                )
              )
            );
          })
        )
      ], [
        h(
          'button',
          {
            type: 'button',
            class: 'mc-tsa-9s-full-btn',
            onclick: () => {
              const isFullInProg = inProg && inProg.practiceMode === 'full';
              backdrop.remove();
              launchExamAttempt(exam, {
                practiceMode: 'full',
                sectionKey: 'all',
                isPreview,
                forceRestart: Boolean(inProg && !isFullInProg)
              });
            }
          },
          inProg && inProg.practiceMode === 'full'
            ? 'Tiếp tục cả đề 3 phần (150 phút · 100 câu)'
            : 'Thi cả đề 3 phần (150 phút · 100 câu)'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-tsa-9s-home-link',
            onclick: () => backdrop.remove()
          },
          'Đóng'
        )
      ]);
      backdrop.append(modalCard);
      document.body.append(backdrop);
      return;
    }

    // Hộp thoại chọn Phần thi chuẩn 9Study HSA (Tổ hợp Phần 3 được chọn trên màn hình 9Study HSA khi vào Phần 3)
    const hsaParts = [
      {
        key: 'part_1',
        title: 'Phần 1: Tư duy Định lượng',
        meta: '75 phút · 50 câu hỏi · 50 điểm'
      },
      {
        key: 'part_2',
        title: 'Phần 2: Ngôn ngữ - Văn học (Tư duy Định tính)',
        meta: '60 phút · 50 câu hỏi · 50 điểm'
      },
      {
        key: 'part_3',
        title: 'Phần 3: Khoa học (Tự chọn Q01–Q10) hoặc Tiếng Anh',
        meta: '60 phút · 50 câu hỏi · 50 điểm'
      }
    ];

    const modalCard = createPracticeEntryModal([
      h(
        'div',
        { class: 'mc-hsa-9s-logo-blocks is-compact', 'aria-hidden': 'true' },
        h('span', { class: 'mc-hsa-9s-logo-block is-h', text: 'H' }),
        h('span', { class: 'mc-hsa-9s-logo-block is-s', text: 'S' }),
        h('span', { class: 'mc-hsa-9s-logo-block is-a', text: 'A' })
      ),
      h('div', { class: 'mc-tsa-9s-modal-subtitle', text: 'KỲ THI ĐÁNH GIÁ NĂNG LỰC' }),
      h('h3', { class: 'mc-tsa-9s-modal-heading', text: formatExamTitleDisplay(exam.title) || 'Đề thi thử HSA' }),
      h('h4', { class: 'mc-tsa-9s-sec-heading', text: 'Chọn hình thức làm bài' }),
      h(
        'div',
        { class: 'mc-tsa-9s-sec-list' },
        ...hsaParts.map((hp) => {
          const isSecInProg =
            inProg && inProg.practiceMode === 'section' && (inProg.sectionKey || 'all') === hp.key;
          return h(
            'div',
            { class: 'mc-tsa-9s-sec-item is-active' },
            h('div', { class: 'mc-tsa-9s-sec-title', text: hp.title }),
            h(
              'div',
              { class: 'mc-tsa-9s-sec-bottom' },
              h('span', { class: 'mc-tsa-9s-sec-dur', text: hp.meta }),
              h(
                'div',
                { class: 'mc-tsa-9s-sec-actions' },
                isSecInProg
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'mc-tsa-9s-sec-btn is-disabled',
                        onclick: () => {
                          backdrop.remove();
                          launchExamAttempt(exam, {
                            practiceMode: 'section',
                            sectionKey: hp.key,
                            selectedCombination: 'Q01',
                            isPreview,
                            forceRestart: true
                          });
                        }
                      },
                      hp.key === 'part_3' ? 'Chọn lại tổ hợp' : 'Làm mới'
                    )
                  : null,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'mc-tsa-9s-sec-btn is-green',
                    onclick: () => {
                      backdrop.remove();
                      launchExamAttempt(exam, {
                        practiceMode: 'section',
                        sectionKey: hp.key,
                        selectedCombination: isSecInProg ? inProg.selectedCombination || 'Q01' : 'Q01',
                        isPreview,
                        forceRestart: Boolean(inProg && !isSecInProg)
                      });
                    }
                  },
                  isSecInProg ? 'Tiếp tục phần này' : 'Làm phần này'
                )
              )
            )
          );
        })
      )
    ], [
      h(
        'button',
        {
          type: 'button',
          class: 'mc-tsa-9s-full-btn is-green',
          onclick: () => {
            const isFullInProg = inProg && inProg.practiceMode === 'full';
            backdrop.remove();
            launchExamAttempt(exam, {
              practiceMode: 'full',
              sectionKey: 'all',
              selectedCombination: isFullInProg ? inProg.selectedCombination || 'Q01' : 'Q01',
              isPreview,
              forceRestart: Boolean(inProg && !isFullInProg)
            });
          }
        },
        inProg && inProg.practiceMode === 'full'
          ? 'Tiếp tục cả đề 3 phần (195 phút · 150 câu)'
          : 'Thi cả đề 3 phần (195 phút · 150 câu)'
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mc-tsa-9s-home-link is-green',
          onclick: () => backdrop.remove()
        },
        'Đóng'
      )
    ], 'is-hsa-entry');
    backdrop.append(modalCard);
    document.body.append(backdrop);
  }

  // Mở trình chỉnh sửa đề thi (cho Giáo viên / Trợ giảng / Admin)
  async function openExistingExamInEditor(examIdToEdit, focusOpts = {}) {
    try {
      status('Đang tải dữ liệu đề thi...', false, 'loading');
      const detail = await api(`/api/admin/practice/exams/${examIdToEdit}`);
      status('');
      openWordExamUploadWorkspace({
        initialExam: detail.exam,
        initialOpenReports: Array.isArray(detail.openReports) ? detail.openReports : [],
        focusQuestionId: focusOpts.focusQuestionId || null,
        focusQuestionCode: focusOpts.focusQuestionCode || null,
        focusQuestionOrder: focusOpts.focusQuestionOrder || null,
        onReportsUpdated: () => reloadPortal(),
        defaultExamType: detail.exam?.exam_type || activeExamType || 'thptqg',
        access,
        api,
        status,
        onSaved: reloadPortal,
        onStartPreview: (idToPreview) => {
          const found = allExams.find((x) => x.id === idToPreview) || {
            id: idToPreview,
            title: detail.exam?.title || 'Đề làm thử',
            examType: detail.exam?.exam_type || activeExamType || 'thptqg'
          };
          openExamEntryFlow(found, { isPreview: true });
        }
      });
    } catch (err) {
      status(err?.message || 'Không tải được chi tiết đề thi.', true);
    }
  }

  function openBulkWordExamUploadModal({
    defaultExamType = 'thptqg',
    defaultTargetGrade = 12,
    access: modalAccess,
    api: modalApi,
    status: modalStatus,
    onSaved
  }) {
    const backdrop = h('div', { class: 'mc-modal-backdrop' });
    const bodyBox = h('div', { class: 'mc-modal-body' });
    const footerBox = h('div', { class: 'mc-modal-footer' });

    const defaultDuration = { thptqg: 90, hsa: 195, tsa: 150 };
    let selectedExamType = String(defaultExamType || 'thptqg').toLowerCase();
    if (!defaultDuration[selectedExamType]) selectedExamType = 'thptqg';
    let selectedGrade = [10, 11, 12].includes(Number(defaultTargetGrade)) ? Number(defaultTargetGrade) : 12;
    let allowPartialStructure = true;
    let bulkScheduledOpenValue = '';
    let bulkScheduledCloseValue = '';
    let queue = [];
    let lastRawFiles = [];
    let parsing = false;
    let publishing = false;
    let stopping = false;
    let noticeText = '';
    let noticeIsError = false;
    let parseController = null;
    let parseStopMode = null; // null | 'pause' | 'close'
    let parseProgress = { current: 0, total: 0, fileName: '' };
    let publishController = null;
    let publishStopMode = null; // null | 'pause' | 'close'
    let publishProgress = { okCount: 0, totalTargets: 0, currentTitle: '' };
    let activeConfirmDialog = null;

    const onBulkBeforeUnload = (e) => {
      if (!parsing && !publishing) return;
      e.preventDefault();
      e.returnValue = '';
    };

    const destroyModal = () => {
      activeConfirmDialog?.close?.();
      activeConfirmDialog = null;
      window.removeEventListener('beforeunload', onBulkBeforeUnload);
      document.removeEventListener('keydown', onModalKeyDown);
      backdrop.remove();
    };

    const onModalKeyDown = (event) => {
      if (event.key === 'Escape' && !activeConfirmDialog) {
        event.preventDefault();
        requestCloseModal();
      }
    };

    window.addEventListener('beforeunload', onBulkBeforeUnload);
    document.addEventListener('keydown', onModalKeyDown);

    function requestCloseModal() {
      if (stopping) return;
      if (activeConfirmDialog) return;

      if (parsing) {
        activeConfirmDialog = openUploadInterruptConfirmModal({
          title: 'Dừng đọc tệp & đóng cửa sổ?',
          subtitle: `Hệ thống đang phân tích bộ đề ${parseProgress.current || 1}/${parseProgress.total || 1}${parseProgress.fileName ? ` (${parseProgress.fileName})` : ''}.`,
          detailLines: [
            'Quá trình đọc tệp mới diễn ra trên máy tính của bạn, chưa có dữ liệu nào được lưu lên hệ thống.',
            'Bạn có thể giữ lại các bộ đề đã đọc xong hoặc dừng và đóng cửa sổ ngay.'
          ],
          stayLabel: 'Tiếp tục đọc',
          pauseLabel: 'Dừng đọc (giữ đề đã đọc)',
          closeLabel: 'Dừng & Đóng',
          onStay: () => {
            activeConfirmDialog = null;
          },
          onPause: () => {
            activeConfirmDialog = null;
            if (!parsing) return;
            parseStopMode = 'pause';
            stopping = true;
            noticeText = 'Đang dừng phân tích tệp...';
            noticeIsError = false;
            try { parseController?.abort(); } catch {}
            render();
          },
          onConfirmClose: () => {
            activeConfirmDialog = null;
            if (!parsing) {
              destroyModal();
              return;
            }
            parseStopMode = 'close';
            stopping = true;
            try { parseController?.abort(); } catch {}
            destroyModal();
          }
        });
        return;
      }

      if (publishing) {
        activeConfirmDialog = openUploadInterruptConfirmModal({
          title: 'Đang phát hành bộ đề lên hệ thống',
          subtitle: `Đã phát hành ${publishProgress.okCount}/${publishProgress.totalTargets} bộ đề${publishProgress.currentTitle ? ` · Đang tải "${publishProgress.currentTitle}"` : ''}.`,
          detailLines: [
            `Các bộ đề đã phát hành xong (${publishProgress.okCount} bộ đề) được giữ nguyên an toàn trong Phòng luyện.`,
            'Bộ đề đang tải dở sẽ được dừng và tự động dọn sạch tệp tạm trên Google Drive (hoặc hoàn tất nốt nếu đang ở bước lưu chỉ mục cuối), không để lại đề lỗi.',
            'Các bộ đề còn lại trong hàng chờ sẽ ngừng tải lên.'
          ],
          stayLabel: 'Tiếp tục đăng tải',
          pauseLabel: 'Dừng tải (giữ cửa sổ)',
          closeLabel: 'Dừng & Đóng',
          onStay: () => {
            activeConfirmDialog = null;
          },
          onPause: () => {
            activeConfirmDialog = null;
            if (!publishing) return;
            publishStopMode = 'pause';
            stopping = true;
            noticeText = 'Đang dừng đăng tải và dọn tệp tạm của bộ đề đang xử lý...';
            noticeIsError = false;
            try { publishController?.abort(); } catch {}
            render();
          },
          onConfirmClose: () => {
            activeConfirmDialog = null;
            if (!publishing) {
              destroyModal();
              return;
            }
            publishStopMode = 'close';
            stopping = true;
            noticeText = 'Đang dừng an toàn và dọn tệp tạm trước khi đóng cửa sổ...';
            noticeIsError = false;
            try { publishController?.abort(); } catch {}
            render();
          }
        });
        return;
      }

      const unpublishedCount = queue.filter((item) => item.state === 'pending' || item.state === 'error').length;
      const publishedCount = queue.filter((item) => item.state === 'published').length;
      if (unpublishedCount > 0) {
        activeConfirmDialog = openUploadInterruptConfirmModal({
          title: 'Đóng danh sách đề chưa phát hành?',
          subtitle: publishedCount > 0
            ? `Đã phát hành ${publishedCount} bộ đề (đã lưu an toàn). Còn ${unpublishedCount} bộ đề trong danh sách chờ chưa phát hành.`
            : `Có ${unpublishedCount} bộ đề đã phân tích xong nhưng chưa bấm Phát hành.`,
          detailLines: [
            'Nếu đóng ngay lúc này, các bộ đề chưa phát hành trong hàng chờ sẽ bị hủy và cần chọn lại tệp nếu muốn đăng sau.'
          ],
          stayLabel: 'Ở lại phát hành',
          closeLabel: 'Đóng & Hủy hàng chờ',
          onStay: () => {
            activeConfirmDialog = null;
          },
          onConfirmClose: () => {
            activeConfirmDialog = null;
            destroyModal();
          }
        });
        return;
      }

      destroyModal();
    }

    const closeBtn = h('button', {
      type: 'button',
      class: 'mc-modal-close',
      'aria-label': 'Đóng hộp thoại',
      onclick: requestCloseModal,
      text: '×'
    });

    const allowDirectPdf = selectedExamType === 'hsa' || selectedExamType === 'tsa';
    const bulkFilesInput = h('input', {
      type: 'file',
      'data-bulk-files': '1',
      accept:
        allowDirectPdf
          ? '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      multiple: true,
      hidden: true,
      onchange: (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleBulkFilesSelected(files);
      }
    });
    const bulkDirInput = h('input', {
      type: 'file',
      'data-bulk-dir': '1',
      webkitdirectory: true,
      multiple: true,
      hidden: true,
      onchange: (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleBulkFilesSelected(files);
      }
    });

    const card = h(
      'div',
      { class: 'mc-modal-card mc-modal-lg mc-bulk-upload-modal', onclick: (e) => e.stopPropagation() },
      h(
        'div',
        { class: 'mc-modal-header' },
        h('h3', {
          text:
            allowDirectPdf
              ? `Đăng tải nhiều đề ${selectedExamType.toUpperCase()} (Bộ đề full PDF / Cặp PDF / Word .docx)`
              : `Đăng tải nhiều đề ${selectedExamType.toUpperCase()} (Word .docx)`
        }),
        closeBtn
      ),
      bulkFilesInput,
      bulkDirInput,
      bodyBox,
      footerBox
    );
    backdrop.append(card);
    backdrop.onclick = requestCloseModal;
    document.body.append(backdrop);

    const isItemPublishable = (item) =>
      Boolean(
        item &&
        item.questions.length > 0 &&
        !item.parseErrors.length &&
        !item.missingImages.size &&
        (item.structure.valid || allowPartialStructure)
      );

    async function handleBulkFilesSelected(rawFiles) {
      if (!rawFiles.length || parsing || publishing) return;
      lastRawFiles = Array.from(rawFiles);
      parsing = true;
      stopping = false;
      parseStopMode = null;
      parseController = new AbortController();
      parseProgress = { current: 0, total: rawFiles.length, fileName: '' };
      noticeText = `Đang đọc ${rawFiles.length} tệp theo phương thức ${selectedExamType.toUpperCase()}...`;
      noticeIsError = false;
      queue = [];
      render();

      try {
        const grouped = groupBulkExamSourceFiles(rawFiles, { allowPdf: allowDirectPdf });
        const ignoredCount = Number(grouped.ignoredCount || 0);
        const activeGroups =
          allowDirectPdf
            ? grouped.groups
            : grouped.groups.filter((g) => g.kind !== 'pdf');
        if (!activeGroups.length) {
          noticeText =
            allowDirectPdf
              ? 'Không tìm thấy tệp đề PDF (.pdf) hoặc Word (.docx) hợp lệ nào trong danh sách đã chọn.'
              : 'Không tìm thấy tệp Word (.docx) hợp lệ nào trong danh sách đã chọn.';
          noticeIsError = true;
          return;
        }

        const built = [];
        let abortedParsing = false;
        for (let i = 0; i < activeGroups.length; i++) {
          if (parseController.signal.aborted || !backdrop.isConnected) {
            abortedParsing = true;
            break;
          }
          const g = activeGroups[i];
          const isPdfGroup = g.kind === 'pdf';
          const sourceFiles = isPdfGroup ? g.pdfFiles : g.docxFiles;
          const primaryFile = sourceFiles[0];
          parseProgress = { current: i + 1, total: activeGroups.length, fileName: primaryFile.name };
          noticeText = `Đang phân tích đề ${i + 1}/${activeGroups.length}: ${primaryFile.name}...`;
          render();
          try {
            const parsed = isPdfGroup
              ? await parseHsaPdfExamFiles(sourceFiles, {
                  expectedExamType: selectedExamType,
                  signal: parseController.signal
                })
              : await parseWordExamFiles(sourceFiles, { expectedExamType: selectedExamType });
            if (parseController.signal.aborted || !backdrop.isConnected) {
              abortedParsing = true;
              break;
            }
            const declaredType = parsed.hasExamTypeCommand ? parsed.meta?.examType : null;
            const methodMismatchError =
              declaredType && declaredType !== selectedExamType
                ? `Tệp khai báo [KỲ THI] ${declaredType.toUpperCase()}, không thuộc phương thức đang chọn (${selectedExamType.toUpperCase()}). Mỗi đợt chỉ đăng tải các bộ đề cùng 1 phương thức.`
                : null;
            const itemType = selectedExamType;
            const rawCode = String(parsed.meta?.examCode || (g.orderNum && g.orderNum < 1000 ? String(g.orderNum).padStart(2, '0') : String(i + 1).padStart(2, '0')));
            const fallbackBase = g.folderHint && extractBulkExamNumber(g.folderHint) != null
              ? g.folderHint
              : primaryFile.name.replace(/\.(?:docx|pdf)$/i, '');
            const rawTitle = parsed.meta?.title || fallbackBase;
            const itemTitle = formatExamTitleDisplay(rawTitle) || rawTitle;
            const hasExplicitGrade = Boolean(parsed.meta?.grade && [10, 11, 12].includes(Number(parsed.meta.grade)));
            const itemGrade = hasExplicitGrade ? Number(parsed.meta.grade) : selectedGrade;
            const structure = checkExamStructure(itemType, parsed.questions || [], { requireFull: true });
            const missingImages = missingPracticeImageIds(parsed.questions || []);
            const noteParts = [];
            if (methodMismatchError) noteParts.push(methodMismatchError);
            if (parsed.errors?.length) noteParts.push(`Lỗi đọc đề: ${parsed.errors[0]}`);
            if (missingImages.size) noteParts.push(`Thiếu ${missingImages.size} ảnh`);
            if (!structure.valid && structure.errors?.length) noteParts.push(structure.errors[0]);
            const oversized = sourceFiles.find((f) => f.size > 10 * 1024 * 1024) || null;
            if (oversized) noteParts.push(`Tệp "${oversized.name}" vượt quá 10 MB`);

            const item = {
              id: `bulk_${i + 1}`,
              groupKey: g.groupKey,
              title: itemTitle,
              examType: itemType,
              examMode: parsed.meta?.examMode || 'full',
              examCode: rawCode,
              hasExplicitGrade,
              targetGrade: itemGrade,
              durationMinutes: defaultDuration[itemType] || 195,
              docxFiles: sourceFiles,
              questions: parsed.questions || [],
              questionCount: (parsed.questions || []).length,
              parseErrors: [
                ...(methodMismatchError ? [methodMismatchError] : []),
                ...(parsed.errors || []),
                ...(oversized ? [`Tệp vượt quá 10 MB: ${oversized.name}`] : [])
              ],
              structure,
              missingImages,
              note: noteParts.join(' · '),
              state: 'pending',
              statusText: '',
              publishedExamId: null
            };
            item.state = isItemPublishable(item) ? 'pending' : 'invalid';
            item.statusText = item.state === 'pending'
              ? (item.note ? `Sẵn sàng (đã cho phép đề rút gọn: ${item.note})` : 'Sẵn sàng phát hành')
              : (item.note || 'Chưa đủ điều kiện phát hành');
            built.push(item);
          } catch (err) {
            if (err?.name === 'AbortError' || parseController.signal.aborted) {
              abortedParsing = true;
              break;
            }
            built.push({
              id: `bulk_${i + 1}`,
              groupKey: g.groupKey,
              title: g.groupKey,
              examType: selectedExamType,
              examMode: 'full',
              examCode: String(i + 1).padStart(2, '0'),
              hasExplicitGrade: false,
              targetGrade: selectedGrade,
              durationMinutes: defaultDuration[selectedExamType] || 195,
              docxFiles: sourceFiles,
              questions: [],
              questionCount: 0,
              parseErrors: [err?.message || 'Không đọc được tệp đề'],
              structure: { valid: false, errors: [] },
              missingImages: new Set(),
              note: err?.message || 'Không đọc được tệp đề',
              state: 'invalid',
              statusText: err?.message || 'Lỗi đọc tệp đề',
              publishedExamId: null
            });
          }
        }
        if (parseStopMode === 'close' || !backdrop.isConnected) {
          return;
        }
        queue = built;
        const readyCount = queue.filter((x) => x.state === 'pending').length;
        if (abortedParsing) {
          noticeText = built.length
            ? `Đã dừng đọc tệp. Giữ lại ${built.length}/${activeGroups.length} bộ đề đã đọc xong (${readyCount} đề sẵn sàng phát hành).`
            : 'Đã dừng đọc tệp theo yêu cầu.';
          noticeIsError = false;
        } else {
          noticeText = `Đã nhận diện ${queue.length} bộ đề ${selectedExamType.toUpperCase()} (${readyCount}/${queue.length} đề sẵn sàng phát hành${ignoredCount ? `, tự bỏ qua ${ignoredCount} tệp không hỗ trợ` : ''}).`;
          noticeIsError = readyCount === 0;
        }
      } finally {
        parsing = false;
        stopping = false;
        parseController = null;
        const shouldClose = parseStopMode === 'close';
        parseStopMode = null;
        if (shouldClose && backdrop.isConnected) {
          destroyModal();
        } else if (backdrop.isConnected) {
          activeConfirmDialog?.close?.();
          activeConfirmDialog = null;
          render();
        }
      }
    }

    async function publishAllPending() {
      if (parsing || publishing) return;
      const targets = queue.filter((item) => (item.state === 'pending' || item.state === 'error') && isItemPublishable(item));
      if (!targets.length) return;
      const parsedBulkOpen = parseDatetimeLocalValue(bulkScheduledOpenValue);
      const parsedBulkClose = parseDatetimeLocalValue(bulkScheduledCloseValue);
      if (Number.isNaN(parsedBulkOpen) || Number.isNaN(parsedBulkClose)) {
        noticeText = 'Thời điểm hẹn giờ phát hành hoặc đóng đề không hợp lệ.';
        noticeIsError = true;
        render();
        return;
      }
      if (parsedBulkOpen && parsedBulkClose && parsedBulkClose <= parsedBulkOpen) {
        noticeText = 'Thời điểm đóng đề phải sau thời điểm phát hành đề.';
        noticeIsError = true;
        render();
        return;
      }
      publishing = true;
      stopping = false;
      publishStopMode = null;
      publishController = new AbortController();
      let okCount = 0;
      let errCount = 0;
      let wasAborted = false;
      publishProgress = { okCount: 0, totalTargets: targets.length, currentTitle: '' };
      render();

      try {
        for (let i = 0; i < queue.length; i++) {
          if (publishController.signal.aborted) {
            wasAborted = true;
            break;
          }
          const item = queue[i];
          if ((item.state !== 'pending' && item.state !== 'error') || !isItemPublishable(item)) continue;
          publishProgress = { okCount, totalTargets: targets.length, currentTitle: item.title };
          item.state = 'uploading';
          item.statusText = 'Đang chuẩn bị tải lên...';
          render();
          try {
            const saved = await uploadAndSavePracticeExam({
              api: modalApi,
              action: 'publish',
              allowPartialStructure,
              examId: null,
              isNewExam: true,
              examType: item.examType,
              examMode: item.examMode || 'full',
              targetGrade: item.targetGrade,
              schoolYearId: modalAccess?.currentSchoolYearId || 'year-2026-2027',
              examCode: item.examCode,
              title: item.title,
              durationMinutes: item.durationMinutes,
              scheduledOpensAt: parsedBulkOpen,
              scheduledClosesAt: parsedBulkClose,
              uploadedSourceFiles: [...item.docxFiles],
              stagedSourceFiles: [],
              questions: item.questions,
              signal: publishController.signal,
              onProgress: ({ stage, completedCount, totalCount }) => {
                item.statusText = stage === 'staging'
                  ? `Đang tải lên (${completedCount}/${totalCount} tệp)...`
                  : 'Đang phát hành đề và lưu chỉ mục Supabase...';
                const badge = bodyBox.querySelector(`[data-bulk-status="${item.id}"]`);
                if (badge) badge.textContent = item.statusText;
              }
            });
            item.state = 'published';
            item.publishedExamId = saved.examId;
            item.questions = [];
            item.statusText = `✓ Đã phát hành (${saved.examId})`;
            okCount++;
            publishProgress.okCount = okCount;
            if (publishController.signal.aborted) {
              wasAborted = true;
              break;
            }
          } catch (err) {
            if (err?.name === 'AbortError' || publishController.signal.aborted) {
              wasAborted = true;
              item.state = 'pending';
              item.statusText = 'Đã dừng tải lên (đã dọn tệp tạm) — bấm Phát hành để tải tiếp';
              break;
            }
            item.state = 'error';
            item.statusText = `Lỗi: ${err?.message || 'Không thể phát hành bộ đề.'}`;
            errCount++;
          }
          render();
        }
        if (wasAborted) {
          noticeText = okCount > 0
            ? `Đã dừng đăng tải: ${okCount}/${targets.length} bộ đề đã phát hành an toàn; đã dọn sạch tệp tạm của bộ đề đang xử lý.`
            : 'Đã dừng đăng tải theo yêu cầu và dọn sạch tệp tạm.';
          noticeIsError = false;
        } else {
          noticeText = errCount === 0
            ? `Hoàn tất: đã phát hành ${okCount}/${targets.length} bộ đề ${selectedExamType.toUpperCase()}!`
            : `Đã phát hành ${okCount}/${targets.length} bộ đề (${errCount} bộ lỗi).`;
          noticeIsError = errCount > 0;
        }
        if (okCount > 0) {
          modalStatus(
            wasAborted
              ? `Đã dừng đăng tải: đã lưu ${okCount}/${targets.length} bộ đề ${selectedExamType.toUpperCase()} và dọn tệp tạm.`
              : `Đã phát hành ${okCount} bộ đề ${selectedExamType.toUpperCase()}!`,
            false,
            'success'
          );
          if (typeof onSaved === 'function') await onSaved();
        } else if (wasAborted && publishStopMode === 'close') {
          modalStatus('Đã dừng đăng tải và dọn sạch tệp tạm.', false);
        }
      } finally {
        publishing = false;
        stopping = false;
        publishController = null;
        const shouldClose = publishStopMode === 'close';
        publishStopMode = null;
        activeConfirmDialog?.close?.();
        activeConfirmDialog = null;
        if (shouldClose && backdrop.isConnected) {
          destroyModal();
        } else if (backdrop.isConnected) {
          render();
        }
      }
    }

    function render() {
      bodyBox.replaceChildren();
      footerBox.replaceChildren();

      const bulkSpec = EXAM_FORM_SPECS[selectedExamType] || EXAM_FORM_SPECS.thptqg;
      const controls = h(
        'div',
        { class: 'mc-bulk-meta-grid' },
        h(
          'div',
          { class: 'mc-field-label' },
          h('span', { text: 'Kỳ thi đang chọn' }),
          h('div', {
            class: `mc-exam-field-value is-${selectedExamType}`,
            text: bulkSpec.fullLabel
          })
        ),
        selectedExamType === 'thptqg'
          ? h(
              'label',
              { class: 'mc-field-label' },
              h('span', { text: 'Khối lớp' }),
              h(
                'select',
                {
                  class: 'mc-select',
                  disabled: parsing || publishing,
                  onchange: (e) => {
                    selectedGrade = Number(e.target.value) || 12;
                    for (const item of queue) {
                      if (!item.hasExplicitGrade) item.targetGrade = selectedGrade;
                    }
                    render();
                  }
                },
                h('option', { value: '12', selected: selectedGrade === 12, text: 'Khối 12' }),
                h('option', { value: '11', selected: selectedGrade === 11, text: 'Khối 11' }),
                h('option', { value: '10', selected: selectedGrade === 10, text: 'Khối 10' })
              )
            )
          : null
      );

      const pickGrid = h(
        'div',
        { class: 'mc-bulk-pick-grid' },
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-primary',
            disabled: parsing || publishing,
            onclick: () => bulkFilesInput.click()
          },
          uiIcon('fileText'),
          h('span', { text: allowDirectPdf ? 'Chọn nhiều tệp PDF / Word' : 'Chọn nhiều đề Word (.docx)' })
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mc-btn mc-btn-outline',
            disabled: parsing || publishing,
            onclick: () => bulkDirInput.click()
          },
          uiIcon('folder'),
          h('span', { text: allowDirectPdf ? 'Chọn thư mục chứa bộ đề' : 'Chọn thư mục chứa đề Word' })
        )
      );

      const bulkAiBar = h(
        'div',
        { class: 'mc-bulk-ai-guide-bar' },
        h(
          'div',
          { class: 'mc-bulk-ai-guide-copy' },
          h(
            'div',
            { class: 'mc-ai-guide-eyebrow-row' },
            h('strong', { text: 'Trợ lý soạn đề bằng AI' }),
            h('span', { class: 'mc-ai-recommended-badge', text: 'Khuyên dùng' })
          ),
          h('span', {
            class: 'meta',
            text: 'Tải trực tiếp đề Word thường hoặc dùng AI chuẩn hóa LaTeX trước khi đăng hàng loạt.'
          })
        ),
        h(
          'div',
          { class: 'mc-bulk-ai-guide-actions' },
          h(
            'a',
            {
              href: bulkSpec.templateHref,
              download: bulkSpec.templateFileName,
              class: `mc-template-link is-${selectedExamType} is-active`
            },
            `⬇ Mẫu ${bulkSpec.shortLabel}`
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-ai mc-btn-sm',
              'aria-label': 'Hướng dẫn & Copy Prompt AI',
              title: 'Hướng dẫn & Copy Prompt AI',
              disabled: parsing || publishing,
              onclick: () =>
                openAiExamGuideModal({
                  examType: selectedExamType,
                  targetGrade: selectedGrade,
                  schoolYear: normalizeSchoolYearLabel(modalAccess?.currentSchoolYearId),
                  sourceMode: 'separate',
                  status: modalStatus
                })
            },
            uiIcon('sparkle', 15),
            h('span', { class: 'mc-label-full', text: 'Hướng dẫn & Copy Prompt AI' }),
            h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Hướng dẫn AI' })
          )
        )
      );

      const partialCheckRow = h(
        'label',
        { class: 'mc-inline-check mc-bulk-check-card' },
        h('input', {
          type: 'checkbox',
          'data-bulk-partial': '1',
          checked: allowPartialStructure,
          disabled: parsing || publishing,
          onchange: (e) => {
            allowPartialStructure = e.target.checked;
            for (const item of queue) {
              if (item.state === 'pending' || item.state === 'invalid' || item.state === 'error') {
                item.state = isItemPublishable(item) ? 'pending' : 'invalid';
                item.statusText = item.state === 'pending'
                  ? (item.note ? `Sẵn sàng (đã cho phép đề rút gọn: ${item.note})` : 'Sẵn sàng phát hành')
                  : (item.note || 'Chưa đủ điều kiện phát hành');
              }
            }
            render();
          }
        }),
        h('span', { text: 'Cho phép phát hành đề rút gọn / thiếu câu lẻ môn tự chọn' })
      );

      const bulkScheduleGrid = h(
        'div',
        { class: 'mc-bulk-schedule-grid' },
        h(
          'div',
          { class: 'mc-field-label' },
          h('label', { class: 'mc-schedule-label', for: 'sched-bulk-open', text: 'Hẹn giờ phát hành chung (tuỳ chọn)' }),
          h(
            'div',
            { class: 'mc-schedule-input-row' },
            h('input', {
              id: 'sched-bulk-open',
              type: 'datetime-local',
              class: 'mc-input',
              value: bulkScheduledOpenValue,
              disabled: parsing || publishing,
              onchange: (e) => {
                bulkScheduledOpenValue = e.target.value;
                render();
              }
            }),
            bulkScheduledOpenValue
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
                    disabled: parsing || publishing,
                    onclick: () => {
                      bulkScheduledOpenValue = '';
                      render();
                    }
                  },
                  'Xóa'
                )
              : null
          )
        ),
        h(
          'div',
          { class: 'mc-field-label' },
          h('label', { class: 'mc-schedule-label', for: 'sched-bulk-close', text: 'Hẹn giờ đóng đề chung (tuỳ chọn)' }),
          h(
            'div',
            { class: 'mc-schedule-input-row' },
            h('input', {
              id: 'sched-bulk-close',
              type: 'datetime-local',
              class: 'mc-input',
              value: bulkScheduledCloseValue,
              disabled: parsing || publishing,
              onchange: (e) => {
                bulkScheduledCloseValue = e.target.value;
                render();
              }
            }),
            bulkScheduledCloseValue
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'mc-btn mc-btn-outline mc-schedule-clear-btn',
                    disabled: parsing || publishing,
                    onclick: () => {
                      bulkScheduledCloseValue = '';
                      render();
                    }
                  },
                  'Xóa'
                )
              : null
          )
        )
      );

      bodyBox.append(controls, bulkScheduleGrid, pickGrid, bulkAiBar, partialCheckRow);
      if (noticeText) {
        bodyBox.append(h('p', { class: noticeIsError ? 'form-error' : 'meta', text: noticeText }));
      }

      if (queue.length > 0) {
        const list = h('div', { class: 'mc-reports-list' });
        for (const item of queue) {
          const questionCountLabel = Number.isFinite(item.questionCount) ? item.questionCount : item.questions.length;
          list.append(
            h(
              'div',
              { class: 'mc-report-row-card' },
              h('strong', { text: `${formatExamTitleDisplay(item.title)} (${String(item.examType || '').toUpperCase()} · Mã ${item.examCode})` }),
              h('p', {
                class: 'meta',
                text: `${questionCountLabel} câu · Tệp: ${item.docxFiles[0]?.name || item.groupKey}${item.note ? ` · Lưu ý: ${item.note}` : ''}`
              }),
              h('p', {
                class: item.state === 'invalid' || item.state === 'error' ? 'form-error' : 'meta',
                'data-bulk-status': item.id,
                text: item.statusText
              })
            )
          );
        }
        bodyBox.append(list);
      }

      const readyCount = queue.filter((x) => (x.state === 'pending' || x.state === 'error') && isItemPublishable(x)).length;
      closeBtn.disabled = stopping;
      const cancelOrCloseBtn = h(
        'button',
        {
          type: 'button',
          class: publishing ? 'mc-btn mc-btn-danger-outline' : 'mc-btn mc-btn-outline',
          'data-bulk-cancel': '1',
          disabled: stopping,
          onclick: requestCloseModal
        },
        stopping
          ? 'Đang dừng...'
          : publishing
            ? 'Dừng đăng tải'
            : parsing
              ? 'Dừng đọc tệp'
              : 'Đóng'
      );
      const publishBtn = h('button', {
        type: 'button',
        class: 'mc-btn mc-btn-primary',
        'data-bulk-publish': '1',
        disabled: parsing || publishing || stopping || readyCount === 0,
        onclick: publishAllPending
      }, stopping ? 'Đang dừng...' : publishing ? 'Đang phát hành...' : `Phát hành ${readyCount} đề ${selectedExamType.toUpperCase()}`);

      footerBox.append(cancelOrCloseBtn, publishBtn);
    }

    render();
  }

  function openStorageDiagnosticsModal({ api: modalApi, status: modalStatus, onPurged }) {
    const backdrop = h('div', { class: 'mc-modal-backdrop' });
    const bodyBox = h('div', { class: 'mc-modal-body', text: 'Đang kiểm tra trạng thái lưu trữ Supabase & Google Drive...' });
    let purgeArmed = false;
    let busy = false;

    const closeBtn = h('button', {
      type: 'button',
      class: 'mc-modal-close',
      'aria-label': 'Đóng hộp thoại',
      onclick: () => { if (!busy) backdrop.remove(); },
      text: '×'
    });

    const card = h(
      'div',
      { class: 'mc-modal-card mc-modal-lg', onclick: (e) => e.stopPropagation() },
      h(
        'div',
        { class: 'mc-modal-header' },
        h('h3', { text: 'Lưu trữ Google Drive & Chẩn đoán Supabase (Phòng luyện)' }),
        closeBtn
      ),
      bodyBox
    );
    backdrop.append(card);
    backdrop.onclick = () => { if (!busy) backdrop.remove(); };
    document.body.append(backdrop);

    const loadDiagnostics = async () => {
      try {
        const diag = await modalApi('/api/admin/practice/exams', {
          method: 'POST',
          body: { action: 'storage_diagnostics' }
        });
        bodyBox.replaceChildren();
        const kb = (Number(diag.totalDbJsonBytes || 0) / 1024).toFixed(1) + (diag.approximate ? ' (đo mẫu do đề cũ quá lớn)' : '');
        const summary = h(
          'div',
          { class: 'mc-report-row-card' },
          h('strong', { text: `Tổng số đề Phòng luyện: ${diag.examsCount} · Ảnh Base64 trong Supabase: ${diag.inlineDataUrlCount} · Tổng JSON Supabase: ${kb} KB` }),
          h('p', {
            class: 'meta',
            text: `mc_exams: ${diag.tables?.mc_exams?.count || 0} dòng (${((diag.tables?.mc_exams?.jsonBytes || 0) / 1024).toFixed(1)} KB) · Ngân hàng câu hỏi: ${diag.tables?.mc_question_bank?.count || 0} câu · Phiên bản: ${diag.tables?.mc_question_versions?.count || 0} · Lượt làm: ${diag.tables?.mc_practice_attempts?.count || 0}`
          })
        );
        bodyBox.append(summary);

        const list = h('div', { class: 'mc-reports-list' });
        if (!Array.isArray(diag.exams) || !diag.exams.length) {
          list.append(h('p', { class: 'meta', text: 'Hiện không có bộ đề Phòng luyện nào trong cơ sở dữ liệu.' }));
        } else {
          for (const ex of diag.exams) {
            list.append(
              h(
                'div',
                { class: 'mc-report-row-card' },
                h('strong', { text: `${formatExamTitleDisplay(ex.title)} (${String(ex.examType || '').toUpperCase()} · ${ex.status})` }),
                h('p', {
                  class: 'meta',
                  text: `Nơi lưu: ${ex.storage === 'drive' ? 'Google Drive (Pack JSON + Hình + Nguồn)' : 'Inline Supabase'} · ${ex.questionCount} câu · Chỉ mục DB: ${(Number(ex.dbRowBytes || 0) / 1024).toFixed(1)} KB · Tệp nguồn gốc trên Drive: ${ex.sourceFilesCount || 0}`
                })
              )
            );
          }
        }
        bodyBox.append(list);

        const actionRow = h('div', { class: 'mc-diag-actions-grid' });
        const cleanBtn = h('button', {
          type: 'button',
          class: 'mc-btn mc-btn-outline',
          text: 'Dọn thư mục Drive mồ côi'
        });
        const prunePdfBtn = h('button', {
          type: 'button',
          class: 'mc-btn mc-btn-outline',
          'data-prune-pdf': '1',
          text: 'Dọn PDF tạm trong File đề'
        });
        const purgeBtn = h('button', {
          type: 'button',
          class: 'mc-btn mc-btn-danger-outline',
          text: 'Xóa sạch toàn bộ đề Phòng luyện'
        });
        const cancelArmBtn = h('button', {
          type: 'button',
          class: 'mc-btn mc-btn-outline',
          hidden: true,
          text: 'Hủy'
        });
        const setActionsBusy = (nextBusy) => {
          busy = nextBusy;
          cleanBtn.disabled = nextBusy;
          prunePdfBtn.disabled = nextBusy;
          purgeBtn.disabled = nextBusy;
          cancelArmBtn.disabled = nextBusy;
          closeBtn.disabled = nextBusy;
        };
        cancelArmBtn.onclick = () => {
          purgeArmed = false;
          purgeBtn.className = 'mc-btn mc-btn-danger-outline';
          purgeBtn.textContent = 'Xóa sạch toàn bộ đề Phòng luyện';
          cancelArmBtn.hidden = true;
        };
        cleanBtn.onclick = async () => {
          if (busy) return;
          setActionsBusy(true);
          cleanBtn.textContent = 'Đang dọn thư mục mồ côi...';
          try {
            let totalCleaned = 0;
            for (let step = 0; step < 20; step++) {
              const res = await modalApi('/api/admin/practice/exams', {
                method: 'POST',
                body: { action: 'clean_orphan_drive_folders' }
              });
              totalCleaned += Number(res.cleanedExamFolders || 0);
              if (!res.remainingOrphanExams) break;
              cleanBtn.textContent = `Đang dọn (còn ${res.remainingOrphanExams} thư mục)...`;
            }
            modalStatus(
              totalCleaned > 0
                ? `Đã dọn sạch ${totalCleaned} thư mục Drive mồ côi.`
                : 'Không còn thư mục Drive mồ côi nào.',
              false,
              'success'
            );
            await loadDiagnostics();
          } catch (err) {
            modalStatus(err?.message || 'Không thể dọn thư mục Drive mồ côi.', true);
            await loadDiagnostics();
          } finally {
            setActionsBusy(false);
            cleanBtn.textContent = 'Dọn thư mục Drive mồ côi';
          }
        };
        prunePdfBtn.onclick = async () => {
          if (busy) return;
          setActionsBusy(true);
          prunePdfBtn.textContent = 'Đang dọn PDF tạm...';
          try {
            let totalTrashed = 0;
            let totalUpdated = 0;
            for (let step = 0; step < 20; step++) {
              const res = await modalApi('/api/admin/practice/exams', {
                method: 'POST',
                body: { action: 'prune_non_docx_exam_sources' }
              });
              totalTrashed += Number(res.trashedFiles || 0);
              totalUpdated += Number(res.updatedExams || 0);
              if (!res.remainingExams) break;
              prunePdfBtn.textContent = `Đang dọn PDF tạm (còn ${res.remainingExams} đề)...`;
            }
            modalStatus(
              totalTrashed > 0
                ? `Đã dọn ${totalTrashed} tệp ngoài .docx khỏi ${totalUpdated} bộ đề trên Drive.`
                : 'Tất cả bộ đề chỉ còn đúng tệp Word (.docx) gốc.',
              false,
              'success'
            );
            await loadDiagnostics();
          } catch (err) {
            modalStatus(err?.message || 'Không thể dọn tệp PDF tạm trong File đề.', true);
            await loadDiagnostics();
          } finally {
            setActionsBusy(false);
            prunePdfBtn.textContent = 'Dọn PDF tạm trong File đề';
          }
        };
        purgeBtn.onclick = async () => {
          if (busy) return;
          if (!purgeArmed) {
            purgeArmed = true;
            purgeBtn.className = 'mc-btn mc-btn-danger is-armed-wide';
            purgeBtn.textContent = 'Xác nhận xóa vĩnh viễn toàn bộ đề Phòng luyện';
            cancelArmBtn.hidden = false;
            return;
          }
          setActionsBusy(true);
          purgeBtn.textContent = 'Đang xóa sạch...';
          try {
            let purgedExams = 0;
            let purgedQuestions = 0;
            let finished = false;
            for (let step = 0; step < 120; step++) {
              const res = await modalApi('/api/admin/practice/exams', {
                method: 'POST',
                body: { action: 'purge_all_room_exams', incremental: true }
              });
              purgedExams += res.phase === 'exams' ? 1 : Number(res.purgedExams || 0);
              purgedQuestions += Number(res.deletedQuestions || res.purgedQuestionCodes || 0);
              if (res.phase === 'attempts') {
                purgeBtn.textContent = `Đang dọn lượt làm (${res.remainingAttempts || 0} còn lại)...`;
              } else if (res.phase === 'exams') {
                purgeBtn.textContent = `Đang xóa đề cũ (còn ${res.remainingExams || 0} đề)...`;
              } else if (res.phase === 'bank') {
                purgeBtn.textContent = `Đang xóa câu hỏi (còn ${res.remainingQuestions || 0} câu)...`;
              }
              if (res.done !== false) {
                finished = true;
                break;
              }
            }
            if (!finished) {
              throw new Error('Quá số bước dọn dẹp tối đa, vui lòng bấm xóa tiếp để hoàn tất.');
            }
            purgeArmed = false;
            cancelArmBtn.hidden = true;
            purgeBtn.className = 'mc-btn mc-btn-danger-outline';
            purgeBtn.textContent = 'Xóa sạch toàn bộ đề Phòng luyện';
            modalStatus(`Đã xóa sạch ${purgedExams} bộ đề và ${purgedQuestions} câu hỏi Phòng luyện cũ.`, false, 'success');
            if (typeof onPurged === 'function') await onPurged();
            await loadDiagnostics();
          } catch (err) {
            purgeArmed = false;
            cancelArmBtn.hidden = true;
            purgeBtn.className = 'mc-btn mc-btn-danger-outline';
            purgeBtn.textContent = 'Xóa sạch toàn bộ đề Phòng luyện';
            modalStatus(err?.message || 'Không thể xóa sạch bộ đề Phòng luyện.', true);
            await loadDiagnostics();
          } finally {
            setActionsBusy(false);
          }
        };
        actionRow.append(cleanBtn, prunePdfBtn, cancelArmBtn, purgeBtn);
        bodyBox.append(actionRow);
      } catch (err) {
        bodyBox.replaceChildren(
          h('p', { class: 'form-error', text: err?.message || 'Không tải được thông số lưu trữ.' }),
          h(
            'div',
            { class: 'mc-modal-footer' },
            h('button', {
              type: 'button',
              class: 'mc-btn mc-btn-outline',
              onclick: () => {
                bodyBox.replaceChildren(document.createTextNode('Đang kiểm tra lại trạng thái lưu trữ Supabase & Google Drive...'));
                loadDiagnostics();
              },
              text: 'Thử lại'
            })
          )
        );
      }
    };

    loadDiagnostics();
  }

  function renderLobby() {
    container.replaceChildren();
    const isHubView = !activeExamType && !viewingPastPool;
    const currentThemeType = viewingPastPool ? 'thptqg' : activeExamType || 'thptqg';
    const root = h('div', {
      class: `mc-9study-lobby is-theme-${currentThemeType}${isHubView ? ' is-hub-view' : ''}`
    });

    const scopedPastGradePools = Array.isArray(access.pastGradePools)
      ? access.pastGradePools.filter((p) => !effectiveGrade || p.grade < effectiveGrade)
      : [];

    const buildStaffActionsNode = ({ includePastPool = false, allowUpload = true } = {}) => {
      if (!effectiveIsStaff || (!access.canManageAny && !effectiveCanViewClassResults)) return null;
      const uploadTargetGrade = effectiveGrade || (activeExamType === 'hsa' ? 12 : gradeFilter) || 12;
      const openBulkUpload = () =>
        openBulkWordExamUploadModal({
          defaultExamType: activeExamType || 'thptqg',
          defaultTargetGrade: uploadTargetGrade,
          access,
          api,
          status,
          onSaved: reloadPortal
        });
      let currentOpenReportCount = Number(access.openReportCount) || 0;
      const syncOpenReportCountUi = (nextCount) => {
        currentOpenReportCount = Math.max(0, Number(nextCount) || 0);
        const headerBtn = document.querySelector('.mc-report-errors-btn');
        if (headerBtn) {
          const existingPill = headerBtn.querySelector('.mc-report-count-pill');
          if (currentOpenReportCount > 0) {
            if (existingPill) existingPill.textContent = String(currentOpenReportCount);
            else headerBtn.append(h('span', { class: 'mc-report-count-pill', text: String(currentOpenReportCount) }));
          } else if (existingPill) {
            existingPill.remove();
          }
        }
      };
      const openErrorReports = () =>
        openErrorReportsManagerModal({
          api,
          status,
          onOpenExamEditor: openExistingExamInEditor,
          onOpenCountChange: syncOpenReportCountUi
        });
      const toolItems = [];
      if (allowUpload && access.canManageAny) {
        toolItems.push({
          label: 'Đăng tải nhiều đề (cùng phương thức)',
          icon: 'plus',
          onSelect: openBulkUpload
        });
        toolItems.push({
          label: bulkSelectMode ? 'Thoát chế độ chọn nhiều đề' : 'Chọn nhiều đề để xóa',
          icon: 'checkAll',
          onSelect: () => {
            bulkSelectMode = !bulkSelectMode;
            if (!bulkSelectMode) selectedExamIds.clear();
            renderLobby();
          }
        });
      }
      if (includePastPool && scopedPastGradePools.length > 0) {
        toolItems.push({
          label: 'Kho đề đã học (Khối dưới)',
          icon: 'book',
          onSelect: () => {
            viewingProctorLogs = false;
            selectedResultsExam = null;
            viewingPastPool = true;
            activeExamType = null;
            if (typeof onNavigateExamType === 'function') onNavigateExamType('past');
            renderLobby();
          }
        });
      }
      if (allowUpload && access.canManageAny) {
        toolItems.push({
          label: 'Báo lỗi câu hỏi',
          hint: currentOpenReportCount > 0 ? String(currentOpenReportCount) : '',
          icon: 'flag',
          onSelect: openErrorReports
        });
      }
      if (access.isAdmin) {
        toolItems.push({
          label: 'Lưu trữ Drive',
          icon: 'drive',
          dividerBefore: toolItems.length > 0,
          onSelect: () =>
            openStorageDiagnosticsModal({
              api,
              status,
              onPurged: reloadPortal
            })
        });
      }
      const mobileCollapsedItems = [];
      if (!allowUpload && effectiveCanViewClassResults) {
        mobileCollapsedItems.push({
          label: 'Giám sát trực tiếp',
          icon: 'shield',
          onSelect: openProctoringLogsView
        });
      }
      if (!allowUpload && access.canManageAny) {
        mobileCollapsedItems.push({
          label: 'Báo lỗi câu hỏi',
          hint: currentOpenReportCount > 0 ? String(currentOpenReportCount) : '',
          icon: 'flag',
          onSelect: openErrorReports
        });
      }
      const isHubGearMode = !allowUpload && mobileCollapsedItems.length > 0;
      const actionMenuEl =
        toolItems.length || mobileCollapsedItems.length
          ? createActionMenu({
              label: 'Công cụ',
              ariaLabel: 'Cài đặt phòng luyện',
              iconName: 'settings',
              triggerClass: 'mc-btn mc-btn-outline',
              getItems: () => {
                const isMobilePortrait =
                  typeof window !== 'undefined' &&
                  typeof window.matchMedia === 'function' &&
                  window.matchMedia('(max-width: 719px)').matches;
                if (!isMobilePortrait || !mobileCollapsedItems.length) return toolItems;
                if (!toolItems.length) return mobileCollapsedItems;
                const [firstTool, ...otherTools] = toolItems;
                return [
                  ...mobileCollapsedItems,
                  firstTool.dividerBefore ? firstTool : { ...firstTool, dividerBefore: true },
                  ...otherTools
                ];
              }
            })
          : null;
      if (actionMenuEl && isHubGearMode && toolItems.length === 0) {
        actionMenuEl.classList.add('mc-mobile-only-menu');
      }

      return h(
        'div',
        { class: `session-compact-staff-actions mc-staff-header-actions${isHubGearMode ? ' mc-hub-gear-mode' : ''}` },
        allowUpload && access.canManageAny
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-primary',
                'aria-label': (activeExamType === 'hsa' || activeExamType === 'tsa') ? '+ Đăng tải đề PDF / Word' : '+ Đăng tải đề Word (.docx)',
                title: (activeExamType === 'hsa' || activeExamType === 'tsa') ? 'Đăng tải đề PDF / Word (.pdf, .docx)' : 'Đăng tải đề Word (.docx)',
                onclick: () =>
                  openWordExamUploadWorkspace({
                    initialExam: null,
                    defaultExamType: activeExamType || 'thptqg',
                    defaultTargetGrade: uploadTargetGrade,
                    lockedClassGrade: effectiveGrade,
                    access,
                    api,
                    status,
                    onSaved: reloadPortal,
                    onStartPreview: (previewExamId, previewType) => {
                      openExamEntryFlow(
                        { id: previewExamId, title: 'Đề làm thử', examType: previewType },
                        { isPreview: true }
                      );
                    }
                  })
              },
              h('span', { class: 'mc-label-full', text: (activeExamType === 'hsa' || activeExamType === 'tsa') ? '+ Đăng tải đề PDF / Word' : '+ Đăng tải đề Word (.docx)' }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: (activeExamType === 'hsa' || activeExamType === 'tsa') ? '+ Đăng đề' : '+ Đăng đề Word' })
            )
          : null,
        allowUpload && access.canManageAny
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline',
                'data-open-bulk-upload': '1',
                'aria-label': 'Đăng tải nhiều đề',
                title: 'Đăng tải nhiều đề',
                onclick: openBulkUpload
              },
              uiIcon('layers', 15),
              h('span', { class: 'mc-label-full', text: 'Đăng tải nhiều đề' }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Nhiều đề' })
            )
          : null,
        !allowUpload && effectiveCanViewClassResults
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-er-proctor-btn',
                'aria-label': 'Giám sát trực tiếp',
                title: 'Giám sát trực tiếp chế độ toàn màn hình',
                onclick: openProctoringLogsView
              },
              uiIcon('shield', 15),
              h('span', { class: 'mc-label-full', text: 'Giám sát trực tiếp' }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Giám sát' })
            )
          : null,
        !allowUpload && access.canManageAny
          ? h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-report-errors-btn',
                'aria-label': 'Báo lỗi câu hỏi',
                title: 'Quản lý báo lỗi câu hỏi từ học sinh',
                onclick: openErrorReports
              },
              uiIcon('flag', 15),
              h('span', { class: 'mc-label-full', text: 'Báo lỗi câu hỏi' }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Báo lỗi' }),
              currentOpenReportCount > 0
                ? h('span', { class: 'mc-report-count-pill', text: String(currentOpenReportCount) })
                : null
            )
          : null,
        actionMenuEl
      );
    };

    const safeCsvCell = (val) => {
      const s = String(val ?? '').replace(/\r?\n/g, ' ');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    // =========================================================================
    // MÀN HÌNH GIÁM SÁT TRỰC TIẾP (ADMIN · GIÁO VIÊN · TRỢ GIẢNG)
    // =========================================================================
    if (viewingProctorLogs && effectiveCanViewClassResults) {
      const proctorBackIcon = h('span', { class: 'mc-breadcrumb-icon', 'aria-hidden': 'true' });
      proctorBackIcon.innerHTML =
        '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="6" height="6" rx="1.4"/><rect x="11.5" y="2.5" width="6" height="6" rx="1.4"/><rect x="2.5" y="11.5" width="6" height="6" rx="1.4"/><rect x="11.5" y="11.5" width="6" height="6" rx="1.4"/></svg>';

      const returnFromProctor = () => {
        viewingProctorLogs = false;
        activeExamType = proctorReturnState.activeExamType;
        viewingPastPool = proctorReturnState.viewingPastPool;
        renderLobby();
      };

      const proctorHeader = h(
        'header',
        { class: `session-unboxed-header mc-active-room-header is-${currentThemeType}` },
        h(
          'nav',
          { class: 'mc-breadcrumb-nav', 'aria-label': 'Điều hướng giám sát trực tiếp' },
          h(
            'button',
            {
              type: 'button',
              class: 'mc-breadcrumb-root',
              onclick: () => {
                viewingProctorLogs = false;
                selectedResultsExam = null;
                viewingPastPool = false;
                activeExamType = null;
                if (typeof onNavigateExamType === 'function') onNavigateExamType(null);
                renderLobby();
              }
            },
            proctorBackIcon,
            h('span', { text: 'Tất cả phòng luyện' })
          ),
          h('span', { class: 'mc-breadcrumb-sep', 'aria-hidden': 'true', text: '/' }),
          h('span', { class: 'mc-breadcrumb-current', text: 'Giám sát trực tiếp' })
        ),
        h(
          'div',
          { class: 'session-unboxed-main-row' },
          h(
            'div',
            { class: 'session-unboxed-title-group' },
            h('h2', { class: 'session-unboxed-title', text: 'Giám sát trực tiếp' })
          ),
          h(
            'div',
            { class: 'session-compact-controls' },
            h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-er-back-btn',
                onclick: returnFromProctor
              },
              uiIcon('arrowLeft', 15),
              h('span', { text: 'Quay lại' })
            )
          )
        )
      );

      const logsCard = h('section', { class: 'ops-console-card mc-exam-results-card mc-proctor-logs-card' });
      const toolbar = h('div', { class: 'mc-proctor-logs-toolbar' });
      const bodyHost = h('div', { class: 'mc-exam-results-body' });
      logsCard.append(toolbar, bodyHost);
      root.append(proctorHeader, logsCard);
      container.append(root);

      const renderProctorPayload = (payload) => {
        const availClasses = Array.isArray(payload?.availableClasses) ? payload.availableClasses : [];
        const items = Array.isArray(payload?.items) ? payload.items : [];
        const total = Number(payload?.total) || 0;
        const limit = Number(payload?.limit) || 25;
        const offset = Number(payload?.offset) || 0;
        const showClassDropdown = Boolean(access.isAdmin || availClasses.length > 1);
        const showClassInline = proctorClassFilter === 'all';

        const pSearchIcon = h('span', { class: 'ops-search-icon', 'aria-hidden': 'true' });
        pSearchIcon.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

        const pSearchInput = h('input', {
          type: 'search',
          class: 'ops-search-input',
          value: proctorSearch,
          placeholder: 'Tìm HS, mã, đề…',
          'aria-label': 'Tìm nhật ký giám sát trực tiếp',
          oninput: (e) => {
            proctorSearch = e.target.value;
            proctorOffset = 0;
            if (proctorSearchDebounce) clearTimeout(proctorSearchDebounce);
            proctorSearchDebounce = setTimeout(() => {
              proctorSearchDebounce = null;
              loadProctoringLogs();
            }, 300);
          }
        });

        const classFilterSelect = showClassDropdown
          ? h(
              'select',
              {
                class: 'mc-er-select mc-er-class-select',
                'aria-label': 'Lọc theo lớp',
                onchange: (e) => {
                  proctorClassFilter = e.target.value;
                  proctorOffset = 0;
                  loadProctoringLogs();
                }
              },
              h('option', { value: 'all', selected: proctorClassFilter === 'all', text: 'Tất cả lớp' }),
              ...availClasses.map((c) => {
                const label = /^lớp\b/i.test(String(c.name || '').trim()) ? String(c.name).trim() : `Lớp ${c.name}`;
                return h('option', { value: c.id, selected: proctorClassFilter === c.id, text: label });
              })
            )
          : null;

        const roomOptions = proctorClassFilter === 'all' ? ['thptqg', 'hsa', 'tsa'] : allowedRooms;
        const examTypeSelect =
          roomOptions.length > 1
            ? h(
                'select',
                {
                  class: 'mc-er-select mc-er-room-select',
                  'aria-label': 'Lọc theo phòng luyện',
                  onchange: (e) => {
                    proctorExamType = e.target.value;
                    proctorOffset = 0;
                    loadProctoringLogs();
                  }
                },
                h('option', { value: 'all', selected: proctorExamType === 'all', text: 'Tất cả phòng' }),
                ...roomOptions.map((r) =>
                  h('option', { value: r, selected: proctorExamType === r, text: r.toUpperCase() })
                )
              )
            : null;

        const eventSelect = h(
          'select',
          {
            class: 'mc-er-select mc-er-event-select',
            'aria-label': 'Lọc mức độ vi phạm',
            onchange: (e) => {
              proctorEventType = e.target.value;
              proctorOffset = 0;
              loadProctoringLogs();
            }
          },
          h('option', { value: 'all', selected: proctorEventType === 'all', text: 'Tất cả sự kiện' }),
          h('option', { value: 'violations', selected: proctorEventType === 'violations', text: 'Vi phạm & Tự nộp' }),
          h('option', { value: 'fullscreen_exit_warning', selected: proctorEventType === 'fullscreen_exit_warning', text: 'Thoát toàn màn hình' }),
          h('option', { value: 'fullscreen_auto_submit', selected: proctorEventType === 'fullscreen_auto_submit', text: 'Tự nộp (>3 lần)' }),
          h('option', { value: 'fullscreen_return', selected: proctorEventType === 'fullscreen_return', text: 'Quay lại bài làm' })
        );

        const hoursSelect = h(
          'select',
          {
            class: 'mc-er-select mc-er-hours-select',
            'aria-label': 'Khoảng thời gian giám sát',
            onchange: (e) => {
              proctorHours = e.target.value;
              proctorOffset = 0;
              loadProctoringLogs();
            }
          },
          h('option', { value: '24', selected: proctorHours === '24', text: '24 giờ' }),
          h('option', { value: '168', selected: proctorHours === '168', text: '7 ngày' }),
          h('option', { value: '720', selected: proctorHours === '720', text: '30 ngày' }),
          h('option', { value: 'all', selected: proctorHours === 'all', text: 'Tất cả' })
        );

        const exportCsvBtn = h(
          'button',
          {
            type: 'button',
            class: 'ops-action-btn mc-er-export-btn',
            'aria-label': 'Xuất CSV',
            title: 'Xuất CSV',
            onclick: () => {
              if (!items.length) {
                status('Không có dữ liệu giám sát để xuất CSV.', true);
                return;
              }
              const headers = ['Thoi_gian', 'Hoc_sinh', 'Ma_HS', 'Lop', 'Phong_luyen', 'De_luyen', 'Vi_pham', 'Chi_tiet'];
              const lines = [
                headers.map(safeCsvCell).join(','),
                ...items.map((it) => {
                  const cnt = Math.max(0, Number(it.warningCount) || 0);
                  const maxW = Number(it.maxWarnings) || 3;
                  return [
                    formatDateTimeVi(it.createdAt),
                    it.studentName || '',
                    it.studentCode || '',
                    it.className || '',
                    String(it.examType || 'thptqg').toUpperCase(),
                    formatExamTitleDisplay(it.examTitle),
                    cnt > 0 ? `${cnt}/${maxW} lần` : '0 lần',
                    it.detail || ''
                  ]
                    .map(safeCsvCell)
                    .join(',');
                })
              ];
              const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `mc-giam-sat-truc-tiep-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
          },
          uiIcon('download', 16),
          h('span', { class: 'mc-er-export-label', text: 'Xuất CSV' })
        );

        const defaultProctorClass = scopedClassId || 'all';
        const proctorActiveCount =
          (classFilterSelect && proctorClassFilter !== defaultProctorClass ? 1 : 0) +
          (examTypeSelect && proctorExamType !== 'all' ? 1 : 0) +
          (proctorEventType !== 'violations' ? 1 : 0) +
          (proctorHours !== '168' ? 1 : 0);

        const proctorSummaryParts = [
          classFilterSelect && proctorClassFilter !== 'all' ? getSelectedOptionLabel(classFilterSelect) : '',
          examTypeSelect && proctorExamType !== 'all' ? proctorExamType.toUpperCase() : '',
          getSelectedOptionLabel(eventSelect),
          getSelectedOptionLabel(hoursSelect)
        ].filter(Boolean);

        const bothTopFilters = Boolean(classFilterSelect && examTypeSelect);
        renderCompactToolbarWithFilterPanel({
          toolbarEl: toolbar,
          panelId: 'proctor-filter-panel',
          searchBox: h('label', { class: 'ops-search-box mc-er-search-box' }, pSearchIcon, pSearchInput),
          exportBtn: exportCsvBtn,
          fields: [
            { label: 'Lớp', controlEl: classFilterSelect, wide: !bothTopFilters },
            { label: 'Phòng', controlEl: examTypeSelect, wide: !bothTopFilters },
            { label: 'Sự kiện', controlEl: eventSelect, wide: true },
            { label: 'Thời gian', controlEl: hoursSelect, compact: proctorActiveCount > 0, wide: proctorActiveCount === 0 }
          ],
          activeCount: proctorActiveCount,
          isOpen: proctorFiltersOpen,
          summaryText: proctorSummaryParts.join(' · '),
          onToggle: (nextOpen) => {
            proctorFiltersOpen = nextOpen;
          },
          onReset: () => {
            proctorClassFilter = defaultProctorClass;
            proctorExamType = 'all';
            proctorEventType = 'violations';
            proctorHours = '168';
            proctorOffset = 0;
            loadProctoringLogs();
          }
        });

        const tableHost = h('div', { class: 'ops-console-table-wrap mc-er-table-wrap' });
        if (!items.length) {
          tableHost.replaceChildren(
            h('p', {
              class: 'mc-er-empty',
              text: 'Chưa ghi nhận lượt vi phạm hoặc sự kiện phù hợp bộ lọc.'
            })
          );
        } else {
          tableHost.replaceChildren(
            h(
              'table',
              { class: 'ops-console-table mc-proctor-logs-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  h('th', { text: 'Thời gian' }),
                  h('th', { text: 'Học sinh' }),
                  h('th', { text: 'Phòng luyện' }),
                  h('th', { text: 'Đề luyện' }),
                  h('th', { class: 'mc-er-col-right', text: 'Vi phạm' })
                )
              ),
              h(
                'tbody',
                {},
                ...items.map((ev) => {
                  const eType = String(ev.examType || 'thptqg').toLowerCase();
                  const examTitleText = formatExamTitleDisplay(ev.examTitle);
                  const count = Math.max(0, Number(ev.warningCount) || 0);
                  const maxW = Number(ev.maxWarnings) || 3;
                  const vTone =
                    ev.eventType === 'fullscreen_auto_submit' || count > maxW
                      ? 'is-danger'
                      : count > 0
                        ? 'is-warn'
                        : 'is-neutral';
                  const vText = count > 0 ? `${count}/${maxW} lần` : '0 lần';
                  const pct =
                    ev.attemptStatus === 'submitted' && ev.attemptMaxScore > 0
                      ? Math.round((ev.attemptScore / ev.attemptMaxScore) * 1000) / 10
                      : null;

                  const openRowDetail = () =>
                    openStudentAttemptDetailModal(
                      {
                        id: ev.examId,
                        title: ev.examTitle,
                        examCode: ev.examCode,
                        examType: ev.examType
                      },
                      {
                        attemptId: ev.attemptId,
                        uid: ev.uid,
                        studentName: ev.studentName,
                        studentCode: ev.studentCode,
                        status: ev.attemptStatus,
                        score: ev.attemptScore ?? 0,
                        maxScore: ev.attemptMaxScore ?? 0,
                        scorePct: pct,
                        startedAt: ev.attemptStartedAt || ev.createdAt,
                        submittedAt: ev.attemptSubmittedAt,
                        timeSpentSeconds: ev.attemptTimeSpentSeconds,
                        fullscreenExitCount: ev.attemptFullscreenExitCount ?? ev.warningCount ?? 0,
                        submissionReason: ev.attemptSubmissionReason || 'manual'
                      }
                    );

                  return h(
                    'tr',
                    {
                      class: 'mc-er-clickable-row',
                      tabindex: '0',
                      role: 'button',
                      'aria-label': `Xem chi tiết ${ev.studentName || 'học sinh'} - ${examTitleText}`,
                      title: 'Bấm để xem chi tiết nhật ký toàn màn hình',
                      onclick: openRowDetail,
                      onkeydown: (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openRowDetail();
                        }
                      }
                    },
                    h('td', { class: 'mc-er-time-cell', text: formatCompactDateTimeVi(ev.createdAt) }),
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'mc-er-student-line' },
                        h('strong', { class: 'mc-er-student-name', title: ev.studentName, text: ev.studentName || 'Học sinh' }),
                        ev.studentCode ? h('span', { class: 'mc-er-student-code', text: ev.studentCode }) : null,
                        showClassInline && ev.className
                          ? h('span', { class: 'mc-er-class-chip', text: ev.className })
                          : null
                      )
                    ),
                    h(
                      'td',
                      {},
                      h('span', {
                        class: `mc-er-room-type is-${eType}`,
                        text: eType.toUpperCase()
                      })
                    ),
                    h(
                      'td',
                      {},
                      h('span', {
                        class: 'mc-er-exam-title',
                        title: examTitleText,
                        text: examTitleText
                      })
                    ),
                    h(
                      'td',
                      { class: 'mc-er-col-right' },
                      h('span', {
                        class: `mc-er-violation-count ${vTone}`,
                        title: ev.detail || vText,
                        text: vText
                      })
                    )
                  );
                })
              )
            )
          );
        }

        const startIdx = total > 0 ? offset + 1 : 0;
        const endIdx = Math.min(total, offset + items.length);
        const paginationBar =
          total > limit
            ? h(
                'div',
                { class: 'mc-proctor-pagination' },
                h('span', { class: 'meta', text: `Hiển thị ${startIdx}–${endIdx} / ${total} bản ghi` }),
                h(
                  'div',
                  { class: 'ops-pagination-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'ops-page-btn',
                      disabled: offset <= 0,
                      onclick: () => {
                        proctorOffset = Math.max(0, offset - limit);
                        loadProctoringLogs();
                      }
                    },
                    'Trang trước'
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'ops-page-btn',
                      disabled: offset + items.length >= total,
                      onclick: () => {
                        proctorOffset = offset + limit;
                        loadProctoringLogs();
                      }
                    },
                    'Trang sau'
                  )
                )
              )
            : null;

        bodyHost.replaceChildren(...[tableHost, paginationBar].filter(Boolean));
      };

      const loadProctoringLogs = async () => {
        bodyHost.replaceChildren(h('p', { class: 'meta', text: 'Đang tải dữ liệu giám sát trực tiếp...' }));
        try {
          const qs = new URLSearchParams({
            classId: proctorClassFilter || 'all',
            examType: proctorExamType || 'all',
            eventType: proctorEventType || 'violations',
            hours: proctorHours || '168',
            limit: '25',
            offset: String(proctorOffset || 0)
          });
          if (proctorSearch.trim()) qs.set('search', proctorSearch.trim());
          const payload = await api(`/api/practice/proctoring-logs?${qs.toString()}`);
          if (viewingProctorLogs) {
            renderProctorPayload(payload);
          }
        } catch (err) {
          bodyHost.replaceChildren(
            h('p', { class: 'form-error', text: err?.message || 'Không tải được dữ liệu giám sát trực tiếp.' })
          );
        }
      };

      loadProctoringLogs();
      return;
    }

    // =========================================================================
    // MÀN HÌNH CHỌN PHÒNG LUYỆN: 3 Ô THẺ LỚN NHƯ PHẦN BUỔI HỌC (XANH DƯƠNG · XANH LÁ · ĐỎ)
    // =========================================================================
    if (isHubView) {
      const displayGrade = effectiveGrade || (availableThptqgGrades.length === 1 ? availableThptqgGrades[0] : null);
      const hubThptqgMeta = resolveThptqgMeta(displayGrade);
      const roomSpecs = [
        {
          key: 'thptqg',
          badge: hubThptqgMeta.badge,
          title: 'Phòng luyện THPTQG',
          coverSrc: withBasePath('/practice-covers/thptqg.webp'),
          colorClass: 'is-thptqg'
        },
        {
          key: 'hsa',
          badge: 'HSA · ĐÁNH GIÁ NĂNG LỰC',
          title: 'Phòng luyện HSA',
          coverSrc: withBasePath('/practice-covers/hsa.webp'),
          colorClass: 'is-hsa'
        },
        {
          key: 'tsa',
          badge: 'TSA · ĐÁNH GIÁ TƯ DUY',
          title: 'Phòng luyện TSA',
          coverSrc: withBasePath('/practice-covers/tsa.webp'),
          colorClass: 'is-tsa'
        }
      ].filter((spec) => allowedRooms.includes(spec.key));

      const openRoom = (roomKey) => {
        selectedResultsExam = null;
        viewingPastPool = false;
        activeExamType = roomKey;
        modeFilter = 'all';
        sectionFilter = 'all';
        statusFilter = 'all';
        searchQuery = '';
        if (typeof onNavigateExamType === 'function') onNavigateExamType(roomKey);
        renderLobby();
        window.scrollTo?.({ top: 0, behavior: 'smooth' });
      };

      const hubRightActions = h('div', { class: 'mc-hub-right-actions' });
      const staffActionsNode = buildStaffActionsNode({ includePastPool: true, allowUpload: false });
      if (staffActionsNode) {
        hubRightActions.append(staffActionsNode);
      } else if (scopedPastGradePools.length > 0) {
        hubRightActions.append(
          h(
            'button',
            {
              type: 'button',
              class: 'mc-btn mc-btn-outline',
              onclick: () => {
                viewingPastPool = true;
                activeExamType = null;
                if (typeof onNavigateExamType === 'function') onNavigateExamType('past');
                renderLobby();
              }
            },
            'Kho đề đã học (Khối dưới)'
          )
        );
      }

      const hubHeader = h(
        'div',
        { class: 'mc-room-hub-header' },
        h(
          'div',
          { class: 'mc-room-hub-heading' },
          h('h2', { text: 'Phòng luyện thi' })
        ),
        hubRightActions.childNodes.length ? hubRightActions : null
      );

      const hubGrid = h(
        'div',
        { class: 'mc-room-hub-grid' },
        ...roomSpecs.map((spec) =>
          h(
            'article',
            {
              class: `session-grid-card mc-room-hub-card is-clickable-card ${spec.colorClass}`,
              role: 'button',
              tabindex: '0',
              'aria-label': spec.title,
              onclick: () => openRoom(spec.key),
              onkeydown: (e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openRoom(spec.key);
                }
              }
            },
            h(
              'div',
              { class: `session-card-cover has-custom-cover is-clickable mc-room-hub-cover ${spec.colorClass}` },
              h('img', {
                src: spec.coverSrc,
                alt: spec.title,
                class: 'session-cover-custom-img',
                loading: 'eager',
                draggable: false
              }),
              h(
                'div',
                { class: `session-cover-corner-tag mc-room-hub-corner ${spec.colorClass}` },
                h('span', { text: spec.badge })
              )
            ),
            h(
              'div',
              { class: 'session-grid-body mc-room-hub-body' },
              h('h3', { class: 'session-grid-title mc-room-hub-title', text: spec.title })
            )
          )
        )
      );

      root.append(hubHeader, hubGrid);
      container.append(root);
      return;
    }

    // 2. Header Phòng luyện đang mở (Thiết kế Breadcrumb + Unboxed Header chuẩn UI/UX Pro Max)
    const activeThptqgMeta = resolveThptqgMeta(effectiveGrade || gradeFilter);
    const resolvedThptqgGrade = effectiveGrade || gradeFilter;
    const roomMetaMap = {
      thptqg: {
        breadcrumbLabel: activeThptqgMeta.title,
        shortBreadcrumbLabel:
          resolvedThptqgGrade === 10
            ? 'Toán 10 (THPTQG)'
            : resolvedThptqgGrade === 11
              ? 'Toán 11 (THPTQG)'
              : 'Phòng THPTQG',
        title: activeThptqgMeta.title,
        coverSrc: withBasePath('/practice-covers/thptqg.webp')
      },
      hsa: {
        breadcrumbLabel: 'Phòng luyện HSA (Đánh giá năng lực)',
        shortBreadcrumbLabel: 'Phòng HSA',
        title: 'Phòng luyện HSA',
        coverSrc: withBasePath('/practice-covers/hsa.webp')
      },
      tsa: {
        breadcrumbLabel: 'Phòng luyện TSA (Đánh giá tư duy)',
        shortBreadcrumbLabel: 'Phòng TSA',
        title: 'Phòng luyện TSA',
        coverSrc: withBasePath('/practice-covers/tsa.webp')
      }
    };
    const activeRoomMeta = roomMetaMap[currentThemeType] || roomMetaMap.thptqg;

    const roomBreadcrumbIcon = h('span', { class: 'mc-breadcrumb-icon', 'aria-hidden': 'true' });
    roomBreadcrumbIcon.innerHTML =
      '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="6" height="6" rx="1.4"/><rect x="11.5" y="2.5" width="6" height="6" rx="1.4"/><rect x="2.5" y="11.5" width="6" height="6" rx="1.4"/><rect x="11.5" y="11.5" width="6" height="6" rx="1.4"/></svg>';

    const fullBreadcrumbText = viewingPastPool ? 'Kho đề đã học (Khối dưới)' : activeRoomMeta.breadcrumbLabel;
    const shortBreadcrumbText = viewingPastPool ? 'Kho đề khối dưới' : activeRoomMeta.shortBreadcrumbLabel;
    const roomBreadcrumbCurrent = h(
      'span',
      {
        class: 'mc-breadcrumb-current',
        title: fullBreadcrumbText
      },
      h('span', { class: 'mc-label-full', text: fullBreadcrumbText }),
      h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: shortBreadcrumbText })
    );

    const backToExamList = () => {
      selectedResultsExam = null;
      renderLobby();
    };

    const roomBreadcrumbNav = h(
      'nav',
      { class: 'mc-breadcrumb-nav', 'aria-label': 'Điều hướng phòng luyện đề' },
      h(
        'button',
        {
          type: 'button',
          class: 'mc-breadcrumb-root',
          onclick: () => {
            clearBulkSelection({ exitMode: true });
            selectedResultsExam = null;
            viewingPastPool = false;
            activeExamType = null;
            if (typeof onNavigateExamType === 'function') onNavigateExamType(null);
            renderLobby();
          }
        },
        roomBreadcrumbIcon,
        h('span', { text: 'Tất cả phòng luyện' })
      ),
      h('span', { class: 'mc-breadcrumb-sep', 'aria-hidden': 'true', text: '/' }),
      selectedResultsExam
        ? h(
            'button',
            {
              type: 'button',
              class: 'mc-breadcrumb-root',
              onclick: backToExamList
            },
            h('span', { class: 'mc-label-full', text: fullBreadcrumbText }),
            h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: shortBreadcrumbText })
          )
        : roomBreadcrumbCurrent,
      selectedResultsExam ? h('span', { class: 'mc-breadcrumb-sep', 'aria-hidden': 'true', text: '/' }) : null,
      selectedResultsExam
        ? h('span', {
            class: 'mc-breadcrumb-current',
            text: selectedResultsExam.examCode ? `Đề ${selectedResultsExam.examCode}` : 'Kết quả HS'
          })
        : null
    );

    if (selectedResultsExam && effectiveCanViewClassResults) {
      const targetExam = selectedResultsExam;
      const resultsHeader = h(
        'header',
        { class: `session-unboxed-header mc-active-room-header is-${currentThemeType}` },
        roomBreadcrumbNav,
        h(
          'div',
          { class: 'session-unboxed-main-row' },
          h(
            'div',
            { class: 'session-unboxed-title-group' },
            h('h2', {
              class: 'session-unboxed-title',
              text: formatExamTitleDisplay(targetExam.title)
            })
          ),
          h(
            'div',
            { class: 'session-compact-controls' },
            h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-er-back-btn',
                onclick: backToExamList
              },
              uiIcon('arrowLeft', 15),
              h('span', { text: 'Danh sách đề' })
            )
          )
        )
      );

      const resultsCard = h('section', { class: 'ops-console-card mc-exam-results-card' });
      const toolbar = h('div', { class: 'mc-exam-results-toolbar' });
      const bodyHost = h('div', { class: 'mc-exam-results-body' });
      resultsCard.append(toolbar, bodyHost);
      root.append(resultsHeader, resultsCard);
      container.append(root);

      const renderResultsData = (payload) => {
        const submittedAll = Array.isArray(payload?.submitted) ? payload.submitted : [];
        const missingAll = Array.isArray(payload?.missing) ? payload.missing : [];
        const staffPreviewsAll = Array.isArray(payload?.staffPreviews) ? payload.staffPreviews : [];
        const availClasses = Array.isArray(payload?.availableClasses) ? payload.availableClasses : [];
        const showClassInline = !scopedClassId && availClasses.length > 1;

        const formatPracticeScopeLabel = (item) => {
          const parts = [];
          if (item?.practiceMode === 'section' && item?.sectionKey && item.sectionKey !== 'all') {
            parts.push(item.sectionKey === 'part_1' ? 'Phần 1' : item.sectionKey === 'part_2' ? 'Phần 2' : 'Phần 3');
          }
          if (item?.selectedCombination) {
            parts.push(
              String(item.selectedCombination).toLowerCase() === 'english'
                ? 'Tiếng Anh'
                : String(item.selectedCombination).toUpperCase()
            );
          }
          return parts.join(' · ');
        };

        const formatViolationText = (s) => {
          const isAutoSubmit = s.submissionReason === 'fullscreen_violation_limit';
          const rawCount = Math.max(0, Number(s.fullscreenExitCount) || 0);
          const displayCount = isAutoSubmit && rawCount === 0 ? 4 : rawCount;
          const vTone =
            isAutoSubmit || displayCount > 3 ? 'is-danger' : displayCount > 0 ? 'is-warn' : 'is-neutral';
          const vText = displayCount > 0 ? `${displayCount}/3 lần` : '0 lần';
          const vTitle = isAutoSubmit
            ? `Tự động nộp khi thoát toàn màn hình (${displayCount}/3 lần)`
            : displayCount > 0
              ? `Thoát toàn màn hình ${displayCount}/3 lần`
              : 'Hoàn thành bình thường, không vi phạm';
          return { vText, vTone, vTitle };
        };

        const getFilteredMissing = () => {
          const q = resultsSearch.trim().toLowerCase();
          return missingAll.filter((m) => {
            if (!q) return true;
            return `${m.studentName || ''} ${m.studentCode || ''} ${m.className || ''}`.toLowerCase().includes(q);
          });
        };

        const getFilteredStaffPreviews = () => {
          const q = resultsSearch.trim().toLowerCase();
          return staffPreviewsAll.filter((p) => {
            if (!q) return true;
            return `${p.staffName || ''} ${p.roleLabel || ''} ${formatPracticeScopeLabel(p)}`.toLowerCase().includes(q);
          });
        };

        const getFilteredSubmitted = () => {
          const q = resultsSearch.trim().toLowerCase();
          return submittedAll.filter((s) => {
            if (resultsProctorFilter === 'flagged' && !(s.fullscreenExitCount > 0)) return false;
            if (resultsProctorFilter === 'auto_submitted' && s.submissionReason !== 'fullscreen_violation_limit') {
              return false;
            }
            if (q && !`${s.studentName || ''} ${s.studentCode || ''} ${s.className || ''}`.toLowerCase().includes(q)) {
              return false;
            }
            return true;
          });
        };

        const submittedTabBtn = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(resultsTab === 'submitted'),
            class: `mc-room-segmented-tab is-${currentThemeType}${resultsTab === 'submitted' ? ' is-active' : ''}`,
            onclick: () => {
              if (resultsTab === 'submitted') return;
              resultsTab = 'submitted';
              renderResultsData(payload);
            }
          },
          `Đã nộp (${submittedAll.length})`
        );
        const missingTabBtn = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(resultsTab === 'missing'),
            class: `mc-room-segmented-tab is-${currentThemeType}${resultsTab === 'missing' ? ' is-active' : ''}`,
            onclick: () => {
              if (resultsTab === 'missing') return;
              resultsTab = 'missing';
              renderResultsData(payload);
            }
          },
          `Chưa làm (${missingAll.length})`
        );
        const staffPreviewTabBtn = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(resultsTab === 'staff_preview'),
            title: 'Kết quả làm thử đề của Ban điều hành',
            class: `mc-room-segmented-tab is-${currentThemeType}${resultsTab === 'staff_preview' ? ' is-active' : ''}`,
            onclick: () => {
              if (resultsTab === 'staff_preview') return;
              resultsTab = 'staff_preview';
              renderResultsData(payload);
            }
          },
          `Làm thử (${staffPreviewsAll.length})`
        );

        const tabsGroup = h(
          'div',
          {
            class: 'mc-room-segmented-tabs mc-er-tabs has-staff-tab',
            role: 'tablist',
            'aria-label': 'Trạng thái nộp bài của học sinh và lượt làm thử của Ban điều hành'
          },
          submittedTabBtn,
          missingTabBtn,
          staffPreviewTabBtn
        );

        const erSearchIcon = h('span', { class: 'ops-search-icon', 'aria-hidden': 'true' });
        erSearchIcon.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

        const searchInput = h('input', {
          type: 'search',
          class: 'ops-search-input',
          value: resultsSearch,
          placeholder: resultsTab === 'staff_preview' ? 'Tìm tên, vai trò BĐH…' : 'Tìm tên, mã HS…',
          'aria-label':
            resultsTab === 'staff_preview'
              ? 'Tìm thành viên Ban điều hành trong kết quả làm thử'
              : 'Tìm học sinh trong kết quả đề luyện',
          oninput: (e) => {
            resultsSearch = e.target.value;
            drawTableOnly();
          }
        });

        const classSelect =
          resultsTab !== 'staff_preview' && !scopedClassId && availClasses.length > 1
            ? h(
                'select',
                {
                  class: 'mc-er-select mc-er-class-select',
                  'aria-label': 'Lọc theo lớp',
                  onchange: (e) => {
                    resultsClassFilter = e.target.value;
                    loadExamResults();
                  }
                },
                h('option', { value: '', selected: resultsClassFilter === '', text: 'Tất cả lớp' }),
                ...availClasses.map((c) => {
                  const label = /^lớp\b/i.test(String(c.name || '').trim()) ? String(c.name).trim() : `Lớp ${c.name}`;
                  return h('option', { value: c.id, selected: resultsClassFilter === c.id, text: label });
                })
              )
            : null;

        const proctorSelect =
          resultsTab === 'submitted'
            ? h(
                'select',
                {
                  class: 'mc-er-select mc-er-event-select',
                  'aria-label': 'Lọc theo mức độ vi phạm',
                  onchange: (e) => {
                    resultsProctorFilter = e.target.value;
                    renderResultsData(payload);
                  }
                },
                h('option', { value: 'all', selected: resultsProctorFilter === 'all', text: 'Tất cả bài nộp' }),
                h('option', { value: 'flagged', selected: resultsProctorFilter === 'flagged', text: 'Có vi phạm' }),
                h('option', { value: 'auto_submitted', selected: resultsProctorFilter === 'auto_submitted', text: 'Tự nộp (>3 lần)' })
              )
            : null;

        const exportCsvBtn = h(
          'button',
          {
            type: 'button',
            class: 'ops-action-btn mc-er-export-btn',
            'aria-label': 'Xuất CSV',
            title: 'Xuất CSV',
            onclick: () => {
              const slug = String(targetExam.examCode || targetExam.id || 'de-luyen')
                .toLowerCase()
                .replace(/[^a-z0-9_-]+/g, '-');
              const dateStr = new Date().toISOString().slice(0, 10);
              if (resultsTab === 'staff_preview') {
                const rows = getFilteredStaffPreviews();
                if (!rows.length) {
                  status('Không có dữ liệu làm thử của Ban điều hành để xuất CSV.', true);
                  return;
                }
                const headers = [
                  'Thanh_vien_BDH',
                  'Vai_tro',
                  'Lan_lam_thu',
                  'Pham_vi',
                  'Trang_thai',
                  'Diem',
                  'Thang_diem',
                  'Thoi_gian_lam_giay',
                  'Thoi_diem_nop'
                ];
                const lines = [
                  headers.map(safeCsvCell).join(','),
                  ...rows.map((p) =>
                    [
                      p.staffName || '',
                      p.roleLabel || '',
                      p.attemptNo ?? 1,
                      formatPracticeScopeLabel(p) || 'Cả đề',
                      p.status === 'submitted' ? 'Đã nộp' : 'Đang làm thử',
                      p.status === 'submitted' ? (p.score ?? 0) : '',
                      p.status === 'submitted' ? (p.maxScore ?? 0) : '',
                      p.status === 'submitted' ? (p.timeSpentSeconds ?? '') : '',
                      p.status === 'submitted' ? formatDateTimeVi(p.submittedAt) : formatDateTimeVi(p.startedAt)
                    ]
                      .map(safeCsvCell)
                      .join(',')
                  )
                ];
                const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `mc-lam-thu-bdh-${slug}-${dateStr}.csv`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                return;
              }
              if (resultsTab === 'missing') {
                const rows = getFilteredMissing();
                if (!rows.length) {
                  status('Không có dữ liệu học sinh chưa làm để xuất CSV.', true);
                  return;
                }
                const headers = ['Hoc_sinh', 'Ma_HS', 'Lop', 'Trang_thai'];
                const lines = [
                  headers.map(safeCsvCell).join(','),
                  ...rows.map((m) =>
                    [
                      m.studentName || '',
                      m.studentCode || '',
                      m.className || '',
                      m.inProgress ? 'Đang làm' : 'Chưa làm'
                    ]
                      .map(safeCsvCell)
                      .join(',')
                  )
                ];
                const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `mc-chua-lam-${slug}-${dateStr}.csv`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                return;
              }

              const rows = getFilteredSubmitted();
              if (!rows.length) {
                status('Không có dữ liệu kết quả bài làm để xuất CSV.', true);
                return;
              }
              const headers = [
                'Hoc_sinh',
                'Ma_HS',
                'Lop',
                'Diem',
                'Thang_diem',
                'Thoi_gian_lam_giay',
                'Thoi_diem_nop',
                'Vi_pham'
              ];
              const lines = [
                headers.map(safeCsvCell).join(','),
                ...rows.map((s) => {
                  const { vText } = formatViolationText(s);
                  return [
                    s.studentName || '',
                    s.studentCode || '',
                    s.className || '',
                    s.score ?? 0,
                    s.maxScore ?? 0,
                    s.timeSpentSeconds ?? '',
                    formatDateTimeVi(s.submittedAt),
                    vText
                  ]
                    .map(safeCsvCell)
                    .join(',');
                })
              ];
              const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `mc-ket-qua-${slug}-${dateStr}.csv`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
          },
          uiIcon('download', 16),
          h('span', { class: 'mc-er-export-label', text: 'Xuất CSV' })
        );

        const defaultResultsClass = scopedClassId || '';
        const resultsActiveCount =
          (classSelect && resultsClassFilter !== defaultResultsClass ? 1 : 0) +
          (proctorSelect && resultsProctorFilter !== 'all' ? 1 : 0);
        const resultsSummaryParts = [
          classSelect && resultsClassFilter !== '' ? getSelectedOptionLabel(classSelect) : '',
          proctorSelect && resultsProctorFilter !== 'all' ? getSelectedOptionLabel(proctorSelect) : ''
        ].filter(Boolean);

        const controlsWrap = h('div', { class: 'mc-exam-results-controls' });
        renderCompactToolbarWithFilterPanel({
          toolbarEl: controlsWrap,
          panelId: 'results-filter-panel',
          searchBox: h('label', { class: 'ops-search-box mc-er-search-box' }, erSearchIcon, searchInput),
          exportBtn: exportCsvBtn,
          fields: [
            { label: 'Lớp', controlEl: classSelect, wide: true },
            { label: 'Mức độ vi phạm', controlEl: proctorSelect, wide: true }
          ],
          activeCount: resultsActiveCount,
          isOpen: resultsFiltersOpen,
          summaryText: resultsSummaryParts.join(' · '),
          onToggle: (nextOpen) => {
            resultsFiltersOpen = nextOpen;
          },
          onReset: () => {
            const classChanged = Boolean(classSelect && resultsClassFilter !== defaultResultsClass);
            resultsClassFilter = defaultResultsClass;
            resultsProctorFilter = 'all';
            if (classChanged) {
              loadExamResults();
            } else {
              renderResultsData(payload);
            }
          }
        });
        toolbar.replaceChildren(tabsGroup, controlsWrap);

        const tableHost = h('div', { class: 'ops-console-table-wrap mc-er-table-wrap' });
        bodyHost.replaceChildren(tableHost);

        function drawTableOnly() {
          if (resultsTab === 'staff_preview') {
            const rows = getFilteredStaffPreviews();
            if (!rows.length) {
              tableHost.replaceChildren(
                h('p', {
                  class: 'mc-er-empty',
                  text: staffPreviewsAll.length
                    ? 'Không tìm thấy lượt làm thử phù hợp.'
                    : 'Chưa có lượt làm thử đề nào từ Ban điều hành.'
                })
              );
              return;
            }
            const tbl = h(
              'table',
              { class: 'ops-console-table mc-exam-results-table mc-exam-staff-preview-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  h('th', { text: 'Ban điều hành' }),
                  h('th', { text: 'Điểm' }),
                  h('th', { text: 'Thời gian' }),
                  h('th', { class: 'mc-er-col-right', text: 'Chi tiết' })
                )
              ),
              h(
                'tbody',
                {},
                ...rows.map((p) => {
                  const isSubmitted = p.status === 'submitted';
                  const scopeLabel = formatPracticeScopeLabel(p);
                  const openPreviewResult = () =>
                    openAttemptResultById(targetExam, p.attemptId, {
                      returnToClassResults: true,
                      isPreview: true
                    });
                  const rowProps = isSubmitted
                    ? {
                        class: 'mc-er-clickable-row',
                        tabindex: '0',
                        role: 'button',
                        'aria-label': `Xem bài làm thử lần ${p.attemptNo} của ${p.staffName || 'Ban điều hành'}`,
                        title: 'Bấm để xem bài làm thử, điểm số & lời giải chi tiết',
                        onclick: openPreviewResult,
                        onkeydown: (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openPreviewResult();
                          }
                        }
                      }
                    : {};
                  return h(
                    'tr',
                    rowProps,
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'mc-er-student-line' },
                        h('strong', { class: 'mc-er-student-name', title: p.staffName, text: p.staffName || 'Ban điều hành' }),
                        p.roleLabel
                          ? h('span', { class: 'mc-er-class-chip is-staff-role', text: p.roleLabel })
                          : null,
                        h('span', { class: 'mc-er-student-code', text: `Lần ${p.attemptNo || 1}` }),
                        scopeLabel ? h('span', { class: 'mc-er-class-chip', text: scopeLabel }) : null
                      )
                    ),
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'mc-er-score-cell' },
                        h('strong', { text: isSubmitted ? `${p.score}/${p.maxScore}` : '—' })
                      )
                    ),
                    h(
                      'td',
                      { class: 'mc-er-time-cell' },
                      isSubmitted
                        ? `${formatCompactDurationVi(p.timeSpentSeconds)} · ${formatCompactDateTimeVi(p.submittedAt)}`
                        : `Bắt đầu ${formatCompactDateTimeVi(p.startedAt)}`
                    ),
                    h(
                      'td',
                      { class: 'mc-er-col-right' },
                      isSubmitted
                        ? h('span', { class: 'mc-er-view-link', text: 'Xem bài làm' })
                        : h('span', { class: 'mc-er-missing-status is-in-progress', text: 'Đang làm thử' })
                    )
                  );
                })
              )
            );
            tableHost.replaceChildren(tbl);
            return;
          }

          if (resultsTab === 'missing') {
            const rows = getFilteredMissing();
            if (!rows.length) {
              tableHost.replaceChildren(
                h('p', {
                  class: 'mc-er-empty',
                  text: missingAll.length ? 'Không tìm thấy học sinh phù hợp.' : 'Tất cả học sinh trong lớp đã nộp bài.'
                })
              );
              return;
            }
            const tbl = h(
              'table',
              { class: 'ops-console-table mc-exam-missing-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  h('th', { text: 'Học sinh' }),
                  h('th', { text: 'Mã HS' }),
                  h('th', { class: 'mc-er-col-right', text: 'Trạng thái' })
                )
              ),
              h(
                'tbody',
                {},
                ...rows.map((m) =>
                  h(
                    'tr',
                    {},
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'mc-er-student-line' },
                        h('strong', { class: 'mc-er-student-name', title: m.studentName, text: m.studentName }),
                        showClassInline && m.className
                          ? h('span', { class: 'mc-er-class-chip', text: m.className })
                          : null
                      )
                    ),
                    h('td', { class: 'mc-er-code-cell', text: m.studentCode || '—' }),
                    h(
                      'td',
                      { class: 'mc-er-col-right' },
                      h('span', {
                        class: `mc-er-missing-status ${m.inProgress ? 'is-in-progress' : 'is-pending'}`,
                        title: m.inProgress && m.startedAt ? `Bắt đầu lúc ${formatCompactDateTimeVi(m.startedAt)}` : '',
                        text: m.inProgress ? 'Đang làm' : 'Chưa làm'
                      })
                    )
                  )
                )
              )
            );
            tableHost.replaceChildren(tbl);
            return;
          }

          const rows = getFilteredSubmitted();

          if (!rows.length) {
            tableHost.replaceChildren(
              h('p', {
                class: 'mc-er-empty',
                text: submittedAll.length ? 'Không có lượt làm bài phù hợp bộ lọc.' : 'Chưa có học sinh nào nộp đề luyện này.'
              })
            );
            return;
          }

          const tbl = h(
            'table',
            { class: 'ops-console-table mc-exam-results-table' },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { text: 'Học sinh' }),
                h('th', { text: 'Điểm' }),
                h('th', { text: 'Thời gian' }),
                h('th', { class: 'mc-er-col-right', text: 'Vi phạm' })
              )
            ),
            h(
              'tbody',
              {},
              ...rows.map((s) => {
                const { vText, vTone, vTitle } = formatViolationText(s);
                const openRowDetail = () => openStudentAttemptDetailModal(targetExam, s);

                return h(
                  'tr',
                  {
                    class: 'mc-er-clickable-row',
                    tabindex: '0',
                    role: 'button',
                    'aria-label': `Xem chi tiết bài làm của ${s.studentName || 'học sinh'}`,
                    title: 'Bấm để xem chi tiết bài làm và nhật ký toàn màn hình',
                    onclick: openRowDetail,
                    onkeydown: (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openRowDetail();
                      }
                    }
                  },
                  h(
                    'td',
                    {},
                    h(
                      'div',
                      { class: 'mc-er-student-line' },
                      h('strong', { class: 'mc-er-student-name', title: s.studentName, text: s.studentName }),
                      s.studentCode ? h('span', { class: 'mc-er-student-code', text: s.studentCode }) : null,
                      showClassInline && s.className
                        ? h('span', { class: 'mc-er-class-chip', text: s.className })
                        : null
                    )
                  ),
                  h(
                    'td',
                    {},
                    h('div', { class: 'mc-er-score-cell' }, h('strong', { text: `${s.score}/${s.maxScore}` }))
                  ),
                  h(
                    'td',
                    { class: 'mc-er-time-cell' },
                    `${formatCompactDurationVi(s.timeSpentSeconds)} · ${formatCompactDateTimeVi(s.submittedAt)}`
                  ),
                  h(
                    'td',
                    { class: 'mc-er-col-right' },
                    h('span', {
                      class: `mc-er-violation-count ${vTone}`,
                      title: vTitle,
                      text: vText
                    })
                  )
                );
              })
            )
          );
          tableHost.replaceChildren(tbl);
        }

        drawTableOnly();
      };

      const loadExamResults = async () => {
        const key = `${targetExam.id}:${resultsClassFilter || 'all'}`;
        if (resultsCacheByKey.has(key)) {
          renderResultsData(resultsCacheByKey.get(key));
          return;
        }
        toolbar.replaceChildren();
        bodyHost.replaceChildren(h('p', { class: 'meta', text: 'Đang tải kết quả làm bài của học sinh...' }));
        try {
          const qs = resultsClassFilter ? `?classId=${encodeURIComponent(resultsClassFilter)}` : '';
          const payload = await api(`/api/practice/exams/${encodeURIComponent(targetExam.id)}/class-results${qs}`);
          resultsCacheByKey.set(key, payload);
          if (selectedResultsExam?.id === targetExam.id) {
            renderResultsData(payload);
          }
        } catch (err) {
          bodyHost.replaceChildren(
            h('p', { class: 'form-error', text: err?.message || 'Không tải được kết quả học sinh cho đề này.' })
          );
        }
      };

      loadExamResults();
      return;
    }

    const staffActionsNode = buildStaffActionsNode({ allowUpload: !viewingPastPool && Boolean(activeExamType) });
    const roomBannerBar = h(
      'header',
      { class: `session-unboxed-header mc-active-room-header is-${currentThemeType}` },
      roomBreadcrumbNav,
      h(
        'div',
        { class: 'session-unboxed-main-row' },
        h(
          'div',
          { class: 'session-unboxed-title-group' },
          h('h2', {
            class: 'session-unboxed-title',
            text: viewingPastPool ? 'Kho đề đã học (Khối dưới)' : activeRoomMeta.title
          })
        ),
        staffActionsNode
          ? h('div', { class: 'session-compact-controls' }, staffActionsNode)
          : null
      )
    );
    root.append(roomBannerBar);
    if (!viewingPastPool) {
      const deviceNotice = createPracticeDeviceNotice(currentThemeType);
      if (deviceNotice) root.append(deviceNotice);
    }

    // 3. Thanh Tìm kiếm + Sắp xếp (Chuẩn 100% như phần Buổi học)
    const searchIconSpan = h('span', { class: 'session-catalog-search-icon', 'aria-hidden': 'true' });
    searchIconSpan.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

    const thptqgGradeTabs =
      !viewingPastPool && !effectiveGrade && activeExamType === 'thptqg' && availableThptqgGrades.length > 1
        ? h(
            'div',
            { class: 'mc-room-segmented-tabs', role: 'tablist', 'aria-label': 'Chọn kho đề THPTQG theo khối' },
            ...availableThptqgGrades.map((g) => {
              const isAct = gradeFilter === g;
              return h(
                'button',
                {
                  type: 'button',
                  role: 'tab',
                  'aria-selected': String(isAct),
                  class: `mc-room-segmented-tab is-thptqg${isAct ? ' is-active' : ''}`,
                  onclick: () => {
                    if (gradeFilter === g) return;
                    gradeFilter = g;
                    clearBulkSelection({ exitMode: true });
                    renderLobby();
                  }
                },
                `Khối ${g}`
              );
            })
          )
        : null;

    const usesExamSequence = !viewingPastPool && ['hsa', 'tsa'].includes(activeExamType);
    const searchBarRow = h(
      'div',
      { class: 'session-catalog-topbar' },
      thptqgGradeTabs,
      h(
        'label',
        { class: 'session-catalog-search-box' },
        searchIconSpan,
        h('input', {
          type: 'search',
          class: 'session-catalog-search-input',
          value: searchQuery,
          'aria-label':
            activeExamType === 'thptqg'
              ? 'Tìm đề thi thử THPTQG môn Toán'
              : activeExamType === 'hsa'
                ? 'Tìm đề thi Đánh giá năng lực (HSA)'
                : 'Tìm đề thi Đánh giá tư duy (TSA)',
          placeholder: 'Tìm đề…',
          oninput: (e) => {
            searchQuery = e.target.value;
            renderExamCardsGrid();
          }
        })
      ),
      h(
        'label',
        { class: 'session-catalog-sort-box' },
        h('span', { class: 'session-catalog-sort-prefix', text: 'Sắp xếp:' }),
        h(
          'select',
          {
            class: 'session-catalog-sort-select',
            'aria-label': 'Sắp xếp danh sách đề thi',
            onchange: (e) => {
              sortMode = e.target.value;
              renderExamCardsGrid();
            }
          },
          h('option', { value: 'priority', selected: sortMode === 'priority', text: usesExamSequence ? 'Theo thứ tự đề' : 'Ưu tiên' }),
          h('option', { value: 'newest', selected: sortMode === 'newest', text: 'Mới nhất' }),
          h('option', { value: 'popular', selected: sortMode === 'popular', text: 'Nhiều lượt làm' })
        )
      ),
      !viewingPastPool && effectiveIsStaff && access.canManageAny
        ? h(
            'button',
            {
              type: 'button',
              class: `mc-btn mc-btn-outline mc-bulk-select-toggle-btn${bulkSelectMode ? ' is-active' : ''}`,
              'aria-pressed': String(bulkSelectMode),
              title: bulkSelectMode ? 'Thoát chế độ chọn nhiều đề' : 'Chọn nhiều đề để xóa cùng lúc',
              onclick: () => {
                bulkSelectMode = !bulkSelectMode;
                if (!bulkSelectMode) selectedExamIds.clear();
                renderLobby();
              }
            },
            uiIcon('check', 15),
            h('span', { text: bulkSelectMode ? 'Đang chọn' : 'Chọn nhiều' })
          )
        : null
    );
    root.append(searchBarRow);

    const gridSection = h('section', { class: 'mc-9study-catalog-section' });
    root.append(gridSection);
    container.append(root);

    function renderExamCardsGrid() {
      gridSection.replaceChildren();

      const filtered = allExams.filter((ex) => {
        if (!isPortalExamVisible(ex)) return false;
        if (viewingPastPool) {
          if (!ex.isPastPool) return false;
          if (effectiveGrade && (Number(ex.targetGrade) || 12) >= effectiveGrade) return false;
        } else {
          if (ex.isPastPool) return false;
          if (ex.examType !== activeExamType) return false;
          const targetPoolGrade =
            effectiveGrade || (activeExamType === 'thptqg' ? gradeFilter : activeExamType === 'hsa' ? 12 : null);
          if (targetPoolGrade && !matchesGradeScope(ex, targetPoolGrade)) return false;
        }

        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          if (
            !String(ex.title || '').toLowerCase().includes(q) &&
            !String(ex.examCode || '').toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });

      if (sortMode === 'popular') {
        filtered.sort((a, b) => (b.attemptCount || 0) - (a.attemptCount || 0));
      } else if (sortMode === 'newest') {
        filtered.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      } else if (usesExamSequence) {
        filtered.sort(comparePracticeExamSequence);
      }

      if (!filtered.length) {
        gridSection.append(
          h(
            'div',
            { class: 'mc-lobby-empty-box' },
            h('strong', { text: 'Chưa có đề thi nào trong phòng luyện này.' }),
            h('p', {
              class: 'meta',
              text: effectiveIsStaff
                ? 'Nhấn nút "+ Đăng tải đề Word (.docx)" ở góc trên bên phải để thêm bộ đề mới.'
                : 'Giáo viên sẽ cập nhật bộ đề mới cho kỳ thi này trong thời gian tới.'
            })
          )
        );
        return;
      }

      const manageableFiltered = filtered.filter((ex) => Boolean(effectiveIsStaff && access.canManageAny && ex.canManage));
      const manageableIdSet = new Set(manageableFiltered.map((ex) => ex.id));
      for (const sid of [...selectedExamIds]) {
        if (!manageableIdSet.has(sid)) selectedExamIds.delete(sid);
      }
      const selectedInView = manageableFiltered.filter((ex) => selectedExamIds.has(ex.id));

      if (bulkSelectMode && effectiveIsStaff && access.canManageAny) {
        const totalManageable = manageableFiltered.length;
        const allSelected = totalManageable > 0 && selectedInView.length === totalManageable;
        const someSelected = selectedInView.length > 0 && !allSelected;
        const splitWrap = h('div', { class: 'mc-bulk-select-split' });
        let isBulkMenuOpen = false;
        let cleanupBulkMenuListeners = null;

        const checkboxVisual = h(
          'span',
          {
            class: `mc-bulk-select-checkbox${allSelected ? ' is-checked' : someSelected ? ' is-indeterminate' : ''}`,
            'aria-hidden': 'true'
          },
          allSelected ? uiIcon('check', 12) : someSelected ? uiIcon('minus', 12) : null
        );

        const selectAllItem = h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            class: 'mc-bulk-select-menu-item',
            text: 'Tất cả'
          }
        );

        const clearAllItem = h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            class: 'mc-bulk-select-menu-item',
            text: 'Bỏ chọn tất cả'
          }
        );

        const bulkMenuItems = [selectAllItem, clearAllItem];
        const bulkSelectMenu = h(
          'div',
          {
            class: 'mc-bulk-select-menu',
            role: 'menu',
            'aria-label': 'Tùy chọn chọn đề',
            hidden: true
          },
          selectAllItem,
          clearAllItem
        );

        const caretBtn = h(
          'button',
          {
            type: 'button',
            class: 'mc-bulk-select-caret',
            disabled: totalManageable === 0,
            'aria-haspopup': 'menu',
            'aria-expanded': 'false',
            'aria-label': 'Tùy chọn chọn đề'
          },
          uiIcon('caretDown', 16)
        );

        function closeBulkSelectMenu({ restoreFocus = false } = {}) {
          if (!isBulkMenuOpen) return;
          isBulkMenuOpen = false;
          splitWrap.classList.remove('is-open');
          caretBtn.classList.remove('is-open');
          caretBtn.setAttribute('aria-expanded', 'false');
          bulkSelectMenu.hidden = true;
          if (cleanupBulkMenuListeners) {
            cleanupBulkMenuListeners();
            cleanupBulkMenuListeners = null;
          }
          if (restoreFocus && caretBtn.isConnected) {
            caretBtn.focus();
          }
        }

        function openBulkSelectMenu({ focusFirst = false } = {}) {
          if (isBulkMenuOpen || caretBtn.disabled) return;
          isBulkMenuOpen = true;
          splitWrap.classList.add('is-open');
          caretBtn.classList.add('is-open');
          caretBtn.setAttribute('aria-expanded', 'true');
          bulkSelectMenu.hidden = false;

          const onDocPointerDown = (ev) => {
            if (!splitWrap.isConnected) {
              closeBulkSelectMenu({ restoreFocus: false });
              return;
            }
            if (!splitWrap.contains(ev.target)) {
              closeBulkSelectMenu({ restoreFocus: false });
            }
          };

          const onDocKeyDown = (ev) => {
            if (!splitWrap.isConnected) {
              closeBulkSelectMenu({ restoreFocus: false });
              return;
            }
            if (ev.key === 'Escape') {
              ev.preventDefault();
              closeBulkSelectMenu({ restoreFocus: true });
            } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
              ev.preventDefault();
              const idx = bulkMenuItems.indexOf(document.activeElement);
              const nextIdx =
                idx === -1
                  ? ev.key === 'ArrowDown'
                    ? 0
                    : bulkMenuItems.length - 1
                  : (idx + (ev.key === 'ArrowDown' ? 1 : -1) + bulkMenuItems.length) % bulkMenuItems.length;
              bulkMenuItems[nextIdx]?.focus();
            } else if (ev.key === 'Tab') {
              closeBulkSelectMenu({ restoreFocus: false });
            }
          };

          document.addEventListener('pointerdown', onDocPointerDown, true);
          document.addEventListener('keydown', onDocKeyDown);
          cleanupBulkMenuListeners = () => {
            document.removeEventListener('pointerdown', onDocPointerDown, true);
            document.removeEventListener('keydown', onDocKeyDown);
          };

          if (focusFirst) {
            selectAllItem.focus();
          }
        }

        selectAllItem.addEventListener('click', () => {
          for (const ex of manageableFiltered) selectedExamIds.add(ex.id);
          closeBulkSelectMenu({ restoreFocus: false });
          renderExamCardsGrid();
        });

        clearAllItem.addEventListener('click', () => {
          selectedExamIds.clear();
          closeBulkSelectMenu({ restoreFocus: false });
          renderExamCardsGrid();
        });

        caretBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (isBulkMenuOpen) {
            closeBulkSelectMenu({ restoreFocus: false });
          } else {
            openBulkSelectMenu({ focusFirst: false });
          }
        });

        caretBtn.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowDown' && !isBulkMenuOpen) {
            ev.preventDefault();
            openBulkSelectMenu({ focusFirst: true });
          }
        });

        const checkboxBtn = h(
          'button',
          {
            type: 'button',
            role: 'checkbox',
            class: 'mc-bulk-select-box',
            disabled: totalManageable === 0,
            'aria-checked': allSelected ? 'true' : someSelected ? 'mixed' : 'false',
            'aria-label': selectedInView.length > 0 ? 'Bỏ chọn tất cả' : 'Chọn tất cả',
            onclick: () => {
              if (selectedInView.length > 0) {
                selectedExamIds.clear();
              } else {
                for (const ex of manageableFiltered) selectedExamIds.add(ex.id);
              }
              closeBulkSelectMenu({ restoreFocus: false });
              renderExamCardsGrid();
            }
          },
          checkboxVisual
        );

        splitWrap.append(checkboxBtn, caretBtn, bulkSelectMenu);

        const selectionBar = h(
          'div',
          { class: 'mc-bulk-selection-bar', role: 'region', 'aria-label': 'Thanh thao tác chọn nhiều đề' },
          h(
            'div',
            { class: 'mc-bulk-selection-left' },
            splitWrap,
            h(
              'span',
              { class: 'mc-bulk-selection-count' },
              h('span', { class: 'mc-label-full', text: `Đã chọn ${selectedInView.length}/${manageableFiltered.length} đề` }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: `${selectedInView.length}/${manageableFiltered.length} đề` })
            )
          ),
          h(
            'div',
            { class: 'mc-bulk-selection-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-danger mc-btn-sm',
                disabled: selectedInView.length === 0,
                'aria-label': selectedInView.length > 0 ? `Xóa ${selectedInView.length} đề đã chọn` : 'Xóa đề đã chọn',
                onclick: () =>
                  openBulkDeleteExamsConfirmModal(selectedInView, async (onProgress) => {
                    const total = selectedInView.length;
                    let deletedDone = 0;
                    const BATCH_SIZE = 10;
                    for (let i = 0; i < total; i += BATCH_SIZE) {
                      const batchIds = selectedInView.slice(i, i + BATCH_SIZE).map((item) => item.id);
                      await api('/api/admin/practice/exams', {
                        method: 'POST',
                        body: {
                          action: 'bulk_delete_exams',
                          examIds: batchIds
                        }
                      });
                      deletedDone += batchIds.length;
                      if (typeof onProgress === 'function') onProgress(deletedDone, total);
                    }
                    clearBulkSelection({ exitMode: true });
                    status(`Đã xóa ${total} đề thi khỏi phòng luyện.`, false, 'success');
                    await reloadPortal();
                  })
              },
              uiIcon('trash', 15),
              h('span', { class: 'mc-label-full', text: selectedInView.length > 0 ? `Xóa ${selectedInView.length} đề đã chọn` : 'Xóa đề đã chọn' }),
              h('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: selectedInView.length > 0 ? `Xóa (${selectedInView.length})` : 'Xóa' })
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mc-btn mc-btn-outline mc-btn-sm',
                onclick: () => {
                  clearBulkSelection({ exitMode: true });
                  renderLobby();
                }
              },
              'Hủy'
            )
          )
        );
        gridSection.append(selectionBar);
      }

      const nowRef = getServerNow();
      const cardsGrid = h('div', { class: 'session-visual-grid mc-9study-cards-grid' });
      for (const ex of filtered) {
        const att = attemptsByExam[ex.id] || { inProgressAttempt: null, history: [], previewInProgressAttempt: null, previewHistory: [] };
        const inProg = att.inProgressAttempt;
        const history = att.history || [];
        const previewInProg = att.previewInProgressAttempt || null;
        const previewHistory = att.previewHistory || [];
        const latestAttempt = history[history.length - 1] || null;
        const canManageExam = Boolean(effectiveIsStaff && access.canManageAny && ex.canManage);
        const showClassResultsCardAction = Boolean(effectiveCanViewClassResults && !viewingPastPool);
        const isScheduledPending = Boolean(
          ex.status === 'published' && ex.scheduledOpensAt && ex.scheduledOpensAt > nowRef
        );
        const isClosedExam = Boolean(
          ex.status === 'published' && ex.scheduledClosesAt && ex.scheduledClosesAt <= nowRef
        );
        const isBulkSelectableCard = Boolean(bulkSelectMode && canManageExam);
        const isBulkSelectedCard = Boolean(isBulkSelectableCard && selectedExamIds.has(ex.id));
        const toggleCardBulkSelect = () => {
          if (!isBulkSelectableCard) return;
          if (selectedExamIds.has(ex.id)) selectedExamIds.delete(ex.id);
          else selectedExamIds.add(ex.id);
          renderExamCardsGrid();
        };

        const cardMenuItems = [];
        if (showClassResultsCardAction && !canManageExam) {
          cardMenuItems.push({
            label: 'Làm thử',
            hint: previewInProg ? 'Đang dở' : '',
            icon: 'play',
            onSelect: () => openExamEntryFlow(ex, { isPreview: true })
          });
          if (previewHistory.length > 0) {
            cardMenuItems.push({
              label: 'Lịch sử làm thử',
              hint: `${previewHistory.length} lần`,
              icon: 'history',
              onSelect: () => openExamHistoryModal(ex, previewHistory, { isPreview: true })
            });
          }
        }
        if (history.length > 0) {
          cardMenuItems.push({
            label: 'Lịch sử làm bài',
            hint: `${history.length} lần`,
            icon: 'history',
            onSelect: () => openExamHistoryModal(ex, history)
          });
        }
        if (canManageExam) {
          cardMenuItems.push(
            {
              label: 'Sửa đề',
              icon: 'edit',
              dividerBefore: history.length > 0,
              onSelect: () => openExistingExamInEditor(ex.id)
            },
            {
              label: 'Làm thử',
              hint: previewInProg ? 'Đang dở' : '',
              icon: 'play',
              onSelect: () => openExamEntryFlow(ex, { isPreview: true })
            },
            ...(previewHistory.length > 0
              ? [
                  {
                    label: 'Lịch sử làm thử',
                    hint: `${previewHistory.length} lần`,
                    icon: 'history',
                    onSelect: () => openExamHistoryModal(ex, previewHistory, { isPreview: true })
                  }
                ]
              : []),
            {
              label: 'Hẹn giờ mở / đóng',
              hint: isScheduledPending ? 'Đang hẹn mở' : isClosedExam ? 'Đã đóng' : ex.scheduledClosesAt ? 'Có hẹn đóng' : '',
              icon: 'calendar',
              onSelect: () => openExamScheduleModal(ex, { api, status, onSaved: reloadPortal })
            },
            ...(isScheduledPending
              ? [
                  {
                    label: 'Phát hành ngay',
                    icon: 'eye',
                    onSelect: async () => {
                      try {
                        await api('/api/admin/practice/exams', {
                          method: 'POST',
                          body: {
                            action: 'change_status',
                            examId: ex.id,
                            status: 'published',
                            releaseNow: true,
                            allowPartialStructure: true
                          }
                        });
                        status('Đã phát hành đề thi ngay lập tức!', false, 'success');
                        reloadPortal();
                      } catch (err) {
                        status(err?.message || 'Không thể phát hành ngay đề này.', true);
                      }
                    }
                  }
                ]
              : []),
            ...(isClosedExam
              ? [
                  {
                    label: 'Mở lại đề ngay',
                    icon: 'refresh',
                    onSelect: async () => {
                      try {
                        await api('/api/admin/practice/exams', {
                          method: 'POST',
                          body: {
                            action: 'update_schedule',
                            examId: ex.id,
                            scheduledClosesAt: null,
                            allowPartialStructure: true
                          }
                        });
                        status('Đã mở lại đề thi cho học sinh.', false, 'success');
                        reloadPortal();
                      } catch (err) {
                        status(err?.message || 'Không thể mở lại đề này.', true);
                      }
                    }
                  }
                ]
              : []),
            {
              label: ex.status === 'published' ? 'Ẩn nháp' : 'Phát hành',
              icon: ex.status === 'published' ? 'eyeOff' : 'eye',
              onSelect: async () => {
                const nextSt = ex.status === 'published' ? 'draft' : 'published';
                try {
                  await api('/api/admin/practice/exams', {
                    method: 'POST',
                    body: {
                      action: 'change_status',
                      examId: ex.id,
                      status: nextSt,
                      allowPartialStructure: true
                    }
                  });
                  status(
                    nextSt === 'published' ? 'Đã phát hành đề thi!' : 'Đã chuyển đề về Bản nháp.',
                    false,
                    'success'
                  );
                  reloadPortal();
                } catch (err) {
                  status(err?.message || 'Không đổi được trạng thái đề.', true);
                }
              }
            },
            {
              label: 'Xóa đề',
              icon: 'trash',
              danger: true,
              dividerBefore: true,
              onSelect: () =>
                openDeleteExamConfirmModal(ex, async () => {
                  await api('/api/admin/practice/exams', {
                    method: 'POST',
                    body: {
                      action: 'delete_exam',
                      examId: ex.id
                    }
                  });
                  status('Đã xóa đề thi khỏi phòng luyện.', false, 'success');
                  reloadPortal();
                })
            }
          );
        }

        const cardCoverSrc =
          ex.examType === 'hsa'
            ? withBasePath('/practice-covers/hsa.webp')
            : ex.examType === 'tsa'
              ? withBasePath('/practice-covers/tsa.webp')
              : withBasePath('/practice-covers/thptqg.webp');

        const cornerLabel =
          ex.status === 'draft'
            ? `BẢN NHÁP · MÃ ${ex.examCode || '01'}`
            : isScheduledPending
              ? `HẸN MỞ · ĐỀ ${ex.examCode || '01'}`
              : isClosedExam
                ? `ĐÃ ĐÓNG · ĐỀ ${ex.examCode || '01'}`
                : `${(ex.examType || 'thptqg').toUpperCase()} · ĐỀ ${ex.examCode || '01'}`;

        const scheduleNoteText = isScheduledPending
          ? `Mở lúc ${formatScheduleShortVi(ex.scheduledOpensAt)}${ex.scheduledClosesAt ? ` · Đóng ${formatScheduleShortVi(ex.scheduledClosesAt)}` : ''}`
          : isClosedExam
            ? `Đã đóng lúc ${formatScheduleShortVi(ex.scheduledClosesAt)}`
            : ex.scheduledClosesAt && ex.scheduledClosesAt > nowRef
              ? `Hạn đóng: ${formatScheduleShortVi(ex.scheduledClosesAt)}`
              : '';

        const doExamButtonText = isClosedExam
          ? 'Đã đóng đề'
          : inProg
            ? 'Tiếp tục làm'
            : history.length > 0
              ? 'Làm lại đề'
              : 'Làm đề';

        const card = h(
          'article',
          {
            class: `session-grid-card mc-room-hub-card is-${ex.examType}${ex.status === 'draft' ? ' is-draft-card' : ''}${isScheduledPending ? ' is-scheduled-card' : ''}${isClosedExam ? ' is-closed-card' : ''}${isBulkSelectableCard ? ' is-bulk-selectable' : ''}${isBulkSelectedCard ? ' is-bulk-selected' : ''}`
          },
          h(
            'div',
            {
              class: `session-card-cover has-custom-cover is-clickable mc-room-hub-cover is-${ex.examType}`,
              onclick: () => (isBulkSelectableCard ? toggleCardBulkSelect() : openExamActionChoiceModal(ex))
            },
            h('img', {
              src: cardCoverSrc,
              alt: ex.title,
              class: 'session-cover-custom-img',
              loading: 'lazy',
              draggable: false
            }),
            isBulkSelectableCard
              ? h(
                  'button',
                  {
                    type: 'button',
                    role: 'checkbox',
                    'aria-checked': String(isBulkSelectedCard),
                    'aria-label': `Chọn đề ${formatExamTitleDisplay(ex.title) || ex.examCode || ''}`,
                    class: `mc-card-select-check${isBulkSelectedCard ? ' is-checked' : ''}`,
                    onclick: (e) => {
                      e.stopPropagation();
                      toggleCardBulkSelect();
                    }
                  },
                  isBulkSelectedCard ? uiIcon('check', 14) : null
                )
              : null,
            h(
              'div',
              {
                class: `session-cover-corner-tag mc-room-hub-corner is-${ex.examType}${isScheduledPending ? ' is-scheduled' : ''}${isClosedExam ? ' is-closed' : ''}`
              },
              h('span', { text: cornerLabel })
            )
          ),
          h(
            'div',
            { class: 'session-grid-body mc-room-hub-body' },
            h('h3', {
              class: 'session-grid-title mc-room-hub-title',
              text: formatExamTitleDisplay(ex.title),
              title: formatExamTitleDisplay(ex.title),
              onclick: () => (isBulkSelectableCard ? toggleCardBulkSelect() : openExamActionChoiceModal(ex))
            }),
            h(
              'div',
              { class: 'session-grid-meta-row mc-room-exam-meta-row' },
              h(
                'span',
                { class: `session-grid-stat has-items mc-room-hub-stat is-${ex.examType}` },
                createDocMetaIcon(),
                h('span', { text: `${ex.questionCount || 0} câu · ${ex.durationMinutes || 90} phút` })
              ),
              showClassResultsCardAction && Number(ex.classTotalStudents) > 0
                ? h('span', {
                    class: 'session-grid-date mc-room-exam-score',
                    text: `Nộp ${ex.classSubmittedStudents || 0}/${ex.classTotalStudents}`
                  })
                : !showClassResultsCardAction && latestAttempt
                  ? h('span', {
                      class: 'session-grid-date mc-room-exam-score',
                      text: `Điểm: ${latestAttempt.score}/${latestAttempt.max}`
                    })
                  : null
            ),
            scheduleNoteText
              ? h(
                  'div',
                  {
                    class: `mc-room-exam-schedule-note${isScheduledPending ? ' is-scheduled' : ''}${isClosedExam ? ' is-closed' : ''}`
                  },
                  uiIcon('clock', 13),
                  h('span', { text: scheduleNoteText })
                )
              : null,
            h(
              'div',
              { class: 'mc-card-actions-row is-dual-actions' },
              h(
                'button',
                {
                  type: 'button',
                  class: `session-grid-cta-btn mc-room-hub-cta is-${ex.examType}${!showClassResultsCardAction && inProg ? ' is-resume' : ''}${!showClassResultsCardAction && isClosedExam ? ' is-closed-cta' : ''}`,
                  onclick: () =>
                    isBulkSelectableCard
                      ? toggleCardBulkSelect()
                      : showClassResultsCardAction
                        ? openExamClassResults(ex)
                        : isClosedExam
                          ? openExamActionChoiceModal(ex)
                          : openExamEntryFlow(ex, { isPreview: false })
                },
                isBulkSelectableCard
                  ? (isBulkSelectedCard ? 'Đã chọn' : 'Chọn đề')
                  : showClassResultsCardAction
                    ? 'Kết quả HS'
                    : doExamButtonText
              ),
              !isBulkSelectableCard && typeof onOpenExamSolution === 'function'
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: `mc-card-solution-btn is-${ex.examType}`,
                      onclick: () => onOpenExamSolution(ex)
                    },
                    'Xem chữa đề'
                  )
                : null,
              !isBulkSelectableCard && cardMenuItems.length > 0
                ? createActionMenu({
                    iconOnly: true,
                    ariaLabel: canManageExam
                      ? `Quản lý đề ${ex.title || ex.examCode || ''}`
                      : `Tùy chọn đề ${ex.title || ex.examCode || ''}`,
                    triggerClass: 'mc-staff-menu-btn',
                    items: cardMenuItems
                  })
                : null
            )
          )
        );
        cardsGrid.append(card);
      }

      gridSection.append(cardsGrid);
    }

    renderExamCardsGrid();
  }

  renderLobby();

  if (autoOpenExamId) {
    const targetExam = allExams.find((x) => x.id === autoOpenExamId);
    if (targetExam && isPortalExamVisible(targetExam) && (!effectiveGrade || matchesGradeScope(targetExam, effectiveGrade))) {
      openExamEntryFlow(targetExam, { isPreview: Boolean(autoOpenIsPreview) });
    }
  }
}
