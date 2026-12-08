// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';

const { escapeHtml, renderHtmlLayout } = require('./email-layout.cjs');
const SITE_URL = 'https://mathcenter.example.com';
const OVERVIEW_URL = `${SITE_URL}/overview`;
const LOGIN_URL = `${SITE_URL}/login`;
const ONBOARDING_URL = `${SITE_URL}/onboarding`;
const ADMIN_STAFF_URL = `${SITE_URL}/admin/staff`;
const ENROLLMENTS_URL = `${SITE_URL}/enrollments`;
const SETTINGS_PRIVACY_URL = `${SITE_URL}/settings/privacy`;
const ADMIN_URL = `${SITE_URL}/admin`;

function buildClassActionUrl(fields, tabSegment = '') {
  const classId = resolveField(fields, 'class_id');
  if (/^[A-Za-z0-9_-]{1,128}$/.test(classId)) {
    return tabSegment ? `${SITE_URL}/class/${classId}/${tabSegment}` : `${SITE_URL}/class/${classId}`;
  }
  return `${SITE_URL}/class`;
}

function resolveField(fields, name) {
  const raw = fields && fields[name];
  if (name === 'parent_relation') {
    return { mother: 'Mẹ', father: 'Bố', guardian: 'Người giám hộ' }[raw] || raw || 'Phụ huynh';
  }
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    return String(raw);
  }
  if (name === 'schedule') return 'Giáo viên sẽ cập nhật lịch học cụ thể.';
  if (name === 'student_phone') return 'Chưa cung cấp';
  if (name === 'school_year_name') return 'Năm học hiện hành';
  return '';
}

function renderText(template, fields) {
  return template.replace(/{{([a-z_]+)}}/g, (_, name) => resolveField(fields, name));
}

function renderOtpEmail(code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new TypeError('Invalid verification code');
  const title = 'Mã xác minh đăng nhập';
  const instructions = 'Nhập mã dưới đây để hoàn tất đăng nhập vào cổng học tập.';
  const safetyNote = 'Không chia sẻ mã này. Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua email này.';
  return {
    subject: `[Trung tâm bồi dưỡng năng khiếu] ${title}`,
    body: [instructions, '', `Mã xác minh: ${code}`, 'Mã dùng một lần và có hiệu lực trong 5 phút.', '', safetyNote, '',
      `Cổng học tập: ${LOGIN_URL}`, 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu'].join('\n'),
    htmlBody: renderHtmlLayout({
      preheader: 'Mã dùng một lần và có hiệu lực trong 5 phút.',
      badgeText: 'Bảo mật tài khoản',
      title,
      leadHtml: instructions,
      summary: {label: 'Mã xác minh', value: code, detail: 'Dùng một lần • hiệu lực 5 phút', code: true},
      footerNote: safetyNote
    })
  };
}

const attendanceTimeNote = 'Email được gửi sau khi hoàn tất điểm danh và lưu kết quả. Thời điểm nhận email không đồng nghĩa với việc học sinh đến lớp muộn vào thời điểm đó.';
const attendanceStatusLabels = {present: 'Có mặt', absent: 'Vắng mặt', late: 'Đi muộn', excused: 'Nghỉ có phép'};
const attendanceStatusColors = {
  present: {badgeBg: '#dcfce7', badgeColor: '#166534'},
  absent: {badgeBg: '#fee2e2', badgeColor: '#991b1b'},
  late: {badgeBg: '#fef3c7', badgeColor: '#92400e'},
  excused: {badgeBg: '#eaf1fc', badgeColor: '#0b5cc9'}
};

const assignmentReviewStatusConfig = {
  complete: {
    label: 'Đủ bài',
    badgeBg: '#dcfce7',
    badgeColor: '#166534',
    calloutBg: '#f0fdf4',
    calloutBorder: '#bbf7d0',
    calloutAccent: '#16a34a',
    detail: 'Em đã hoàn thành đầy đủ bài tập được giao. Tiếp tục duy trì tinh thần học tập tốt nhé!'
  },
  incomplete: {
    label: 'Thiếu bài',
    badgeBg: '#fef3c7',
    badgeColor: '#92400e',
    calloutBg: '#fffbeb',
    calloutBorder: '#fde68a',
    calloutAccent: '#d97706',
    detail: 'Em đã có ý thức làm bài nhưng còn thiếu một số phần. Vui lòng hoàn thiện bổ sung để nắm chắc kiến thức.'
  },
  not_done: {
    label: 'Chưa làm',
    badgeBg: '#fee2e2',
    badgeColor: '#991b1b',
    calloutBg: '#fef2f2',
    calloutBorder: '#fecaca',
    calloutAccent: '#dc2626',
    detail: 'Em chưa hoàn thành bài tập được giao. Kính nhờ Quý phụ huynh nhắc nhở em làm bù đầy đủ trước buổi học tới.'
  }
};

function buildRecipientGreeting(recipientRole, studentName) {
  const safeName = studentName || 'em';
  const role = String(recipientRole || '').trim().toLowerCase();
  if (role === 'parent') {
    return {
      text: `Kính gửi Quý phụ huynh em ${safeName},`,
      html: `Kính gửi <strong>Quý phụ huynh</strong> em <strong>${escapeHtml(safeName)}</strong>,`
    };
  }
  if (role === 'student') {
    return {
      text: `Chào em ${safeName},`,
      html: `Chào em <strong>${escapeHtml(safeName)}</strong>,`
    };
  }
  return {
    text: `Kính gửi Quý phụ huynh và em ${safeName},`,
    html: `Kính gửi Quý phụ huynh và em <strong>${escapeHtml(safeName)}</strong>,`
  };
}

function buildAssignmentActionUrl(fields) {
  const classId = resolveField(fields, 'class_id');
  const sessionNum = Number(fields?.session_number);
  if (/^[A-Za-z0-9_-]{1,128}$/.test(classId)) {
    if (Number.isInteger(sessionNum) && sessionNum >= 1 && sessionNum <= 999) {
      return `${SITE_URL}/class/${classId}/assignments/buoi-${sessionNum}`;
    }
    return `${SITE_URL}/class/${classId}/assignments`;
  }
  return OVERVIEW_URL;
}

function truncateTextSingleLine(raw, maxLen) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

const NOTICE_META_PREFIX_RE = /^\[\[mc-notice:([^\]]+)\]\](?:\r?\n)?([\s\S]*)$/i;
const noticeCategoryStyles = {
  important: { label: 'Quan trọng / Khẩn', badgeText: 'Thông báo quan trọng', badgeBg: '#fee2e2', badgeColor: '#991b1b', calloutBg: '#fef2f2', calloutBorder: '#fca5a5', calloutAccent: '#dc2626' },
  schedule: { label: 'Lịch học & Học bù', badgeText: 'Thông báo lịch học', badgeBg: '#dcfce7', badgeColor: '#166534', calloutBg: '#f0fdf4', calloutBorder: '#bbf7d0', calloutAccent: '#16a34a' },
  homework: { label: 'Bài tập & Học liệu', badgeText: 'Bài tập & Học liệu', badgeBg: '#eaf1fc', badgeColor: '#094db0', calloutBg: '#f8fbff', calloutBorder: '#bfdbfe', calloutAccent: '#2563eb' },
  exam: { label: 'Kiểm tra & Đánh giá', badgeText: 'Kiểm tra & Đánh giá', badgeBg: '#fef3c7', badgeColor: '#92400e', calloutBg: '#fffbeb', calloutBorder: '#fde68a', calloutAccent: '#d97706' },
  general: { label: 'Thông báo chung', badgeText: 'Thông báo lớp học', badgeBg: '#e0f2fe', badgeColor: '#075985', calloutBg: '#f8fafc', calloutBorder: '#cbd5e1', calloutAccent: '#0284c7' }
};

function stripDiacriticsLower(text = '') {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
}

