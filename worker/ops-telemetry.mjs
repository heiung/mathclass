// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash } from 'node:crypto';
import { ApiError, demand, isAdmin, data } from './policy.mjs';
import { readJson, json } from './http.mjs';
import { invalidateFirebaseIdentityCache } from './firebase-identity.mjs';
import { invalidateSupabaseSessionCache } from './supabase-stores.mjs';
import { invalidateD1SessionCache } from './d1-stores.mjs';
import { flushSubmittedAttemptsToSupabase } from './d1-supabase-sync.mjs';
import { normalizeLogRoute } from './safe-log.mjs';
import { hasYoutubeConfig } from './youtube.mjs';
import { collectInfrastructureQuotas, recordOpsUsageSample } from './ops-quotas.mjs';

const SIGNAL_LEVELS = ['excellent', 'good', 'fair', 'poor', 'unknown'];
const DEVICE_TYPES = ['desktop', 'tablet', 'mobile', 'unknown'];
const AUDIT_CATEGORIES = new Set([
  'auth',
  'admin',
  'class',
  'attendance',
  'notice',
  'lesson',
  'assignment',
  'practice',
  'forum',
  'enrollment',
  'system'
]);
const AUDIT_OUTCOMES = new Set(['success', 'denied', 'error']);
const SENSITIVE_META_KEYS = new Set([
  'password',
  'pass',
  'token',
  'secret',
  'code',
  'otp',
  'authorization',
  'cookie',
  'email',
  'phone',
  'studentphone',
  'parentphone',
  'idtoken',
  'firebasetoken'
]);

export function hashSessionToken(token) {
  if (typeof token !== 'string' || !token) return null;
  return createHash('sha256').update(token).digest('hex');
}

export function hashClientIp(request, secret = '') {
  try {
    const rawIp =
      request?.headers?.get?.('CF-Connecting-IP') ||
      request?.headers?.get?.('x-forwarded-for')?.split(',')[0]?.trim() ||
      '';
    if (!rawIp || rawIp.length > 100) return '';
    const salt = typeof secret === 'string' && secret ? secret.slice(0, 32) : 'mc:ip-salt:v1';
    return createHash('sha256').update(`${rawIp}|${salt}`).digest('hex').slice(0, 12);
  } catch {
    return '';
  }
}

export function classifySignalQuality({
  rttMs = null,
  apiLatencyMs = null,
  effectiveType = '',
  clientErrors = 0
} = {}) {
  const eff = String(effectiveType || '').trim().toLowerCase();
  const rtt = Number.isFinite(rttMs) && rttMs >= 0 ? Number(rttMs) : null;
  const apiLat = Number.isFinite(apiLatencyMs) && apiLatencyMs >= 0 ? Number(apiLatencyMs) : null;
  const errs = Number.isFinite(clientErrors) && clientErrors >= 0 ? Number(clientErrors) : 0;
  const latency = rtt ?? apiLat;

  if (eff === 'slow-2g' || eff === '2g' || (latency !== null && latency > 900) || errs >= 5) {
    return 'poor';
  }
  if (eff === '3g' || (latency !== null && latency > 450) || errs >= 2) {
    return 'fair';
  }
  if (latency !== null && latency > 180) {
    return 'good';
  }
  if (latency !== null && latency <= 180) {
    return 'excellent';
  }
  return 'unknown';
}

function outcomeFromStatus(statusCode) {
  const code = Number(statusCode) || 200;
  if (code >= 500) return 'error';
  if (code === 401 || code === 403 || code === 429) return 'denied';
  if (code >= 400) return 'error';
  return 'success';
}

