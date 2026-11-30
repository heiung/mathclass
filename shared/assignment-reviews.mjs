// Copyright (c) 2026 HeiuNG. All Rights Reserved.
export const HOMEWORK_REVIEW_STATUSES = Object.freeze([
  Object.freeze({ key: 'complete', label: 'Đủ bài', tone: 'complete' }),
  Object.freeze({ key: 'incomplete', label: 'Thiếu bài', tone: 'incomplete' }),
  Object.freeze({ key: 'not_done', label: 'Chưa làm', tone: 'not_done' })
]);

export const HOMEWORK_REVIEW_STATUS_KEYS = Object.freeze(HOMEWORK_REVIEW_STATUSES.map(item => item.key));
export const HOMEWORK_REVIEW_MAX_NOTE_LENGTH = 2000;
export const HOMEWORK_REVIEW_CONTENT_TYPE = 'application/vnd.mc.review+json';
export const HOMEWORK_REVIEW_OBJECT_PREFIX = 'review:';

const STATUS_LABEL_MAP = Object.freeze(
  Object.fromEntries(HOMEWORK_REVIEW_STATUSES.map(item => [item.key, item.label]))
);

const LEGACY_REVIEW_META_RE = /\r?\n?<!--MC_HW_REVIEW:([\s\S]*?)-->/;
const LEGACY_REVIEW_META_ALL_RE = /\r?\n?<!--MC_HW_REVIEW:[\s\S]*?-->/g;

export function normalizeHomeworkReviewStatus(value) {
  const clean = String(value || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(STATUS_LABEL_MAP, clean) ? clean : null;
}

export function homeworkReviewStatusLabel(status) {
  const key = normalizeHomeworkReviewStatus(status);
  return key ? STATUS_LABEL_MAP[key] : 'Chưa kiểm tra';
}

export function sanitizeHomeworkReviewNote(rawNote = '') {
  return String(rawNote ?? '')
    .replace(LEGACY_REVIEW_META_ALL_RE, '')
    .trim()
    .slice(0, HOMEWORK_REVIEW_MAX_NOTE_LENGTH);
}

export function isMissingAssignmentReviewsTableError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    ['42P01', 'PGRST205'].includes(code) ||
    (/mc_assignment_reviews/i.test(message) && /does not exist|schema cache|Could not find/i.test(message))
  );
}

export function isMissingAssignmentNotifiedColumnError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    ['42703', 'PGRST204'].includes(code) ||
    (/notified_at/i.test(message) && /does not exist|schema cache|Could not find/i.test(message))
  );
}

export function isLegacyHomeworkReviewRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.content_type === HOMEWORK_REVIEW_CONTENT_TYPE) return true;
  if (typeof row.object_path === 'string' && row.object_path.startsWith(HOMEWORK_REVIEW_OBJECT_PREFIX)) return true;
  if (typeof row.feedback === 'string' && LEGACY_REVIEW_META_RE.test(row.feedback)) return true;
  return false;
}

export function encodeLegacyHomeworkReviewFeedback({
  status,
  note = '',
  reviewedBy = '',
  updatedAt = 0,
  notifiedAt = null
} = {}) {
  const validStatus = normalizeHomeworkReviewStatus(status);
  if (!validStatus) throw new RangeError('Trạng thái bài tập không hợp lệ.');
  const cleanNote = sanitizeHomeworkReviewNote(note);
  const safeUpdatedAt = Number.isSafeInteger(Number(updatedAt)) && Number(updatedAt) > 0
    ? Number(updatedAt)
    : Date.now();
  const safeNotifiedAt = Number.isSafeInteger(Number(notifiedAt)) && Number(notifiedAt) > 0
    ? Number(notifiedAt)
    : null;
  const meta = {
    v: 1,
    s: validStatus,
    by: typeof reviewedBy === 'string' ? reviewedBy.slice(0, 128) : '',
    at: safeUpdatedAt,
    ...(safeNotifiedAt ? { na: safeNotifiedAt } : {})
  };
  const suffix = `<!--MC_HW_REVIEW:${JSON.stringify(meta)}-->`;
  const encoded = cleanNote ? `${cleanNote}\n${suffix}` : suffix;
  if (encoded.length > 10000) {
    throw new RangeError('Nội dung nhận xét vượt quá giới hạn lưu trữ.');
  }
  return encoded;
}

