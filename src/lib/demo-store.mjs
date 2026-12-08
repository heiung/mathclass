// Copyright (c) 2026 HeiuNG. All Rights Reserved.

import practiceEngine from '../features/practice/practice-engine.js';
import {
  scheduleText,
  encodeAssignmentSessionInstructions,
  decodeAssignmentSessionInstructions
} from '../../shared/classroom.mjs';
import {
  normalizeHomeworkReviewStatus,
  sanitizeHomeworkReviewNote,
  summarizeAssignmentReviews
} from '../../shared/assignment-reviews.mjs';
import {
  computeForumStats,
  normalizeForumSessionNumber
} from '../../shared/forum-metadata.mjs';
import {
  DATA_RIGHTS_STATUS_LABELS,
  formatRequestCode,
  getDataRightsTypeSpec,
  validateDataRightsInput
} from '../../shared/data-rights.mjs';

export const DEMO_STATE_KEY = 'mc_demo_state_v1';
export const DEMO_SESSION_KEY = 'mc_demo_session_v1';

const ALL_ASSISTANT_PERMS = [
  'attendance.write',
  'materials.write',
  'assignments.write',
  'practice.manage',
  'notices.write',
  'messages.write',
  'schedule.manage'
];

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => { map.set(key, String(val)); },
    removeItem: key => { map.delete(key); }
  };
}

function resolveStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {}
  return createMemoryStorage();
}