export function classifyAuditRequest(method = 'GET', path = '/', statusCode = 200) {
  const m = String(method || 'GET').toUpperCase();
  const p = String(path || '/').split('?')[0];
  const status = Number(statusCode) || 200;
  const outcome = outcomeFromStatus(status);

  if (m === 'OPTIONS') {
    return { shouldLog: false };
  }

  const isSkipReadPath =
    p === '/api/telemetry/heartbeat' ||
    p === '/api/health' ||
    p === '/api/admin/operations/dashboard' ||
    p === '/api/admin/operations/logs' ||
    p === '/api/admin/operations/practice-proctoring' ||
    p === '/api/admin/operations/practice-history' ||
    p.endsWith('/proctor-event') ||
    p.endsWith('/class-results') ||
    p.endsWith('/proctor-events') ||
    p === '/api/practice/proctoring-logs';

  if (isSkipReadPath && status < 400) {
    return { shouldLog: false };
  }

  if (p === '/api/bootstrap' && m === 'GET' && status === 401) {
    return { shouldLog: false };
  }

  if (
    m === 'POST' &&
    status < 400 &&
    (/\/files\/[^/]+\/chunks$/.test(p) || /\/attempts\/[^/]+\/draft$/.test(p) || /^\/api\/exams\/[^/]+\/draft$/.test(p))
  ) {
    return { shouldLog: false };
  }

  const isAuthPath =
    p === '/api/auth/begin' ||
    p === '/api/auth/complete' ||
    p === '/api/auth/logout';

  const lessonMediaReadMatch =
    m === 'GET'
      ? /^\/api\/classes\/([A-Za-z0-9_-]+)\/lessons\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)(?:\/(stream|preview))?$/.exec(p)
      : null;
  const solutionMediaReadMatch =
    m === 'GET'
      ? /^\/api\/practice\/exams\/([A-Za-z0-9_-]+)\/solutions\/files\/([A-Za-z0-9_-]+)(?:\/(stream|preview))?$/.exec(p)
      : null;
  const sourceDownloadReadMatch =
    m === 'GET'
      ? /^\/api\/practice\/exams\/([A-Za-z0-9_-]+)\/solutions\/source\/([A-Za-z0-9_-]+)$/.exec(p)
      : null;
  const noticeFileReadMatch =
    m === 'GET'
      ? /^\/api\/notices\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)$/.exec(p)
      : null;
  const isKeyMediaRead = Boolean(
    lessonMediaReadMatch || solutionMediaReadMatch || sourceDownloadReadMatch || noticeFileReadMatch || (m === 'GET' && p === '/api/profile/export')
  );

  if (m !== 'POST' && !isAuthPath && !isKeyMediaRead && status < 400) {
    return { shouldLog: false };
  }

  const route = normalizeLogRoute(p);
  let category = 'system';
  let action = `${m.toLowerCase()}.request`;
  let summary = `${m} ${route}`;
  let targetType = '';
  let targetId = '';

  let match;
  if (p === '/api/auth/begin') {
    category = 'auth';
    action = 'auth.otp_begin';
    summary = 'Yêu cầu gửi mã xác minh OTP';
  } else if (p === '/api/auth/complete') {
    category = 'auth';
    action = 'auth.login';
    summary = status < 400 ? 'Đăng nhập xác thực OTP thành công' : 'Xác thực OTP thất bại';
  } else if (p === '/api/auth/logout') {
    category = 'auth';
    action = 'auth.logout';
    summary = 'Đăng xuất phiên làm việc';
  } else if (p === '/api/telemetry/heartbeat') {
    category = 'system';
    action = 'telemetry.heartbeat_rejected';
    summary = 'Heartbeat telemetry bị từ chối hoặc lỗi';
  } else if (p === '/api/admin/operations/cleanup') {
    category = 'system';
    action = 'ops.cleanup_auth';
    summary = 'Dọn dẹp phiên, OTP và dữ liệu tạm hết hạn';
  } else if (p === '/api/admin/operations/revoke-session') {
    category = 'admin';
    action = 'ops.revoke_session';
    summary = 'Thu hồi phiên truy cập từ bảng điều hành';
    targetType = 'session';
  } else if (p === '/api/admin/mail/retry') {
    category = 'system';
    action = 'ops.mail_retry';
    summary = 'Chạy xử lý lại hàng đợi email';
  } else if (p === '/api/admin/drive/sync') {
    category = 'system';
    action = 'ops.drive_sync';
    summary = 'Đồng bộ thư mục Google Drive';
  } else if (p === '/api/admin/accounts') {
    category = 'admin';
    action = m === 'POST' ? 'admin.account_update' : 'admin.accounts_read';
    summary = m === 'POST' ? 'Cập nhật vai trò hoặc trạng thái tài khoản' : 'Truy cập quản lý tài khoản';
    targetType = 'account';
  } else if (p === '/api/admin/years') {
    category = 'admin';
    action = m === 'POST' ? 'admin.year_create' : 'admin.years_read';
    summary = m === 'POST' ? 'Tạo năm học mới' : 'Truy cập danh sách năm học';
    targetType = 'school_year';
  } else if (p === '/api/admin/classes') {
    category = 'admin';
    action = m === 'POST' ? 'admin.class_save' : 'admin.classes_read';
    summary = m === 'POST' ? 'Tạo mới hoặc cập nhật tên lớp học' : 'Truy cập danh sách lớp';
    targetType = 'class';
  } else if (p === '/api/admin/memberships') {
    category = 'admin';
    action = m === 'POST' ? 'admin.membership_save' : 'admin.memberships_read';
    summary = m === 'POST' ? 'Cập nhật phân công / thành viên lớp học' : 'Truy cập phân công lớp';
    targetType = 'membership';
  } else if (p === '/api/admin/parent-links') {
    category = 'admin';
    action = m === 'POST' ? 'admin.parent_link_save' : 'admin.parent_links_read';
    summary = m === 'POST' ? 'Liên kết tài khoản phụ huynh và học sinh' : 'Truy cập liên kết phụ huynh';
    targetType = 'parent_link';
  } else if (p.startsWith('/api/admin/promotions/')) {
    category = 'admin';
    action = p.endsWith('/apply') ? 'admin.promotion_apply' : 'admin.promotion_preview';
    summary = p.endsWith('/apply') ? 'Thực thi chuyển khóa / lên lớp' : 'Xem trước kế hoạch lên lớp';
    targetType = 'promotion';
  } else if (p === '/api/classes/cohorts') {
    category = 'class';
    action = m === 'POST' ? 'class.cohort_action' : 'class.cohorts_read';
    summary = m === 'POST' ? 'Thao tác niên khóa / lưu trữ / xóa lớp' : 'Xem dữ liệu niên khóa';
    targetType = 'cohort';
  } else if (p.startsWith('/api/enrollment/') || p.startsWith('/api/admin/enrollments')) {
    category = 'enrollment';
    if (p === '/api/admin/enrollments/review') {
      action = 'enrollment.review';
      summary = 'Xét duyệt hồ sơ ghi danh vào lớp';
    } else if (p === '/api/admin/enrollments/notify') {
      action = 'enrollment.notify';
      summary = 'Gửi thông báo kết quả hồ sơ ghi danh';
    } else if (p === '/api/enrollment/submit') {
      action = 'enrollment.submit';
      summary = 'Nộp hoặc cập nhật hồ sơ đăng ký vào lớp';
    } else if (p === '/api/enrollment/staff-request') {
      action = 'enrollment.staff_request';
      summary = 'Gửi yêu cầu tham gia vai trò giáo viên / trợ giảng';
    } else if (p === '/api/enrollment/urgent-notify') {
      action = 'enrollment.urgent_notify';
      summary = 'Gửi nhắc khẩn duyệt hồ sơ ghi danh';
    } else {
      action = 'enrollment.access';
      summary = 'Truy cập quy trình ghi danh';
    }
    targetType = 'enrollment';
  } else if (p === '/api/profile/export') {
    category = 'auth';
    action = 'profile.export';
    summary = 'Tải bản sao dữ liệu cá nhân';
    targetType = 'account';
  } else if (p === '/api/profile/data-requests') {
    category = 'auth';
    action = 'data_rights.submit';
    summary = 'Gửi hoặc cập nhật phiếu yêu cầu quyền dữ liệu cá nhân';
    targetType = 'account';
  } else if (p === '/api/admin/data-requests') {
    category = 'admin';
    action = 'data_rights.resolve';
    summary = 'Xử lý phiếu yêu cầu quyền dữ liệu cá nhân';
    targetType = 'account';
  } else if (p === '/api/profile') {
    category = 'auth';
    action = 'profile.update';
    summary = 'Cập nhật thông tin hồ sơ cá nhân';
    targetType = 'account';
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/attendance$/.exec(p))) {
    category = 'attendance';
    action = 'attendance.save';
    summary = 'Lưu điểm danh buổi học';
    targetType = 'class';
    targetId = match[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/schedule$/.exec(p))) {
    category = 'class';
    action = 'class.schedule_update';
    summary = 'Cập nhật lịch học cố định lớp';
    targetType = 'class';
    targetId = match[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/sessions/.exec(p))) {
    category = 'lesson';
    action = 'lesson.sessions_update';
    summary = 'Quản lý danh sách buổi học';
    targetType = 'class';
    targetId = match[1];
  } else if (lessonMediaReadMatch) {
    category = 'lesson';
    const subAction = lessonMediaReadMatch[4];
    if (subAction === 'stream') {
      action = 'lesson.video_watch';
      summary = 'Xem video bài giảng';
    } else if (subAction === 'preview') {
      action = 'lesson.file_preview';
      summary = 'Xem trước học liệu bài giảng';
    } else {
      action = 'lesson.file_download';
      summary = 'Tải học liệu bài giảng';
    }
    targetType = 'class';
    targetId = lessonMediaReadMatch[1];
  } else if (solutionMediaReadMatch) {
    category = 'practice';
    const subAction = solutionMediaReadMatch[3];
    if (subAction === 'stream') {
      action = 'practice.solution_watch';
      summary = 'Xem video chữa đề thi';
    } else if (subAction === 'preview') {
      action = 'practice.solution_preview';
      summary = 'Xem trước tài liệu lời giải';
    } else {
      action = 'practice.solution_download';
      summary = 'Tải tài liệu lời giải đề thi';
    }
    targetType = 'practice';
    targetId = solutionMediaReadMatch[1];
  } else if (sourceDownloadReadMatch) {
    category = 'practice';
    action = 'practice.source_download';
    summary = 'Tải tệp đề gốc';
    targetType = 'practice';
    targetId = sourceDownloadReadMatch[1];
  } else if (noticeFileReadMatch) {
    category = 'notice';
    action = 'notice.file_download';
    summary = 'Tải tệp đính kèm thông báo';
    targetType = 'notice';
    targetId = noticeFileReadMatch[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/lessons/.exec(p))) {
    category = 'lesson';
    action = p.includes('/files') ? 'lesson.file_action' : 'lesson.update';
    summary = p.includes('/files') ? 'Tải lên hoặc quản lý học liệu bài giảng' : 'Tạo hoặc cập nhật bài giảng';
    targetType = 'class';
    targetId = match[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/notices/.exec(p)) || (match = /^\/api\/notices\/([A-Za-z0-9_-]+)\/(publish|edit|read|files)/.exec(p))) {
    category = 'notice';
    if (p.endsWith('/publish')) {
      action = 'notice.publish';
      summary = 'Công bố thông báo lớp học';
    } else if (p.endsWith('/read')) {
      action = 'notice.mark_read';
      summary = 'Xác nhận đã xem thông báo';
    } else if (p.includes('/files')) {
      action = 'notice.file_action';
      summary = 'Tải tệp đính kèm thông báo';
    } else {
      action = 'notice.save';
      summary = 'Tạo hoặc chỉnh sửa thông báo';
    }
    targetType = 'notice';
    targetId = match[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/assignments/.exec(p)) || (match = /^\/api\/submissions\/([A-Za-z0-9_-]+)\//.exec(p))) {
    category = 'assignment';
    if (p.endsWith('/notify')) {
      action = 'assignment.notify';
      summary = 'Gửi email nhắc bài tập về nhà';
    } else if (p.endsWith('/reviews')) {
      action = 'assignment.reviews_save';
      summary = 'Chấm / cập nhật đánh giá BTVN';
    } else if (p.endsWith('/feedback')) {
      action = 'assignment.feedback_save';
      summary = 'Lưu nhận xét bài làm';
    } else {
      action = 'assignment.save';
      summary = 'Tạo hoặc cập nhật bài tập về nhà';
    }
    targetType = 'assignment';
    targetId = match[1];
  } else if ((match = /^\/api\/classes\/([A-Za-z0-9_-]+)\/forum/.exec(p)) || (match = /^\/api\/forum\/(posts|comments)\/([A-Za-z0-9_-]+)/.exec(p))) {
    category = 'forum';
    action = p.includes('/moderate') ? 'forum.moderate' : p.includes('/delete') ? 'forum.delete' : 'forum.post_or_comment';
    summary = p.includes('/moderate') ? 'Kiểm duyệt bài viết diễn đàn' : p.includes('/delete') ? 'Xóa nội dung diễn đàn' : 'Đăng hoặc chỉnh sửa bài viết / bình luận diễn đàn';
    targetType = 'forum';
    targetId = match[2] || match[1];
  } else if (p.startsWith('/api/practice/') || /^\/api\/exams\//.test(p) || p.startsWith('/api/admin/practice/') || /^\/api\/classes\/[A-Za-z0-9_-]+\/(exams|questions)/.test(p)) {
    category = 'practice';
    if (p.endsWith('/proctor-event')) {
      action = 'practice.proctor_event';
      summary = 'Ghi nhận sự kiện giám sát toàn màn hình phòng luyện';
    } else if (p.endsWith('/start')) {
      action = 'practice.attempt_start';
      summary = 'Bắt đầu lượt làm đề luyện thi';
    } else if (p.endsWith('/draft') || p.endsWith('/section')) {
      action = 'practice.attempt_progress';
      summary = 'Lưu tạm tiến độ làm bài';
    } else if (p.endsWith('/submit') || /^\/api\/exams\/[^/]+\/attempts\/[^/]+$/.test(p)) {
      action = 'practice.attempt_submit';
      summary = 'Nộp bài phòng luyện đề';
    } else if (p.includes('/solutions')) {
      action = 'practice.solution_update';
      summary = 'Cập nhật lời giải / video chữa đề';
    } else {
      action = 'practice.manage';
      summary = 'Quản lý đề thi hoặc ngân hàng câu hỏi';
    }
    const clsPracticeMatch = /^\/api\/classes\/([A-Za-z0-9_-]+)\/(exams|questions)/.exec(p);
    const examPathMatch = /^\/api\/(?:practice\/exams|exams)\/([A-Za-z0-9_-]+)/.exec(p);
    if (clsPracticeMatch) {
      targetType = 'class';
      targetId = clsPracticeMatch[1];
    } else {
      targetType = 'practice';
      if (examPathMatch) targetId = examPathMatch[1];
    }
  } else if (p.startsWith('/api/internal/')) {
    category = 'system';
    action = 'internal.cron_tick';
    summary = 'Tác vụ nền tự động hệ thống';
  }

  if (status >= 400 && outcome === 'denied') {
    summary = `Bị từ chối (${status}): ${summary}`;
  } else if (status >= 400) {
    summary = `Lỗi (${status}): ${summary}`;
  }

  return {
    shouldLog: true,
    category: AUDIT_CATEGORIES.has(category) ? category : 'system',
    action: String(action || 'request').slice(0, 80),
    summary: String(summary || '').slice(0, 300),
    targetType: String(targetType || '').slice(0, 48),
    targetId: String(targetId || '').slice(0, 160),
    route: String(route || '/').slice(0, 160),
    outcome
  };
}

function sanitizeAuditMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  const clean = {};
  let count = 0;
  for (const [key, val] of Object.entries(meta)) {
    if (count >= 14) break;
    if (!/^[A-Za-z0-9_]{1,32}$/.test(key)) continue;
    if (SENSITIVE_META_KEYS.has(key.toLowerCase())) continue;
    if (typeof val === 'boolean') {
      clean[key] = val;
      count++;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      clean[key] = val;
      count++;
    } else if (typeof val === 'string') {
      const trimmed = val.trim().slice(0, 140);
      if (trimmed && !trimmed.includes('@') && !trimmed.startsWith('sb_')) {
        clean[key] = trimmed;
        count++;
      }
    }
  }
  return clean;
}

const AUDIT_TEXT_SAFE = (v, maxLen = 120) => {
  if (typeof v !== 'string') return '';
  const clean = v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  if (!clean || clean.includes('@') || clean.startsWith('sb_')) return '';
  return clean;
};

