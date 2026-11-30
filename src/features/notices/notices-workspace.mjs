// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Không gian Bảng tin & Tổng quan Lớp học (Tab Thông báo)
// Tuân thủ hệ thống thiết kế MC Academic Design System 2.0 và CSP (không dùng inline style).

import { classGrade, formatClassDisplayName } from '../../../shared/classroom.mjs';
import { stripLegacyNoticeReads } from '../../../shared/notice-reads.mjs';
import { createActionMenu } from '../../components/action-menu.mjs';
import {
  computeAttendanceRate,
  formatLessonDateShort,
  groupAttendanceByDate
} from '../attendance/attendance-workspace.mjs';

export const NOTICE_CATEGORIES = [
  {
    key: 'important',
    label: 'Quan trọng / Khẩn',
    pillLabel: 'Quan trọng',
    badgeClass: 'badge-error',
    iconName: 'alert'
  },
  {
    key: 'schedule',
    label: 'Lịch học & Học bù',
    pillLabel: 'Lịch học',
    badgeClass: 'badge-mint',
    iconName: 'attendance'
  },
  {
    key: 'homework',
    label: 'Bài tập & Học liệu',
    pillLabel: 'Bài tập & Học liệu',
    badgeClass: 'badge-primary',
    iconName: 'assignment'
  },
  {
    key: 'exam',
    label: 'Kiểm tra & Đánh giá',
    pillLabel: 'Kiểm tra',
    badgeClass: 'badge-warning',
    iconName: 'practice'
  },
  {
    key: 'general',
    label: 'Thông báo chung',
    pillLabel: 'Thông báo chung',
    badgeClass: 'badge-info',
    iconName: 'notice'
  }
];

const CATEGORY_MAP = Object.fromEntries(NOTICE_CATEGORIES.map(item => [item.key, item]));
const VALID_CATEGORY_KEYS = new Set(NOTICE_CATEGORIES.map(item => item.key));
const NOTICE_META_PREFIX_RE = /^\[\[mc-notice:([^\]]+)\]\](?:\r?\n)?([\s\S]*)$/i;
const COLLAPSE_BODY_THRESHOLD = 500;
const opsPracticeStatsCache = new Map();
const opsForumStatsCache = new Map();

export function invalidateOpsPracticeStatsCache() {
  opsPracticeStatsCache.clear();
}

export function invalidateOpsForumStatsCache() {
  opsForumStatsCache.clear();
}

export function computeClassForumOpsStats(items = []) {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  const unanswered = list.filter(
    p => p && !p.resolved && !p.accepted_comment_id && !p.locked && !p.has_staff_reply
  ).length;
  const solved = list.filter(p => p && Boolean(p.resolved || p.accepted_comment_id)).length;
  return {
    total,
    unanswered,
    solved,
    badgeText: unanswered > 0 ? `${unanswered} chờ trả lời` : total > 0 ? 'Đã giải đáp hết' : 'Sẵn sàng',
    badgeClass: unanswered > 0 ? 'badge-warning' : total > 0 ? 'badge-success' : 'badge-info',
    valueText: String(total),
    unitText: 'câu hỏi',
    summaryText:
      total > 0
        ? `${unanswered} câu chờ giải đáp · ${solved} câu đã giải đáp.`
        : 'Chưa có câu hỏi nào trên diễn đàn lớp.',
    summaryItems:
      total > 0
        ? [
            { value: String(unanswered), label: 'chờ giải đáp', valueFirst: true, tone: unanswered > 0 ? 'warn' : '' },
            { value: String(solved), label: 'đã giải đáp', valueFirst: true, tone: solved > 0 ? 'positive' : '' }
          ]
        : []
  };
}