function parseNoticeEmailMeta(rawBody = '', rawTitle = '') {
  const str = String(rawBody ?? '');
  const matched = NOTICE_META_PREFIX_RE.exec(str);
  let category = 'general';
  let pinned = false;
  let cleanBody = str;
  if (matched) {
    cleanBody = matched[2] ?? '';
    for (const pair of matched[1].split('|').map(s => s.trim()).filter(Boolean)) {
      const [k, v = ''] = pair.split('=').map(s => s.trim().toLowerCase());
      if (k === 'cat' && Object.hasOwn(noticeCategoryStyles, v)) category = v;
      else if (k === 'pin') pinned = v === '1' || v === 'true';
    }
  } else {
    const combined = stripDiacriticsLower(`${rawTitle} ${str}`);
    if (/(lich hoc|hoc bu|nghi hoc|nghi buoi|doi lich|chuyen lich|thay doi lich|thoi khoa bieu|ca hoc)/.test(combined)) category = 'schedule';
    else if (/(kiem tra|thi thu|ky thi|lich thi|de thi|diem thi|bang diem|cham diem|khao sat|danh gia)/.test(combined)) category = 'exam';
    else if (/(bai tap|btvn|nop bai|tai lieu|hoc lieu|bai giang|de cuong|phieu bai)/.test(combined)) category = 'homework';
    else if (/(quan trong|khan|luu y|dac biet|bat buoc|dan do)/.test(combined)) category = 'important';
  }
  return { category, pinned, cleanBody: cleanBody.trim(), style: noticeCategoryStyles[category] };
}