export function extractAuditDetails({ method = 'GET', path = '/', body = null, headers = null, classified = {} } = {}) {
  const m = String(method || 'GET').toUpperCase();
  const p = String(path || '/').split('?')[0];
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  const meta = {};
  const suffixParts = [];
  let targetId = '';

  const readHeader = name => {
    try {
      const val = headers?.get?.(name);
      return typeof val === 'string' ? val : '';
    } catch {
      return '';
    }
  };

  let fileMatch;
  if ((fileMatch = /\/lessons\/([A-Za-z0-9_-]+)(?:\/files\/([A-Za-z0-9_-]+))?/.exec(p))) {
    if (fileMatch[1]) meta.lessonId = fileMatch[1];
    if (fileMatch[2]) meta.fileId = fileMatch[2];
  } else if ((fileMatch = /\/solutions\/files\/([A-Za-z0-9_-]+)/.exec(p))) {
    meta.fileId = fileMatch[1];
  } else if ((fileMatch = /\/solutions\/source\/([A-Za-z0-9_-]+)/.exec(p))) {
    meta.fileId = fileMatch[1];
  } else if ((fileMatch = /^\/api\/notices\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)/.exec(p))) {
    meta.fileId = fileMatch[2];
  }

  const headerFileName = AUDIT_TEXT_SAFE(readHeader('x-file-name'), 100);
  if (headerFileName) {
    meta.fileName = headerFileName;
    suffixParts.push(`Tệp: ${headerFileName}`);
  }

  if (m === 'POST' && b) {
    if (p.endsWith('/attendance')) {
      const dateStr = AUDIT_TEXT_SAFE(b.date, 24);
      const sesNum = Number(b.sessionNumber);
      const sUid = AUDIT_TEXT_SAFE(b.studentUid, 128);
      const st = AUDIT_TEXT_SAFE(b.status, 24);
      if (dateStr) {
        meta.date = dateStr;
        suffixParts.push(`Ngày ${dateStr}`);
      }
      if (Number.isInteger(sesNum) && sesNum > 0) {
        meta.sessionNumber = sesNum;
        suffixParts.push(`Buổi ${sesNum}`);
      }
      if (sUid) meta.studentUid = sUid;
      if (st) {
        meta.status = st;
        const stLabel = { present: 'Có mặt', absent: 'Vắng', late: 'Đi muộn', excused: 'Có phép' }[st] || st;
        suffixParts.push(stLabel);
      }
      if (Array.isArray(b.records)) {
        meta.recordsCount = b.records.length;
        let present = 0;
        let absent = 0;
        for (const r of b.records) {
          const rst = String(r?.status || '').toLowerCase();
          if (rst === 'present' || rst === 'late') present++;
          else if (rst === 'absent' || rst === 'excused') absent++;
        }
        meta.presentCount = present;
        meta.absentCount = absent;
        suffixParts.push(`${b.records.length} HS`);
      }
    } else if (p === '/api/admin/accounts') {
      const tUid = AUDIT_TEXT_SAFE(b.uid, 128);
      if (tUid) {
        meta.targetUid = tUid;
        targetId = tUid;
      }
      const st = AUDIT_TEXT_SAFE(b.status, 32);
      if (st) meta.status = st;
      if (Array.isArray(b.roles)) {
        const cleanRoles = b.roles.map(r => AUDIT_TEXT_SAFE(r, 24)).filter(Boolean);
        if (cleanRoles.length) {
          meta.roles = cleanRoles.join(', ');
          suffixParts.push(`Vai trò: ${meta.roles}`);
        }
      }
      if (st) suffixParts.push(`Trạng thái: ${st}`);
    } else if (p === '/api/admin/classes' || p === '/api/classes/cohorts' || p === '/api/admin/years') {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const clsId = AUDIT_TEXT_SAFE(b.classId || b.id, 128);
      const name = AUDIT_TEXT_SAFE(b.name || b.title, 100);
      const yrId = AUDIT_TEXT_SAFE(b.schoolYearId || b.yearId, 64);
      if (op) meta.op = op;
      if (clsId) {
        meta.classId = clsId;
        targetId = clsId;
      }
      if (name) meta.name = name;
      if (yrId) meta.schoolYearId = yrId;
      if (op && name) suffixParts.push(`${op} · ${name}`);
      else if (name) suffixParts.push(name);
      else if (op) suffixParts.push(op);
    } else if (p === '/api/admin/memberships') {
      const tUid = AUDIT_TEXT_SAFE(b.uid, 128);
      const role = AUDIT_TEXT_SAFE(b.memberRole || b.role, 32);
      const clsId = AUDIT_TEXT_SAFE(b.classId, 128);
      const st = AUDIT_TEXT_SAFE(b.status, 32);
      if (tUid) meta.targetUid = tUid;
      if (role) {
        meta.memberRole = role;
        suffixParts.push(`Vai trò: ${role}`);
      }
      if (clsId) {
        meta.classId = clsId;
        targetId = clsId;
      }
      if (Array.isArray(b.classIds)) {
        meta.classCount = b.classIds.length;
        suffixParts.push(`${b.classIds.length} lớp`);
      }
      if (st) meta.status = st;
      if (Array.isArray(b.permissions)) meta.permissionsCount = b.permissions.length;
    } else if (p === '/api/admin/parent-links') {
      const pUid = AUDIT_TEXT_SAFE(b.parentUid, 128);
      const sUid = AUDIT_TEXT_SAFE(b.studentUid, 128);
      if (pUid) meta.parentUid = pUid;
      if (sUid) {
        meta.studentUid = sUid;
        targetId = sUid;
      }
      if (typeof b.active === 'boolean') {
        meta.active = b.active;
        suffixParts.push(b.active ? 'Kích hoạt liên kết' : 'Gỡ liên kết');
      }
    } else if (p.startsWith('/api/admin/promotions/')) {
      const srcY = AUDIT_TEXT_SAFE(b.sourceYearId, 64);
      const tgtY = AUDIT_TEXT_SAFE(b.targetYearId, 64);
      if (srcY) meta.sourceYearId = srcY;
      if (tgtY) meta.targetYearId = tgtY;
      if (srcY && tgtY) suffixParts.push(`${srcY} -> ${tgtY}`);
    } else if (p.endsWith('/schedule') || p.includes('/sessions')) {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const sesNum = Number(b.sessionNumber);
      const dateStr = AUDIT_TEXT_SAFE(b.date, 24);
      const title = AUDIT_TEXT_SAFE(b.title || b.name, 100);
      if (op) meta.op = op;
      if (Number.isInteger(sesNum) && sesNum > 0) {
        meta.sessionNumber = sesNum;
        suffixParts.push(`Buổi ${sesNum}`);
      }
      if (dateStr) meta.date = dateStr;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (Array.isArray(b.slots)) {
        meta.slotsCount = b.slots.length;
        suffixParts.push(`${b.slots.length} ca học`);
      }
    } else if (p.includes('/lessons')) {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const title = AUDIT_TEXT_SAFE(b.title, 100);
      const topic = AUDIT_TEXT_SAFE(b.topic, 80);
      const fileName = AUDIT_TEXT_SAFE(b.name || b.fileName, 100);
      if (op) meta.op = op;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (topic && !topic.startsWith('||')) meta.topic = topic;
      if (fileName && !meta.fileName) {
        meta.fileName = fileName;
        suffixParts.push(`Tệp: ${fileName}`);
      }
    } else if (p.includes('/assignments') || p.includes('/submissions/')) {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const title = AUDIT_TEXT_SAFE(b.title, 100);
      const sesNum = Number(b.sessionNumber);
      const dueDate = AUDIT_TEXT_SAFE(b.dueDate, 32);
      if (op) meta.op = op;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (Number.isInteger(sesNum) && sesNum > 0) {
        meta.sessionNumber = sesNum;
        suffixParts.push(`Buổi ${sesNum}`);
      }
      if (Array.isArray(b.reviews)) {
        meta.reviewsCount = b.reviews.length;
        suffixParts.push(`${b.reviews.length} đánh giá`);
      }
      if (dueDate) meta.dueDate = dueDate;
    } else if (p.includes('/notices')) {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const title = AUDIT_TEXT_SAFE(b.title, 100);
      const scope = AUDIT_TEXT_SAFE(b.scope, 32);
      const priority = AUDIT_TEXT_SAFE(b.priority, 24);
      const fileName = AUDIT_TEXT_SAFE(b.name || b.fileName, 100);
      if (op) meta.op = op;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (scope) meta.scope = scope;
      if (priority) meta.priority = priority;
      if (typeof b.pinned === 'boolean') meta.pinned = b.pinned;
      if (fileName && !meta.fileName) {
        meta.fileName = fileName;
        suffixParts.push(`Tệp: ${fileName}`);
      }
    } else if (classified.category === 'practice') {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const title = AUDIT_TEXT_SAFE(b.title, 100);
      const examType = AUDIT_TEXT_SAFE(b.examType || b.exam_type, 24);
      const mode = AUDIT_TEXT_SAFE(b.practiceMode || b.mode, 32);
      const secKey = AUDIT_TEXT_SAFE(b.sectionKey, 32);
      const reason = AUDIT_TEXT_SAFE(b.submissionReason || b.reason, 48);
      const exId = AUDIT_TEXT_SAFE(b.examId, 128);
      const fileName = AUDIT_TEXT_SAFE(b.name || b.fileName, 100);
      if (op) meta.op = op;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (examType) meta.examType = examType;
      if (mode) {
        meta.practiceMode = mode;
        suffixParts.push(`Chế độ: ${mode}`);
      }
      if (secKey && secKey !== 'all') meta.sectionKey = secKey;
      if (Array.isArray(b.questions)) {
        meta.questionCount = b.questions.length;
        suffixParts.push(`${b.questions.length} câu`);
      }
      if (reason) meta.submissionReason = reason;
      if (exId) {
        meta.examId = exId;
        if (!classified.targetId) targetId = exId;
      }
      if (fileName && !meta.fileName) {
        meta.fileName = fileName;
        suffixParts.push(`Tệp: ${fileName}`);
      }
    } else if (classified.category === 'forum') {
      const op = AUDIT_TEXT_SAFE(b.action, 40);
      const title = AUDIT_TEXT_SAFE(b.title, 100);
      const decision = AUDIT_TEXT_SAFE(b.decision || b.status, 32);
      if (op) meta.op = op;
      if (title) {
        meta.title = title;
        suffixParts.push(title);
      }
      if (decision) {
        meta.decision = decision;
        suffixParts.push(decision);
      }
      if (typeof b.pinned === 'boolean') meta.pinned = b.pinned;
    } else if (classified.category === 'enrollment') {
      const op = AUDIT_TEXT_SAFE(b.decision || b.status || b.action, 40);
      const enrId = AUDIT_TEXT_SAFE(b.id || b.enrollmentId, 128);
      const clsId = AUDIT_TEXT_SAFE(b.classId, 128);
      const reqRole = AUDIT_TEXT_SAFE(b.role || b.requestedRole, 32);
      const polVer = AUDIT_TEXT_SAFE(b.policyVersion, 20);
      if (op) {
        meta.op = op;
        suffixParts.push(op);
      }
      if (enrId) {
        meta.enrollmentId = enrId;
        targetId = enrId;
      }
      if (clsId) meta.classId = clsId;
      if (reqRole) meta.requestedRole = reqRole;
      if (typeof b.consentPrivacy === 'boolean') meta.consentPrivacy = b.consentPrivacy;
      if (polVer) meta.policyVersion = polVer;
    } else if (p === '/api/admin/operations/revoke-session') {
      const sid = AUDIT_TEXT_SAFE(b.sessionId, 64);
      if (sid) {
        meta.sessionPrefix = sid.slice(0, 8);
        targetId = sid.slice(0, 16);
        suffixParts.push(`Phiên #${meta.sessionPrefix}`);
      }
    } else if (p === '/api/profile') {
      const safeKeys = Object.keys(b)
        .filter(k => /^[A-Za-z0-9_]{1,32}$/.test(k) && !SENSITIVE_META_KEYS.has(k.toLowerCase()))
        .slice(0, 6);
      if (safeKeys.length) {
        meta.updatedFields = safeKeys.join(', ');
        suffixParts.push(`Trường: ${meta.updatedFields}`);
      }
    }
  }

  return {
    meta: sanitizeAuditMeta(meta),
    targetId: String(targetId || '').slice(0, 160),
    summarySuffix: suffixParts.filter(Boolean).join(' · ').slice(0, 140)
  };
}