export function computeClassPracticeOpsStats(exams = [], grade) {
  const g = Number(grade);
  const published = (Array.isArray(exams) ? exams : []).filter(
    ex => ex && !ex.isPastPool && (ex.status || 'published') === 'published'
  );
  const thptqgCount = published.filter(
    ex => ex.examType === 'thptqg' && (Number(ex.targetGrade) || 12) === g
  ).length;
  const hsaCount = g === 12 ? published.filter(
    ex => ex.examType === 'hsa' && (Number(ex.targetGrade) || 12) === g
  ).length : 0;
  const tsaCount = g === 11 || g === 12 ? published.filter(ex => ex.examType === 'tsa').length : 0;

  let summaryText;
  let summaryItems;
  if (g === 12) {
    summaryText = `THPTQG: ${thptqgCount} đề · HSA: ${hsaCount} đề · TSA: ${tsaCount} đề`;
    summaryItems = [
      { label: 'THPTQG', value: String(thptqgCount) },
      { label: 'HSA', value: String(hsaCount) },
      { label: 'TSA', value: String(tsaCount) }
    ];
  } else if (g === 11) {
    summaryText = `Toán 11 (THPTQG): ${thptqgCount} đề · TSA: ${tsaCount} đề`;
    summaryItems = [
      { label: 'THPTQG', value: String(thptqgCount) },
      { label: 'TSA', value: String(tsaCount) }
    ];
  } else {
    summaryText = `Toán 10 (THPTQG): ${thptqgCount} đề`;
    summaryItems = [
      { label: 'THPTQG', value: `${thptqgCount} đề` }
    ];
  }

  return {
    thptqgCount,
    hsaCount,
    tsaCount,
    badgeText: `Kho Khối ${g}`,
    valueText: String(thptqgCount + hsaCount + tsaCount),
    unitText: 'đề',
    summaryText,
    summaryItems
  };
}

function stripDiacriticsLower(text = '') {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function noticeEl(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'class') {
      node.className = v;
    } else if (k === 'text') {
      node.textContent = v;
    } else if (v === true) {
      node.setAttribute(k, '');
    } else if (k in node && !k.includes('-') && k !== 'list' && k !== 'type') {
      node[k] = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }
  return node;
}

/**
 * Suy luận phân loại thông báo từ tiêu đề và nội dung đối với các thông báo cũ chưa gắn metadata.
 */
function inferNoticeCategory(rawTitle = '', rawBody = '') {
  const combined = stripDiacriticsLower(`${rawTitle} ${rawBody}`);
  if (!combined) return 'general';
  if (/(lich hoc|hoc bu|nghi hoc|nghi buoi|doi lich|chuyen lich|thay doi lich|thoi khoa bieu|ca hoc)/.test(combined)) {
    return 'schedule';
  }
  if (/(kiem tra|thi thu|ky thi|lich thi|de thi|diem thi|bang diem|cham diem|khao sat|danh gia)/.test(combined)) {
    return 'exam';
  }
  if (/(bai tap|btvn|nop bai|tai lieu|hoc lieu|bai giang|de cuong|phieu bai)/.test(combined)) {
    return 'homework';
  }
  if (/(quan trong|khan|luu y|dac biet|bat buoc|dan do)/.test(combined)) {
    return 'important';
  }
  return 'general';
}

/**
 * Lấy thông tin hiển thị của một phân loại thông báo.
 */
export function getNoticeCategoryMeta(category = 'general') {
  return CATEGORY_MAP[category] || CATEGORY_MAP.general;
}

/**
 * Đóng gói metadata phân loại và trạng thái ghim vào phần đầu nội dung thông báo.
 */
export function encodeNoticeMeta({ category = 'general', pinned = false, body = '' } = {}) {
  const safeCategory = VALID_CATEGORY_KEYS.has(category) ? category : 'general';
  const pinValue = pinned ? '1' : '0';
  const rawStr = String(body ?? '');
  const matched = NOTICE_META_PREFIX_RE.exec(rawStr);
  const cleanBody = (matched ? matched[2] : rawStr).replace(/^\r?\n/, '');
  const header = `[[mc-notice:cat=${safeCategory}|pin=${pinValue}]]`;
  return cleanBody ? `${header}\n${cleanBody}` : header;
}

/**
 * Tách metadata phân loại, trạng thái ghim và nội dung sạch từ bản ghi thông báo.
 */