function isoDateOffset(baseMs, offsetDays = 0) {
  const d = new Date(baseMs + offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatViDate(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatViSessionDate(iso, start = '18:00', end = '19:30') {
  return `${formatViDate(iso)} · ${start}–${end}`;
}

function buildSamplePdfBytes(title = 'Tai lieu mau Trung tam boi duong Toan') {
  const safe = String(title).replace(/[^\x20-\x7e]/g, ' ');
  const stream = `BT /F1 18 Tf 48 740 Td (${safe}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function buildPracticeQuestions(examType) {
  if (examType === 'hsa') {
    return [
      {
        id: 'demo-hsa-1',
        questionCode: 'HSA-01',
        displayNumber: 1,
        section: 'part_1',
        type: 'single',
        prompt: 'Cho hàm số $y = x^3 - 3x^2 + 2$. Số điểm cực trị của hàm số đã cho là:',
        options: ['0', '1', '2', '3'],
        answer: 'C',
        points: 1,
        solution: "Ta có $y' = 3x^2 - 6x = 0 \\Leftrightarrow x = 0$ hoặc $x = 2$. Hai nghiệm phân biệt nên hàm số có 2 điểm cực trị."
      },
      {
        id: 'demo-hsa-2',
        questionCode: 'HSA-02',
        displayNumber: 2,
        section: 'part_1',
        type: 'single',
        prompt: 'Tính tích phân $I = \\int_0^1 (2x + 1)\\,dx$.',
        options: ['1', '2', '3', '4'],
        answer: 'B',
        points: 1,
        solution: '$I = \\left.(x^2 + x)\\right|_0^1 = 1 + 1 = 2$.'
      },
      {
        id: 'demo-hsa-3',
        questionCode: 'HSA-03',
        displayNumber: 3,
        section: 'part_1',
        type: 'short',
        prompt: 'Tìm giá trị nhỏ nhất của hàm số $f(x) = x + \\frac{4}{x}$ trên khoảng $(0; +\\infty)$.',
        accepted: ['4'],
        points: 1,
        solution: 'Áp dụng BĐT AM-GM: $x + \\frac{4}{x} \\ge 2\\sqrt{4} = 4$. Dấu bằng xảy ra tại $x = 2$.'
      }
    ];
  }
  if (examType === 'tsa') {
    return [
      {
        id: 'demo-tsa-1',
        questionCode: 'TSA-01',
        displayNumber: 1,
        section: 'part_1',
        type: 'single',
        prompt: 'Một lớp học có 24 học sinh, trong đó có 15 em giỏi Đại số và 12 em giỏi Hình học (mỗi em giỏi ít nhất một phân môn). Hỏi có bao nhiêu em giỏi cả hai phân môn?',
        options: ['2', '3', '4', '5'],
        answer: 'B',
        points: 1,
        solution: 'Theo nguyên lý bù trừ: $15 + 12 - 24 = 3$ học sinh.'
      },
      {
        id: 'demo-tsa-2',
        questionCode: 'TSA-02',
        displayNumber: 2,
        section: 'part_1',
        type: 'true_false',
        prompt: 'Cho dãy số $(u_n)$ với $u_n = 2n + 1$ ($n \\ge 1$). Xét tính đúng sai của các mệnh đề sau:',
        statements: [
          'Số hạng đầu $u_1 = 3$',
          'Dãy $(u_n)$ là cấp số cộng với công sai $d = 2$',
          'Số hạng $u_{10} = 20$',
          'Tổng 5 số hạng đầu tiên bằng $35$'
        ],
        answers: [true, true, false, true],
        weights: [0, 0.1, 0.25, 0.5, 1],
        points: 1,
        solution: '$u_1 = 3$, công sai $d = 2$, $u_{10} = 21 \\neq 20$, $S_5 = \\frac{5(3 + 11)}{2} = 35$.'
      },
      {
        id: 'demo-tsa-3',
        questionCode: 'TSA-03',
        displayNumber: 3,
        section: 'part_1',
        type: 'short',
        prompt: 'Gieo một con xúc xắc cân đối đồng chất hai lần. Có bao nhiêu kết quả thuận lợi cho biến cố tổng số chấm bằng 7?',
        accepted: ['6'],
        points: 1,
        solution: 'Các cặp $(1,6), (2,5), (3,4), (4,3), (5,2), (6,1)$: có 6 kết quả.'
      }
    ];
  }
  return [
    {
      id: 'demo-thpt-1',
      questionCode: 'MC-01',
      displayNumber: 1,
      section: 'part_1',
      type: 'single',
      prompt: 'Cho hàm số $f(x) = x^2 - 4x + 5$. Giá trị nhỏ nhất của $f(x)$ trên $\\mathbb{R}$ là:',
      options: ['1', '2', '4', '5'],
      answer: 'A',
      points: 1,
      solution: '$f(x) = (x - 2)^2 + 1 \\ge 1$ với mọi $x \\in \\mathbb{R}$.'
    },
    {
      id: 'demo-thpt-2',
      questionCode: 'MC-02',
      displayNumber: 2,
      section: 'part_2',
      type: 'true_false',
      prompt: 'Cho phương trình $x^2 - 5x + 6 = 0$. Xét tính đúng sai của các khẳng định sau:',
      statements: [
        'Phương trình có hai nghiệm phân biệt',
        'Tổng hai nghiệm bằng $5$',
        'Tích hai nghiệm bằng $-6$',
        'Nghiệm lớn nhất là $x = 3$'
      ],
      answers: [true, true, false, true],
      weights: [0, 0.1, 0.25, 0.5, 1],
      points: 1,
      solution: 'Phương trình có nghiệm $x = 2, x = 3$. Theo Vi-ét, $x_1 + x_2 = 5$, $x_1 x_2 = 6$.'
    },
    {
      id: 'demo-thpt-3',
      questionCode: 'MC-03',
      displayNumber: 3,
      section: 'part_3',
      type: 'short',
      prompt: 'Cho cấp số nhân $(u_n)$ có $u_1 = 2$ và công bội $q = 3$. Tính $u_4$.',
      accepted: ['54'],
      points: 1,
      solution: '$u_4 = u_1 \\cdot q^3 = 2 \\cdot 27 = 54$.'
    }
  ];
}

export function createInitialDemoState(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const startYear = month >= 8 ? year : year - 1;
  const currentYearId = `year-${startYear}-${startYear + 1}`;
  const prevYearId = `year-${startYear - 1}-${startYear}`;
  const nextYearId = `year-${startYear + 1}-${startYear + 2}`;

  const todayIso = isoDateOffset(nowMs, 0);
  const prevIso1 = isoDateOffset(nowMs, -3);
  const prevIso2 = isoDateOffset(nowMs, -7);
  const nextIso1 = isoDateOffset(nowMs, 3);

  const years = [
    { id: currentYearId, name: `Năm học ${startYear} - ${startYear + 1}`, starts_on: `${startYear}-09-01`, ends_on: `${startYear + 1}-06-30` },
    { id: nextYearId, name: `Năm học ${startYear + 1} - ${startYear + 2}`, starts_on: `${startYear + 1}-09-01`, ends_on: `${startYear + 2}-06-30` }
  ];

  const classes = [
    {
      id: 'class-6a',
      name: 'Lớp 6A',
      schedule: 'Thứ 3, Thứ 5 · 18:00–19:30',
      schedule_slots: [
        { day: 2, start: '18:00', end: '19:30' },
        { day: 4, start: '18:00', end: '19:30' }
      ],
      reminders_enabled: true,
      schoolYearId: currentYearId,
      school_year_id: currentYearId
    },
    {
      id: 'class-8a',
      name: 'Lớp 8A',
      schedule: 'Thứ 2, Thứ 6 · 18:00–19:30',
      schedule_slots: [
        { day: 1, start: '18:00', end: '19:30' },
        { day: 5, start: '18:00', end: '19:30' }
      ],
      reminders_enabled: true,
      schoolYearId: currentYearId,
      school_year_id: currentYearId
    },
    {
      id: 'class-9a',
      name: 'Lớp 9A (Ôn thi vào 10)',
      schedule: 'Thứ 3, Thứ 6 · 19:45–21:15',
      schedule_slots: [
        { day: 2, start: '19:45', end: '21:15' },
        { day: 5, start: '19:45', end: '21:15' }
      ],
      reminders_enabled: true,
      schoolYearId: currentYearId,
      school_year_id: currentYearId
    },
    {
      id: 'class-10a1',
      name: 'Lớp 10A1',
      schedule: 'Thứ 4, Thứ 7 · 18:00–19:45',
      schedule_slots: [
        { day: 3, start: '18:00', end: '19:45' },
        { day: 6, start: '18:00', end: '19:45' }
      ],
      reminders_enabled: true,
      schoolYearId: currentYearId,
      school_year_id: currentYearId
    },
    {
      id: 'class-12a1',
      name: 'Lớp 12A1 (Luyện thi THPTQG & Chuyên sâu)',
      schedule: 'Thứ 2, Thứ 5 · 18:15–20:15',
      schedule_slots: [
        { day: 1, start: '18:15', end: '20:15' },
        { day: 4, start: '18:15', end: '20:15' }
      ],
      reminders_enabled: true,
      schoolYearId: currentYearId,
      school_year_id: currentYearId
    },
    {
      id: 'arch-12',
      name: `Lớp 12 (Khóa ${startYear - 1})`,
      schedule: 'Đã hoàn thành chương trình',
      schoolYearId: prevYearId,
      school_year_id: prevYearId,
      schoolYearName: `Năm học ${startYear - 1} - ${startYear}`,
      archived: true
    }
  ];

  const users = [
    {
      uid: 'demo-admin',
      display_name: 'GV. Nguyễn Minh Anh',
      email: 'admin@example.com',
      roles: ['admin', 'teacher', 'assistant', 'student', 'parent'],
      status: 'active',
      contact_phone: '0900 000 001'
    },
    {
      uid: 'demo-assistant',
      display_name: 'Trợ giảng Lê Hoàng Nam',
      email: 'trogiang@example.com',
      roles: ['assistant'],
      status: 'active',
      contact_phone: '0900 000 002'
    },
    {
      uid: 'demo-student-1',
      display_name: 'Trần Gia Bảo',
      email: 'giabao@example.com',
      roles: ['student'],
      status: 'active',
      student_code: 'MC001',
      contact_phone: '0900 000 101'
    },
    {
      uid: 'demo-student-2',
      display_name: 'Phạm Khánh Linh',
      email: 'khanhlinh@example.com',
      roles: ['student'],
      status: 'active',
      student_code: 'MC002',
      contact_phone: '0900 000 102'
    },
    {
      uid: 'demo-student-3',
      display_name: 'Đỗ Minh Khôi',
      email: 'minhkhoi@example.com',
      roles: ['student'],
      status: 'active',
      student_code: 'MC003',
      contact_phone: '0900 000 103'
    },
    {
      uid: 'demo-student-4',
      display_name: 'Vũ Thảo Nguyên',
      email: 'thaonguyen@example.com',
      roles: ['student'],
      status: 'active',
      student_code: 'MC004',
      contact_phone: '0900 000 104'
    },
    {
      uid: 'demo-parent-1',
      display_name: 'Phụ huynh Trần Văn Hùng',
      email: 'phuhuynh@example.com',
      roles: ['parent'],
      status: 'active',
      contact_phone: '0900 000 201'
    },
    {
      uid: 'demo-pending-1',
      display_name: 'Nguyễn Hoàng Anh',
      email: 'hoanganh@example.com',
      roles: [],
      status: 'pending',
      contact_phone: '0900 000 301'
    }
  ];

  const activeClassIds = classes.filter(c => !c.archived).map(c => c.id);
  const memberships = [
    ...activeClassIds.map(cid => ({ class_id: cid, uid: 'demo-admin', member_role: 'teacher', status: 'active', permissions: [] })),
    ...activeClassIds.map(cid => ({ class_id: cid, uid: 'demo-assistant', member_role: 'assistant', status: 'active', permissions: [...ALL_ASSISTANT_PERMS] })),
    { class_id: 'class-12a1', uid: 'demo-admin', member_role: 'student', status: 'active', permissions: [] },
    { class_id: 'class-12a1', uid: 'demo-student-1', member_role: 'student', status: 'active', permissions: [] },
    { class_id: 'class-12a1', uid: 'demo-student-2', member_role: 'student', status: 'active', permissions: [] },
    { class_id: 'class-9a', uid: 'demo-student-3', member_role: 'student', status: 'active', permissions: [] },
    { class_id: 'class-6a', uid: 'demo-student-4', member_role: 'student', status: 'active', permissions: [] }
  ];

  const parentLinks = [
    { parent_uid: 'demo-parent-1', student_uid: 'demo-student-1', status: 'active' },
    { parent_uid: 'demo-admin', student_uid: 'demo-student-1', status: 'active' }
  ];

  const notices = [
    {
      id: 'demo-notice-1',
      class_id: 'class-12a1',
      scope: 'class',
      title: `[Tháng ${month}/${year}] Lịch ôn tập chuyên đề Khảo sát hàm số & Cực trị`,
      body: JSON.stringify({
        category: 'schedule',
        pinned: true,
        body: 'Các em hoàn thành phiếu bài tập Buổi 1 trước giờ học thứ Năm và mang theo vở tổng hợp công thức.'
      }),
      created_at: nowMs - 3600 * 1000 * 5,
      author_name: 'GV. Nguyễn Minh Anh',
      read_count: 2,
      media: []
    },
    {
      id: 'demo-notice-2',
      class_id: null,
      scope: 'all',
      title: 'Mở phòng luyện đề chuẩn hóa THPTQG, HSA và TSA trực tuyến',
      body: JSON.stringify({
        category: 'exam',
        pinned: false,
        body: 'Học sinh khối 10–12 đã có thể làm thử đề mẫu ngay trong mục Phòng luyện và xem đáp án chi tiết sau khi nộp.'
      }),
      created_at: nowMs - 86400000 * 2,
      author_name: 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu',
      read_count: 3,
      media: []
    }
  ];

  const assignments = [
    {
      id: 'demo-assign-1',
      class_id: 'class-12a1',
      title: 'BTVN Buổi 1: Tính đơn điệu và cực trị của hàm số',
      status: 'published',
      instructions: encodeAssignmentSessionInstructions({
        cleanInstructions: 'Giải chi tiết các bài 1 đến 6 trong phiếu chuyên đề và chụp ảnh bài làm gửi lên trước hạn.',
        sessionNumber: 1,
        lessonId: 'demo-lesson-12a1-1',
        fileIds: ['demo-hw-file-1']
      }),
      opens_at: nowMs - 86400000 * 3,
      closes_at: nowMs + 86400000 * 4,
      notified_at: nowMs - 86400000 * 2
    },
    {
      id: 'demo-assign-2',
      class_id: 'class-9a',
      title: 'BTVN Buổi 1: Rút gọn biểu thức chứa căn bậc hai',
      status: 'published',
      instructions: encodeAssignmentSessionInstructions({
        cleanInstructions: 'Chú ý đặt điều kiện xác định trước khi biến đổi.',
        sessionNumber: 1,
        lessonId: 'demo-lesson-9a-1',
        fileIds: []
      }),
      opens_at: nowMs - 86400000 * 2,
      closes_at: nowMs + 86400000 * 5,
      notified_at: nowMs - 86400000
    }
  ];

  const assignmentReviews = [
    {
      id: 'demo-rev-1',
      assignment_id: 'demo-assign-1',
      class_id: 'class-12a1',
      student_uid: 'demo-student-1',
      completion_status: 'complete',
      note: 'Trình bày rõ ràng, lập bảng biến thiên chính xác.',
      reviewed_by: 'demo-admin',
      updated_at: nowMs - 7200000,
      notified_at: nowMs - 7000000
    },
    {
      id: 'demo-rev-2',
      assignment_id: 'demo-assign-1',
      class_id: 'class-12a1',
      student_uid: 'demo-student-2',
      completion_status: 'incomplete',
      note: 'Cần bổ sung câu 6 phần tham số m.',
      reviewed_by: 'demo-admin',
      updated_at: nowMs - 5400000,
      notified_at: null
    }
  ];

  const attendanceRows = [
    { id: `class-12a1_demo-student-1_${prevIso1}`, class_id: 'class-12a1', student_uid: 'demo-student-1', lesson_date: prevIso1, status: 'present', note: 'Tích cực phát biểu', updated_at: nowMs - 86400000 * 3 },
    { id: `class-12a1_demo-student-2_${prevIso1}`, class_id: 'class-12a1', student_uid: 'demo-student-2', lesson_date: prevIso1, status: 'late', note: 'Đến muộn 5 phút', updated_at: nowMs - 86400000 * 3 },
    { id: `class-12a1_demo-student-1_${prevIso2}`, class_id: 'class-12a1', student_uid: 'demo-student-1', lesson_date: prevIso2, status: 'present', note: '', updated_at: nowMs - 86400000 * 7 },
    { id: `class-12a1_demo-student-2_${prevIso2}`, class_id: 'class-12a1', student_uid: 'demo-student-2', lesson_date: prevIso2, status: 'excused', note: 'Phụ huynh xin phép', updated_at: nowMs - 86400000 * 7 }
  ];

  const sessionsByClass = {};
  for (const c of classes.filter(x => !x.archived)) {
    sessionsByClass[c.id] = [
      {
        sessionNumber: 1,
        title: 'Buổi 1: Ôn tập nền tảng & Phương pháp giải nhanh',
        lessonName: 'Ôn tập nền tảng & Phương pháp giải nhanh',
        cleanTopic: 'Đại số & Giải tích',
        date: prevIso1,
        sessionDate: prevIso1,
        start: '18:15',
        end: '20:15',
        formattedDate: formatViSessionDate(prevIso1, '18:15', '20:15'),
        lessonId: `demo-lesson-${c.id}-1`,
        explicit: true,
        persisted: true,
        driveSynced: true,
        videos: [],
        files: [
          {
            id: `demo-file-${c.id}-1`,
            name: 'Phieu_ly_thuyet_Buoi_1.pdf',
            content_type: 'application/pdf',
            file_size: 48200,
            created_at: nowMs - 86400000 * 3
          }
        ],
        homeworkFiles: [
          {
            id: 'demo-hw-file-1',
            name: 'Bai_tap_ve_nha_Buoi_1.pdf',
            content_type: 'application/pdf',
            file_size: 36500,
            created_at: nowMs - 86400000 * 3
          }
        ]
      },
      {
        sessionNumber: 2,
        title: 'Buổi 2: Luyện tập nâng cao & Chữa bài chi tiết',
        lessonName: 'Luyện tập nâng cao & Chữa bài chi tiết',
        cleanTopic: 'Chuyên đề trọng tâm',
        date: nextIso1,
        sessionDate: nextIso1,
        start: '18:15',
        end: '20:15',
        formattedDate: formatViSessionDate(nextIso1, '18:15', '20:15'),
        lessonId: `demo-lesson-${c.id}-2`,
        explicit: true,
        persisted: true,
        driveSynced: true,
        videos: [],
        files: [],
        homeworkFiles: []
      }
    ];
  }

  const forumPosts = [
    {
      id: 'demo-post-1',
      class_id: 'class-12a1',
      title: 'Hỏi cách tìm điều kiện tham số $m$ để hàm bậc ba đồng biến trên $\\mathbb{R}$',
      body: 'Em thắc mắc khi hệ số $a = m^2 - 1 = 0$ thì cần xét riêng trường hợp $m = \\pm 1$ như thế nào ạ?',
      author_uid: 'demo-student-1',
      author_name: 'Trần Gia Bảo',
      author_role: 'student',
      category: 'homework',
      session_number: 1,
      pinned: true,
      resolved: true,
      accepted_comment_id: 'demo-comment-1',
      locked: false,
      edited_at: null,
      has_file: false,
      created_at: nowMs - 86400000
    },
    {
      id: 'demo-post-2',
      class_id: 'class-12a1',
      title: 'Cách xác định nhanh tiệm cận xiên của hàm phân thức hữu tỉ',
      body: 'Khi bậc tử lớn hơn bậc mẫu 1 bậc, mình chia đa thức $f(x) = ax + b + \\frac{r(x)}{q(x)}$ đúng không thầy cô?',
      author_uid: 'demo-student-2',
      author_name: 'Phạm Khánh Linh',
      author_role: 'student',
      category: 'lesson',
      session_number: 1,
      pinned: false,
      resolved: false,
      accepted_comment_id: null,
      locked: false,
      edited_at: null,
      has_file: false,
      created_at: nowMs - 14400000
    }
  ];

  const forumComments = {
    'demo-post-1': [
      {
        id: 'demo-comment-1',
        post_id: 'demo-post-1',
        body: 'Đúng rồi em! Khi hệ số $a$ chứa tham số $m$, luôn xét 2 trường hợp: $a = 0$ (thay trực tiếp vào hàm ban đầu để kiểm tra) và $a > 0, \\Delta_{y\'} \\le 0$.',
        author_uid: 'demo-admin',
        author_name: 'GV. Nguyễn Minh Anh',
        author_role: 'teacher',
        has_file: false,
        edited_at: null,
        created_at: nowMs - 80000000
      }
    ],
    'demo-post-2': []
  };

  const practiceExams = [
    {
      id: 'demo-thptqg-01',
      title: `[Tháng ${month}/${year}] Đề thi thử THPTQG môn Toán – Đề mẫu số 01`,
      examType: 'thptqg',
      examCode: '01',
      targetGrade: 12,
      durationMinutes: 90,
      maxScore: 3,
      questionCount: 3,
      status: 'published',
      published: true,
      solutionVideoCount: 0,
      solutionDocCount: 1,
      sourceFileCount: 1,
      hasSolution: true,
      createdAt: nowMs - 86400000 * 5
    },
    {
      id: 'demo-hsa-01',
      title: `[Tháng ${month}/${year}] Đề luyện Đánh giá năng lực HSA – Phần Tư duy định lượng`,
      examType: 'hsa',
      examCode: '01',
      targetGrade: 12,
      durationMinutes: 75,
      maxScore: 3,
      questionCount: 3,
      status: 'published',
      published: true,
      solutionVideoCount: 0,
      solutionDocCount: 0,
      sourceFileCount: 1,
      hasSolution: false,
      createdAt: nowMs - 86400000 * 4
    },
    {
      id: 'demo-tsa-01',
      title: `[Tháng ${month}/${year}] Đề luyện Đánh giá tư duy TSA – Tư duy Toán học`,
      examType: 'tsa',
      examCode: '01',
      targetGrade: 12,
      durationMinutes: 60,
      maxScore: 3,
      questionCount: 3,
      status: 'published',
      published: true,
      solutionVideoCount: 0,
      solutionDocCount: 0,
      sourceFileCount: 1,
      hasSolution: false,
      createdAt: nowMs - 86400000 * 3
    }
  ];

  const practiceHistory = [
    {
      attemptId: 'demo-att-1',
      examId: 'demo-thptqg-01',
      uid: 'demo-student-1',
      studentName: 'Trần Gia Bảo',
      studentCode: 'MC001',
      studentEmail: 'giabao@example.com',
      classIds: ['class-12a1'],
      className: 'Lớp 12A1',
      examTitle: practiceExams[0].title,
      examCode: '01',
      examType: 'thptqg',
      targetGrade: 12,
      practiceMode: 'full',
      sectionKey: 'all',
      attemptNo: 1,
      status: 'submitted',
      startedAt: nowMs - 86400000 - 1800000,
      submittedAt: nowMs - 86400000,
      activityAt: nowMs - 86400000,
      timeSpentSeconds: 920,
      score: 3,
      maxScore: 3,
      scorePct: 100,
      fullscreenExitCount: 0,
      submissionReason: 'manual'
    }
  ];

  const enrollments = [
    {
      id: 'demo-enr-1',
      version: 1,
      uid: 'demo-pending-1',
      applicantRole: 'student',
      fullName: 'Nguyễn Hoàng Anh',
      dateOfBirth: `${startYear - 17}-05-14`,
      schoolYearId: currentYearId,
      studentPhone: '0900 000 301',
      schoolName: 'THPT Nguyễn Du',
      classId: 'class-12a1',
      className: 'Lớp 12A1',
      parentName: 'Nguyễn Văn Minh',
      parentPhone: '0900 000 302',
      parentRelation: 'father',
      studyStatus: 'Học sinh mới đăng ký bồi dưỡng',
      referral: 'Website Trung tâm bồi dưỡng năng khiếu',
      status: 'pending',
      createdAt: nowMs - 7200000,
      photoUrl: ''
    }
  ];

  return {
    createdAt: nowMs,
    todayIso,
    years,
    classes,
    users,
    memberships,
    parentLinks,
    notices,
    noticeReads: {},
    assignments,
    assignmentReviews,
    submissions: [],
    attendanceRows,
    sessionsByClass,
    forumPosts,
    forumComments,
    practiceExams,
    practiceHistory,
    practiceAttempts: {},
    enrollments,
    classExams: [],
    questionBank: [],
    dataRequests: [
      {
        id: 'dr_demo0001',
        requestCode: formatRequestCode('dr_demo0001'),
        uid: 'demo-student-1',
        requesterName: 'Trần Gia Bảo',
        requesterEmail: 'giabao@example.com',
        requesterRole: 'Học sinh',
        studentCode: 'MC001',
        requestType: 'profile_correction',
        typeLabel: getDataRightsTypeSpec('profile_correction').label,
        shortTypeLabel: getDataRightsTypeSpec('profile_correction').shortLabel,
        slaDays: 10,
        slaLabel: '10 ngày',
        details: 'Cập nhật lại số điện thoại liên hệ của phụ huynh trong hồ sơ lớp 12A1.',
        status: 'pending',
        statusLabel: DATA_RIGHTS_STATUS_LABELS.pending,
        adminNote: '',
        resolvedBy: null,
        createdAt: nowMs - 86400000,
        updatedAt: nowMs - 86400000,
        resolvedAt: null
      }
    ]
  };
}

const DEMO_ROLE_PROFILES = {
  admin: {
    uid: 'demo-admin',
    email: 'admin@example.com',
    displayName: 'GV. Nguyễn Minh Anh',
    roles: ['admin', 'teacher', 'assistant', 'student', 'parent']
  },
  teacher: {
    uid: 'demo-admin',
    email: 'admin@example.com',
    displayName: 'GV. Nguyễn Minh Anh',
    roles: ['teacher', 'admin']
  },
  student: {
    uid: 'demo-student-1',
    email: 'giabao@example.com',
    displayName: 'Trần Gia Bảo',
    roles: ['student']
  },
  parent: {
    uid: 'demo-parent-1',
    email: 'phuhuynh@example.com',
    displayName: 'Phụ huynh Trần Văn Hùng',
    roles: ['parent']
  }
};

export function createDemoStore({ storage = null, now = () => Date.now() } = {}) {
  const store = resolveStorage(storage);
  const authListeners = new Set();

  function loadState() {
    try {
      const raw = store.getItem(DEMO_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.classes) && Array.isArray(parsed.users)) {
          return parsed;
        }
      }
    } catch {}
    const initial = createInitialDemoState(now());
    saveState(initial);
    return initial;
  }

  function saveState(nextState) {
    try {
      store.setItem(DEMO_STATE_KEY, JSON.stringify(nextState));
    } catch {}
  }

  function readSession() {
    try {
      const raw = store.getItem(DEMO_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.uid && parsed.role) return parsed;
    } catch {}
    return null;
  }

  function writeSession(sess) {
    try {
      if (sess) store.setItem(DEMO_SESSION_KEY, JSON.stringify(sess));
      else store.removeItem(DEMO_SESSION_KEY);
    } catch {}
  }

  let state = loadState();
  let demoSession = readSession();

  function getActiveUserRecord() {
    if (!demoSession) return null;
    const found = state.users.find(u => u.uid === demoSession.uid);
    if (found) return found;
    return state.users[0];
  }

  function makeCurrentUser() {
    const u = getActiveUserRecord();
    if (!u) return null;
    return {
      uid: u.uid,
      email: u.email,
      displayName: u.display_name,
      emailVerified: true,
      providerData: [{ providerId: 'password', email: u.email }],
      getIdToken: async () => `demo-id-token-${u.uid}`
    };
  }

  function notifyAuthListeners() {
    const user = makeCurrentUser();
    for (const cb of authListeners) {
      try { cb(user); } catch {}
    }
  }

  const auth = {
    get currentUser() {
      return makeCurrentUser();
    },
    async authStateReady() {
      return undefined;
    }
  };

  function signInDemo(role = 'admin') {
    const profile = DEMO_ROLE_PROFILES[role] || DEMO_ROLE_PROFILES.admin;
    demoSession = {
      uid: profile.uid,
      role: DEMO_ROLE_PROFILES[role] ? role : 'admin',
      token: 'demo-session-' + 'x'.repeat(30),
      expiresAt: now() + 7 * 86400000
    };
    writeSession(demoSession);
    notifyAuthListeners();
    return { user: makeCurrentUser(), session: { ...demoSession } };
  }

  function signOutDemo() {
    demoSession = null;
    writeSession(null);
    notifyAuthListeners();
  }

  function reset() {
    state = createInitialDemoState(now());
    saveState(state);
    return state;
  }

  function parseBody(rawBody) {
    if (!rawBody) return {};
    if (typeof rawBody === 'string') {
      try { return JSON.parse(rawBody); } catch { return {}; }
    }
    if (typeof FormData !== 'undefined' && rawBody instanceof FormData) {
      const out = {};
      for (const [k, v] of rawBody.entries()) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
    return typeof rawBody === 'object' ? rawBody : {};
  }

  function viewerPayload(u) {
    const myMemberships = state.memberships
      .filter(m => m.uid === u.uid && m.status === 'active')
      .map(m => ({ class_id: m.class_id, member_role: m.member_role }));
    const myLinks = state.parentLinks
      .filter(l => l.parent_uid === u.uid && l.status === 'active')
      .map(l => l.student_uid);
    const childMemberships = state.memberships
      .filter(m => myLinks.includes(m.uid) && m.member_role === 'student' && m.status === 'active')
      .map(m => ({ class_id: m.class_id, uid: m.uid }));
    return {
      uid: u.uid,
      name: u.display_name,
      email: u.email,
      roles: u.roles,
      memberships: myMemberships,
      childMemberships
    };
  }

  function jsonReply(data, status = 200) {
    return { ok: status >= 200 && status < 300, status, data };
  }

  async function request(rawPath, { method = 'GET', body, blob = false } = {}) {
    state = loadState();
    const url = new URL(rawPath, 'https://demo.local');
    const pathname = url.pathname;
    const reqBody = parseBody(body);
    const nowTs = now();

    if (pathname === '/api/health') {
      return jsonReply({ ok: true, ready: true, mode: 'demo' });
    }
    if (pathname === '/api/telemetry/heartbeat') {
      return jsonReply({ ok: true, sessionExpiresAt: nowTs + 7 * 86400000 });
    }
    if (pathname === '/api/auth/logout') {
      return jsonReply({ ok: true });
    }

    const activeUser = getActiveUserRecord() || state.users[0];
    const openClasses = state.classes.filter(c => !c.archived);

    if (pathname === '/api/bootstrap') {
      return jsonReply({
        accountStatus: 'active',
        me: viewerPayload(activeUser),
        classes: openClasses,
        overview: { assignments: state.assignments, notices: state.notices }
      });
    }

    if (pathname === '/api/me') {
      return jsonReply(viewerPayload(activeUser));
    }

    if (pathname === '/api/profile') {
      if (method === 'POST') {
        const nextName = typeof reqBody.name === 'string' ? reqBody.name.trim() : '';
        if (!nextName || nextName.length > 160) {
          return jsonReply({ error: 'Vui lòng nhập họ và tên hiển thị hợp lệ (tối đa 160 ký tự).' }, 400);
        }
        const nextPhone = typeof reqBody.phone === 'string' ? reqBody.phone.trim() : '';
        if (nextPhone && !/^[0-9+() -]{8,30}$/.test(nextPhone)) {
          return jsonReply({ error: 'Số điện thoại liên hệ không hợp lệ.' }, 400);
        }
        activeUser.display_name = nextName;
        activeUser.contact_phone = nextPhone;
        saveState(state);
        return jsonReply({ ok: true, display_name: activeUser.display_name, contact_phone: activeUser.contact_phone });
      }
      const roles = Array.isArray(activeUser.roles) ? activeUser.roles : [];
      const isStaff = roles.some(r => ['admin', 'teacher', 'assistant'].includes(r));
      const isParent = !isStaff && roles.includes('parent');
      const isStudent = !isStaff && roles.includes('student');
      const linkedIds = state.parentLinks.filter(l => l.parent_uid === activeUser.uid && l.status === 'active').map(l => l.student_uid);
      return jsonReply({
        display_name: activeUser.display_name,
        contact_phone: activeUser.contact_phone || '',
        student_code: !isStaff && (isStudent || isParent) ? (activeUser.student_code || 'MC001') : null,
        own_student_code: isStudent ? (activeUser.student_code || 'MC001') : null,
        email: activeUser.email,
        status: activeUser.status || 'active',
        roles: activeUser.roles,
        created_at: new Date(state.createdAt).toISOString(),
        linked_students: isParent
          ? state.users.filter(u => linkedIds.includes(u.uid)).map(u => ({
              uid: u.uid,
              display_name: u.display_name,
              student_code: u.student_code || 'MC001',
              class_ids: state.memberships.filter(m => m.uid === u.uid && m.status === 'active').map(m => m.class_id)
            }))
          : [],
        linked_parents: isStudent
          ? state.users
              .filter(u => state.parentLinks.some(l => l.parent_uid === u.uid && l.student_uid === activeUser.uid && l.status === 'active'))
              .map(u => ({ uid: u.uid, display_name: u.display_name, contact_phone: u.contact_phone || '', email: u.email }))
          : []
      });
    }

    if (pathname === '/api/overview') {
      const reqRole = url.searchParams.get('role') || activeUser.roles[0] || 'admin';
      const effectiveRole = ['admin', 'teacher', 'assistant', 'student', 'parent'].includes(reqRole) ? reqRole : 'admin';
      const isStaff = ['admin', 'teacher', 'assistant'].includes(effectiveRole);
      if (isStaff) {
        const assignmentStats = {};
        for (const a of state.assignments) {
          const revList = state.assignmentReviews.filter(r => r.assignment_id === a.id);
          const sum = summarizeAssignmentReviews(revList, 12);
          assignmentStats[a.id] = {
            submittedCount: sum.reviewedCount,
            ungradedCount: Math.max(0, 12 - sum.reviewedCount),
            expectedStudents: 12,
            ...sum
          };
        }
        const classHealth = openClasses.map((c, idx) => ({
          classId: c.id,
          className: c.name,
          studentCount: 12 + idx * 2,
          attendanceRatePct: 92 + (idx % 6),
          attendanceTotal: 24,
          attendanceAbsent: idx % 2,
          lessonWithFilesCount: (state.sessionsByClass[c.id] || []).length,
          openAssignmentsCount: state.assignments.filter(a => a.class_id === c.id && a.status === 'published').length,
          ungradedCount: idx === 4 ? 1 : 0,
          unansweredForumCount: state.forumPosts.filter(p => p.class_id === c.id && !p.resolved).length
        }));
        return jsonReply({
          assignments: state.assignments,
          notices: state.notices,
          dashboard: {
            role: effectiveRole,
            mode: 'staff',
            generatedAt: nowTs,
            canReviewEnrollments: effectiveRole === 'admin' || effectiveRole === 'teacher',
            canCheckPractice: true,
            kpis: {
              activeStudents: state.users.filter(u => u.roles.includes('student') && u.status === 'active').length,
              classCount: openClasses.length,
              attendance30d: { ratePct: 94, present: 45, late: 3, absent: 1, excused: 1, total: 50 },
              ungradedCount: 1,
              openAssignmentsCount: state.assignments.filter(a => a.status === 'published').length,
              pendingEnrollmentsCount: state.enrollments.filter(e => ['pending', 'needs_revision'].includes(e.status)).length,
              openQuestionReportsCount: 0,
              unansweredForumCount: state.forumPosts.filter(p => !p.resolved).length,
              practice7d: { count: state.practiceHistory.length, avgScore10: 9.2 }
            },
            actionQueue: [
              ...state.enrollments.filter(e => e.status === 'pending').map(e => ({
                type: 'enrollment',
                id: e.id,
                title: e.fullName,
                subtitle: `${e.className} · Học sinh mới`,
                badge: 'Chờ duyệt',
                timestamp: e.createdAt,
                target: { page: 'enrollments' }
              })),
              ...state.forumPosts.filter(p => !p.resolved).slice(0, 2).map(p => ({
                type: 'forum',
                id: p.id,
                title: p.title,
                subtitle: `${p.author_name} đang chờ giải đáp`,
                badge: 'Chưa trả lời',
                timestamp: p.created_at,
                target: { classId: p.class_id || openClasses[0]?.id, tab: 'forum', subPage: p.id }
              }))
            ],
            assignmentStats,
            classHealth,
            recentActivity: state.notices.slice(0, 3).map(n => ({
              type: 'notice',
              id: n.id,
              title: n.title,
              subtitle: n.author_name || 'Ban Quản trị',
              statusLabel: 'Thông báo mới',
              timestamp: n.created_at,
              target: { classId: n.class_id || openClasses[0]?.id, tab: 'notices' }
            }))
          }
        });
      }

      const targetStuUid = effectiveRole === 'parent' ? 'demo-student-1' : activeUser.uid;
      const assignmentStatus = {};
      for (const a of state.assignments) {
        const rev = state.assignmentReviews.find(r => r.assignment_id === a.id && r.student_uid === targetStuUid);
        assignmentStatus[a.id] = {
          status: rev ? 'graded' : 'pending',
          storedAt: rev?.updated_at || null,
          feedbackPreview: rev?.note || '',
          ...(rev ? { reviewStatus: rev.completion_status, reviewNote: rev.note, reviewedAt: rev.updated_at } : {}),
          ...(effectiveRole === 'parent' ? { studentName: 'Trần Gia Bảo' } : {})
        };
      }
      return jsonReply({
        assignments: state.assignments,
        notices: state.notices,
        dashboard: {
          role: effectiveRole,
          mode: effectiveRole,
          generatedAt: nowTs,
          ...(effectiveRole === 'parent'
            ? { children: [{ uid: 'demo-student-1', name: 'Trần Gia Bảo', studentCode: 'MC001', classIds: ['class-12a1'], classNames: ['Toán 12A1'] }] }
            : {}),
          kpis: {
            attendance: { ratePct: 95, present: 18, late: 1, absent: 0, excused: 1, total: 20 },
            homework: { totalOpen: state.assignments.length, submittedOpen: 1, pendingOpen: Math.max(0, state.assignments.length - 1), gradedTotal: 1 },
            practice: { attemptCount: state.practiceHistory.length, avgScore10: 9.2, latestScore: state.practiceHistory[0]?.score ?? 3, latestMaxScore: state.practiceHistory[0]?.maxScore ?? 3, latestExamTitle: state.practiceExams[0]?.title || '' },
            materials: { lessonsWithFilesCount: 5, latestLessonTitle: 'Buổi 1: Ôn tập nền tảng & Phương pháp giải nhanh', latestSessionNumber: 1, latestClassId: 'class-12a1' },
            ...(effectiveRole !== 'parent' ? { forum: { recentCount: state.forumPosts.length, openCount: state.forumPosts.filter(p => !p.resolved).length, myPostsCount: 1, myAnsweredCount: 1 } } : {}),
            gradedCount: 1
          },
          assignmentStatus,
          recentLessons: [{
            lessonId: 'demo-lesson-class-12a1-1',
            classId: 'class-12a1',
            className: 'Toán 12A1',
            title: 'Buổi 1: Ôn tập nền tảng & Phương pháp giải nhanh',
            sessionNumber: 1,
            videoCount: 0,
            docCount: 1,
            latestFileAt: nowTs - 7200000
          }],
          recentFeedback: state.assignmentReviews.slice(0, 2).map(r => ({
            assignmentId: r.assignment_id,
            classId: r.class_id,
            className: 'Toán 12A1',
            assignmentTitle: state.assignments.find(a => a.id === r.assignment_id)?.title || 'Bài tập',
            sessionNumber: 1,
            feedbackPreview: r.note,
            storedAt: r.updated_at,
            ...(effectiveRole === 'parent' ? { studentName: 'Trần Gia Bảo' } : {})
          })),
          recentPractice: state.practiceHistory.slice(0, 3),
          recentAttendance: state.attendanceRows.filter(r => r.student_uid === targetStuUid).map(r => ({
            lessonDate: r.lesson_date,
            classId: r.class_id,
            className: state.classes.find(c => c.id === r.class_id)?.name || 'Toán 12A1',
            status: r.status,
            note: r.note,
            ...(effectiveRole === 'parent' ? { studentName: 'Trần Gia Bảo' } : {})
          })),
          ...(effectiveRole !== 'parent' ? {
            recentForumPosts: state.forumPosts.slice(0, 4).map(p => ({
              postId: p.id,
              classId: p.class_id || 'class-12a1',
              className: 'Toán 12A1',
              title: p.title,
              authorName: p.author_name,
              isMine: p.author_uid === activeUser.uid,
              category: p.category,
              sessionNumber: p.session_number,
              resolved: p.resolved,
              pinned: p.pinned,
              commentCount: (state.forumComments[p.id] || []).length,
              createdAt: p.created_at,
              latestActivityAt: p.created_at,
              target: { classId: p.class_id || 'class-12a1', tab: 'forum', subPage: p.id }
            }))
          } : {})
        }
      });
    }

    if (pathname === '/api/classes') {
      return jsonReply({ items: openClasses });
    }

    if (pathname === '/api/classes/cohorts') {
      if (method === 'POST') {
        if (reqBody.action === 'create_class') {
          const name = String(reqBody.name || '').trim() || 'Lớp Toán mới';
          const id = 'class-' + nowTs;
          const item = {
            id,
            name,
            schoolYearId: reqBody.schoolYearId || state.years[0]?.id,
            school_year_id: reqBody.schoolYearId || state.years[0]?.id,
            schedule: (Array.isArray(reqBody.scheduleSlots) && reqBody.scheduleSlots.length ? scheduleText(reqBody.scheduleSlots) : '') || 'Chưa cập nhật',
            schedule_slots: reqBody.scheduleSlots || [],
            reminders_enabled: reqBody.remindersEnabled ?? true
          };
          state.classes.push(item);
          state.sessionsByClass[id] = [];
          saveState(state);
          return jsonReply({ ok: true, item }, 201);
        }
        if (reqBody.action === 'restore_class') {
          const c = state.classes.find(x => x.id === reqBody.classId);
          if (c) c.archived = false;
          saveState(state);
          return jsonReply({ ok: true });
        }
        if (reqBody.action === 'delete_archived_class') {
          state.classes = state.classes.filter(x => x.id !== reqBody.classId);
          saveState(state);
          return jsonReply({ ok: true });
        }
        return jsonReply({ ok: true });
      }
      return jsonReply({
        years: state.years,
        activeClasses: openClasses,
        archivedClasses: state.classes.filter(c => c.archived)
      });
    }

    if (pathname === '/api/practice/rooms') {
      const attemptsByExam = {};
      for (const ex of state.practiceExams) {
        const list = state.practiceHistory.filter(h => h.examId === ex.id);
        if (list.length) attemptsByExam[ex.id] = list;
      }
      return jsonReply({
        access: {
          allowed: true,
          canManage: true,
          canViewClassResults: true,
          unlockedTracks: ['thptqg', 'hsa', 'tsa']
        },
        exams: state.practiceExams,
        attemptsByExam
      });
    }

    if (pathname === '/api/practice/proctoring-logs' || pathname === '/api/admin/operations/practice-proctoring') {
      return jsonReply({ items: [], total: 0, page: 1, pageSize: 20 });
    }
    if (pathname === '/api/admin/operations/practice-history') {
      return jsonReply({ items: state.practiceHistory, total: state.practiceHistory.length });
    }
    if (pathname === '/api/admin/practice/reports') {
      return jsonReply({ items: [] });
    }
    if (pathname === '/api/practice/report-error' && method === 'POST') {
      return jsonReply({ ok: true });
    }

    const practiceAttemptMatch = /^\/api\/practice\/exams\/([^/]+)\/attempts\/([^/]+)$/.exec(pathname);
    if (practiceAttemptMatch && method === 'GET') {
      const [, examId, attemptId] = practiceAttemptMatch;
      const ex = state.practiceExams.find(e => e.id === examId) || state.practiceExams[0];
      const qs = buildPracticeQuestions(ex.examType);
      const saved = state.practiceAttempts[attemptId] || state.practiceHistory.find(h => h.attemptId === attemptId);
      const responses = saved?.responses || {};
      const graded = practiceEngine.grade(qs, responses);
      return jsonReply({
        examId: ex.id,
        attemptId,
        examType: ex.examType,
        examTitle: ex.title,
        status: 'submitted',
        submittedAt: saved?.submittedAt ?? nowTs,
        score: saved?.score ?? graded.score,
        max: saved?.maxScore ?? graded.max,
        timeSpentSeconds: saved?.timeSpentSeconds ?? 120,
        fullscreenExitCount: 0,
        submissionReason: 'manual',
        questions: qs,
        responses,
        results: graded.results,
        sectionSummary: [{ section: ex.examType === 'thptqg' ? 'all' : 'part_1', total: qs.length, earned: graded.score, max: graded.max }],
        history: state.practiceHistory.filter(h => h.examId === ex.id),
        distribution: [
          { label: '0 - 20%', count: 0 },
          { label: '20 - 40%', count: 1 },
          { label: '40 - 60%', count: 2 },
          { label: '60 - 80%', count: 3 },
          { label: '80 - 100%', count: 4 }
        ]
      });
    }

    const proctorMatch = /^\/api\/practice\/attempts\/([^/]+)\/proctor-event$/.exec(pathname);
    if (proctorMatch && method === 'POST') {
      return jsonReply({ ok: true, eventType: reqBody.eventType || 'fullscreen_enter', warningCount: 0, maxWarnings: 3, shouldAutoSubmit: false });
    }

    const examActionMatch = /^\/api\/exams\/([^/]+)\/(start|draft|section|submit)$/.exec(pathname);
    if (examActionMatch && method === 'POST') {
      const [, examId, action] = examActionMatch;
      const ex = state.practiceExams.find(e => e.id === examId) || state.practiceExams[0];
      const qs = buildPracticeQuestions(ex.examType);
      const cur = reqBody.sectionKey && reqBody.sectionKey !== 'all' ? reqBody.sectionKey : (ex.examType === 'thptqg' ? 'all' : 'part_1');
      if (action === 'draft') {
        return jsonReply({ ok: true, serverNow: nowTs });
      }
      if (action === 'submit' || (action === 'section' && reqBody.action === 'submit_section')) {
        const attemptId = reqBody.attemptId || `demo-att-${nowTs}`;
        const responses = reqBody.responses || {};
        const graded = practiceEngine.grade(qs, responses);
        const record = {
          attemptId,
          examId: ex.id,
          uid: activeUser.uid,
          studentName: activeUser.display_name,
          studentCode: activeUser.student_code || 'MC001',
          studentEmail: activeUser.email,
          classIds: ['class-12a1'],
          className: 'Lớp 12A1',
          examTitle: ex.title,
          examCode: ex.examCode || '01',
          examType: ex.examType,
          targetGrade: ex.targetGrade || 12,
          practiceMode: 'full',
          sectionKey: cur,
          attemptNo: state.practiceHistory.filter(h => h.examId === ex.id).length + 1,
          status: 'submitted',
          startedAt: nowTs - 120000,
          submittedAt: nowTs,
          activityAt: nowTs,
          timeSpentSeconds: Number(reqBody.timeSpentSeconds) || 120,
          score: graded.score,
          maxScore: graded.max,
          scorePct: graded.max ? Math.round((graded.score / graded.max) * 1000) / 10 : 0,
          fullscreenExitCount: 0,
          submissionReason: 'manual',
          responses
        };
        state.practiceAttempts[attemptId] = record;
        state.practiceHistory.unshift(record);
        saveState(state);
        return jsonReply({
          completedAllSections: true,
          status: 'submitted',
          examId: ex.id,
          attemptId,
          examType: ex.examType,
          examTitle: ex.title,
          score: graded.score,
          max: graded.max,
          timeSpentSeconds: record.timeSpentSeconds,
          fullscreenExitCount: 0,
          submissionReason: 'manual',
          questions: qs,
          responses,
          results: graded.results,
          sectionSummary: [{ section: cur, total: qs.length, earned: graded.score, max: graded.max }]
        });
      }
      const attemptId = `demo-att-${nowTs}-${Math.random().toString(36).slice(2, 6)}`;
      return jsonReply({
        examId: ex.id,
        attemptId,
        examType: ex.examType,
        examTitle: ex.title,
        activeDeviceToken: 'demo-device',
        currentSection: cur,
        serverNow: nowTs,
        deadlineAt: nowTs + (ex.durationMinutes || 60) * 60000,
        questions: qs,
        responses: {},
        sections: [{ key: cur, label: 'Phần 1', durationMinutes: ex.durationMinutes || 60 }]
      });
    }

    if (/^\/api\/practice\/exams\/([^/]+)\/solutions/.test(pathname)) {
      if (blob) {
        const bytes = buildSamplePdfBytes('Loi giai de luyen mau');
        return jsonReply(new Blob([bytes], { type: 'application/pdf' }));
      }
      const id = pathname.split('/')[4];
      const ex = state.practiceExams.find(e => e.id === id) || state.practiceExams[0];
      return jsonReply({
        exam: ex,
        solution: {
          examId: ex.id,
          topic: 'Chuyên đề Toán tổng hợp',
          solutionNote: 'Lời giải mẫu kèm phương pháp giải nhanh.',
          date: state.todayIso,
          formattedDate: formatViDate(state.todayIso),
          videos: [],
          files: [{ id: 'demo-sol-doc-1', fileKind: 'document', name: 'Huong_dan_giai_chi_tiet.pdf', content_type: 'application/pdf', file_size: 24500, created_at: nowTs }],
          examFiles: []
        }
      });
    }

    // Notices drafts / publish / reads / edit
    if (pathname === '/api/notices/drafts' && method === 'POST') {
      const id = reqBody.id || `demo-notice-${nowTs}`;
      state.notices.unshift({
        id,
        class_id: reqBody.scope === 'class' ? reqBody.classId : null,
        scope: reqBody.scope || 'class',
        title: reqBody.title || 'Thông báo mới',
        body: reqBody.body || '',
        created_at: nowTs,
        author_name: activeUser.display_name,
        read_count: 0,
        media: []
      });
      saveState(state);
      return jsonReply({ id, status: 'published', notifiedCount: 2 }, 201);
    }
    const noticePubMatch = /^\/api\/notices\/([^/]+)\/publish$/.exec(pathname);
    if (noticePubMatch && method === 'POST') {
      return jsonReply({ ok: true, id: noticePubMatch[1], notificationStatus: 'queued', notifiedCount: 2 });
    }
    const noticeEditMatch = /^\/api\/notices\/([^/]+)\/(edit|delete)$/.exec(pathname);
    if (noticeEditMatch && method === 'POST') {
      const [, nid, act] = noticeEditMatch;
      if (act === 'delete') {
        state.notices = state.notices.filter(n => n.id !== nid);
      } else {
        const n = state.notices.find(x => x.id === nid);
        if (n) {
          if (reqBody.title !== undefined) n.title = reqBody.title;
          if (reqBody.body !== undefined) n.body = reqBody.body;
        }
      }
      saveState(state);
      return jsonReply({ ok: true });
    }
    const noticeReadsMatch = /^\/api\/notices\/([^/]+)\/reads$/.exec(pathname);
    if (noticeReadsMatch) {
      const nid = noticeReadsMatch[1];
      if (method === 'POST') {
        state.noticeReads[nid] = [...new Set([...(state.noticeReads[nid] || []), activeUser.uid])];
        const n = state.notices.find(x => x.id === nid);
        if (n) n.read_count = state.noticeReads[nid].length;
        saveState(state);
        return jsonReply({ ok: true, readCount: state.noticeReads[nid].length });
      }
      const seenUids = state.noticeReads[nid] || ['demo-student-1'];
      const seen = seenUids.map(uid => {
        const u = state.users.find(x => x.uid === uid);
        return { uid, name: u?.display_name || uid, studentCode: u?.student_code || '', roleLabel: 'Học sinh', readAt: nowTs - 120000 };
      });
      const unseenStudents = state.users
        .filter(u => u.roles.includes('student') && !seenUids.includes(u.uid))
        .map(u => ({ uid: u.uid, name: u.display_name, studentCode: u.student_code || '' }));
      return jsonReply({
        summary: { student_seen: seen.length, total_students: seen.length + unseenStudents.length, parent_seen: 0, other_seen: 0, total_seen: seen.length },
        seen,
        unseenStudents
      });
    }

    // Class workspace & sub-routes
    const classMatch = /^\/api\/classes\/([^/]+)(\/.*)?$/.exec(pathname);
    if (classMatch) {
      const classId = decodeURIComponent(classMatch[1]);
      const subPath = classMatch[2] || '';
      const targetClass = state.classes.find(c => c.id === classId) || openClasses[0];
      if (!targetClass) return jsonReply({ error: 'Không tìm thấy lớp học.' }, 404);

      if (subPath === '/workspace' && method === 'GET') {
        const classMembers = state.memberships
          .filter(m => m.class_id === classId && m.status === 'active')
          .map(m => {
            const u = state.users.find(x => x.uid === m.uid);
            return { ...m, name: u?.display_name || m.uid, ...(m.member_role === 'student' ? { student_code: u?.student_code || 'MC001' } : {}) };
          });
        if (!classMembers.some(m => m.member_role === 'student')) {
          classMembers.push({ uid: 'demo-student-1', class_id: classId, member_role: 'student', status: 'active', name: 'Trần Gia Bảo', student_code: 'MC001' });
        }
        const decoratedAssignments = state.assignments
          .filter(a => !a.class_id || a.class_id === classId)
          .map(a => {
            const dec = decodeAssignmentSessionInstructions(a.instructions || '');
            return { ...a, notified_at: Number(a.notified_at) || dec.notifiedAt || null };
          });
        return jsonReply({
          class: targetClass,
          assignments: decoratedAssignments,
          assignmentReviews: state.assignmentReviews.filter(r => !r.class_id || r.class_id === classId),
          people: classMembers.map(m => ({ uid: m.uid, display_name: m.name, student_code: m.student_code || '' })),
          exams: state.classExams.filter(e => e.class_id === classId),
          submissions: state.submissions.filter(s => s.class_id === classId),
          notices: state.notices.filter(n => n.scope === 'all' || n.class_id === classId),
          viewerContext: viewerPayload(activeUser),
          materials: [],
          materialsHasMore: false,
          lessonsEnabled: true,
          lessonsLinkPreview: true,
          attendance: state.attendanceRows.filter(a => a.class_id === classId),
          messages: [],
          members: classMembers,
          contacts: classMembers.map(m => ({ uid: m.uid, display_name: m.name })),
          attempts: state.practiceHistory,
          permissions: { schedule: true, assignments: true, practice: true, attendance: true, materials: true, notices: true, messages: true, student: true }
        });
      }

      if (subPath === '/sessions') {
        state.sessionsByClass[classId] ??= [];
        const list = state.sessionsByClass[classId];
        if (method === 'POST') {
          const action = String(reqBody.action || '').toLowerCase();
          const num = Number(reqBody.sessionNumber) || (list.length + 1);
          if (action === 'delete_session') {
            state.sessionsByClass[classId] = list.filter(s => s.sessionNumber !== num);
            saveState(state);
            return jsonReply({ ok: true, deletedSessionNumber: num, sessions: state.sessionsByClass[classId] });
          }
          let target = list.find(s => s.sessionNumber === num);
          if (!target) {
            target = {
              sessionNumber: num,
              title: `Buổi ${num}`,
              lessonName: '',
              cleanTopic: '',
              date: state.todayIso,
              sessionDate: state.todayIso,
              start: '18:15',
              end: '20:15',
              lessonId: `demo-lesson-${classId}-${num}`,
              explicit: true,
              persisted: true,
              driveSynced: true,
              videos: [],
              files: [],
              homeworkFiles: []
            };
            list.push(target);
            list.sort((a, b) => a.sessionNumber - b.sessionNumber);
          }
          if (typeof reqBody.lessonName === 'string' && reqBody.lessonName.trim()) {
            target.lessonName = reqBody.lessonName.trim();
            target.title = `Buổi ${num}: ${target.lessonName}`;
          }
          if (typeof reqBody.cleanTopic === 'string') target.cleanTopic = reqBody.cleanTopic.trim();
          if (reqBody.date) { target.date = reqBody.date; target.sessionDate = reqBody.date; }
          if (reqBody.start) target.start = reqBody.start;
          if (reqBody.end) target.end = reqBody.end;
          target.formattedDate = formatViSessionDate(target.date, target.start, target.end);
          saveState(state);
          return jsonReply({ ok: true, session: target, sessions: list }, action === 'add_session' ? 201 : 200);
        }
        return jsonReply({
          sessions: list,
          schoolYearStartsOn: state.years[0]?.starts_on || `${new Date(nowTs).getFullYear()}-09-01`,
          unmatchedLessons: [],
          driveAvailable: true,
          scheduleSlots: targetClass.schedule_slots || [],
          scheduleText: targetClass.schedule || ''
        });
      }

      if (subPath === '/schedule' && method === 'POST') {
        if (Array.isArray(reqBody.scheduleSlots)) {
          targetClass.schedule_slots = reqBody.scheduleSlots;
          try { targetClass.schedule = scheduleText(reqBody.scheduleSlots) || targetClass.schedule; } catch {}
        }
        if (typeof reqBody.remindersEnabled === 'boolean') targetClass.reminders_enabled = reqBody.remindersEnabled;
        saveState(state);
        return jsonReply({ ok: true });
      }

      if (subPath === '/attendance') {
        if (method === 'POST') {
          const rowId = `${classId}_${reqBody.studentUid}_${reqBody.date}`;
          const row = {
            id: rowId,
            class_id: classId,
            student_uid: reqBody.studentUid,
            lesson_date: reqBody.date,
            status: reqBody.status || 'present',
            note: reqBody.note || '',
            updated_at: nowTs
          };
          const idx = state.attendanceRows.findIndex(r => r.id === rowId);
          if (idx === -1) state.attendanceRows.push(row);
          else state.attendanceRows[idx] = row;
          saveState(state);
          return jsonReply({ ok: true, item: row });
        }
        return jsonReply({ items: state.attendanceRows.filter(a => a.class_id === classId) });
      }

      if (subPath === '/forum') {
        if (method === 'POST') {
          const post = {
            id: `demo-post-${nowTs}`,
            class_id: classId,
            title: reqBody.title || 'Thảo luận Toán học',
            body: reqBody.body || '',
            author_uid: activeUser.uid,
            author_name: activeUser.display_name,
            author_role: activeUser.roles?.[0] || 'student',
            category: reqBody.category || 'general',
            session_number: normalizeForumSessionNumber(reqBody.sessionNumber),
            pinned: reqBody.pinned === '1' || reqBody.pinned === true,
            resolved: false,
            accepted_comment_id: null,
            locked: false,
            edited_at: null,
            has_file: false,
            created_at: nowTs
          };
          state.forumPosts.unshift(post);
          state.forumComments[post.id] = [];
          saveState(state);
          return jsonReply({ ok: true, id: post.id }, 201);
        }
        const list = state.forumPosts
          .filter(p => !p.class_id || p.class_id === classId)
          .map(p => {
            const replies = state.forumComments[p.id] || [];
            return {
              ...p,
              comment_count: replies.length,
              has_staff_reply: replies.some(c => ['admin', 'teacher', 'assistant'].includes(c.author_role)),
              latest_activity_at: Math.max(Number(p.created_at) || 0, ...replies.map(c => Number(c.created_at) || 0)),
              can_edit: true,
              can_delete: true,
              can_resolve: true,
              can_moderate: true
            };
          });
        return jsonReply({
          items: list,
          canWrite: true,
          canModerate: true,
          isStaff: true,
          stats: computeForumStats(list),
          nextCursor: null,
          hasMore: false
        });
      }

      if (subPath === '/notices' && method === 'POST') {
        const created = {
          id: `demo-notice-${nowTs}`,
          class_id: classId,
          scope: 'class',
          title: reqBody.title || 'Thông báo mới',
          body: reqBody.body || '',
          created_at: nowTs,
          author_name: activeUser.display_name,
          read_count: 0,
          media: []
        };
        state.notices.unshift(created);
        saveState(state);
        return jsonReply({ ok: true, id: created.id, notificationStatus: 'queued', notifiedCount: 2 }, 201);
      }

      if (subPath === '/assignments' && method === 'POST') {
        const created = {
          id: `demo-assign-${nowTs}`,
          class_id: classId,
          title: reqBody.title || 'Bài tập mới',
          status: 'published',
          instructions: reqBody.instructions || '',
          opens_at: Number(reqBody.opensAt) || nowTs,
          closes_at: Number(reqBody.closesAt) || (nowTs + 7 * 86400000),
          notified_at: null
        };
        state.assignments.unshift(created);
        saveState(state);
        return jsonReply({ ok: true, id: created.id }, 201);
      }

      const assignActMatch = /^\/assignments\/([^/]+)\/(notify|reviews)$/.exec(subPath);
      if (assignActMatch && method === 'POST') {
        const [, assignmentId, action] = assignActMatch;
        if (action === 'notify') {
          const target = state.assignments.find(a => a.id === assignmentId);
          if (target) target.notified_at = nowTs;
          saveState(state);
          return jsonReply({ ok: true, notificationStatus: 'sent', sent: 2, total: 2, notifiedAt: nowTs });
        }
        const items = Array.isArray(reqBody.reviews) ? reqBody.reviews : [];
        for (const item of items) {
          const stuUid = String(item?.studentUid || item?.student_uid || '').trim();
          const statusKey = normalizeHomeworkReviewStatus(item?.status || item?.completion_status);
          if (!stuUid || !statusKey) continue;
          const note = sanitizeHomeworkReviewNote(item?.note || '');
          const idx = state.assignmentReviews.findIndex(r => r.assignment_id === assignmentId && r.student_uid === stuUid);
          const row = {
            id: idx >= 0 ? state.assignmentReviews[idx].id : `demo-rev-${assignmentId}-${stuUid}`,
            assignment_id: assignmentId,
            class_id: classId,
            student_uid: stuUid,
            completion_status: statusKey,
            note,
            reviewed_by: activeUser.uid,
            updated_at: nowTs,
            notified_at: null
          };
          if (idx >= 0) state.assignmentReviews[idx] = row;
          else state.assignmentReviews.push(row);
        }
        saveState(state);
        return jsonReply({ ok: true, savedCount: items.length, reviews: state.assignmentReviews.filter(r => r.assignment_id === assignmentId) });
      }

      if (/^\/lessons\/[^/]+\/files\/[^/]+$/.test(subPath) && method === 'GET' && blob) {
        const bytes = buildSamplePdfBytes('Tai lieu buoi hoc mau');
        return jsonReply(new Blob([bytes], { type: 'application/pdf' }));
      }
      if (subPath === '/lessons' && method === 'GET') {
        return jsonReply({ items: (state.sessionsByClass[classId] || []).map(s => ({ id: s.lessonId, title: s.title, topic: s.cleanTopic, created_at: nowTs })), hasMore: false });
      }
      if (subPath === '/materials' || subPath === '/questions') {
        return jsonReply({ items: [], hasMore: false });
      }
      const editMatch = /^\/(notices|assignments|exams)\/([^/]+)$/.exec(subPath);
      if (editMatch && method === 'POST') {
        const [, kind, recId] = editMatch;
        const coll = kind === 'notices' ? state.notices : kind === 'assignments' ? state.assignments : state.classExams;
        const rec = coll.find(x => x.id === recId);
        if (rec) {
          if (reqBody.title !== undefined) rec.title = reqBody.title;
          if (reqBody.status !== undefined) rec.status = reqBody.status;
          if (reqBody.instructions !== undefined) rec.instructions = reqBody.instructions;
          if (reqBody.body !== undefined) rec.body = reqBody.body;
          saveState(state);
        }
        return jsonReply({ ok: true });
      }
    }

    // Forum detail / comments / actions
    const forumCommentsMatch = /^\/api\/forum\/posts\/([^/]+)\/comments$/.exec(pathname);
    if (forumCommentsMatch) {
      const postId = forumCommentsMatch[1];
      state.forumComments[postId] ??= [];
      if (method === 'POST') {
        const comment = {
          id: `demo-comment-${nowTs}`,
          post_id: postId,
          body: reqBody.body || '',
          author_uid: activeUser.uid,
          author_name: activeUser.display_name,
          author_role: activeUser.roles?.[0] || 'student',
          has_file: false,
          edited_at: null,
          created_at: nowTs
        };
        state.forumComments[postId].push(comment);
        saveState(state);
        return jsonReply({ ok: true, id: comment.id }, 201);
      }
      const post = state.forumPosts.find(p => p.id === postId);
      return jsonReply({
        items: state.forumComments[postId].map(c => ({
          ...c,
          is_author_op: Boolean(post && c.author_uid === post.author_uid),
          is_accepted: Boolean(post && post.accepted_comment_id === c.id),
          can_edit: true,
          can_delete: true
        })),
        canWrite: true,
        canModerate: true,
        nextCursor: null,
        hasMore: false
      });
    }

    const forumPostDetailMatch = /^\/api\/forum\/posts\/([^/]+)$/.exec(pathname);
    if (forumPostDetailMatch && method === 'GET') {
      const p = state.forumPosts.find(x => x.id === forumPostDetailMatch[1]);
      if (!p) return jsonReply({ error: 'Không tìm thấy bài viết.' }, 404);
      const replies = state.forumComments[p.id] || [];
      return jsonReply({
        post: {
          ...p,
          comment_count: replies.length,
          has_staff_reply: replies.some(c => ['admin', 'teacher', 'assistant'].includes(c.author_role)),
          latest_activity_at: Math.max(Number(p.created_at) || 0, ...replies.map(c => Number(c.created_at) || 0)),
          can_edit: true,
          can_delete: true,
          can_resolve: true,
          can_moderate: true
        },
        canWrite: true,
        canModerate: true,
        isStaff: true
      });
    }

    const forumPostActMatch = /^\/api\/forum\/posts\/([^/]+)\/(edit|moderate|delete)$/.exec(pathname);
    if (forumPostActMatch && method === 'POST') {
      const [, postId, act] = forumPostActMatch;
      if (act === 'delete') {
        state.forumPosts = state.forumPosts.filter(p => p.id !== postId);
        delete state.forumComments[postId];
      } else {
        const p = state.forumPosts.find(x => x.id === postId);
        if (p) {
          if (reqBody.title !== undefined) p.title = reqBody.title;
          if (reqBody.body !== undefined) p.body = reqBody.body;
          if (reqBody.pinned !== undefined) p.pinned = Boolean(reqBody.pinned);
          if (reqBody.locked !== undefined) p.locked = Boolean(reqBody.locked);
          if (reqBody.resolved !== undefined) p.resolved = Boolean(reqBody.resolved);
          if (reqBody.acceptedCommentId !== undefined) p.accepted_comment_id = reqBody.acceptedCommentId;
        }
      }
      saveState(state);
      return jsonReply({ ok: true });
    }

    // Admin routes
    if (pathname === '/api/admin/accounts') {
      if (method === 'POST') {
        const u = state.users.find(x => x.uid === reqBody.uid);
        if (u) {
          if (Array.isArray(reqBody.roles)) u.roles = [...new Set(reqBody.roles)];
          if (reqBody.status) u.status = reqBody.status;
          saveState(state);
        }
        return jsonReply({ ok: true });
      }
      return jsonReply({ items: state.users });
    }
    if (pathname === '/api/admin/years') {
      if (method === 'POST') {
        const id = `year-${nowTs}`;
        state.years.unshift({ id, name: reqBody.name, starts_on: reqBody.startsOn, ends_on: reqBody.endsOn });
        saveState(state);
        return jsonReply({ ok: true, id }, 201);
      }
      return jsonReply({ items: state.years });
    }
    if (pathname === '/api/admin/classes') {
      if (method === 'POST') {
        if (reqBody.id) {
          const c = state.classes.find(x => x.id === reqBody.id);
          if (c && reqBody.name) c.name = reqBody.name;
          saveState(state);
          return jsonReply({ ok: true });
        }
        const id = `class-${nowTs}`;
        state.classes.push({
          id,
          name: reqBody.name || 'Lớp mới',
          schoolYearId: reqBody.schoolYearId || state.years[0]?.id,
          school_year_id: reqBody.schoolYearId || state.years[0]?.id,
          schedule: 'Chưa cập nhật',
          schedule_slots: reqBody.scheduleSlots || []
        });
        saveState(state);
        return jsonReply({ ok: true, id }, 201);
      }
      return jsonReply({ items: openClasses });
    }
    if (pathname === '/api/admin/memberships') {
      if (method === 'POST') {
        const classIds = Array.isArray(reqBody.classIds) ? reqBody.classIds : [reqBody.classId];
        for (const cid of classIds.filter(Boolean)) {
          const entry = {
            class_id: cid,
            uid: reqBody.uid,
            member_role: reqBody.role,
            status: reqBody.status || 'active',
            permissions: Array.isArray(reqBody.permissions) ? reqBody.permissions : []
          };
          const idx = state.memberships.findIndex(m => m.class_id === cid && m.uid === entry.uid && m.member_role === entry.member_role);
          if (idx === -1) state.memberships.push(entry);
          else state.memberships[idx] = entry;
        }
        saveState(state);
        return jsonReply({ ok: true });
      }
      return jsonReply({ items: state.memberships });
    }
    if (pathname === '/api/admin/parent-links') {
      if (method === 'POST') {
        const link = { parent_uid: reqBody.parentUid, student_uid: reqBody.studentUid, status: reqBody.status || 'active' };
        const idx = state.parentLinks.findIndex(l => l.parent_uid === link.parent_uid && l.student_uid === link.student_uid);
        if (idx === -1) state.parentLinks.push(link);
        else state.parentLinks[idx] = link;
        saveState(state);
        return jsonReply({ ok: true });
      }
      return jsonReply({ items: state.parentLinks });
    }
    if (pathname === '/api/admin/enrollments' || pathname === '/api/admin/enrollments/students') {
      return jsonReply({ items: state.enrollments, classes: openClasses });
    }
    if (pathname === '/api/admin/enrollments/review' && method === 'POST') {
      const enr = state.enrollments.find(e => e.id === reqBody.id);
      if (enr) {
        enr.status = reqBody.decision === 'approve' ? 'approved' : reqBody.decision === 'request_revision' ? 'needs_revision' : 'rejected';
        if (reqBody.adminNotes !== undefined) enr.adminNotes = reqBody.adminNotes;
        saveState(state);
      }
      return jsonReply({ ok: true });
    }
    if (pathname === '/api/profile/export') {
      if (method !== 'GET') return jsonReply({ error: 'Method not allowed' }, 405);
      const user = getActiveUserRecord() || state.users[0];
      const uid = user.uid;
      const classById = new Map(state.classes.map(c => [c.id, c]));
      const myMemberships = state.memberships
        .filter(m => m.uid === uid)
        .map(m => {
          const cls = classById.get(m.class_id);
          return {
            classId: m.class_id,
            className: cls?.name || m.class_id,
            schoolYearId: cls?.school_year_id || null,
            memberRole: m.member_role,
            status: m.status || 'active'
          };
        });
      const linkedStudents = state.parentLinks
        .filter(l => l.parent_uid === uid)
        .map(l => {
          const kid = state.users.find(x => x.uid === l.student_uid);
          return {
            studentUid: l.student_uid,
            displayName: kid?.display_name || '',
            studentCode: kid?.student_code || null,
            status: l.status || 'active'
          };
        });
      const linkedParents = state.parentLinks
        .filter(l => l.student_uid === uid)
        .map(l => {
          const p = state.users.find(x => x.uid === l.parent_uid);
          return {
            parentUid: l.parent_uid,
            displayName: p?.display_name || '',
            email: p?.email || '',
            contactPhone: p?.contact_phone || '',
            status: l.status || 'active'
          };
        });
      const myDataReqs = (state.dataRequests || []).filter(r => r.uid === uid);
      return jsonReply({
        schema: 'mc.personal-data-export.v1',
        exportedAt: new Date(nowTs).toISOString(),
        system: 'Trung tâm bồi dưỡng năng khiếu',
        legalBasis: 'Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định số 356/2025/NĐ-CP',
        policyVersion: '1.2',
        account: {
          uid,
          displayName: user.display_name || '',
          email: user.email || '',
          contactPhone: user.contact_phone || '',
          studentCode: user.student_code || null,
          status: user.status || 'active',
          roles: Array.isArray(user.roles) ? user.roles : [],
          createdAt: state.createdAt || nowTs
        },
        enrollmentProfile: null,
        consentHistory: [
          {
            event: 'account_consent',
            policyVersion: '1.2',
            consentedAt: new Date(state.createdAt || nowTs).toISOString()
          }
        ],
        classMemberships: myMemberships,
        familyLinks: { linkedStudents, linkedParents },
        attendanceRecords: (state.attendanceRows || [])
          .filter(a => a.student_uid === uid)
          .map(a => ({
            classId: a.class_id,
            className: classById.get(a.class_id)?.name || a.class_id,
            lessonDate: a.lesson_date,
            status: a.status,
            note: a.note || '',
            updatedAt: a.updated_at || null
          })),
        homeworkReviews: (state.assignmentReviews || [])
          .filter(r => r.student_uid === uid)
          .map(r => ({
            assignmentId: r.assignment_id,
            classId: r.class_id || null,
            className: r.class_id ? (classById.get(r.class_id)?.name || r.class_id) : null,
            status: r.completion_status,
            note: r.note || '',
            updatedAt: r.updated_at || null
          })),
        practiceAttempts: (state.practiceHistory || [])
          .filter(p => p.uid === uid || !p.uid)
          .map(p => ({
            id: p.id,
            examId: p.exam_id || p.examId,
            submittedAt: p.submitted_at || p.submittedAt || null,
            score: p.score,
            maxScore: p.max_score ?? p.maxScore ?? 10,
            fullscreenExitCount: 0,
            submissionReason: 'manual'
          })),
        forumActivity: {
          posts: (state.forumPosts || [])
            .filter(p => p.author_uid === uid)
            .map(p => ({
              id: p.id,
              classId: p.class_id,
              className: classById.get(p.class_id)?.name || p.class_id,
              title: p.title,
              body: p.body,
              fileName: null,
              createdAt: p.created_at || null
            })),
          comments: Object.values(state.forumComments || {}).flat()
            .filter(c => c && c.author_uid === uid)
            .map(c => ({
              id: c.id,
              postId: c.post_id,
              body: c.body,
              fileName: null,
              createdAt: c.created_at || null
            }))
        },
        dataRightsRequests: myDataReqs
      });
    }

    if (pathname === '/api/profile/data-requests') {
      const user = getActiveUserRecord() || state.users[0];
      if (!Array.isArray(state.dataRequests)) state.dataRequests = [];
      if (method === 'GET') {
        const items = state.dataRequests
          .filter(r => r.uid === user.uid)
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return jsonReply({ items });
      }
      if (method !== 'POST') return jsonReply({ error: 'Method not allowed' }, 405);
      if (reqBody?.action === 'cancel') {
        const target = state.dataRequests.find(r => r.id === reqBody.requestId && r.uid === user.uid);
        if (!target) return jsonReply({ error: 'Không tìm thấy phiếu yêu cầu.' }, 404);
        if (target.status !== 'pending') return jsonReply({ error: 'Chỉ có thể hủy phiếu đang ở trạng thái chờ xử lý.' }, 409);
        target.status = 'cancelled';
        target.statusLabel = DATA_RIGHTS_STATUS_LABELS.cancelled;
        target.updatedAt = nowTs;
        target.resolvedAt = nowTs;
        saveState(state);
        return jsonReply({ ok: true, item: target });
      }
      const isAdminAcc = Array.isArray(user.roles) && user.roles.includes('admin');
      const validation = validateDataRightsInput({
        requestType: reqBody?.requestType,
        details: reqBody?.details,
        confirmImpact: reqBody?.confirmImpact === true,
        isAdminAccount: isAdminAcc
      });
      if (!validation.valid) return jsonReply({ error: validation.error }, 400);
      const dup = state.dataRequests.find(
        r => r.uid === user.uid && r.status === 'pending' && r.requestType === validation.requestType
      );
      if (dup) {
        return jsonReply(
          { error: `Bạn đang có phiếu ${dup.requestCode} cùng loại đang chờ Ban Quản trị xử lý.` },
          409
        );
      }
      const id = `dr_${nowTs.toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`;
      const roleLabels = { admin: 'Quản trị viên', teacher: 'Giáo viên', assistant: 'Trợ giảng', student: 'Học sinh', parent: 'Phụ huynh' };
      const record = {
        id,
        requestCode: formatRequestCode(id),
        uid: user.uid,
        requesterName: user.display_name || 'Thành viên',
        requesterEmail: user.email || '',
        requesterRole: (user.roles || []).map(r => roleLabels[r] || r).join(', ') || 'Thành viên',
        studentCode: user.student_code || null,
        requestType: validation.requestType,
        typeLabel: validation.spec.label,
        shortTypeLabel: validation.spec.shortLabel,
        slaDays: validation.spec.slaDays,
        slaLabel: validation.spec.slaLabel,
        details: validation.details,
        status: 'pending',
        statusLabel: DATA_RIGHTS_STATUS_LABELS.pending,
        adminNote: '',
        resolvedBy: null,
        createdAt: nowTs,
        updatedAt: nowTs,
        resolvedAt: null
      };
      state.dataRequests.unshift(record);
      saveState(state);
      return jsonReply({ ok: true, item: record, notifications: { userNotified: false, adminNotified: false } }, 201);
    }

    if (pathname === '/api/admin/data-requests') {
      const user = getActiveUserRecord() || state.users[0];
      if (!Array.isArray(user.roles) || !user.roles.includes('admin')) {
        return jsonReply({ error: 'Chỉ quản trị viên mới có quyền truy cập mục này.' }, 403);
      }
      if (!Array.isArray(state.dataRequests)) state.dataRequests = [];
      if (method === 'GET') {
        const items = [...state.dataRequests].sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return (b.createdAt || 0) - (a.createdAt || 0);
        });
        return jsonReply({ items });
      }
      if (method !== 'POST') return jsonReply({ error: 'Method not allowed' }, 405);
      const decision = String(reqBody?.decision || '').trim();
      if (!['approve', 'reject'].includes(decision)) {
        return jsonReply({ error: 'Quyết định xử lý không hợp lệ.' }, 400);
      }
      const adminNote = String(reqBody?.adminNote ?? '').trim().slice(0, 2000);
      if (decision === 'reject' && adminNote.length < 5) {
        return jsonReply({ error: 'Vui lòng nhập lý do từ chối hoặc yêu cầu bổ sung (tối thiểu 5 ký tự).' }, 400);
      }
      const target = state.dataRequests.find(r => r.id === reqBody?.requestId);
      if (!target) return jsonReply({ error: 'Không tìm thấy phiếu yêu cầu.' }, 404);
      if (target.status !== 'pending') return jsonReply({ error: 'Phiếu yêu cầu này đã được xử lý trước đó.' }, 409);
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      target.status = nextStatus;
      target.statusLabel = DATA_RIGHTS_STATUS_LABELS[nextStatus];
      target.adminNote = adminNote || (decision === 'approve' ? 'Ban Quản trị đã hoàn tất xử lý yêu cầu trong phiên bản Demo.' : '');
      target.resolvedBy = user.uid;
      target.updatedAt = nowTs;
      target.resolvedAt = nowTs;
      saveState(state);
      return jsonReply({ ok: true, item: target, execution: null, userNotified: false });
    }

    if (pathname === '/api/admin/operations/dashboard') {
      return jsonReply({
        generatedAt: nowTs,
        summary: { activeUsers24h: 18, requests24h: 420, errorRatePct: 0, avgLatencyMs: 28 },
        quotas: [],
        presence: [],
        alerts: []
      });
    }
    if (pathname === '/api/admin/operations/logs') {
      return jsonReply({ items: [], total: 0 });
    }
    if (pathname === '/api/enrollment/catalog') {
      return jsonReply({ years: state.years, classes: openClasses });
    }

    return jsonReply({ ok: true });
  }

  return {
    auth,
    onAuthStateChanged(cb) {
      authListeners.add(cb);
      return () => authListeners.delete(cb);
    },
    getSession() {
      demoSession = readSession();
      return demoSession ? { ...demoSession } : null;
    },
    signInDemo,
    signOut: signOutDemo,
    request,
    reset,
    exportState() {
      return loadState();
    }
  };
}