export async function recordAuditLog(db, entry = {}) {
  try {
    if (!db || typeof db.from !== 'function') return false;
    const table = db.from('mc_audit_logs');
    if (!table || typeof table.insert !== 'function') return false;
    const category = AUDIT_CATEGORIES.has(entry.category) ? entry.category : 'system';
    const outcome = AUDIT_OUTCOMES.has(entry.outcome) ? entry.outcome : 'success';
    const statusCode = Number.isInteger(entry.statusCode) && entry.statusCode >= 100 && entry.statusCode <= 599
      ? entry.statusCode
      : 200;
    const durationMs = Number.isFinite(entry.durationMs) && entry.durationMs >= 0
      ? Math.min(600000, Math.round(entry.durationMs))
      : null;

    const row = {
      created_at: Number.isSafeInteger(entry.createdAt) ? entry.createdAt : Date.now(),
      actor_uid: typeof entry.actorUid === 'string' && entry.actorUid ? entry.actorUid.slice(0, 128) : null,
      actor_name: String(entry.actorName || '').slice(0, 160),
      actor_email: String(entry.actorEmail || '').slice(0, 254),
      actor_role: String(entry.actorRole || '').slice(0, 32),
      category,
      action: String(entry.action || 'request').slice(0, 80) || 'request',
      summary: String(entry.summary || '').slice(0, 300),
      target_type: String(entry.targetType || '').slice(0, 48),
      target_id: String(entry.targetId || '').slice(0, 160),
      http_method: String(entry.httpMethod || 'GET').slice(0, 10),
      route: String(entry.route || '/').slice(0, 160),
      status_code: statusCode,
      outcome,
      duration_ms: durationMs,
      cf_colo: String(entry.cfColo || '').slice(0, 16),
      ip_hash: String(entry.ipHash || '').slice(0, 32),
      meta: sanitizeAuditMeta(entry.meta)
    };
    const res = await table.insert(row);
    return !res?.error;
  } catch {
    return false;
  }
}

export async function upsertActivePresence(db, { sessionId, uid, request, env = {}, payload = {}, startedAt = null, now = Date.now() } = {}) {
  try {
    if (!db || typeof db.from !== 'function') return false;
    if (typeof sessionId !== 'string' || !/^[a-f0-9]{64}$/.test(sessionId)) return false;
    if (typeof uid !== 'string' || !uid || uid.length > 128) return false;
    const table = db.from('mc_active_presence');
    if (!table || typeof table.upsert !== 'function') return false;

    const rttMs = Number.isFinite(payload.rttMs) && payload.rttMs >= 0
      ? Math.min(60000, Math.round(payload.rttMs))
      : null;
    const apiLatencyMs = Number.isFinite(payload.apiLatencyMs) && payload.apiLatencyMs >= 0
      ? Math.min(60000, Math.round(payload.apiLatencyMs))
      : null;
    const downlinkMbps = Number.isFinite(payload.downlinkMbps) && payload.downlinkMbps >= 0
      ? Math.min(10000, Math.round(payload.downlinkMbps * 100) / 100)
      : null;
    const effectiveType = typeof payload.effectiveType === 'string'
      ? payload.effectiveType.trim().slice(0, 24)
      : '';
    const clientErrorCount = Number.isInteger(payload.clientErrorCount) && payload.clientErrorCount >= 0
      ? Math.min(100000, payload.clientErrorCount)
      : 0;
    const requestCount = Number.isInteger(payload.requestCount) && payload.requestCount >= 0
      ? Math.min(1000000, payload.requestCount)
      : 0;
    const deviceType = DEVICE_TYPES.includes(payload.deviceType) ? payload.deviceType : 'unknown';
    const visibilityState = payload.visibilityState === 'hidden' ? 'hidden' : 'visible';
    const activeRole = typeof payload.activeRole === 'string' ? payload.activeRole.trim().slice(0, 32) : '';
    const currentPathRaw = typeof payload.currentPath === 'string' ? payload.currentPath.trim() : '/';
    const currentPath = (currentPathRaw.startsWith('/') ? currentPathRaw : `/${currentPathRaw}`).slice(0, 180);
    const browserLabel = typeof payload.browserLabel === 'string' ? payload.browserLabel.trim().slice(0, 64) : '';
    const signalQuality = classifySignalQuality({
      rttMs,
      apiLatencyMs,
      effectiveType,
      clientErrors: clientErrorCount
    });

    const row = {
      session_id: sessionId,
      uid,
      active_role: activeRole,
      current_path: currentPath || '/',
      last_seen_at: now,
      started_at: Number.isSafeInteger(startedAt) && startedAt > 0 && startedAt <= now ? startedAt : now,
      rtt_ms: rttMs,
      api_latency_ms: apiLatencyMs,
      downlink_mbps: downlinkMbps,
      effective_type: effectiveType,
      signal_quality: SIGNAL_LEVELS.includes(signalQuality) ? signalQuality : 'unknown',
      client_error_count: clientErrorCount,
      request_count: requestCount,
      device_type: deviceType,
      browser_label: browserLabel,
      cf_colo: String(request?.cf?.colo || '').slice(0, 16),
      cf_country: String(request?.cf?.country || '').slice(0, 16),
      ip_hash: hashClientIp(request, env?.MAIL_SECRET),
      visibility_state: visibilityState
    };

    const res = await table.upsert(row, { onConflict: 'session_id' });
    return !res?.error;
  } catch {
    return false;
  }
}

export async function removeActivePresence(db, sessionId) {
  try {
    if (!db || typeof db.from !== 'function' || typeof sessionId !== 'string' || !/^[a-f0-9]{64}$/.test(sessionId)) return;
    const table = db.from('mc_active_presence');
    if (table && typeof table.delete === 'function') {
      await table.delete().eq('session_id', sessionId);
    }
  } catch {}
}

export async function handleTelemetryHeartbeat(request, { db, sessionId, session, rawToken = null, auth = null, uid, actor = null, env = {}, ctx = null }) {
  demand(request.method === 'POST', 405);
  const body = await readJson(request, 2048).catch(() => ({}));
  const payload = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const activeRole =
    typeof payload.activeRole === 'string' && Array.isArray(actor?.roles) && actor.roles.includes(payload.activeRole)
      ? payload.activeRole
      : (Array.isArray(actor?.roles) && actor.roles[0]) || (actor?.status === 'pending' ? 'pending' : '');
  const now = Date.now();
  const dbStart = Date.now();
  await upsertActivePresence(db, {
    sessionId,
    uid,
    request,
    env,
    startedAt: session?.createdAt || now,
    now,
    payload: {
      ...payload,
      activeRole
    }
  });
  const hostingTransferBytes = Number(payload.hostingTransferBytes);
  if (Number.isFinite(hostingTransferBytes) && hostingTransferBytes > 0) {
    recordOpsUsageSample(db, ctx, {
      hostingTransferBytes: Math.min(50_000_000, Math.round(hostingTransferBytes)),
      now
    });
  }
  let sessionExpiresAt = Number.isSafeInteger(session?.expiresAt) ? session.expiresAt : null;
  if (auth && typeof auth.renew === 'function' && typeof rawToken === 'string' && rawToken) {
    try {
      const renewed = await auth.renew(rawToken);
      if (renewed && Number.isSafeInteger(renewed.expiresAt)) {
        sessionExpiresAt = renewed.expiresAt;
      }
    } catch {
      // Sliding renewal errors must never break telemetry heartbeat.
    }
  }
  const dbMs = Math.max(0, Date.now() - dbStart);
  return json({ ok: true, serverTime: now, dbMs, ...(sessionExpiresAt ? { sessionExpiresAt } : {}) });
}

async function safeSelect(queryPromise, fallback = []) {
  try {
    const res = await queryPromise;
    if (res?.error) return { data: fallback, error: res.error };
    return { data: Array.isArray(res?.data) ? res.data : (res?.data ?? fallback), error: null };
  } catch (error) {
    return { data: fallback, error };
  }
}

async function safeCount(queryPromise) {
  try {
    const res = await queryPromise;
    if (res?.error) return null;
    return Number.isInteger(res?.count) ? res.count : null;
  } catch {
    return null;
  }
}

function sanitizeSearchToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/[%_,().*\\'"`;]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 64)
    .trim();
}

function parseLogFilters(url, now) {
  const sp = new URL(url).searchParams;
  const rawCategory = sp.get('category') || 'all';
  const category = rawCategory === 'operations' || AUDIT_CATEGORIES.has(rawCategory) ? rawCategory : 'all';
  const rawOutcome = sp.get('outcome') || 'all';
  const outcome = AUDIT_OUTCOMES.has(rawOutcome) ? rawOutcome : 'all';
  const search = sanitizeSearchToken(sp.get('search') || '');
  const hoursRaw = sp.get('hours') || '24';
  const hours = hoursRaw === 'all' ? null : Math.min(24 * 366, Math.max(1, Number.parseInt(hoursRaw, 10) || 24));
  const sinceTs = hours === null ? null : now - hours * 3600000;
  const limit = Math.min(100, Math.max(10, Number.parseInt(sp.get('limit') || '40', 10) || 40));
  const offset = Math.max(0, Number.parseInt(sp.get('offset') || '0', 10) || 0);
  return { category, outcome, search, hours: hours === null ? 'all' : hours, sinceTs, limit, offset };
}