const templates = {
  parent_approval_notice: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Đã duyệt tài khoản phụ huynh theo dõi {{class_name}}',
    body: [
      'Kính gửi Quý phụ huynh,',
      '',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu trân trọng thông báo: Hồ sơ đăng ký tài khoản phụ huynh theo dõi học tập của học sinh {{full_name}} đã được phê duyệt chính thức.',
      '',
      'THÔNG TIN LIÊN KẾT HỌC TẬP',
      '- Học sinh được liên kết: {{full_name}}',
      '- Lớp theo học: {{class_name}}',
      '- Năm học: {{school_year_name}}',
      '- Lịch học định kỳ: {{schedule}}',
      '',
      'QUYỀN HẠN TRÊN TÀI KHOẢN PHỤ HUYNH',
      '- Theo dõi thông báo lớp học, lịch học và tình hình chuyên cần (điểm danh) từng buổi của học sinh được liên kết.',
      '- Xem đề bài tập, trạng thái hoàn thành và nhận xét, chấm chữa chi tiết từ giáo viên.',
      '- Xem kết quả rèn luyện tại phòng luyện đề (dành cho học sinh lớp 11, 12) và trao đổi trực tiếp với giáo viên phụ trách.',
      '',
      'Đăng nhập bằng địa chỉ email nhận thư này tại: {{action_url}}',
      'Nếu thông tin học sinh được liên kết chưa chính xác, Quý phụ huynh vui lòng phản hồi hoặc liên hệ Quản trị viên để được kiểm tra và điều chỉnh kịp thời.',
      '',
      'Trân trọng,',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const className = resolveField(fields, 'class_name');
      const schoolYear = resolveField(fields, 'school_year_name');
      const schedule = resolveField(fields, 'schedule');
      return renderHtmlLayout({
        preheader: `Tài khoản phụ huynh theo dõi học sinh ${fullName} (${className}) đã được kích hoạt.`,
        badgeText: 'Tài khoản phụ huynh',
        badgeBg: '#dcfce7',
        badgeColor: '#166534',
        title: 'Tài khoản phụ huynh đã được duyệt',
        greetingHtml: 'Kính gửi <strong>Quý phụ huynh</strong>,',
        leadHtml: `Quý phụ huynh có thể đăng nhập để theo dõi việc học của em <strong>${escapeHtml(fullName)}</strong>.`,
        infoTitle: 'Thông tin liên kết học sinh',
        infoRows: [
          { label: 'Học sinh liên kết', value: fullName },
          { label: 'Lớp theo học', value: className },
          { label: 'Năm học', value: schoolYear },
          { label: 'Lịch học định kỳ', value: schedule }
        ],
        bulletsTitle: 'Tiện ích dành cho Phụ huynh trên cổng học tập',
        bullets: [
          'Theo dõi thông báo lớp học và nhật ký điểm danh chuyên cần của học sinh được liên kết.',
          'Xem nội dung bài tập, tiến độ hoàn thành và nhận xét, chấm chữa chi tiết từ giáo viên.',
          'Theo dõi kết quả rèn luyện chuyên đề và trao đổi riêng với giáo viên phụ trách.'
        ],
        ctaLabel: 'Đăng nhập Cổng Phụ huynh',
        ctaUrl: resolveField(fields, 'action_url') || buildClassActionUrl(fields),
        footerNote: 'Quý phụ huynh đăng nhập bằng chính địa chỉ email nhận thư này. Nếu thông tin học sinh được liên kết chưa đúng, vui lòng liên hệ Quản trị viên để kiểm tra.'
      });
    }
  },

  lesson_reminder: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Sắp đến giờ học {{class_name}} lúc {{starts_at}} ({{lesson_date}})',
    body: [
      'Chào em {{full_name}},',
      '',
      'Hệ thống Trung tâm bồi dưỡng năng khiếu nhắc em sắp đến giờ học định kỳ của {{class_name}}.',
      '',
      'THÔNG TIN BUỔI HỌC',
      '- Lớp học: {{class_name}}',
      '- Ngày học: {{lesson_date}}',
      '- Thời gian: {{starts_at}}–{{ends_at}} (giờ Việt Nam)',
      '',
      'CHUẨN BỊ TRƯỚC GIỜ HỌC',
      '- Chuẩn bị đầy đủ sách vở, tài liệu chuyên đề, máy tính bỏ túi và bài tập đã giao.',
      '- Có mặt đúng giờ để buổi học đạt hiệu quả cao nhất.',
      '',
      'Xem thông tin lớp học và tài liệu buổi học tại: {{action_url}}',
      '',
      'Hiểu bản chất - Vững tư duy.',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const className = resolveField(fields, 'class_name');
      const lessonDate = resolveField(fields, 'lesson_date');
      const startsAt = resolveField(fields, 'starts_at');
      const endsAt = resolveField(fields, 'ends_at');
      return renderHtmlLayout({
        preheader: `Nhắc lịch học ${className}: ${startsAt}–${endsAt} ngày ${lessonDate} (giờ Việt Nam).`,
        badgeText: 'Lịch học',
        badgeBg: '#e0f2fe',
        badgeColor: '#075985',
        title: `Sắp đến giờ học ${className}`,
        greetingHtml: `Chào em <strong>${escapeHtml(fullName)}</strong>,`,
        summary: {label: `Ngày ${lessonDate}`, value: `${startsAt}–${endsAt}`, detail: 'Giờ Việt Nam'},
        bulletsTitle: 'Chuẩn bị trước buổi học',
        bullets: ['Chuẩn bị vở ghi, bài tập và những câu hỏi em muốn trao đổi với cô.'],
        ctaLabel: 'Mở lớp học',
        ctaUrl: resolveField(fields, 'action_url') || buildClassActionUrl(fields, 'materials')
      });
    }
  },

  attendance_saved: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Kết quả điểm danh {{class_name}} ngày {{lesson_date}}',
    body: [
      'Kính gửi Quý phụ huynh và em {{student_name}},',
      '',
      'Kết quả điểm danh của buổi học đã được lưu.',
      'Học sinh: {{student_name}}',
      'Lớp: {{class_name}}',
      'Ngày học: {{lesson_date}}',
      'Kết quả: {{status_label}}',
      '',
      'Xem kết quả điểm danh trên hệ thống: {{action_url}}',
      '',
      `Lưu ý: ${attendanceTimeNote}`,
      '',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const student = resolveField(fields, 'student_name');
      const result = resolveField(fields, 'status_label');
      return renderHtmlLayout({
        ...attendanceStatusColors[fields.attendance_status],
        preheader: 'Xem kết quả điểm danh đã lưu của buổi học.',
        title: 'Kết quả điểm danh',
        greetingHtml: `Kính gửi Quý phụ huynh và em <strong>${escapeHtml(student)}</strong>,`,
        summary: {label: 'Trạng thái đã lưu', value: result},
        infoTitle: 'Thông tin buổi học',
        infoRows: [
          {label: 'Học sinh', value: student},
          {label: 'Lớp học', value: resolveField(fields, 'class_name')},
          {label: 'Ngày học', value: resolveField(fields, 'lesson_date')}
        ],
        footerNote: `<strong>Lưu ý:</strong> ${escapeHtml(attendanceTimeNote)}`,
        ctaLabel: 'Xem nhật ký điểm danh',
        ctaUrl: resolveField(fields, 'action_url') || buildClassActionUrl(fields, 'attendance')
      });
    }
  },

  revision_request: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Yêu cầu cập nhật thông tin hồ sơ đăng ký lớp học',
    body: [
      'Kính gửi Quý phụ huynh và em {{full_name}},',
      '',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu đã tiếp nhận hồ sơ đăng ký tham gia lớp học của em. Qua quá trình rà soát, Quản trị viên nhận thấy có một số thông tin cần được điều chỉnh hoặc bổ sung để việc xếp lớp và quản lý học tập được chính xác nhất.',
      '',
      'NỘI DUNG CẦN CẬP NHẬT / BỔ SUNG:',
      '----------------------------------------------------------------------',
      '{{admin_notes}}',
      '----------------------------------------------------------------------',
      '',
      'HƯỚNG DẪN CẬP NHẬT HỒ SƠ:',
      `1. Truy cập Cổng học tập tại: ${ONBOARDING_URL}`,
      '2. Đăng nhập bằng địa chỉ email này (hệ thống giữ nguyên các thông tin đã kê khai trước đó).',
      '3. Điều chỉnh theo hướng dẫn của Quản trị viên và nhấn "Gửi lại hồ sơ để xét duyệt".',
      '',
      'Quản trị viên sẽ ưu tiên kiểm tra và kích hoạt tài khoản ngay khi nhận được hồ sơ cập nhật từ em.',
      '',
      'Trân trọng,',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const className = resolveField(fields, 'class_name');
      const schoolYear = resolveField(fields, 'school_year_name');
      const rawNotes = resolveField(fields, 'admin_notes') || 'Vui lòng kiểm tra và bổ sung đầy đủ thông tin hồ sơ.';
      const adminNotes = rawNotes.length > 500 ? `${rawNotes.slice(0, 500)}…` : rawNotes;
      const infoRows = [{ label: 'Học sinh', value: fullName }];
      if (className) infoRows.push({ label: 'Lớp đăng ký', value: className });
      if (schoolYear) infoRows.push({ label: 'Năm học', value: schoolYear });
      return renderHtmlLayout({
        preheader: `Hồ sơ đăng ký của ${fullName} cần được cập nhật một số thông tin để hoàn tất xét duyệt.`,
        badgeText: 'Hồ sơ đăng ký',
        badgeBg: '#fef3c7',
        badgeColor: '#92400e',
        title: 'Hồ sơ cần cập nhật',
        greetingHtml: `Kính gửi Quý phụ huynh và em <strong>${escapeHtml(fullName)}</strong>,`,
        leadHtml: 'Ban Quản trị đã nhận hồ sơ của em. Vui lòng cập nhật phần được yêu cầu dưới đây để tiếp tục xét duyệt.',
        infoTitle: 'Thông tin hồ sơ',
        infoRows,
        calloutHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0;">
          <tr><td bgcolor="#fffbeb" style="background-color:#fffbeb;border:1px solid #fde68a;border-left:4px solid #d97706;border-radius:8px;padding:13px 16px;">
            <div style="font-size:13px;font-weight:700;line-height:1.4;color:#92400e;margin-bottom:6px;">Nội dung Quản trị viên yêu cầu chỉnh sửa</div>
            <div style="font-size:14px;line-height:1.6;color:#78350f;white-space:pre-line;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(adminNotes)}</div>
          </td></tr>
        </table>`,
        bulletsTitle: 'Các bước thực hiện nhanh',
        bullets: [
          'Truy cập Cổng học tập và đăng nhập bằng chính địa chỉ email nhận thư này.',
          'Hệ thống sẽ hiển thị lại biểu mẫu cùng các thông tin đã điền trước đó.',
          'Cập nhật mục được yêu cầu và nhấn "Gửi lại hồ sơ để xét duyệt".'
        ],
        ctaLabel: 'Cập nhật hồ sơ ngay',
        ctaUrl: ONBOARDING_URL,
        footerNote: 'Hồ sơ sau khi gửi lại sẽ được Quản trị viên ưu tiên xét duyệt và kích hoạt sớm nhất.'
      });
    }
  },

  approval_notice: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Thông báo: Hồ sơ đăng ký đã được phê duyệt thành công',
    body: [
      'Kính gửi Quý phụ huynh và em {{full_name}},',
      '',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu trân trọng thông báo: Hồ sơ đăng ký tham gia lớp học của em đã được phê duyệt chính thức!',
      '',
      'THÔNG TIN LỚP HỌC ĐƯỢC PHÂN CÔNG',
      '- Học sinh: {{full_name}}',
      '- Lớp học: {{class_name}}',
      '- Năm học: {{school_year_name}}',
      '- Giáo viên phụ trách môn Toán: Đội ngũ Giáo viên Trung tâm bồi dưỡng năng khiếu',
      '- Lịch học định kỳ: {{schedule}}',
      '',
      'QUYỀN LỢI HỌC TẬP ĐÃ ĐƯỢC KÍCH HOẠT',
      '- Truy cập kho bài giảng chuyên đề và tải tài liệu PDF bổ trợ của lớp.',
      '- Xem bài tập về nhà theo từng buổi và theo dõi kết quả kiểm tra, nhận xét chi tiết từ giáo viên.',
      '- Rèn luyện tại phòng luyện đề trắc nghiệm trực tuyến có hướng dẫn giải chi tiết (dành cho học sinh lớp 11, 12).',
      '- Theo dõi lịch học, thông báo lớp và nhật ký điểm danh chuyên cần từng buổi.',
      '',
      'Đăng nhập vào lớp học ngay tại: {{action_url}}',
      '(Sử dụng địa chỉ email nhận thư này để đăng nhập và nhận mã xác minh vào lớp học).',
      '',
      'Kính chúc em một năm học môn Toán nhiều niềm vui, nắm vững bản chất và tự tin chinh phục mọi kỳ thi!',
      '',
      'Trân trọng,',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const className = resolveField(fields, 'class_name');
      const schoolYear = resolveField(fields, 'school_year_name');
      const schedule = resolveField(fields, 'schedule');
      return renderHtmlLayout({
        preheader: `Chúc mừng ${fullName}! Hồ sơ đăng ký vào ${className} (${schoolYear}) đã được phê duyệt chính thức.`,
        badgeText: 'Hồ sơ học sinh',
        badgeBg: '#dcfce7',
        badgeColor: '#166534',
        title: 'Hồ sơ đăng ký đã được duyệt',
        greetingHtml: `Kính gửi Quý phụ huynh và em <strong>${escapeHtml(fullName)}</strong>,`,
        leadHtml: 'Em có thể đăng nhập vào cổng học tập để xem lớp và lịch học.',
        infoTitle: 'Thông tin phân lớp chính thức',
        infoRows: [
          { label: 'Học sinh', value: fullName },
          { label: 'Lớp học', value: className },
          { label: 'Năm học', value: schoolYear },
          { label: 'Giáo viên phụ trách', value: 'Đội ngũ Giáo viên Toán' },
          { label: 'Lịch học định kỳ', value: schedule, full: true }
        ],
        bulletsTitle: 'Quyền lợi học tập đã mở trên hệ thống',
        bullets: [
          'Xem kho bài giảng chuyên đề và tải tài liệu PDF bổ trợ theo từng buổi học.',
          'Xem bài tập về nhà theo từng buổi và theo dõi kết quả kiểm tra, nhận xét chi tiết từ giáo viên.',
          'Tham gia phòng luyện đề chuẩn cấu trúc với kết quả và lời giải chi tiết (dành cho học sinh lớp 11, 12).',
          'Theo dõi lịch học hàng tuần, thông báo mới và nhật ký chuyên cần.'
        ],
        ctaLabel: 'Vào Không gian lớp học',
        ctaUrl: resolveField(fields, 'action_url') || buildClassActionUrl(fields),
        footerNote: 'Kính chúc em một năm học môn Toán nhiều tiến bộ, nắm vững bản chất và tự tin chinh phục các kỳ thi!'
      });
    }
  },

  urgent_admin_alert: {
    subject: '[MC - YÊU CẦU DUYỆT GẤP] Học sinh {{full_name}} xin vào lớp {{class_name}}',
    body: [
      'Kính gửi Quản trị viên Trung tâm bồi dưỡng năng khiếu,',
      '',
      'Hệ thống vừa ghi nhận yêu cầu ưu tiên xét duyệt hồ sơ đăng ký lớp học:',
      '',
      'THÔNG TIN HỒ SƠ YÊU CẦU DUYỆT GẤP',
      '- Học sinh: {{full_name}}',
      '- Lớp đăng ký: {{class_name}}',
      '- Năm học: {{school_year_name}}',
      '- Thời điểm gửi yêu cầu: {{request_time}}',
      '',
      'Vui lòng mở trang Quản trị hệ thống để kiểm tra và phê duyệt hồ sơ:',
      ENROLLMENTS_URL,
      '',
      'Trân trọng,',
      'Hệ thống thông báo tự động — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const className = resolveField(fields, 'class_name');
      const schoolYear = resolveField(fields, 'school_year_name');
      const requestTime = resolveField(fields, 'request_time') || 'Vừa xong';
      return renderHtmlLayout({
        preheader: `[Duyệt gấp] Hồ sơ học sinh ${fullName} đăng ký vào ${className} (${schoolYear}) đang chờ xét duyệt.`,
        badgeText: 'Hồ sơ ưu tiên',
        badgeBg: '#fee2e2',
        badgeColor: '#991b1b',
        title: `Yêu cầu ưu tiên duyệt hồ sơ: ${fullName}`,
        greetingHtml: 'Kính gửi <strong>Quản trị viên Trung tâm bồi dưỡng năng khiếu</strong>,',
        leadHtml: 'Học sinh hoặc phụ huynh đã yêu cầu ưu tiên xem xét hồ sơ đang chờ duyệt.',
        infoTitle: 'Tóm tắt hồ sơ chờ duyệt',
        infoRows: [
          { label: 'Họ và tên học sinh', value: fullName },
          { label: 'Lớp đăng ký', value: className },
          { label: 'Năm học', value: schoolYear },
          { label: 'Thời điểm yêu cầu', value: requestTime }
        ],
        ctaLabel: 'Mở Trang Quản trị để xét duyệt',
        ctaUrl: ENROLLMENTS_URL
      });
    }
  },

  staff_request: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Yêu cầu tài khoản {{role_label}} — {{full_name}}',
    body: [
      'Kính gửi Quản trị viên Trung tâm bồi dưỡng năng khiếu,',
      '',
      'Một tài khoản đã xác minh email vừa gửi yêu cầu được xét duyệt vai trò {{role_label}} trên hệ thống.',
      '',
      'THÔNG TIN TÀI KHOẢN ĐĂNG KÝ NHÂN SỰ',
      '- Họ và tên: {{full_name}}',
      '- Địa chỉ Email: {{user_email}}',
      '- Vai trò đề nghị cấp: {{role_label}}',
      '',
      'Mở Quản trị hệ thống để xem xét và phân quyền tại:',
      ADMIN_STAFF_URL,
      '',
      'Trân trọng,',
      'Hệ thống thông báo tự động — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name');
      const userEmail = resolveField(fields, 'user_email');
      const roleLabel = resolveField(fields, 'role_label') || 'Nhân sự';
      return renderHtmlLayout({
        preheader: `Yêu cầu xét duyệt vai trò ${roleLabel} từ ${fullName} (${userEmail}).`,
        badgeText: 'Quản trị nhân sự',
        badgeBg: '#ede9fe',
        badgeColor: '#5b21b6',
        title: `Yêu cầu phê duyệt tài khoản ${roleLabel}`,
        greetingHtml: 'Kính gửi <strong>Quản trị viên Trung tâm bồi dưỡng năng khiếu</strong>,',
        leadHtml: 'Người yêu cầu đã xác minh địa chỉ email. Vui lòng xem hồ sơ trước khi cấp quyền.',
        infoTitle: 'Thông tin người yêu cầu',
        infoRows: [
          { label: 'Họ và tên', value: fullName },
          { label: 'Vai trò đăng ký', value: roleLabel },
          { label: 'Địa chỉ Email', value: userEmail, full: true }
        ],
        ctaLabel: 'Mở Quản trị nhân sự',
        ctaUrl: ADMIN_STAFF_URL,
        footerNote: 'Vui lòng kiểm tra danh tính nhân sự trước khi kích hoạt quyền truy cập lớp học.'
      });
    }
  },

  class_notice: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Thông báo mới {{class_name}}: {{short_title}}',
    body: [
      'Chào em {{student_name}},',
      '',
      '{{sender_name}} vừa đăng một thông báo mới tại {{class_name}}.',
      '',
      'THÔNG TIN THÔNG BÁO',
      '- Lớp học: {{class_name}}',
      '- Phân loại: {{category_label}}',
      '- Người đăng: {{sender_name}}',
      '- Thời điểm đăng: {{posted_at}}',
      '',
      'TIÊU ĐỀ: {{notice_title}}',
      '----------------------------------------------------------------------',
      '{{clean_body}}',
      '----------------------------------------------------------------------',
      '{{attachment_summary}}',
      '',
      'Xem thông báo và tệp đính kèm tại: {{notice_url}}',
      '',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const studentName = resolveField(fields, 'student_name') || 'em';
      const className = resolveField(fields, 'class_name');
      const senderName = resolveField(fields, 'sender_name') || 'Giáo viên Trung tâm bồi dưỡng năng khiếu';
      const postedAt = resolveField(fields, 'posted_at') || 'Vừa đăng';
      const noticeTitle = resolveField(fields, 'notice_title') || 'Thông báo mới';
      const cleanBody = resolveField(fields, 'clean_body');
      const categoryDisplay = resolveField(fields, 'category_label') || 'Thông báo chung';
      const attachments = Array.isArray(fields.attachments) ? fields.attachments : [];
      const meta = fields._noticeMeta || parseNoticeEmailMeta(fields.notice_body, noticeTitle);
      return renderHtmlLayout({
        preheader: `[${meta.style.label}] ${noticeTitle} — ${className}`,
        badgeText: meta.style.badgeText,
        badgeBg: meta.style.badgeBg,
        badgeColor: meta.style.badgeColor,
        title: `Thông báo mới — ${className}`,
        greetingHtml: `Chào em <strong>${escapeHtml(studentName)}</strong>,`,
        leadHtml: `<strong>${escapeHtml(senderName)}</strong> vừa đăng thông báo mới tại bảng tin <strong>${escapeHtml(className)}</strong>.`,
        infoTitle: 'Chi tiết thông báo',
        infoRows: [
          { label: 'Lớp học', value: className },
          { label: 'Người đăng', value: senderName },
          { label: 'Thời điểm đăng', value: postedAt },
          { label: 'Phân loại', value: categoryDisplay }
        ],
        calloutHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0;">
          <tr><td bgcolor="${meta.style.calloutBg}" style="background-color:${meta.style.calloutBg};border:1px solid ${meta.style.calloutBorder};border-left:4px solid ${meta.style.calloutAccent};border-radius:8px;padding:14px 16px;">
            <div style="font-size:16px;font-weight:700;color:#073f94;line-height:1.4;margin-bottom:8px;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(noticeTitle)}</div>
            <div style="font-size:15px;line-height:1.62;color:#1e3350;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(cleanBody).replace(/\r\n?|\n/g, '<br>')}</div>
          </td></tr>
        </table>`,
        bulletsTitle: attachments.length ? 'Tệp đính kèm' : '',
        bullets: attachments.map(attachment => String(attachment.name || 'Tệp đính kèm')),
        ctaLabel: /^[A-Za-z0-9_-]{1,128}$/.test(resolveField(fields, 'class_id')) ? 'Mở bảng tin lớp học' : 'Xem thông báo trên Cổng học tập',
        ctaUrl: resolveField(fields, 'notice_url') || OVERVIEW_URL,
        footerNote: 'Email được gửi tự động tới học sinh thuộc phạm vi thông báo khi Quản trị viên, Giáo viên hoặc Trợ giảng đăng thông báo mới.'
      });
    }
  },

  assignment_posted: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Bài tập về nhà {{class_name}}: {{short_title}}',
    body: [
      '{{greeting_text}}',
      '',
      '{{sender_name}} vừa đăng tải bài tập về nhà mới cho {{class_name}} trên Cổng Học Tập Trung tâm bồi dưỡng năng khiếu.',
      '',
      'THÔNG TIN BÀI TẬP',
      '- Lớp học: {{class_name}}',
      '{{session_line_text}}- Tên bài tập: {{assignment_title}}',
      '- Người đăng: {{sender_name}}',
      '- Thời điểm đăng: {{posted_at}}',
      '',
      'NỘI DUNG YÊU CẦU CẦN LÀM',
      '----------------------------------------------------------------------',
      '{{instructions_display}}',
      '----------------------------------------------------------------------',
      '{{attachment_summary}}',
      '',
      'LƯU Ý QUAN TRỌNG',
      '- Học sinh KHÔNG nộp bài trực tuyến trên website.',
      '- Em vui lòng xem kỹ đề bài, hoàn thành đầy đủ vào vở hoặc phiếu bài tập trước buổi học tới để Thầy/Cô kiểm tra và nhận xét sau buổi học.',
      '',
      'Xem chi tiết đề bài & tài liệu đính kèm tại: {{action_url}}',
      '',
      'Trân trọng,',
      'Thầy/Cô — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const className = resolveField(fields, 'class_name');
      const senderName = resolveField(fields, 'sender_name') || 'Thầy/Cô Trung tâm bồi dưỡng năng khiếu';
      const assignmentTitle = resolveField(fields, 'assignment_title') || 'Bài tập về nhà';
      const sessionLabel = resolveField(fields, 'session_label');
      const postedAt = resolveField(fields, 'posted_at') || 'Vừa đăng';
      const instructionsDisplay = resolveField(fields, 'instructions_display');
      const attachments = Array.isArray(fields.attachments) ? fields.attachments : [];
      const infoRows = [
        { label: 'Lớp học', value: className },
        { label: 'Người đăng', value: senderName },
        { label: 'Thời điểm đăng', value: postedAt }
      ];
      if (sessionLabel) infoRows.push({ label: 'Buổi học', value: sessionLabel, full: true });
      infoRows.push({ label: 'Bài tập', value: assignmentTitle, full: true });
      return renderHtmlLayout({
        preheader: `Bài tập về nhà ${className}: ${assignmentTitle}.`,
        badgeText: 'Bài tập về nhà',
        badgeBg: '#eaf1fc',
        badgeColor: '#0b5cc9',
        title: `Bài tập về nhà — ${className}`,
        greetingHtml: fields._greetingHtml || buildRecipientGreeting(fields.recipient_role, fields.student_name).html,
        leadHtml: `<strong>${escapeHtml(senderName)}</strong> vừa đăng tải bài tập về nhà mới cho lớp <strong>${escapeHtml(className)}</strong>. Vui lòng xem kỹ yêu cầu bên dưới để chuẩn bị và làm bài đầy đủ.`,
        infoTitle: 'Thông tin bài tập',
        infoRows,
        calloutHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0;">
          <tr><td bgcolor="#f8fbff" style="background-color:#f8fbff;border:1px solid #bfdbfe;border-left:4px solid #0b5cc9;border-radius:8px;padding:14px 16px;">
            <div style="font-size:13px;font-weight:700;line-height:1.4;color:#073f94;margin-bottom:8px;">Nội dung yêu cầu cần làm</div>
            <div style="font-size:15px;line-height:1.62;color:#1e3350;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(instructionsDisplay).replace(/\r\n?|\n/g, '<br>')}</div>
          </td></tr>
        </table>`,
        bulletsTitle: attachments.length ? 'Phiếu bài tập / Tài liệu đính kèm' : '',
        bullets: attachments.map(item => String(typeof item === 'string' ? item : item?.name || 'Phiếu bài tập đính kèm')),
        ctaLabel: 'Xem đề bài & hướng dẫn chi tiết',
        ctaUrl: resolveField(fields, 'action_url') || buildAssignmentActionUrl(fields),
        footerNote: '<strong>Lưu ý:</strong> Học sinh không cần nộp bài trực tuyến trên website. Em làm bài đầy đủ vào vở/phiếu để Thầy/Cô kiểm tra sau buổi học và gửi nhận xét chi tiết qua email.'
      });
    }
  },

  assignment_review: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Kết quả bài tập {{class_name}} — {{short_student}} ({{status_label}})',
    body: [
      '{{greeting_text}}',
      '',
      'Thầy/Cô Trung tâm bồi dưỡng năng khiếu trân trọng thông báo kết quả kiểm tra bài tập về nhà của em {{student_name}} tại {{class_name}}.',
      '',
      'KẾT QUẢ KIỂM TRA BÀI TẬP: {{status_label}}',
      '{{status_detail}}',
      '',
      'CHI TIẾT BUỔI HỌC & BÀI TẬP',
      '- Học sinh: {{student_name}}',
      '- Lớp học: {{class_name}}',
      '{{session_line_text}}- Bài tập: {{assignment_title}}',
      '- Người nhận xét: {{reviewer_name}}',
      '- Thời điểm cập nhật: {{reviewed_at}}',
      '{{note_section_text}}',
      'Xem lại đề bài và nhận xét chi tiết trên cổng học tập: {{action_url}}',
      '',
      'Trân trọng,',
      'Thầy/Cô — Trung tâm bồi dưỡng năng khiếu',
      'Hỗ trợ kỹ thuật: lienhe@example.com'
    ].join('\n'),
    renderHtml(fields) {
      const studentName = resolveField(fields, 'student_name') || 'em';
      const className = resolveField(fields, 'class_name');
      const assignmentTitle = resolveField(fields, 'assignment_title') || 'Bài tập về nhà';
      const sessionLabel = resolveField(fields, 'session_label');
      const reviewerName = resolveField(fields, 'reviewer_name') || 'Thầy/Cô Trung tâm bồi dưỡng năng khiếu';
      const reviewedAt = resolveField(fields, 'reviewed_at') || 'Vừa cập nhật';
      const reviewNote = resolveField(fields, 'review_note');
      const statusCfg = fields._reviewStyle || assignmentReviewStatusConfig.complete;
      const infoRows = [
        { label: 'Học sinh', value: studentName },
        { label: 'Lớp học', value: className }
      ];
      if (sessionLabel) infoRows.push({ label: 'Buổi học', value: sessionLabel, full: true });
      infoRows.push(
        { label: 'Bài tập', value: assignmentTitle, full: true },
        { label: 'Người nhận xét', value: reviewerName },
        { label: 'Thời điểm cập nhật', value: reviewedAt }
      );
      const calloutHtml = reviewNote
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0;">
            <tr><td bgcolor="${statusCfg.calloutBg}" style="background-color:${statusCfg.calloutBg};border:1px solid ${statusCfg.calloutBorder};border-left:4px solid ${statusCfg.calloutAccent};border-radius:8px;padding:14px 16px;">
              <div style="font-size:13px;font-weight:700;line-height:1.4;color:${statusCfg.badgeColor};margin-bottom:6px;">Nhận xét &amp; ghi chú của Thầy/Cô</div>
              <div style="font-size:15px;line-height:1.62;color:#1e3350;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(reviewNote).replace(/\r\n?|\n/g, '<br>')}</div>
            </td></tr>
          </table>`
        : '';
      return renderHtmlLayout({
        preheader: `Kết quả bài tập của ${studentName} (${className}): ${statusCfg.label}${reviewNote ? ` — ${truncateTextSingleLine(reviewNote, 80)}` : ''}`,
        badgeText: statusCfg.label,
        badgeBg: statusCfg.badgeBg,
        badgeColor: statusCfg.badgeColor,
        title: `Kết quả kiểm tra bài tập — ${studentName}`,
        greetingHtml: fields._greetingHtml || buildRecipientGreeting(fields.recipient_role, studentName).html,
        leadHtml: `Thầy/Cô vừa cập nhật kết quả kiểm tra và nhận xét bài tập của em <strong>${escapeHtml(studentName)}</strong> tại <strong>${escapeHtml(className)}</strong>.`,
        summary: {
          label: 'Trạng thái hoàn thành bài tập',
          value: statusCfg.label,
          detail: statusCfg.detail
        },
        infoTitle: 'Thông tin bài tập',
        infoRows,
        calloutHtml,
        ctaLabel: 'Xem bài tập & nhận xét',
        ctaUrl: resolveField(fields, 'action_url') || buildAssignmentActionUrl(fields),
        footerNote: 'Email được gửi riêng theo đúng kết quả kiểm tra và nhận xét của từng học sinh trên hệ thống Trung tâm bồi dưỡng năng khiếu.'
      });
    }
  },

  data_rights_ack: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Đã tiếp nhận yêu cầu dữ liệu cá nhân ({{request_code}})',
    body: [
      'Kính gửi {{full_name}},',
      '',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu xác nhận đã tiếp nhận yêu cầu thực hiện quyền đối với dữ liệu cá nhân của bạn trên hệ thống.',
      '',
      'THÔNG TIN PHIẾU YÊU CẦU',
      '- Mã phiếu: {{request_code}}',
      '- Loại yêu cầu: {{type_label}}',
      '- Thời hạn giải quyết theo quy định: Tối đa {{sla_label}} (theo Điều 5 Nghị định 356/2025/NĐ-CP)',
      '- Thời điểm tiếp nhận: {{submitted_at}}',
      '',
      'NỘI DUNG YÊU CẦU',
      '{{details}}',
      '',
      'Bạn có thể theo dõi trạng thái xử lý hoặc hủy phiếu (khi đang chờ duyệt) tại:',
      SETTINGS_PRIVACY_URL,
      '',
      'Trân trọng,',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name') || 'Quý thành viên';
      const requestCode = resolveField(fields, 'request_code') || 'DR-MC';
      const typeLabel = resolveField(fields, 'type_label') || 'Yêu cầu dữ liệu cá nhân';
      const slaLabel = resolveField(fields, 'sla_label') || '20 ngày';
      const submittedAt = resolveField(fields, 'submitted_at') || 'Vừa xong';
      const details = resolveField(fields, 'details');
      return renderHtmlLayout({
        preheader: `Đã tiếp nhận phiếu ${requestCode} (${typeLabel}). Thời hạn giải quyết tối đa ${slaLabel}.`,
        badgeText: 'Quyền dữ liệu cá nhân',
        badgeBg: '#eaf1fc',
        badgeColor: '#0b5cc9',
        title: `Đã tiếp nhận yêu cầu (${requestCode})`,
        greetingHtml: `Kính gửi <strong>${escapeHtml(fullName)}</strong>,`,
        leadHtml: 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu xác nhận đã tiếp nhận yêu cầu của bạn theo đúng quy trình phản hồi trong 02 ngày làm việc (Điều 5 Nghị định 356/2025/NĐ-CP).',
        infoTitle: 'Chi tiết phiếu tiếp nhận',
        infoRows: [
          { label: 'Mã phiếu', value: requestCode },
          { label: 'Loại yêu cầu', value: typeLabel },
          { label: 'Hạn xử lý theo luật', value: `Tối đa ${slaLabel}` },
          { label: 'Thời điểm gửi', value: submittedAt }
        ],
        calloutHtml: details
          ? `<div style="padding:12px 14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6;"><strong>Nội dung bạn đã gửi:</strong><br>${escapeHtml(details).replace(/\n/g, '<br>')}</div>`
          : '',
        ctaLabel: 'Theo dõi trạng thái tại Tài khoản cá nhân',
        ctaUrl: SETTINGS_PRIVACY_URL,
        footerNote: 'Email xác nhận tự động từ hệ thống Trung tâm bồi dưỡng năng khiếu.'
      });
    }
  },

  data_rights_admin_alert: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Yêu cầu quyền dữ liệu mới: {{short_type}} — {{short_name}}',
    body: [
      'Kính gửi Quản trị viên Trung tâm bồi dưỡng năng khiếu,',
      '',
      'Hệ thống vừa tiếp nhận một phiếu yêu cầu quyền dữ liệu cá nhân cần đối chiếu và xử lý:',
      '',
      'THÔNG TIN PHIẾU YÊU CẦU',
      '- Mã phiếu: {{request_code}}',
      '- Người gửi: {{full_name}} ({{user_email}})',
      '- Vai trò: {{role_label}}',
      '- Mã học sinh: {{student_code_display}}',
      '- Loại yêu cầu: {{type_label}}',
      '- Thời hạn giải quyết tối đa: {{sla_label}}',
      '',
      'NỘI DUNG CHI TIẾT',
      '{{details}}',
      '',
      'Vui lòng mở Trang Quản trị (tab Duyệt hồ sơ) để xem xét và phản hồi:',
      ENROLLMENTS_URL,
      '',
      'Trân trọng,',
      'Hệ thống thông báo tự động — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name') || 'Thành viên';
      const userEmail = resolveField(fields, 'user_email') || 'Chưa có email';
      const roleLabel = resolveField(fields, 'role_label') || 'Thành viên';
      const studentCode = resolveField(fields, 'student_code_display') || 'Không có';
      const requestCode = resolveField(fields, 'request_code') || 'DR-MC';
      const typeLabel = resolveField(fields, 'type_label') || 'Yêu cầu dữ liệu cá nhân';
      const slaLabel = resolveField(fields, 'sla_label') || '20 ngày';
      const details = resolveField(fields, 'details');
      return renderHtmlLayout({
        preheader: `Phiếu ${requestCode} (${typeLabel}) từ ${fullName}.`,
        badgeText: 'Yêu cầu dữ liệu cá nhân',
        badgeBg: '#fef3c7',
        badgeColor: '#92400e',
        title: `Phiếu yêu cầu mới (${requestCode})`,
        greetingHtml: 'Kính gửi <strong>Quản trị viên Trung tâm bồi dưỡng năng khiếu</strong>,',
        leadHtml: 'Thành viên vừa gửi phiếu yêu cầu thực hiện quyền dữ liệu cá nhân trên hệ thống. Vui lòng đối chiếu trước khi xác nhận thực thi.',
        infoTitle: 'Tóm tắt phiếu yêu cầu',
        infoRows: [
          { label: 'Mã phiếu', value: requestCode },
          { label: 'Loại yêu cầu', value: typeLabel },
          { label: 'Người gửi', value: fullName },
          { label: 'Email tài khoản', value: userEmail },
          { label: 'Vai trò / Mã HS', value: `${roleLabel} · ${studentCode}` },
          { label: 'Hạn xử lý theo luật', value: `Tối đa ${slaLabel}` }
        ],
        calloutHtml: details
          ? `<div style="padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;color:#78350f;font-size:14px;line-height:1.6;"><strong>Nội dung yêu cầu:</strong><br>${escapeHtml(details).replace(/\n/g, '<br>')}</div>`
          : '',
        ctaLabel: 'Mở Trang Quản trị để xử lý',
        ctaUrl: ENROLLMENTS_URL,
        footerNote: 'Hệ thống đã tự động gửi email xác nhận tiếp nhận tới người gửi.'
      });
    }
  },

  data_rights_resolved: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Kết quả xử lý yêu cầu dữ liệu cá nhân ({{request_code}})',
    body: [
      'Kính gửi {{full_name}},',
      '',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu thông báo kết quả xử lý phiếu yêu cầu quyền dữ liệu cá nhân của bạn:',
      '',
      'KẾT QUẢ XỬ LÝ',
      '- Mã phiếu: {{request_code}}',
      '- Loại yêu cầu: {{type_label}}',
      '- Kết quả: {{decision_label}}',
      '- Thời điểm cập nhật: {{resolved_at}}',
      '{{admin_note_section}}',
      '',
      'Nếu cần hỗ trợ thêm, vui lòng liên hệ Ban Quản trị qua email lienhe@example.com.',
      '',
      'Trân trọng,',
      'Ban Quản trị Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const fullName = resolveField(fields, 'full_name') || 'Quý thành viên';
      const requestCode = resolveField(fields, 'request_code') || 'DR-MC';
      const typeLabel = resolveField(fields, 'type_label') || 'Yêu cầu dữ liệu cá nhân';
      const isApproved = String(fields?.decision || '') === 'approve';
      const decisionLabel = resolveField(fields, 'decision_label') || (isApproved ? 'Đã hoàn tất' : 'Từ chối / Cần bổ sung');
      const resolvedAt = resolveField(fields, 'resolved_at') || 'Vừa xong';
      const adminNote = String(fields?.admin_note || '').trim();
      return renderHtmlLayout({
        preheader: `Phiếu ${requestCode}: ${decisionLabel}.`,
        badgeText: isApproved ? 'Đã hoàn tất xử lý' : 'Thông báo phản hồi',
        badgeBg: isApproved ? '#dcfce7' : '#fee2e2',
        badgeColor: isApproved ? '#166534' : '#991b1b',
        title: `Kết quả yêu cầu dữ liệu (${requestCode})`,
        greetingHtml: `Kính gửi <strong>${escapeHtml(fullName)}</strong>,`,
        leadHtml: isApproved
          ? 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu đã đối chiếu và hoàn tất xử lý yêu cầu quyền dữ liệu cá nhân của bạn.'
          : 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu đã xem xét yêu cầu của bạn và cần bổ sung thông tin hoặc có phản hồi như bên dưới.',
        infoTitle: 'Thông tin kết quả',
        infoRows: [
          { label: 'Mã phiếu', value: requestCode },
          { label: 'Loại yêu cầu', value: typeLabel },
          { label: 'Trạng thái', value: decisionLabel },
          { label: 'Thời điểm xử lý', value: resolvedAt }
        ],
        calloutHtml: adminNote
          ? `<div style="padding:12px 14px;border-radius:10px;background:#f8fafc;border:1px solid #cbd5e1;color:#0f172a;font-size:14px;line-height:1.6;"><strong>Phản hồi từ Ban Quản trị:</strong><br>${escapeHtml(adminNote).replace(/\n/g, '<br>')}</div>`
          : '',
        ctaLabel: isApproved && fields?.request_type === 'delete_account' ? 'Về trang giới thiệu Trung tâm bồi dưỡng năng khiếu' : 'Xem tại Tài khoản cá nhân',
        ctaUrl: isApproved && fields?.request_type === 'delete_account' ? SITE_URL : SETTINGS_PRIVACY_URL,
        footerNote: 'Email thông báo kết quả xử lý theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15.'
      });
    }
  },

  guardian_consent_notice: {
    subject: '[Trung tâm bồi dưỡng năng khiếu] Thông báo xác nhận hồ sơ học tập của em {{short_student}}',
    body: [
      'Kính gửi Quý phụ huynh {{parent_name}},',
      '',
      'Hệ thống Trung tâm bồi dưỡng năng khiếu thông báo em {{student_name}} (ngày sinh: {{date_of_birth}}) vừa nộp hồ sơ đăng ký tham gia lớp {{class_name}} tại https://mathcenter.example.com.',
      '',
      'THÔNG TIN HỒ SƠ ĐÃ GHI NHẬN',
      '- Học sinh: {{student_name}}',
      '- Ngày sinh: {{date_of_birth}}',
      '- Trường đang theo học: {{school_name}}',
      '- Lớp đăng ký: {{class_name}}',
      '- Số điện thoại phụ huynh liên hệ: {{parent_phone}}',
      '{{minor_notice_text}}',
      'Quý phụ huynh có thể xem Chính sách bảo vệ dữ liệu cá nhân tại: https://mathcenter.example.com/chinh-sach-bao-mat.html',
      'Nếu Quý phụ huynh chưa đồng ý, muốn điều chỉnh thông tin hoặc yêu cầu hủy hồ sơ, vui lòng phản hồi trực tiếp qua email lienhe@example.com hoặc liên hệ trực tiếp Ban Quản trị.',
      '',
      'Trân trọng,',
      'Ban Quản trị — Trung tâm bồi dưỡng năng khiếu'
    ].join('\n'),
    renderHtml(fields) {
      const parentName = resolveField(fields, 'parent_name') || 'Quý phụ huynh';
      const studentName = resolveField(fields, 'student_name') || 'Học sinh';
      const dateOfBirth = resolveField(fields, 'date_of_birth') || '—';
      const schoolName = resolveField(fields, 'school_name') || '—';
      const className = resolveField(fields, 'class_name') || 'Lớp học';
      const parentPhone = resolveField(fields, 'parent_phone') || '—';
      const isUnder16Flag = Boolean(fields?.under16);
      return renderHtmlLayout({
        preheader: `Thông báo đăng ký hồ sơ học tập của em ${studentName} tại Trung tâm bồi dưỡng năng khiếu.`,
        badgeText: isUnder16Flag ? 'Xác nhận phụ huynh (HS dưới 16 tuổi)' : 'Thông báo phụ huynh',
        badgeBg: isUnder16Flag ? '#fef3c7' : '#e0f2fe',
        badgeColor: isUnder16Flag ? '#92400e' : '#0369a1',
        title: 'Thông báo hồ sơ đăng ký học tập',
        greetingHtml: `Kính gửi Quý phụ huynh <strong>${escapeHtml(parentName)}</strong>,`,
        leadHtml: `Hệ thống Trung tâm bồi dưỡng năng khiếu vừa tiếp nhận hồ sơ đăng ký vào lớp <strong>${escapeHtml(className)}</strong> của em <strong>${escapeHtml(studentName)}</strong>.`,
        infoTitle: 'Thông tin hồ sơ đăng ký',
        infoRows: [
          { label: 'Học sinh', value: studentName },
          { label: 'Ngày sinh', value: dateOfBirth },
          { label: 'Trường', value: schoolName },
          { label: 'Lớp đăng ký', value: className },
          { label: 'SĐT phụ huynh', value: parentPhone }
        ],
        calloutHtml: isUnder16Flag
          ? `<div style="padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;border-left:4px solid #d97706;color:#78350f;font-size:14px;line-height:1.6;"><strong>Lưu ý theo Khoản 2 Điều 24 Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15:</strong> Vì học sinh dưới 16 tuổi, Giáo viên phụ trách / Ban Quản trị sẽ đối chiếu xác nhận sự đồng ý của Quý phụ huynh trước khi kích hoạt tài khoản vào lớp.</div>`
          : '',
        ctaLabel: 'Xem Chính sách bảo vệ dữ liệu cá nhân',
        ctaUrl: `${SITE_URL}/chinh-sach-bao-mat.html`,
        footerNote: 'Nếu Quý phụ huynh chưa đồng ý hoặc cần chỉnh sửa/hủy hồ sơ, vui lòng liên hệ lienhe@example.com.'
      });
    }
  }
};