export function decodeNoticeMeta(rawBody = '', rawTitle = '') {
  const str = stripLegacyNoticeReads(rawBody ?? '');
  const matched = NOTICE_META_PREFIX_RE.exec(str);
  if (matched) {
    const pairs = matched[1].split('|').map(part => part.trim()).filter(Boolean);
    let category = 'general';
    let pinned = false;
    for (const pair of pairs) {
      const [rawKey, rawVal = ''] = pair.split('=').map(s => s.trim().toLowerCase());
      if (rawKey === 'cat' && VALID_CATEGORY_KEYS.has(rawVal)) {
        category = rawVal;
      } else if (rawKey === 'pin') {
        pinned = rawVal === '1' || rawVal === 'true';
      }
    }
    return {
      category,
      categoryMeta: getNoticeCategoryMeta(category),
      pinned,
      cleanBody: matched[2] ?? '',
      hasExplicitMeta: true
    };
  }
  const inferred = inferNoticeCategory(rawTitle, str);
  return {
    category: inferred,
    categoryMeta: getNoticeCategoryMeta(inferred),
    pinned: false,
    cleanBody: str,
    hasExplicitMeta: false
  };
}

/**
 * Định dạng thời gian tương đối tiếng Việt cho thông báo lớp học.
 */
export function formatRelativeNoticeTimeVi(timestampMs, nowMs = Date.now()) {
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffMs = Math.max(0, Number(nowMs) - ts);
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Vừa đăng';
  if (diffMins < 60) return `${diffMins} phút trước`;
  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays === 1) return 'Hôm qua';
  if (diffDays < 30) return `${diffDays} ngày trước`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} tháng trước`;
  return `${Math.floor(diffDays / 365)} năm trước`;
}

/**
 * Tạo danh sách mẫu soạn nhanh thông báo theo ngữ cảnh lớp học hiện tại.
 */
export function buildNoticeTemplates({ className = 'Lớp học', schedule = '' } = {}) {
  const safeClass = String(className || 'Lớp học').trim();
  const safeSchedule = String(schedule || '').trim();
  const scheduleLine = safeSchedule ? `Lịch học cố định hiện tại: ${safeSchedule}.` : 'Lịch học chi tiết sẽ được cập nhật trong mục Lịch học.';
  return [
    {
      id: 'schedule',
      label: 'Lịch học / Học bù',
      category: 'schedule',
      pinned: true,
      title: `Thông báo lịch học ${safeClass}`,
      body: `Chào các em học sinh và phụ huynh ${safeClass},\n\n${scheduleLine}\n- Thời gian buổi học thay đổi / học bù: ...\n- Nội dung trọng tâm cần chuẩn bị: ...\n\nCác em chú ý sắp xếp thời gian tham gia đầy đủ và đúng giờ.`
    },
    {
      id: 'homework',
      label: 'Nhắc làm BTVN',
      category: 'homework',
      pinned: false,
      title: `Nhắc nhở hoàn thành Bài tập về nhà · ${safeClass}`,
      body: `Cô nhắc các em học sinh ${safeClass} hoàn thành đầy đủ Bài tập về nhà của buổi học gần nhất trong vở hoặc phiếu bài tập.\n\n- Yêu cầu: Làm đầy đủ các câu theo hướng dẫn để Thầy/Cô kiểm tra tại lớp.\n\nXem lại phiếu bài tập và hướng dẫn chi tiết tại mục Bài tập.`
    },
    {
      id: 'exam',
      label: 'Lịch kiểm tra định kỳ',
      category: 'exam',
      pinned: true,
      title: `Thông báo lịch kiểm tra định kỳ · ${safeClass}`,
      body: `Thông báo đến toàn thể học sinh ${safeClass} về bài kiểm tra đánh giá định kỳ:\n\n- Thời gian làm bài: ...\n- Phạm vi kiến thức ôn tập: ...\n- Hình thức: Làm trực tuyến tại mục Phòng luyện (hoặc trực tiếp tại lớp).\n\nCác em ôn kỹ lý thuyết trọng tâm và các dạng bài đã chữa trên lớp.`
    },
    {
      id: 'important',
      label: 'Dặn dò trước buổi học',
      category: 'important',
      pinned: false,
      title: `Dặn dò quan trọng trước buổi học · ${safeClass}`,
      body: `Các em học sinh ${safeClass} lưu ý chuẩn bị trước khi vào buổi học tới:\n\n1. Xem lại phần ghi chú và ví dụ mẫu của buổi trước.\n2. Tải hoặc in sẵn phiếu tài liệu trong mục Bài giảng.\n3. Có mặt trước giờ học 5–10 phút để ổn định lớp.\n\nChúc các em có một buổi học hiệu quả!`
    }
  ];
}

function createSearchSvg() {
  const wrap = noticeEl('span', { class: 'notices-search-icon', 'aria-hidden': 'true' });
  wrap.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
  return wrap;
}

function parseScheduleSlots(rawSchedule = '') {
  return String(rawSchedule || '')
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
    .map(slot => {
      const parts = slot.split('·').map(p => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        return { day: parts[0], time: parts.slice(1).join(' · ') };
      }
      const colonMatch = /^([^:]+?):\s+(.+)$/.exec(slot);
      if (colonMatch) {
        return { day: colonMatch[1].trim(), time: colonMatch[2].trim() };
      }
      return { day: slot, time: '' };
    });
}

/**
 * Định dạng nhãn tóm tắt lượt đã xem hiển thị trên thẻ thông báo cho Ban điều hành.
 */
export function formatNoticeReadSummaryLabel(summary = null) {
  const toCount = value => {
    const n = Math.trunc(Number(value));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const totalSeen = toCount(summary?.total_seen);
  const studentSeen = toCount(summary?.student_seen);
  const totalStudents = toCount(summary?.total_students);
  const parentSeen = toCount(summary?.parent_seen);
  const otherSeen = toCount(summary?.other_seen);

  if (totalStudents > 0) {
    const parts = [`Đã xem: ${studentSeen}/${totalStudents} HS`];
    if (parentSeen > 0) parts.push(`${parentSeen} PH`);
    if (otherSeen > 0) parts.push(`+${otherSeen}`);
    return parts.join(' · ');
  }
  return `Đã xem: ${totalSeen}`;
}

/**
 * Render toàn bộ giao diện Tab Thông báo (Không gian Bảng tin & Tổng quan Lớp học).
 */
export function renderClassNoticesWorkspace({
  root,
  workspace,
  staffView = false,
  isArchived = false,
  fmt = v => String(v || ''),
  icon = () => null,
  btn,
  empty,
  personResolver = uid => uid || 'Thành viên',
  renderMathText = null,
  renderAttachments = () => null,
  onOpenNoticeModal = () => {},
  onTogglePinNotice = () => {},
  onMarkNoticeRead = null,
  onInspectNoticeReads = null
}) {
  if (!root || !workspace) return;
  root.replaceChildren();

  const p = workspace.permissions || {};
  const canWriteNotices = Boolean(p.notices && staffView);
  const klass = workspace.class || {};
  const scheduleSlots = parseScheduleSlots(klass.schedule);
  const scheduleLine = scheduleSlots.length
    ? scheduleSlots.map(slot => (slot.time ? `${slot.day} (${slot.time})` : slot.day)).join(' · ')
    : '';

  const rawNotices = Array.isArray(workspace.notices) ? workspace.notices : [];
  const decodedNotices = rawNotices
    .map(n => {
      const meta = decodeNoticeMeta(n.body, n.title);
      return {
        ...n,
        ...meta
      };
    })
    .sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return (Number(b.created_at) || 0) - (Number(a.created_at) || 0);
    });

  const latestNotice = decodedNotices.reduce((best, item) => {
    if (!best) return item;
    return (Number(item.created_at) || 0) > (Number(best.created_at) || 0) ? item : best;
  }, null);
  const latestNoticeId = latestNotice?.id || null;

  const displayClassName = formatClassDisplayName(klass.name) || 'Lớp học';
  const templates = canWriteNotices
    ? buildNoticeTemplates({
        className: displayClassName,
        schedule: klass.schedule || ''
      })
    : [];

  // 1. Header Bảng tin lớp học
  const noticeActions = noticeEl('div', { class: 'subtab-command-actions' });
  if (canWriteNotices) {
    const postNoticeBtn = btn('Đăng thông báo mới', () => onOpenNoticeModal(null), true, 'plus');
    postNoticeBtn?.setAttribute?.('aria-label', 'Đăng thông báo mới');
    postNoticeBtn?.setAttribute?.('title', 'Đăng thông báo mới');
    const postNoticeLabel = postNoticeBtn?.lastElementChild;
    if (postNoticeLabel && postNoticeLabel.tagName === 'SPAN') {
      postNoticeLabel.replaceWith(
        noticeEl('span', { class: 'mc-label-full', text: 'Đăng thông báo mới' }),
        noticeEl('span', { class: 'mc-label-short', text: 'Đăng thông báo' })
      );
    }
    noticeActions.append(postNoticeBtn);
    if (templates.length) {
      const iconByCat = { schedule: 'calendar', homework: 'file', exam: 'play', important: 'alert' };
      noticeActions.append(
        createActionMenu({
          label: 'Mẫu soạn nhanh',
          iconName: 'plus',
          variant: 'secondary',
          items: templates.map(tpl => ({
            label: tpl.label,
            icon: iconByCat[tpl.category] || 'file',
            onSelect: () =>
              onOpenNoticeModal(null, {
                presetCategory: tpl.category,
                presetPinned: tpl.pinned,
                presetTitle: tpl.title,
                presetBody: tpl.body
              })
          }))
        })
      );
    }
  }

  const formattedScheduleLine = scheduleLine
    ? String(scheduleLine).replace(/Luyện thi THPTQG/g, 'Luyện\u00A0thi\u00A0THPTQG')
    : '';

  const commandSubtitle = formattedScheduleLine
    ? noticeEl(
        'p',
        { class: 'notices-hero-schedule' },
        icon('attendance'),
        noticeEl('span', { text: `Lịch cố định: ${formattedScheduleLine}` })
      )
    : noticeEl('p', {
        class: 'subtab-command-subtitle',
        text: 'Bảng tin cập nhật lịch học, lịch nghỉ bù và thông báo từ giáo viên.'
      });

  const commandBar = noticeEl(
    'div',
    { class: 'subtab-command-bar notices-hero-bar' },
    noticeEl(
      'div',
      { class: 'subtab-command-info' },
      noticeEl(
        'div',
        { class: 'subtab-command-title-row' },
        noticeEl('h1', { class: 'subtab-command-title', text: `Thông báo ${displayClassName}` })
      ),
      commandSubtitle
    ),
    noticeActions.childNodes.length ? noticeActions : null
  );

  const shell = noticeEl('div', { class: 'notices-workspace-shell' }, commandBar);

  // 2. Trạng thái trống (khung bảng tin sạch, không điều hướng chéo sang tab khác)
  if (!decodedNotices.length) {
    const emptyHeader = noticeEl(
      'div',
      { class: 'notices-empty-header' },
      noticeEl('div', { class: 'notices-empty-icon-wrap', 'aria-hidden': 'true' }, icon('notice')),
      noticeEl('h2', {
        class: 'notices-empty-title',
        text: canWriteNotices ? 'Bảng tin lớp chưa có thông báo' : 'Chưa có thông báo mới'
      }),
      noticeEl('p', {
        class: 'notices-empty-desc',
        text: canWriteNotices
          ? 'Chọn “Đăng thông báo mới” hoặc “Mẫu soạn nhanh” ở phía trên.'
          : `${displayClassName} chưa có thông báo. Thông báo mới sẽ hiển thị tại đây và gửi về email.`
      })
    );

    const emptyCard = noticeEl(
      'section',
      { class: 'notices-empty-board', 'aria-label': 'Trạng thái bảng tin' },
      emptyHeader
    );

    shell.append(emptyCard);
    root.append(shell);
    return;
  }

  // Lớp có thông báo: dựng thanh tìm kiếm & bộ lọc danh mục
  let selectedCategory = 'all';
  let searchQuery = '';

  const searchInput = noticeEl('input', {
    type: 'search',
    class: 'notices-search-input',
    placeholder: 'Tìm thông báo…',
    'aria-label': 'Tìm kiếm thông báo'
  });
  const clearSearchBtn = noticeEl(
    'button',
    {
      type: 'button',
      class: 'notices-search-clear',
      'aria-label': 'Xóa từ khóa tìm kiếm',
      hidden: true,
      onclick: () => {
        searchQuery = '';
        searchInput.value = '';
        clearSearchBtn.hidden = true;
        renderFeed();
        searchInput.focus();
      }
    },
    noticeEl('span', { text: 'Xóa' })
  );

  const pillDefs = [
    { key: 'all', label: 'Tất cả' },
    ...NOTICE_CATEGORIES.map(c => ({
      key: c.key,
      label: c.pillLabel
    }))
  ];

  const categorySelect = noticeEl(
    'select',
    {
      class: 'notices-category-select',
      'aria-label': 'Lọc thông báo theo phân loại',
      onchange: () => {
        selectedCategory = categorySelect.value || 'all';
        syncCategoryFilter();
        renderFeed();
      }
    },
    ...pillDefs.map(def =>
      noticeEl('option', {
        value: def.key,
        selected: selectedCategory === def.key,
        text: def.label
      })
    )
  );
  categorySelect.value = selectedCategory;

  function syncCategoryFilter() {
    if (categorySelect.value !== selectedCategory) categorySelect.value = selectedCategory;
    categorySelect._ltchSelectController?.sync?.();
  }

  const toolbar = noticeEl(
    'section',
    { class: 'notices-toolbar-shell', 'aria-label': 'Tìm kiếm và lọc thông báo' },
    noticeEl(
      'div',
      { class: 'notices-search-row' },
      noticeEl(
        'label',
        { class: 'notices-search-box' },
        createSearchSvg(),
        searchInput,
        clearSearchBtn
      ),
      noticeEl('div', { class: 'notices-category-select-wrap' }, categorySelect)
    )
  );

  const feedHost = noticeEl('div', { class: 'notices-feed-region' });

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    clearSearchBtn.hidden = !searchQuery.trim();
    renderFeed();
  });

  function buildNoticeCard(item, idx, { isPinnedLead = false } = {}) {
    const isLatest = Boolean(latestNoticeId ? item.id === latestNoticeId : idx === 0);
    const relTime = formatRelativeNoticeTimeVi(item.created_at);
    const fullDateText = fmt(item.created_at);
    const authorName = item.created_by ? personResolver(item.created_by) : 'Giáo viên lớp';
    const authorInitial = String(authorName || 'G').trim().slice(0, 1).toLocaleUpperCase('vi-VN') || 'G';

    const bodyNode = noticeEl('div', { class: 'notice-card-body' });
    const displayText = item.cleanBody || '';
    if (typeof renderMathText === 'function') {
      renderMathText(bodyNode, displayText);
    } else {
      bodyNode.textContent = displayText;
    }

    const isLongBody = displayText.length > COLLAPSE_BODY_THRESHOLD;
    let expandBtn = null;
    if (isLongBody) {
      bodyNode.classList.add('is-collapsed');
      expandBtn = noticeEl(
        'button',
        {
          type: 'button',
          class: 'notice-expand-btn',
          'aria-expanded': 'false',
          onclick: () => {
            const collapsed = bodyNode.classList.toggle('is-collapsed');
            expandBtn.setAttribute('aria-expanded', String(!collapsed));
            expandBtn.querySelector('span').textContent = collapsed ? 'Xem thêm nội dung' : 'Thu gọn nội dung';
          }
        },
        noticeEl('span', { text: 'Xem thêm nội dung' })
      );
    }

    const badgesRow = noticeEl(
      'div',
      { class: 'notice-card-badges' },
      noticeEl(
        'span',
        { class: `badge ${item.categoryMeta.badgeClass}` },
        icon(item.categoryMeta.iconName),
        noticeEl('span', { text: item.categoryMeta.label })
      ),
      item.pinned ? noticeEl('span', { class: 'badge badge-warning', text: 'Ghim quan trọng' }) : null,
      item.scope === 'all' ? noticeEl('span', { class: 'badge badge-primary', text: 'Toàn bộ lớp học' }) : null
    );

    const combinedTimeText = relTime && fullDateText ? `${relTime} · ${fullDateText}` : relTime || fullDateText;
    const timeRow = combinedTimeText
      ? noticeEl(
          'div',
          { class: 'notice-card-time-group' },
          noticeEl('span', { class: 'notice-card-date', text: combinedTimeText })
        )
      : null;

    const copyNoticeContent = async () => {
      const contentToCopy = [item.title || '', displayText].filter(Boolean).join('\n\n');
      try {
        await navigator.clipboard?.writeText(contentToCopy);
      } catch {
        // Ignore clipboard errors when browser restricts access.
      }
    };

    let footerActionsContent = [];
    if (staffView) {
      const readsLabelNode = noticeEl('span', {
        class: 'notice-reads-trigger-label',
        text: formatNoticeReadSummaryLabel(item.read_summary)
      });
      const readsTriggerBtn = noticeEl(
        'button',
        {
          type: 'button',
          class: `notice-reads-trigger${(Number(item.read_summary?.total_seen) || 0) > 0 ? ' has-reads' : ''}`,
          'aria-label': `Xem danh sách đã xem cho thông báo ${item.title || ''}`.trim(),
          title: 'Xem chi tiết học sinh và phụ huynh đã xác nhận xem thông báo',
          onclick: () => {
            onInspectNoticeReads?.(item, updatedSummary => {
              if (!updatedSummary) return;
              item.read_summary = updatedSummary;
              readsLabelNode.textContent = formatNoticeReadSummaryLabel(updatedSummary);
              readsTriggerBtn.classList.toggle(
                'has-reads',
                (Number(updatedSummary?.total_seen) || 0) > 0
              );
            });
          }
        },
        icon('eye'),
        readsLabelNode
      );
      footerActionsContent.push(readsTriggerBtn);
      if (canWriteNotices) {
        footerActionsContent.push(
          createActionMenu({
            iconOnly: true,
            ariaLabel: `Tác vụ thông báo ${item.title || ''}`.trim(),
            variant: 'outline',
            items: [
              {
                label: 'Chỉnh sửa thông báo',
                icon: 'edit',
                onSelect: () => onOpenNoticeModal(item)
              },
              {
                label: item.pinned ? 'Bỏ ghim thông báo' : 'Ghim lên đầu bảng tin',
                icon: 'pin',
                onSelect: () => onTogglePinNotice(item)
              },
              {
                label: 'Sao chép nội dung',
                icon: 'copy',
                onSelect: copyNoticeContent
              }
            ]
          })
        );
      }
    } else {
      const syncSeenButton = (btnNode, seenAt, loading = false) => {
        const iconWrap = btnNode.querySelector('.notice-seen-icon');
        const labelNode = btnNode.querySelector('.notice-seen-label');
        const isSeen = Boolean(seenAt);
        btnNode.className = `notice-seen-btn${isSeen ? ' is-seen' : ''}${loading ? ' is-loading' : ''}`;
        if (iconWrap) {
          const nextIcon = icon(isSeen ? 'checkDouble' : 'check') || icon('check');
          iconWrap.replaceChildren(...(nextIcon ? [nextIcon] : []));
        }
        if (labelNode) {
          labelNode.textContent = loading ? 'Đang xác nhận…' : 'Đã xem';
        }
        btnNode.setAttribute('aria-pressed', isSeen ? 'true' : 'false');
        if (loading) {
          btnNode.disabled = true;
          btnNode.title = 'Đang lưu xác nhận đã xem…';
        } else if (isSeen) {
          btnNode.disabled = true;
          const formatted = fmt(seenAt);
          btnNode.title = formatted
            ? `Bạn đã xác nhận xem lúc ${formatted}`
            : 'Bạn đã xác nhận xem thông báo này';
        } else if (isArchived) {
          btnNode.disabled = true;
          btnNode.title = 'Lớp đã lưu trữ';
        } else if (typeof onMarkNoticeRead !== 'function') {
          btnNode.disabled = true;
          btnNode.title = 'Chức năng xác nhận đã xem hiện chưa sẵn sàng';
        } else {
          btnNode.disabled = false;
          btnNode.title = 'Nhấn để xác nhận bạn đã xem thông báo này';
        }
      };

      const seenBtn = noticeEl(
        'button',
        {
          type: 'button',
          class: 'notice-seen-btn',
          onclick: async () => {
            if (
              item.viewer_seen_at ||
              isArchived ||
              typeof onMarkNoticeRead !== 'function' ||
              seenBtn.disabled
            ) {
              return;
            }
            syncSeenButton(seenBtn, null, true);
            try {
              const res = await onMarkNoticeRead(item);
              const confirmedAt = Number(res?.seenAt) || Date.now();
              item.viewer_seen_at = confirmedAt;
              syncSeenButton(seenBtn, confirmedAt, false);
            } catch {
              syncSeenButton(seenBtn, item.viewer_seen_at || null, false);
            }
          }
        },
        noticeEl('span', { class: 'notice-seen-icon', 'aria-hidden': 'true' }),
        noticeEl('span', { class: 'notice-seen-label', text: 'Đã xem' })
      );
      syncSeenButton(seenBtn, item.viewer_seen_at || null, false);
      footerActionsContent.push(seenBtn);
    }

    const footerActions = noticeEl(
      'div',
      { class: 'notice-card-actions' },
      ...footerActionsContent
    );

    const cardFooter = noticeEl(
      'div',
      { class: 'notice-card-footer' },
      noticeEl(
        'div',
        { class: 'notice-card-author-row' },
        noticeEl('span', { class: 'notice-author-avatar', 'aria-hidden': 'true', text: authorInitial }),
        noticeEl(
          'div',
          { class: 'notice-author-info' },
          noticeEl('strong', { text: authorName })
        )
      ),
      footerActions
    );

    return noticeEl(
      'article',
      {
        class: `notice-card${item.pinned ? ' is-pinned' : ''}${isPinnedLead ? ' is-pinned-lead' : ''}${isLatest ? ' is-latest' : ''}`,
        'data-category': item.category
      },
      noticeEl('div', { class: 'notice-card-top' }, badgesRow, timeRow),
      noticeEl('h3', { class: 'notice-card-title', text: item.title }),
      bodyNode,
      expandBtn ? noticeEl('div', { class: 'notice-card-expand-row' }, expandBtn) : null,
      renderAttachments(item),
      cardFooter
    );
  }

  function renderFeed() {
    feedHost.replaceChildren();
    const normQuery = stripDiacriticsLower(searchQuery);
    const filtered = decodedNotices.filter(item => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (!normQuery) return true;
      const hay = stripDiacriticsLower(`${item.title || ''} ${item.cleanBody || ''} ${item.categoryMeta.label}`);
      return hay.includes(normQuery);
    });

    if (!filtered.length) {
      const resetFilterBtn = noticeEl(
        'button',
        {
          type: 'button',
          class: 'primary',
          onclick: () => {
            selectedCategory = 'all';
            searchQuery = '';
            searchInput.value = '';
            clearSearchBtn.hidden = true;
            syncCategoryFilter();
            renderFeed();
          }
        },
        noticeEl('span', { text: 'Xem tất cả thông báo' })
      );

      feedHost.append(
        noticeEl(
          'div',
          { class: 'notices-filter-empty' },
          empty('Không tìm thấy thông báo nào phù hợp với bộ lọc hiện tại.'),
          resetFilterBtn
        )
      );
      return;
    }

    const pinnedInFeed = filtered.filter(n => n.pinned);
    const singlePinnedLeadId =
      pinnedInFeed.length === 1 && filtered.length > 1 && filtered[0]?.pinned
        ? filtered[0].id
        : null;

    const grid = noticeEl('div', { class: 'notices-feed-grid' });
    filtered.forEach((item, idx) => {
      grid.append(buildNoticeCard(item, idx, { isPinnedLead: Boolean(singlePinnedLeadId && item.id === singlePinnedLeadId) }));
    });
    feedHost.append(grid);
  }

  renderFeed();
  shell.append(toolbar, feedHost);
  root.append(shell);
}