async function enrichAuditLogItems(db, items = []) {
  if (!Array.isArray(items) || !items.length || !db || typeof db.from !== 'function') return items;

  const classIds = new Set();
  const examIds = new Set();
  const targetUids = new Set();

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const meta = item.meta && typeof item.meta === 'object' ? item.meta : {};
    if (item.target_type === 'class' && item.target_id) classIds.add(item.target_id);
    if (meta.classId) classIds.add(String(meta.classId));
    if (item.target_type === 'practice' && item.target_id) examIds.add(item.target_id);
    if (meta.examId) examIds.add(String(meta.examId));
    if (meta.targetUid) targetUids.add(String(meta.targetUid));
    if (meta.studentUid) targetUids.add(String(meta.studentUid));
    if (meta.parentUid) targetUids.add(String(meta.parentUid));
  }

  const classIdList = [...classIds].slice(0, 100);
  const examIdList = [...examIds].slice(0, 100);
  const uidList = [...targetUids].slice(0, 100);

  const [clsRes, examRes, accRes] = await Promise.all([
    classIdList.length
      ? safeSelect(db.from('mc_classes').select('id,name').in('id', classIdList), [])
      : Promise.resolve({ data: [] }),
    examIdList.length
      ? safeSelect(db.from('mc_exams').select('id,title').in('id', examIdList), [])
      : Promise.resolve({ data: [] }),
    uidList.length
      ? safeSelect(db.from('mc_accounts').select('uid,display_name').in('uid', uidList), [])
      : Promise.resolve({ data: [] })
  ]);

  const classNameMap = new Map((clsRes.data || []).map(c => [c.id, c.name || c.id]));
  const examTitleMap = new Map((examRes.data || []).map(e => [e.id, e.title || e.id]));
  const accNameMap = new Map((accRes.data || []).map(a => [a.uid, a.display_name || a.uid]));

  return items.map(item => {
    if (!item || typeof item !== 'object') return item;
    const meta = item.meta && typeof item.meta === 'object' ? item.meta : {};
    const clsId = item.target_type === 'class' && item.target_id ? item.target_id : meta.classId || '';
    const exId = item.target_type === 'practice' && item.target_id ? item.target_id : meta.examId || '';
    const targetUid = meta.targetUid || meta.studentUid || meta.parentUid || '';
    const targetLabel =
      (clsId && classNameMap.get(clsId)) ||
      (exId && examTitleMap.get(exId)) ||
      '';
    const targetAccountName = targetUid ? accNameMap.get(targetUid) || '' : '';
    return {
      ...item,
      ...(targetLabel ? { target_label: targetLabel } : {}),
      ...(targetAccountName ? { target_account_name: targetAccountName } : {})
    };
  });
}

async function queryAuditLogs(db, filters) {
  let q = db
    .from('mc_audit_logs')
    .select('id,created_at,actor_uid,actor_name,actor_email,actor_role,category,action,summary,target_type,target_id,http_method,route,status_code,outcome,duration_ms,cf_colo,ip_hash,meta', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });

  if (filters.category === 'operations') q = q.neq('category', 'auth');
  else if (filters.category !== 'all') q = q.eq('category', filters.category);
  if (filters.outcome !== 'all') q = q.eq('outcome', filters.outcome);
  if (filters.sinceTs !== null) q = q.gte('created_at', filters.sinceTs);
  if (filters.search) {
    const term = filters.search;
    q = q.or(`actor_name.ilike.%${term}%,actor_email.ilike.%${term}%,summary.ilike.%${term}%,action.ilike.%${term}%,route.ilike.%${term}%`);
  }
  q = q.range(filters.offset, filters.offset + filters.limit - 1);

  try {
    const res = await q;
    if (res?.error) return { items: [], total: 0 };
    const rawItems = Array.isArray(res?.data) ? res.data : [];
    const items = await enrichAuditLogItems(db, rawItems);
    return {
      items,
      total: Number.isInteger(res?.count) ? res.count : rawItems.length
    };
  } catch {
    return { items: [], total: 0 };
  }
}

function summarizePresenceAndSignals(rows, accountsByUid, now) {
  const twoMinCutoff = now - 120000;
  const fifteenMinCutoff = now - 900000;

  const qualityDistribution = { excellent: 0, good: 0, fair: 0, poor: 0, unknown: 0 };
  const roleDistribution = {};
  const deviceDistribution = {};
  const coloCount = new Map();

  const onlineUids = new Set();
  const recentUids = new Set();
  let onlineSessions2m = 0;
  let recentSessions15m = 0;
  let totalClientErrors = 0;
  const rtts = [];
  const apiLatencies = [];

  const presenceItems = [];

  for (const row of rows) {
    const lastSeenAt = Number(row.last_seen_at) || 0;
    const isOnline2m = lastSeenAt >= twoMinCutoff;
    const isRecent15m = lastSeenAt >= fifteenMinCutoff;
    if (isOnline2m) {
      onlineSessions2m++;
      if (row.uid) onlineUids.add(row.uid);
    }
    if (isRecent15m) {
      recentSessions15m++;
      if (row.uid) recentUids.add(row.uid);
    }

    const qLevel = SIGNAL_LEVELS.includes(row.signal_quality) ? row.signal_quality : 'unknown';
    if (isRecent15m) {
      qualityDistribution[qLevel] = (qualityDistribution[qLevel] || 0) + 1;
      if (Number.isFinite(row.rtt_ms)) rtts.push(Number(row.rtt_ms));
      if (Number.isFinite(row.api_latency_ms)) apiLatencies.push(Number(row.api_latency_ms));
      totalClientErrors += Number(row.client_error_count) || 0;

      const roleKey = row.active_role || 'unknown';
      roleDistribution[roleKey] = (roleDistribution[roleKey] || 0) + 1;

      const devKey = row.device_type || 'unknown';
      deviceDistribution[devKey] = (deviceDistribution[devKey] || 0) + 1;

      const coloKey = row.cf_colo || '—';
      coloCount.set(coloKey, (coloCount.get(coloKey) || 0) + 1);
    }

    const acc = accountsByUid.get(row.uid) || {};
    presenceItems.push({
      sessionId: row.session_id,
      uid: row.uid,
      name: acc.display_name || 'Người dùng',
      email: acc.email || '',
      roles: Array.isArray(acc.roles) ? acc.roles : [],
      accountStatus: acc.status || 'active',
      activeRole: row.active_role || '',
      currentPath: row.current_path || '/',
      startedAt: Number(row.started_at) || lastSeenAt,
      lastSeenAt,
      isOnline: isOnline2m,
      isRecent: isRecent15m,
      rttMs: Number.isFinite(row.rtt_ms) ? Number(row.rtt_ms) : null,
      apiLatencyMs: Number.isFinite(row.api_latency_ms) ? Number(row.api_latency_ms) : null,
      downlinkMbps: Number.isFinite(row.downlink_mbps) ? Number(row.downlink_mbps) : null,
      effectiveType: row.effective_type || '',
      signalQuality: qLevel,
      clientErrorCount: Number(row.client_error_count) || 0,
      requestCount: Number(row.request_count) || 0,
      deviceType: row.device_type || 'unknown',
      browserLabel: row.browser_label || '',
      cfColo: row.cf_colo || '',
      cfCountry: row.cf_country || '',
      ipHash: row.ip_hash || '',
      visibilityState: row.visibility_state || 'visible'
    });
  }

  rtts.sort((a, b) => a - b);
  const avgRttMs = rtts.length ? Math.round(rtts.reduce((s, v) => s + v, 0) / rtts.length) : null;
  const p95RttMs = rtts.length ? rtts[Math.min(rtts.length - 1, Math.floor(rtts.length * 0.95))] : null;
  const avgApiLatencyMs = apiLatencies.length
    ? Math.round(apiLatencies.reduce((s, v) => s + v, 0) / apiLatencies.length)
    : null;

  const healthyCount = (qualityDistribution.excellent || 0) + (qualityDistribution.good || 0);
  const measuredCount = recentSessions15m - (qualityDistribution.unknown || 0);
  const stabilityPct = measuredCount > 0 ? Math.round((healthyCount / measuredCount) * 100) : null;

  const coloDistribution = [...coloCount.entries()]
    .map(([colo, count]) => ({ colo, count }))
    .sort((a, b) => b.count - a.count);

  return {
    traffic: {
      onlineUsers2m: onlineUids.size,
      onlineSessions2m,
      recentUsers15m: recentUids.size,
      recentSessions15m
    },
    signal: {
      avgRttMs,
      p95RttMs,
      avgApiLatencyMs,
      stabilityPct,
      totalClientErrors,
      qualityDistribution,
      roleDistribution,
      deviceDistribution,
      coloDistribution
    },
    presenceItems
  };
}

function parseHoursWindowParam(sp, defaultHours = '168') {
  const raw = sp.get('hours') || defaultHours;
  if (raw === 'all') return { hours: 'all', sinceTs: null };
  const parsed = Math.min(24 * 366, Math.max(1, Number.parseInt(raw, 10) || Number.parseInt(defaultHours, 10) || 168));
  return { hours: parsed, sinceTs: null, _hoursNum: parsed };
}

function parsePageBounds(sp, defaultLimit = 25) {
  const limit = Math.min(100, Math.max(10, Number.parseInt(sp.get('limit') || String(defaultLimit), 10) || defaultLimit));
  const offset = Math.max(0, Number.parseInt(sp.get('offset') || '0', 10) || 0);
  return { limit, offset };
}

async function loadAccountsLookupMap(db, uids = []) {
  const cleanUids = [...new Set((uids || []).filter(Boolean))];
  const accountsByUid = new Map();
  for (let i = 0; i < cleanUids.length; i += 100) {
    const chunk = cleanUids.slice(i, i + 100);
    let res = await safeSelect(
      db.from('mc_accounts').select('uid,display_name,email,student_code,roles,status').in('uid', chunk),
      null
    );
    if (res.error) {
      res = await safeSelect(
        db.from('mc_accounts').select('uid,display_name,email,roles,status').in('uid', chunk),
        []
      );
    }
    for (const acc of res.data || []) {
      if (acc?.uid) accountsByUid.set(acc.uid, acc);
    }
  }
  return accountsByUid;
}