function renderNotification(type, fields = {}) {
  const t = templates[type];
  if (!t) throw Error('Invalid template');
  if (type === 'attendance_saved') {
    if (!Object.hasOwn(attendanceStatusLabels, fields.attendance_status)) throw Error('Invalid attendance status');
    fields = { ...fields, status_label: attendanceStatusLabels[fields.attendance_status], action_url: buildClassActionUrl(fields, 'attendance') };
  } else if (type === 'lesson_reminder') {
    fields = { ...fields, action_url: buildClassActionUrl(fields, 'materials') };
  } else if (type === 'approval_notice' || type === 'parent_approval_notice') {
    fields = { ...fields, action_url: buildClassActionUrl(fields) };
  } else if (type === 'revision_request') {
    fields = { ...fields, action_url: ONBOARDING_URL };
  } else if (type === 'urgent_admin_alert') {
    fields = { ...fields, action_url: ENROLLMENTS_URL };
  } else if (type === 'staff_request') {
    fields = { ...fields, action_url: ADMIN_STAFF_URL };
  } else if (type === 'data_rights_admin_alert') {
    const shortType = truncateTextSingleLine(fields.type_label || 'Yêu cầu dữ liệu', 48);
    const shortName = truncateTextSingleLine(fields.full_name || 'Thành viên', 48);
    fields = {
      ...fields,
      short_type: shortType,
      short_name: shortName,
      student_code_display: resolveField(fields, 'student_code') || 'Không có',
      action_url: ENROLLMENTS_URL
    };
  } else if (type === 'data_rights_resolved') {
    const note = String(fields.admin_note || '').trim();
    fields = {
      ...fields,
      admin_note: note,
      admin_note_section: note ? `\nPHẢN HỒI TỪ BAN QUẢN TRỊ:\n${note}` : ''
    };
  } else if (type === 'guardian_consent_notice') {
    const studentName = resolveField(fields, 'student_name') || 'Học sinh';
    const shortStudent = truncateTextSingleLine(studentName, 80);
    const isUnder16Flag = Boolean(fields.under16);
    fields = {
      ...fields,
      student_name: studentName,
      short_student: shortStudent,
      parent_name: resolveField(fields, 'parent_name') || 'Quý phụ huynh',
      minor_notice_text: isUnder16Flag
        ? '\nLƯU Ý BẢO VỆ TRẺ EM DƯỚI 16 TUỔI (Điều 24 Luật BVDLCN 91/2025/QH15):\nVì học sinh dưới 16 tuổi, Giáo viên phụ trách / Ban Quản trị sẽ đối chiếu xác nhận sự đồng ý của Quý phụ huynh trước khi kích hoạt tài khoản vào lớp.\n'
        : '\n'
    };
  } else if (type === 'assignment_posted') {
    const className = resolveField(fields, 'class_name') || 'Lớp học';
    const rawTitle = String(fields.assignment_title || '').replace(/\s+/g, ' ').trim() || 'Bài tập về nhà';
    const prefixLen = (`[Trung tâm bồi dưỡng năng khiếu] Bài tập về nhà ${className}: `).length;
    const maxShort = Math.max(20, Math.min(120, 235 - prefixLen));
    const shortTitle = truncateTextSingleLine(rawTitle, maxShort);
    const studentName = resolveField(fields, 'student_name') || 'em';
    const greeting = buildRecipientGreeting(fields.recipient_role, studentName);
    const sessionLabel = resolveField(fields, 'session_label');
    const cleanInstructions = String(fields.clean_instructions || '').trim();
    const attachments = Array.isArray(fields.attachments)
      ? fields.attachments.map(item => String(typeof item === 'string' ? item : item?.name || '').trim()).filter(Boolean).slice(0, 12)
      : [];
    const instructionsDisplay = cleanInstructions || (attachments.length
      ? 'Học sinh xem và hoàn thành các bài tập trong phiếu bài tập đính kèm.'
      : 'Vui lòng truy cập cổng học tập để xem chi tiết yêu cầu bài tập.');
    const senderName = resolveField(fields, 'sender_name') || 'Thầy/Cô Trung tâm bồi dưỡng năng khiếu';
    const postedAt = resolveField(fields, 'posted_at') || 'Vừa đăng';
    const actionUrl = resolveField(fields, 'action_url') || buildAssignmentActionUrl(fields);
    fields = {
      ...fields,
      class_name: className,
      student_name: studentName,
      assignment_title: rawTitle,
      short_title: shortTitle,
      session_label: sessionLabel,
      session_line_text: sessionLabel ? `- Buổi học: ${sessionLabel}\n` : '',
      sender_name: senderName,
      posted_at: postedAt,
      instructions_display: instructionsDisplay,
      attachments,
      attachment_summary: attachments.length ? `\nPhiếu bài tập / Tài liệu đính kèm:\n${attachments.map(name => `- ${name}`).join('\n')}` : '',
      greeting_text: greeting.text,
      _greetingHtml: greeting.html,
      action_url: actionUrl
    };
  } else if (type === 'assignment_review') {
    const statusKey = String(fields.review_status || '').trim().toLowerCase();
    if (!Object.hasOwn(assignmentReviewStatusConfig, statusKey)) throw Error('Invalid assignment review status');
    const statusCfg = assignmentReviewStatusConfig[statusKey];
    const className = resolveField(fields, 'class_name') || 'Lớp học';
    const studentName = resolveField(fields, 'student_name') || 'Học sinh';
    const prefixLen = (`[Trung tâm bồi dưỡng năng khiếu] Kết quả bài tập ${className} —  (${statusCfg.label})`).length;
    const maxStudent = Math.max(16, Math.min(80, 235 - prefixLen));
    const shortStudent = truncateTextSingleLine(studentName, maxStudent);
    const greeting = buildRecipientGreeting(fields.recipient_role, studentName);
    const sessionLabel = resolveField(fields, 'session_label');
    const assignmentTitle = String(fields.assignment_title || '').replace(/\s+/g, ' ').trim() || 'Bài tập về nhà';
    const reviewerName = resolveField(fields, 'reviewer_name') || 'Thầy/Cô Trung tâm bồi dưỡng năng khiếu';
    const reviewedAt = resolveField(fields, 'reviewed_at') || 'Vừa cập nhật';
    const reviewNote = String(fields.review_note || '').trim();
    const actionUrl = resolveField(fields, 'action_url') || buildAssignmentActionUrl(fields);
    fields = {
      ...fields,
      class_name: className,
      student_name: studentName,
      short_student: shortStudent,
      status_label: statusCfg.label,
      status_detail: statusCfg.detail,
      session_label: sessionLabel,
      session_line_text: sessionLabel ? `- Buổi học: ${sessionLabel}\n` : '',
      assignment_title: assignmentTitle,
      reviewer_name: reviewerName,
      reviewed_at: reviewedAt,
      review_note: reviewNote,
      note_section_text: reviewNote
        ? `\nNHẬN XÉT & GHI CHÚ CỦA THẦY/CÔ\n----------------------------------------------------------------------\n${reviewNote}\n----------------------------------------------------------------------\n`
        : '',
      greeting_text: greeting.text,
      _greetingHtml: greeting.html,
      _reviewStyle: statusCfg,
      action_url: actionUrl
    };
  } else if (type === 'class_notice') {
    const parsed = parseNoticeEmailMeta(fields.notice_body, fields.notice_title);
    const className = resolveField(fields, 'class_name');
    const rawTitle = String(fields.notice_title || '').replace(/\s+/g, ' ').trim() || 'Thông báo lớp học';
    const prefixLen = (`[Trung tâm bồi dưỡng năng khiếu] Thông báo mới ${className}: `).length;
    const maxShort = Math.max(20, Math.min(120, 240 - prefixLen));
    const shortTitle = rawTitle.length > maxShort ? `${rawTitle.slice(0, maxShort - 1)}…` : rawTitle;
    const rawCleanBody = parsed.cleanBody || rawTitle;
    const cleanBody = rawCleanBody;
    const categoryDisplay = parsed.pinned ? `Ghim quan trọng · ${parsed.style.label}` : parsed.style.label;
    const attachments = Array.isArray(fields.attachments) ? fields.attachments.filter(item => item && typeof item.name === 'string').slice(0, 8) : [];
    const classId = resolveField(fields, 'class_id');
    const noticeUrl = /^[A-Za-z0-9_-]{1,128}$/.test(classId)
      ? `${SITE_URL}/class/${classId}/notifications`
      : OVERVIEW_URL;
    fields = {
      ...fields,
      student_name: resolveField(fields, 'student_name') || 'em',
      sender_name: resolveField(fields, 'sender_name') || 'Giáo viên Trung tâm bồi dưỡng năng khiếu',
      posted_at: resolveField(fields, 'posted_at') || 'Vừa đăng',
      notice_title: rawTitle,
      short_title: shortTitle,
      clean_body: cleanBody,
      attachments,
      attachment_summary: attachments.length ? `Tệp đính kèm:\n${attachments.map(item => `- ${item.name}`).join('\n')}` : '',
      notice_url: noticeUrl,
      category_label: categoryDisplay,
      _noticeMeta: parsed
    };
  }
  const subject = renderText(t.subject, fields);
  const body = renderText(t.body, fields);
  const htmlBody = typeof t.renderHtml === 'function' ? t.renderHtml(fields) : undefined;
  return htmlBody ? { subject, body, htmlBody } : { subject, body };
}

module.exports = { renderNotification, renderOtpEmail, parseNoticeEmailMeta };