export function decodeLegacyHomeworkReviewRow(row = {}, classId = '') {
  if (!isLegacyHomeworkReviewRow(row)) return null;
  const rawFeedback = typeof row?.feedback === 'string' ? row.feedback : '';
  const match = LEGACY_REVIEW_META_RE.exec(rawFeedback);
  let meta = null;
  if (match) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed;
    } catch {
      meta = null;
    }
  }
  const completionStatus = normalizeHomeworkReviewStatus(meta?.s);
  if (!completionStatus) return null;
  const cleanNote = sanitizeHomeworkReviewNote(rawFeedback);
  const ts = Number(meta?.at);
  const fallbackTs = Number(row?.stored_at || row?.created_at || 0);
  const updatedAt = Number.isSafeInteger(ts) && ts > 0
    ? ts
    : Number.isSafeInteger(fallbackTs) && fallbackTs > 0
      ? fallbackTs
      : 0;
  const na = Number(meta?.na);
  return {
    id: String(row?.id || ''),
    assignment_id: String(row?.assignment_id || ''),
    class_id: String(row?.class_id || classId || ''),
    student_uid: String(row?.uid || row?.student_uid || ''),
    completion_status: completionStatus,
    note: cleanNote,
    reviewed_by: typeof meta?.by === 'string' ? meta.by : '',
    updated_at: updatedAt,
    notified_at: Number.isSafeInteger(na) && na > 0 ? na : null
  };
}

export function normalizeAssignmentReviewRow(row = {}) {
  if (!row || typeof row !== 'object') return null;
  const completionStatus = normalizeHomeworkReviewStatus(row.completion_status);
  if (!completionStatus) return null;
  const updatedAt = Number(row.updated_at);
  const notifiedAt = Number(row.notified_at);
  return {
    id: String(row.id || ''),
    assignment_id: String(row.assignment_id || ''),
    class_id: String(row.class_id || ''),
    student_uid: String(row.student_uid || ''),
    completion_status: completionStatus,
    note: sanitizeHomeworkReviewNote(row.note || ''),
    reviewed_by: String(row.reviewed_by || ''),
    updated_at: Number.isSafeInteger(updatedAt) && updatedAt > 0 ? updatedAt : 0,
    notified_at: Number.isSafeInteger(notifiedAt) && notifiedAt > 0 ? notifiedAt : null
  };
}

export function summarizeAssignmentReviews(reviews = [], totalStudents = 0) {
  const list = Array.isArray(reviews) ? reviews : [];
  let completeCount = 0;
  let incompleteCount = 0;
  let notDoneCount = 0;
  let notifiedCount = 0;
  let pendingMailCount = 0;

  for (const r of list) {
    const status = normalizeHomeworkReviewStatus(r?.completion_status);
    if (!status) continue;
    if (status === 'complete') completeCount++;
    else if (status === 'incomplete') incompleteCount++;
    else if (status === 'not_done') notDoneCount++;

    const updatedAt = Number(r?.updated_at) || 0;
    const notifiedAt = Number(r?.notified_at) || 0;
    if (notifiedAt > 0 && notifiedAt >= updatedAt) {
      notifiedCount++;
    } else {
      pendingMailCount++;
    }
  }

  const reviewedCount = completeCount + incompleteCount + notDoneCount;
  const safeTotal = Math.max(0, Number(totalStudents) || 0);
  const unreviewedCount = Math.max(0, safeTotal - reviewedCount);

  return {
    totalStudents: safeTotal,
    reviewedCount,
    unreviewedCount,
    completeCount,
    incompleteCount,
    notDoneCount,
    notifiedCount,
    pendingMailCount
  };
}