async function loadStudentClassesContext(db, uids = []) {
  const cleanUids = [...new Set((uids || []).filter(Boolean))];
  const [classesRes, memRows] = await Promise.all([
    safeSelect(db.from('mc_classes').select('id,name,archived').order('name').limit(300), []),
    (async () => {
      const list = [];
      for (let i = 0; i < cleanUids.length; i += 100) {
        const chunk = cleanUids.slice(i, i + 100);
        const res = await safeSelect(
          db
            .from('mc_class_memberships')
            .select('uid,class_id,member_role,status')
            .in('uid', chunk)
            .eq('member_role', 'student')
            .eq('status', 'active'),
          []
        );
        list.push(...(res.data || []));
      }
      return list;
    })()
  ]);
  const allClasses = Array.isArray(classesRes.data) ? classesRes.data : [];
  const classById = new Map(allClasses.map(c => [c.id, c]));
  const classesByUid = new Map();
  for (const m of memRows) {
    if (!m?.uid || !m?.class_id) continue;
    const cls = classById.get(m.class_id);
    if (!cls) continue;
    let arr = classesByUid.get(m.uid);
    if (!arr) {
      arr = [];
      classesByUid.set(m.uid, arr);
    }
    if (!arr.some(item => item.id === cls.id)) {
      arr.push({ id: cls.id, name: cls.name || cls.id, archived: Boolean(cls.archived) });
    }
  }
  return {
    classesList: allClasses.filter(c => !c.archived).map(c => ({ id: c.id, name: c.name || c.id })),
    classById,
    classesByUid
  };
}

async function loadExamsLookupMap(db, examIds = []) {
  const cleanIds = [...new Set((examIds || []).filter(Boolean))];
  const examById = new Map();
  for (let i = 0; i < cleanIds.length; i += 100) {
    const chunk = cleanIds.slice(i, i + 100);
    let res = await safeSelect(
      db.from('mc_exams').select('id,title,exam_type,exam_code,target_grade').in('id', chunk),
      null
    );
    if (res.error) {
      res = await safeSelect(
        db.from('mc_exams').select('id,title').in('id', chunk),
        []
      );
    }
    for (const ex of res.data || []) {
      if (ex?.id) examById.set(ex.id, ex);
    }
  }
  return examById;
}

function inferExamTypeSafe(examRow, fallbackType = '', examId = '') {
  const raw = String(examRow?.exam_type || fallbackType || '').toLowerCase();
  if (['thptqg', 'hsa', 'tsa', 'class'].includes(raw)) return raw;
  const m = /^exam_(thptqg|hsa|tsa)_/i.exec(String(examRow?.id || examId || ''));
  return m ? m[1].toLowerCase() : 'thptqg';
}

function extractAttemptHeader(row) {
  if (!row || typeof row !== 'object') return null;
  const rawResp = row.responses && typeof row.responses === 'object' ? row.responses : {};
  const meta = rawResp._attemptMeta && typeof rawResp._attemptMeta === 'object' ? rawResp._attemptMeta : {};
  const draftMeta = row.draft_meta ?? meta.draftMeta ?? {};
  const isPreview = Boolean(row.is_preview ?? meta.isPreview ?? false);
  const status = meta.status === 'submitted' ? 'submitted' : (row.status ?? meta.status ?? 'submitted');
  const startedAt = Number(row.started_at ?? meta.startedAt ?? row.submitted_at ?? 0) || 0;
  const submittedAt = status === 'in_progress' ? null : (Number(meta.submittedAt ?? row.submitted_at ?? startedAt) || null);
  const score = Number(row.score ?? 0) || 0;
  const maxScore = Number(row.max_score ?? 0) || 0;
  const fullscreenExitCount = Math.max(
    0,
    Number(row.fullscreen_exit_count ?? draftMeta?.fullscreenExitCount ?? meta.fullscreenExitCount ?? 0) || 0
  );
  const rawReason = row.submission_reason ?? draftMeta?.submissionReason ?? meta.submissionReason ?? 'manual';
  const submissionReason = ['manual', 'time_expired', 'fullscreen_violation_limit'].includes(rawReason)
    ? rawReason
    : (fullscreenExitCount > 3 ? 'fullscreen_violation_limit' : 'manual');
  return {
    id: row.id,
    examId: row.exam_id,
    uid: row.uid,
    isPreview,
    status,
    practiceMode: row.practice_mode ?? meta.practiceMode ?? 'full',
    sectionKey: row.selected_section ?? row.section_key ?? meta.sectionKey ?? 'all',
    selectedCombination: row.selected_combination ?? meta.selectedCombination ?? null,
    attemptNo: Number(row.attempt_no ?? meta.attemptNo ?? 1) || 1,
    startedAt,
    submittedAt,
    timeSpentSeconds:
      submittedAt && startedAt
        ? Math.max(1, Math.round((submittedAt - startedAt) / 1000))
        : null,
    score,
    maxScore,
    fullscreenExitCount,
    submissionReason
  };
}

