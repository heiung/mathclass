import test from 'node:test';
import assert from 'node:assert/strict';
import layout from '../server/domain/email-layout.cjs';
import templates from '../server/domain/notification-templates.cjs';

const { buildInfoGridRows } = layout;
const { renderNotification, renderOtpEmail } = templates;

test('buildInfoGridRows packs short items into 3-col/2-col rows and isolates long or full items cleanly', () => {
  // 3 short items -> single 3-col row
  const threeShort = buildInfoGridRows([
    { label: 'Lớp học', value: 'Lớp 12A1' },
    { label: 'Người đăng', value: 'GV. Nguyễn Minh Anh' },
    { label: 'Thời điểm đăng', value: '20:15 23/11/2026' }
  ]);
  assert.equal(threeShort.length, 1);
  assert.equal(threeShort[0].length, 3);

  // 4 short items -> 2x2 balanced grid
  const fourShort = buildInfoGridRows([
    { label: 'Học sinh', value: 'Nguyễn Minh Quân' },
    { label: 'Lớp đăng ký', value: 'Lớp 12A1' },
    { label: 'Năm học', value: '2026 - 2027' },
    { label: 'Thời điểm yêu cầu', value: '20:15 23/11/2026' }
  ]);
  assert.equal(fourShort.length, 2);
  assert.deepEqual(fourShort.map(r => r.length), [2, 2]);

  // Email addresses and full hints force full-width rows without empty trailing cells
  const withEmailAndFull = buildInfoGridRows([
    { label: 'Họ và tên', value: 'Nguyễn Thảo' },
    { label: 'Vai trò đăng ký', value: 'Trợ giảng' },
    { label: 'Địa chỉ Email', value: 'trogiang@example.invalid' },
    { label: 'Buổi học', value: 'Buổi 5: Khảo sát hàm số', full: true }
  ]);
  assert.deepEqual(withEmailAndFull.map(r => r.length), [2, 1, 1]);

  // Empty values are skipped cleanly
  const withEmpty = buildInfoGridRows([
    { label: 'Học sinh', value: 'An' },
    { label: 'Trống', value: '' },
    { label: 'Lớp học', value: 'Lớp 10A' }
  ]);
  assert.equal(withEmpty.length, 1);
  assert.equal(withEmpty[0].length, 2);
});

test('all 11 automated email templates render valid HTML within gateway limits using adaptive metadata cards', () => {
  const otp = renderOtpEmail('170483');
  assert.match(otp.htmlBody, /<!DOCTYPE html>/i);
  assert.ok(otp.htmlBody.includes('170483'));
  assert.ok(otp.htmlBody.length <= 150000);
  assert.doesNotMatch(otp.htmlBody, /{{|undefined/);

  const samples = [
    ['parent_approval_notice', {
      full_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      school_year_name: '2026 - 2027',
      schedule: 'Thứ 2, Thứ 5 · 18:15–20:15'
    }, true],
    ['lesson_reminder', {
      full_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      lesson_date: '23/11/2026',
      starts_at: '18:15',
      ends_at: '20:15'
    }, false],
    ['attendance_saved', {
      student_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      lesson_date: '23/11/2026',
      attendance_status: 'present'
    }, true],
    ['revision_request', {
      full_name: 'Trần Thảo Linh',
      class_name: 'Lớp 11A',
      school_year_name: '2026 - 2027',
      admin_notes: 'Vui lòng cập nhật số điện thoại phụ huynh <script>alert(1)</script>.'
    }, true],
    ['approval_notice', {
      full_name: 'Lê Nam',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      school_year_name: '2026 - 2027',
      schedule: 'Thứ 2, Thứ 5 · 18:15–20:15'
    }, true],
    ['urgent_admin_alert', {
      full_name: 'Phạm Gia Huy',
      class_name: 'Lớp 12A1',
      school_year_name: '2026 - 2027',
      request_time: '20:15 23/11/2026'
    }, true],
    ['staff_request', {
      full_name: 'Đặng Tiến Đạt',
      user_email: 'trogiang@example.invalid',
      role_label: 'Trợ giảng'
    }, true],
    ['class_notice', {
      student_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      notice_title: 'Thông báo lịch học bù tuần này',
      notice_body: '[[mc-notice:cat=schedule|pin=1]]\nLớp học bù vào Thứ 7 lúc 19:00.',
      sender_name: 'GV. Nguyễn Minh Anh',
      posted_at: '20:15 23/11/2026',
      attachments: [{ name: 'De_cuong_on_tap.pdf', type: 'application/pdf' }]
    }, true],
    ['assignment_posted', {
      recipient_role: 'parent',
      student_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      session_number: 5,
      session_label: 'Buổi 5: Khảo sát sự biến thiên và cực trị hàm số',
      assignment_title: 'BTVN Buổi 5: Cực trị hàm bậc ba & hàm phân thức',
      clean_instructions: 'Làm đầy đủ câu 1 đến câu 20.',
      sender_name: 'GV. Nguyễn Minh Anh',
      posted_at: '20:15 23/11/2026',
      attachments: [{ name: 'Phieu_BTVN_Buoi_5.pdf' }]
    }, true],
    ['assignment_review', {
      recipient_role: 'parent',
      student_name: 'Nguyễn Minh Quân',
      class_name: 'Lớp 12A1',
      class_id: 'class-12a1',
      session_number: 5,
      session_label: 'Buổi 5: Khảo sát sự biến thiên và cực trị hàm số',
      assignment_title: 'BTVN Buổi 5: Cực trị hàm bậc ba & hàm phân thức',
      review_status: 'complete',
      review_note: 'Làm bài sạch sẽ, trình bày rõ ràng.',
      reviewer_name: 'GV. Nguyễn Minh Anh',
      reviewed_at: '21:00 23/11/2026'
    }, true]
  ];

  for (const [type, fields, expectMetaCard] of samples) {
    const mail = renderNotification(type, fields);
    assert.ok(mail.subject.length <= 250, `${type} subject too long`);
    assert.ok(mail.body.length <= 26000, `${type} body too long`);
    assert.ok(mail.htmlBody.length <= 150000, `${type} htmlBody too long`);
    assert.doesNotMatch(mail.body, /{{|undefined/, `${type} body leak`);
    assert.doesNotMatch(mail.htmlBody, /{{|undefined|<script>/i, `${type} html leak`);
    if (expectMetaCard) {
      assert.ok(mail.htmlBody.includes('em-kv-card'), `${type} missing .em-kv-card`);
      assert.ok(mail.htmlBody.includes('em-kv-grid-row'), `${type} missing .em-kv-grid-row`);
    }
    if (type === 'assignment_posted' || type === 'assignment_review') {
      assert.ok(mail.body.includes('Thầy/Cô'), `${type} body missing Thầy/Cô`);
      assert.ok(mail.htmlBody.includes('Thầy/Cô'), `${type} htmlBody missing Thầy/Cô`);
      assert.doesNotMatch(mail.body, /Ban [Đđ]iều hành/, `${type} body still has Ban điều hành`);
      assert.doesNotMatch(mail.htmlBody, /Ban [Đđ]iều hành/, `${type} htmlBody still has Ban điều hành`);
    }
  }
});