export async function handleAdminOperations(request, path, { db, actor, sessionId = null, env = {} }) {
  if (!path.startsWith('/api/admin/operations/')) return null;
  demand(isAdmin(actor), 403, 'Chỉ Quản trị viên mới có quyền truy cập bảng điều hành.');
  const now = Date.now();

  if (path === '/api/admin/operations/dashboard') {
    demand(request.method === 'GET', 405);
    const reqUrl = new URL(request.url);
    const forceRefreshQuotas = reqUrl.searchParams.get('refreshQuotas') === '1';
    const filters = parseLogFilters(request.url, now);
    const pingStart = Date.now();
    const pingRes = await safeSelect(db.from('mc_accounts').select('uid').limit(1), null);
    const dbPingMs = Math.max(0, Date.now() - pingStart);
    const dbOk = !pingRes.error;

    const cutoff1h = now - 3600000;
    const cutoff24h = now - 86400000;
    const cutoff24hIso = new Date(cutoff24h).toISOString();

    const [
      presenceRes,
      activeSessionsCount,
      pendingOtpsCount,
      activeRateLimitsCount,
      auditStatsRowsRes,
      auditLogPage,
      mailOutboxRes,
      mailSent24hCount,
      enrollmentsRes,
      pendingStaffCount,
      openReportsCount,
      totalAccountsCount,
      activeAccountsCount,
      activeClassesCount,
      archivedClassesCount,
      totalExamsCount,
      attempts24hCount,
      totalLessonsCount,
      proctorEvents24hRes,
      inProgressAttemptsCount,
      quotas
    ] = await Promise.all([
      safeSelect(
        db
          .from('mc_active_presence')
          .select('*')
          .gte('last_seen_at', cutoff1h)
          .order('last_seen_at', { ascending: false })
          .limit(500),
        []
      ),
      safeCount(db.from('mc_sessions').select('id', { count: 'exact', head: true }).gt('expires_at', now)),
      safeCount(db.from('mc_otp_challenges').select('uid', { count: 'exact', head: true })),
      safeCount(db.from('mc_rate_limits').select('id', { count: 'exact', head: true }).gt('expires_at', now)),
      safeSelect(
        db
          .from('mc_audit_logs')
          .select('outcome,category,action,duration_ms')
          .gte('created_at', cutoff24h)
          .limit(3000),
        []
      ),
      queryAuditLogs(db, filters),
      safeSelect(
        db
          .from('mc_mail_outbox')
          .select('status,attempt_count,created_at,template')
          .in('status', ['pending', 'sending'])
          .limit(500),
        []
      ),
      safeCount(
        db
          .from('mc_mail_outbox')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'sent')
          .gte('sent_at', cutoff24hIso)
      ),
      safeSelect(
        db
          .from('mc_enrollment_requests')
          .select('status')
          .in('status', ['pending', 'needs_revision'])
          .limit(500),
        []
      ),
      safeCount(
        db
          .from('mc_accounts')
          .select('uid', { count: 'exact', head: true })
          .eq('status', 'pending')
          .not('pending_staff_role', 'is', null)
      ),
      safeCount(
        db
          .from('mc_question_reports')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'open')
      ),
      safeCount(db.from('mc_accounts').select('uid', { count: 'exact', head: true })),
      safeCount(db.from('mc_accounts').select('uid', { count: 'exact', head: true }).eq('status', 'active')),
      safeCount(db.from('mc_classes').select('id', { count: 'exact', head: true }).eq('archived', false)),
      safeCount(db.from('mc_classes').select('id', { count: 'exact', head: true }).eq('archived', true)),
      safeCount(db.from('mc_exams').select('id', { count: 'exact', head: true })),
      safeCount(db.from('mc_practice_attempts').select('id', { count: 'exact', head: true }).gte('submitted_at', cutoff24h)),
      safeCount(db.from('mc_lessons').select('id', { count: 'exact', head: true })),
      safeSelect(
        db
          .from('mc_practice_proctor_events')
          .select('uid,event_type')
          .gte('created_at', cutoff24h)
          .limit(2000),
        []
      ),
      safeCount(
        db
          .from('mc_practice_attempts')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'in_progress')
          .eq('is_preview', false)
      ),
      collectInfrastructureQuotas({ db, env, forceRefresh: forceRefreshQuotas, now })
    ]);

    const presenceRows = Array.isArray(presenceRes.data) ? presenceRes.data : [];
    const uids = [...new Set(presenceRows.map(r => r.uid).filter(Boolean))];
    const accountsByUid = new Map();
    if (uids.length) {
      for (let i = 0; i < uids.length; i += 100) {
        const chunk = uids.slice(i, i + 100);
        const accRes = await safeSelect(
          db.from('mc_accounts').select('uid,display_name,email,roles,status').in('uid', chunk),
          []
        );
        for (const acc of accRes.data || []) {
          accountsByUid.set(acc.uid, acc);
        }
      }
    }

    const summary = summarizePresenceAndSignals(presenceRows, accountsByUid, now);

    const statsRows = Array.isArray(auditStatsRowsRes.data) ? auditStatsRowsRes.data : [];
    let errors24h = 0;
    let denied24h = 0;
    let logins24h = 0;
    let operations24h = 0;
    let durationSum = 0;
    let durationCount = 0;
    for (const r of statsRows) {
      if (r.outcome === 'error') errors24h++;
      else if (r.outcome === 'denied') denied24h++;
      if (r.action === 'auth.login' && r.outcome === 'success') logins24h++;
      if (r.category !== 'auth') operations24h++;
      if (Number.isFinite(r.duration_ms)) {
        durationSum += Number(r.duration_ms);
        durationCount++;
      }
    }
    const avgDurationMs = durationCount ? Math.round(durationSum / durationCount) : null;

    const outboxRows = Array.isArray(mailOutboxRes.data) ? mailOutboxRes.data : [];
    let mailPending = 0;
    let mailSending = 0;
    let mailExhausted = 0;
    let oldestPendingAt = null;
    for (const row of outboxRows) {
      if (row.status === 'sending') mailSending++;
      else mailPending++;
      if (row.template !== 'class_notice' && (Number(row.attempt_count) || 0) >= 8) {
        mailExhausted++;
      }
      const createdMs = row.created_at ? Date.parse(row.created_at) : NaN;
      if (Number.isFinite(createdMs) && (oldestPendingAt === null || createdMs < oldestPendingAt)) {
        oldestPendingAt = createdMs;
      }
    }

    const enrollRows = Array.isArray(enrollmentsRes.data) ? enrollmentsRes.data : [];
    let pendingEnrollments = 0;
    let revisionEnrollments = 0;
    for (const row of enrollRows) {
      if (row.status === 'needs_revision') revisionEnrollments++;
      else pendingEnrollments++;
    }

    const proctorRows24h = Array.isArray(proctorEvents24hRes?.data) ? proctorEvents24hRes.data : [];
    const flaggedStudentSet24h = new Set();
    let warnings24h = 0;
    let autoSubmitted24h = 0;
    for (const ev of proctorRows24h) {
      if (ev?.event_type === 'fullscreen_exit_warning') {
        warnings24h++;
        if (ev.uid) flaggedStudentSet24h.add(ev.uid);
      } else if (ev?.event_type === 'fullscreen_auto_submit') {
        warnings24h++;
        autoSubmitted24h++;
        if (ev.uid) flaggedStudentSet24h.add(ev.uid);
      }
    }

    return json({
      generatedAt: now,
      currentSessionId: sessionId || null,
      traffic: {
        ...summary.traffic,
        activeSessionsTotal: activeSessionsCount ?? summary.traffic.recentSessions15m
      },
      signal: summary.signal,
      presence: summary.presenceItems,
      audit: {
        stats24h: {
          total24h: statsRows.length,
          operations24h,
          errors24h,
          denied24h,
          logins24h,
          avgDurationMs
        },
        items: auditLogPage.items,
        total: auditLogPage.total,
        limit: filters.limit,
        offset: filters.offset
      },
      health: {
        database: dbOk ? 'ok' : 'unavailable',
        dbPingMs,
        workerColo: String(request?.cf?.colo || ''),
        mailConfigured: Boolean(env?.MAIL_ENDPOINT && env?.MAIL_SECRET?.length >= 32),
        driveConfigured: Boolean(env?.GOOGLE_DRIVE_REFRESH_TOKEN || env?.GOOGLE_DRIVE_CLIENT_ID || env?.GOOGLE_CLIENT_ID),
        youtubeConfigured: hasYoutubeConfig(env),
        firebaseConfigured: Boolean(env?.FIREBASE_API_KEY)
      },
      quotas,
      mailQueue: {
        pending: mailPending,
        sending: mailSending,
        sent24h: mailSent24hCount ?? 0,
        exhausted: mailExhausted,
        oldestPendingAt
      },
      security: {
        activeSessions: activeSessionsCount ?? 0,
        pendingOtps: pendingOtpsCount ?? 0,
        activeRateLimits: activeRateLimitsCount ?? 0
      },
      queues: {
        pendingEnrollments,
        revisionEnrollments,
        pendingStaffRequests: pendingStaffCount ?? 0,
        openQuestionReports: openReportsCount ?? 0
      },
      scale: {
        totalAccounts: totalAccountsCount ?? 0,
        activeAccounts: activeAccountsCount ?? 0,
        activeClasses: activeClassesCount ?? 0,
        archivedClasses: archivedClassesCount ?? 0,
        totalExams: totalExamsCount ?? 0,
        attempts24h: attempts24hCount ?? 0,
        totalLessons: totalLessonsCount ?? 0
      },
      practiceMonitoring: {
        warnings24h,
        autoSubmitted24h,
        flaggedStudents24h: flaggedStudentSet24h.size,
        inProgressAttempts: inProgressAttemptsCount ?? 0,
        submitted24h: attempts24hCount ?? 0
      }
    });
  }

  if (path === '/api/admin/operations/logs') {
    demand(request.method === 'GET', 405);
    const filters = parseLogFilters(request.url, now);
    const page = await queryAuditLogs(db, filters);
    return json({
      items: page.items,
      total: page.total,
      limit: filters.limit,
      offset: filters.offset
    });
  }

  if (path === '/api/admin/operations/practice-proctoring') {
    demand(request.method === 'GET', 405);
    const sp = new URL(request.url).searchParams;
    const examTypeFilter = ['thptqg', 'hsa', 'tsa'].includes((sp.get('examType') || '').toLowerCase())
      ? sp.get('examType').toLowerCase()
      : 'all';
    const rawEventType = sp.get('eventType') || 'all';
    const validEventTypes = new Set([
      'all',
      'violations',
      'fullscreen_enter',
      'fullscreen_exit_warning',
      'fullscreen_return',
      'fullscreen_auto_submit',
      'fullscreen_unsupported_fallback'
    ]);
    const eventTypeFilter = validEventTypes.has(rawEventType) ? rawEventType : 'all';
    const attemptIdFilter = typeof sp.get('attemptId') === 'string' && /^[A-Za-z0-9_-]{4,100}$/.test(sp.get('attemptId'))
      ? sp.get('attemptId')
      : '';
    const searchNorm = sanitizeSearchToken(sp.get('search') || '').toLowerCase();
    const hoursParsed = parseHoursWindowParam(sp, '168');
    const sinceTs = hoursParsed.hours === 'all' ? null : now - hoursParsed._hoursNum * 3600000;
    const { limit, offset } = parsePageBounds(sp, 25);

    let q = db
      .from('mc_practice_proctor_events')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1000);
    if (sinceTs !== null) q = q.gte('created_at', sinceTs);
    if (attemptIdFilter) q = q.eq('attempt_id', attemptIdFilter);

    const [eventsRes, activeAttemptCount] = await Promise.all([
      safeSelect(q, []),
      safeCount(
        db
          .from('mc_practice_attempts')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'in_progress')
          .eq('is_preview', false)
      )
    ]);

    const rawEvents = Array.isArray(eventsRes?.data) ? eventsRes.data : [];
    rawEvents.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0) || (Number(b.id) || 0) - (Number(a.id) || 0));

    const eventUids = [...new Set(rawEvents.map(r => r.uid).filter(Boolean))];
    const eventExamIds = [...new Set(rawEvents.map(r => r.exam_id).filter(Boolean))];
    const eventAttemptIds = [...new Set(rawEvents.map(r => r.attempt_id).filter(Boolean))];

    const [accountsByUid, classCtx, examsById, attemptsListRes] = await Promise.all([
      loadAccountsLookupMap(db, eventUids),
      loadStudentClassesContext(db, eventUids),
      loadExamsLookupMap(db, eventExamIds),
      eventAttemptIds.length
        ? (async () => {
            const out = [];
            for (let i = 0; i < eventAttemptIds.length; i += 100) {
              const chunk = eventAttemptIds.slice(i, i + 100);
              let res = await safeSelect(
                db
                  .from('mc_practice_attempts')
                  .select('id,status,score,max_score,fullscreen_exit_count,submission_reason,submitted_at')
                  .in('id', chunk),
                null
              );
              if (res.error) {
                res = await safeSelect(
                  db
                    .from('mc_practice_attempts')
                    .select('id,score,max_score,submitted_at')
                    .in('id', chunk),
                  []
                );
              }
              out.push(...(res.data || []));
            }
            return out;
          })()
        : Promise.resolve([])
    ]);

    const attemptsById = new Map((attemptsListRes || []).map(a => [a.id, a]));

    const enriched = rawEvents.map(ev => {
      const acc = accountsByUid.get(ev.uid) || {};
      const ex = examsById.get(ev.exam_id) || {};
      const att = attemptsById.get(ev.attempt_id) || {};
      const studentClasses = classCtx.classesByUid.get(ev.uid) || [];
      const resolvedType = inferExamTypeSafe(ex, ev.exam_type, ev.exam_id);
      return {
        id: ev.id,
        createdAt: Number(ev.created_at) || 0,
        attemptId: ev.attempt_id,
        examId: ev.exam_id,
        uid: ev.uid,
        studentName: acc.display_name || 'Học sinh',
        studentCode: acc.student_code || '',
        studentEmail: acc.email || '',
        className: studentClasses.map(c => c.name).join(', ') || 'Chưa xếp lớp',
        examType: resolvedType,
        examTitle: ev.exam_title || ex.title || 'Đề luyện thi',
        examCode: ex.exam_code || '',
        eventType: ev.event_type,
        warningCount: Number(ev.warning_count) || 0,
        maxWarnings: Number(ev.max_warnings) || 3,
        sectionKey: ev.section_key || 'all',
        questionNumber: Number.isInteger(ev.question_number) ? ev.question_number : null,
        deviceType: ev.device_type || 'unknown',
        viewport: ev.viewport || '',
        detail: ev.detail || '',
        attemptStatus: att.status || (att.submitted_at ? 'submitted' : 'in_progress'),
        attemptScore: att.score !== undefined && att.score !== null ? Number(att.score) : null,
        attemptMaxScore: att.max_score !== undefined && att.max_score !== null ? Number(att.max_score) : null,
        attemptSubmissionReason: att.submission_reason || 'manual'
      };
    });

    const filtered = enriched.filter(item => {
      if (sinceTs !== null && item.createdAt < sinceTs) return false;
      if (attemptIdFilter && item.attemptId !== attemptIdFilter) return false;
      if (examTypeFilter !== 'all' && item.examType !== examTypeFilter) return false;
      if (eventTypeFilter === 'violations') {
        if (!['fullscreen_exit_warning', 'fullscreen_auto_submit'].includes(item.eventType)) return false;
      } else if (eventTypeFilter !== 'all' && item.eventType !== eventTypeFilter) {
        return false;
      }
      if (searchNorm) {
        const hay = `${item.studentName} ${item.studentCode} ${item.studentEmail} ${item.className} ${item.examTitle} ${item.examCode} ${item.detail}`.toLowerCase();
        if (!hay.includes(searchNorm)) return false;
      }
      return true;
    });

    const flaggedUids = new Set();
    let totalWarnings = 0;
    let autoSubmittedCount = 0;
    let returnedCount = 0;
    for (const item of filtered) {
      if (item.eventType === 'fullscreen_exit_warning') {
        totalWarnings++;
        if (item.uid) flaggedUids.add(item.uid);
      } else if (item.eventType === 'fullscreen_auto_submit') {
        totalWarnings++;
        autoSubmittedCount++;
        if (item.uid) flaggedUids.add(item.uid);
      } else if (item.eventType === 'fullscreen_return') {
        returnedCount++;
      }
    }

    const pageItems = filtered.slice(offset, offset + limit);
    return json({
      stats: {
        totalWarnings,
        autoSubmittedCount,
        flaggedStudentsCount: flaggedUids.size,
        returnedCount,
        activeMonitoredAttempts: activeAttemptCount ?? 0
      },
      items: pageItems,
      total: filtered.length,
      limit,
      offset
    });
  }

  if (path === '/api/admin/operations/practice-history') {
    demand(request.method === 'GET', 405);
    const sp = new URL(request.url).searchParams;
    const examTypeFilter = ['thptqg', 'hsa', 'tsa'].includes((sp.get('examType') || '').toLowerCase())
      ? sp.get('examType').toLowerCase()
      : 'all';
    const classIdFilter = sp.get('classId') || 'all';
    const rawStatus = sp.get('status') || 'all';
    const statusFilter = ['all', 'submitted', 'in_progress', 'flagged', 'auto_submitted'].includes(rawStatus)
      ? rawStatus
      : 'all';
    const searchNorm = sanitizeSearchToken(sp.get('search') || '').toLowerCase();
    const hoursParsed = parseHoursWindowParam(sp, 'all');
    const sinceTs = hoursParsed.hours === 'all' ? null : now - hoursParsed._hoursNum * 3600000;
    const { limit, offset } = parsePageBounds(sp, 25);

    const headerColsFull =
      'id,exam_id,uid,submitted_at,score,max_score,is_preview,practice_mode,selected_section,selected_combination,status,started_at,draft_meta,fullscreen_exit_count,submission_reason';
    const headerColsMid =
      'id,exam_id,uid,submitted_at,score,max_score,is_preview,practice_mode,selected_section,selected_combination,status,started_at,draft_meta';
    const headerColsBase = 'id,exam_id,uid,submitted_at,score,max_score';

    let attRes = await safeSelect(
      db.from('mc_practice_attempts').select(headerColsFull).limit(1000),
      null
    );
    if (attRes.error) {
      attRes = await safeSelect(
        db.from('mc_practice_attempts').select(headerColsMid).limit(1000),
        null
      );
    }
    if (attRes.error) {
      attRes = await safeSelect(
        db.from('mc_practice_attempts').select(headerColsBase).limit(1000),
        []
      );
    }

    const rawAttempts = (Array.isArray(attRes.data) ? attRes.data : [])
      .map(extractAttemptHeader)
      .filter(a => a && !a.isPreview);

    const uids = [...new Set(rawAttempts.map(a => a.uid).filter(Boolean))];
    const examIds = [...new Set(rawAttempts.map(a => a.examId).filter(Boolean))];
    const attemptIds = rawAttempts.map(a => a.id).filter(Boolean);

    const [accountsByUid, classCtx, examsById, proctorSummaryRes] = await Promise.all([
      loadAccountsLookupMap(db, uids),
      loadStudentClassesContext(db, uids),
      loadExamsLookupMap(db, examIds),
      attemptIds.length
        ? safeSelect(
            db
              .from('mc_practice_proctor_events')
              .select('attempt_id,event_type,warning_count')
              .in('attempt_id', attemptIds.slice(0, 500)),
            []
          )
        : Promise.resolve({ data: [] })
    ]);

    const proctorStatsByAttempt = new Map();
    for (const ev of proctorSummaryRes?.data || []) {
      if (!ev?.attempt_id) continue;
      const cur = proctorStatsByAttempt.get(ev.attempt_id) || { warnings: 0, autoSubmitted: false };
      if (ev.event_type === 'fullscreen_exit_warning') {
        cur.warnings = Math.max(cur.warnings, Number(ev.warning_count) || cur.warnings + 1);
      } else if (ev.event_type === 'fullscreen_auto_submit') {
        cur.warnings = Math.max(cur.warnings, Number(ev.warning_count) || 4);
        cur.autoSubmitted = true;
      }
      proctorStatsByAttempt.set(ev.attempt_id, cur);
    }

    const enriched = rawAttempts.map(att => {
      const acc = accountsByUid.get(att.uid) || {};
      const ex = examsById.get(att.examId) || {};
      const studentClasses = classCtx.classesByUid.get(att.uid) || [];
      const proctorStat = proctorStatsByAttempt.get(att.id) || { warnings: 0, autoSubmitted: false };
      const fullscreenExitCount = Math.max(att.fullscreenExitCount || 0, proctorStat.warnings || 0);
      const submissionReason =
        att.submissionReason === 'fullscreen_violation_limit' || proctorStat.autoSubmitted
          ? 'fullscreen_violation_limit'
          : att.submissionReason;
      const examType = inferExamTypeSafe(ex, '', att.examId);
      const activityAt = att.submittedAt || att.startedAt || 0;
      const scorePct = att.status === 'submitted' && att.maxScore > 0
        ? Math.round((att.score / att.maxScore) * 1000) / 10
        : null;

      return {
        attemptId: att.id,
        examId: att.examId,
        uid: att.uid,
        studentName: acc.display_name || 'Học sinh',
        studentCode: acc.student_code || '',
        studentEmail: acc.email || '',
        classIds: studentClasses.map(c => c.id),
        className: studentClasses.map(c => c.name).join(', ') || 'Chưa xếp lớp',
        examTitle: ex.title || 'Đề luyện thi',
        examCode: ex.exam_code || '',
        examType,
        targetGrade: Number(ex.target_grade) || null,
        practiceMode: att.practiceMode,
        sectionKey: att.sectionKey,
        selectedCombination: att.selectedCombination,
        attemptNo: att.attemptNo,
        status: att.status,
        startedAt: att.startedAt,
        submittedAt: att.submittedAt,
        activityAt,
        timeSpentSeconds: att.timeSpentSeconds,
        score: att.score,
        maxScore: att.maxScore,
        scorePct,
        fullscreenExitCount,
        submissionReason
      };
    });

    enriched.sort((a, b) => (b.activityAt || 0) - (a.activityAt || 0));

    const filtered = enriched.filter(item => {
      if (sinceTs !== null && (item.activityAt || 0) < sinceTs) return false;
      if (examTypeFilter !== 'all' && item.examType !== examTypeFilter) return false;
      if (classIdFilter !== 'all' && !item.classIds.includes(classIdFilter)) return false;
      if (statusFilter === 'submitted' && item.status !== 'submitted') return false;
      if (statusFilter === 'in_progress' && item.status !== 'in_progress') return false;
      if (statusFilter === 'flagged' && item.fullscreenExitCount <= 0) return false;
      if (statusFilter === 'auto_submitted' && item.submissionReason !== 'fullscreen_violation_limit') return false;
      if (searchNorm) {
        const hay = `${item.studentName} ${item.studentCode} ${item.studentEmail} ${item.className} ${item.examTitle} ${item.examCode}`.toLowerCase();
        if (!hay.includes(searchNorm)) return false;
      }
      return true;
    });

    let totalSubmitted = 0;
    let inProgressCount = 0;
    let pctSum = 0;
    let pctCount = 0;
    let flaggedAttempts = 0;
    let autoSubmittedAttempts = 0;
    const uniqueStudentSet = new Set();
    for (const item of filtered) {
      if (item.uid) uniqueStudentSet.add(item.uid);
      if (item.status === 'submitted') {
        totalSubmitted++;
        if (item.scorePct !== null) {
          pctSum += item.scorePct;
          pctCount++;
        }
      } else {
        inProgressCount++;
      }
      if (item.fullscreenExitCount > 0) flaggedAttempts++;
      if (item.submissionReason === 'fullscreen_violation_limit') autoSubmittedAttempts++;
    }

    const pageItems = filtered.slice(offset, offset + limit);
    return json({
      stats: {
        totalSubmitted,
        inProgressCount,
        uniqueStudents: uniqueStudentSet.size,
        avgScorePct: pctCount > 0 ? Math.round((pctSum / pctCount) * 10) / 10 : null,
        flaggedAttempts,
        autoSubmittedAttempts
      },
      classes: classCtx.classesList,
      items: pageItems,
      total: filtered.length,
      limit,
      offset
    });
  }

  if (path === '/api/admin/operations/cleanup') {
    demand(request.method === 'POST', 405);
    let totalRemoved = Number(data(await db.rpc('mc_cleanup_expired_auth', {}))) || 0;
    if (db?._d1) {
      const cutoff = now - 86_400_000;
      try {
        const [sRes, rRes, pRes] = await Promise.all([
          db._d1.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(cutoff).run(),
          db._d1.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(cutoff).run(),
          db._d1.prepare('DELETE FROM active_presence WHERE last_seen_at < ?').bind(cutoff).run()
        ]);
        totalRemoved +=
          Number(sRes?.meta?.changes || 0) +
          Number(rRes?.meta?.changes || 0) +
          Number(pRes?.meta?.changes || 0);
      } catch {}
      if (db?._supabase) {
        await flushSubmittedAttemptsToSupabase(db._d1, db._supabase, { batchSize: 100, force: true, now }).catch(() => {});
      }
    }
    return json({ ok: true, removed: totalRemoved });
  }

  if (path === '/api/admin/operations/revoke-session') {
    demand(request.method === 'POST', 405);
    const body = await readJson(request, 1024);
    const targetSessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
    demand(/^[a-f0-9]{64}$/.test(targetSessionId), 400, 'Mã phiên truy cập không hợp lệ.');
    demand(targetSessionId !== sessionId, 400, 'Không thể tự thu hồi phiên đang sử dụng.');

    const existing = data(
      await db.from('mc_sessions').select('id,uid').eq('id', targetSessionId).maybeSingle()
    );
    demand(existing, 404, 'Phiên truy cập không còn tồn tại hoặc đã hết hạn.');

    data(await db.from('mc_sessions').delete().eq('id', targetSessionId));
    invalidateSupabaseSessionCache(targetSessionId);
    invalidateD1SessionCache(targetSessionId);
    await removeActivePresence(db, targetSessionId);
    if (existing.uid) invalidateFirebaseIdentityCache(existing.uid);

    return json({ ok: true, revokedUid: existing.uid || null });
  }

  throw new ApiError(404, 'Không tìm thấy chức năng điều hành.');
}
