import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('Legal policy pages publish version 1.2 (06/12/2026) with complete user roles', async () => {
  for (const relPath of [
    'public/chinh-sach-bao-mat.html',
    'public/dieu-khoan-su-dung.html',
    'public/chinh-sach-cookie.html'
  ]) {
    const html = await fs.readFile(path.join(ROOT_DIR, relPath), 'utf8');
    assert.match(html, /Cập nhật lần cuối:<\/strong>\s*06\/12\/2026/, `${relPath} missing updated date 06/12/2026`);
    assert.match(html, /Phiên bản:<\/strong>\s*1\.2\b/, `${relPath} missing version 1.2`);
    assert.match(html, /phụ huynh/i, `${relPath} missing parent role`);
    assert.match(html, /giáo viên/i, `${relPath} missing teacher role`);
  }
});

test('Privacy policy discloses all collected enrollment, telemetry, proctoring fields and cloud infrastructure', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'public/chinh-sach-bao-mat.html'), 'utf8');

  const requiredDisclosures = [
    /ngày tháng năm sinh/i,
    /trường THCS\/THPT/i,
    /số điện thoại học sinh/i,
    /số điện thoại liên hệ/i,
    /số điện thoại phụ huynh/i,
    /mối quan hệ/i,
    /ảnh chân dung nhận diện/i,
    /học sinh,\s*phụ huynh,\s*trợ giảng,\s*giáo viên/i,
    /tín hiệu kỹ thuật phiên trực tuyến|tín hiệu phiên trực tuyến/i,
    /chế độ toàn màn hình/i,
    /Firebase Hosting/i,
    /Firebase Authentication/i,
    /Supabase Storage/i,
    /Cloudflare D1/i,
    /nhật ký hệ thống.*tối thiểu mười hai \(12\) tháng \(365 ngày\)/i
  ];

  for (const pattern of requiredDisclosures) {
    assert.match(html, pattern, `public/chinh-sach-bao-mat.html missing required disclosure: ${pattern}`);
  }

  const tbodyMatch = html.match(/<table class="policy-table policy-table-data">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i);
  assert.ok(tbodyMatch, 'missing .policy-table-data tbody');
  const rows = [...tbodyMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/gi)];
  assert.ok(rows.length >= 8, `expected at least 8 disclosure rows, got ${rows.length}`);

  const expectedLabels = [
    'Nhóm dữ liệu cá nhân',
    'Thông tin cụ thể',
    'Mục đích xử lý',
    'Tính chất'
  ];
  for (const [idx, rowMatch] of rows.entries()) {
    const cells = [...rowMatch[1].matchAll(/<td\s+data-label="([^"]+)">([\s\S]*?)<\/td>/gi)];
    assert.equal(cells.length, 4, `row ${idx + 1} must have 4 cells with data-label`);
    assert.deepEqual(
      cells.map(c => c[1]),
      expectedLabels,
      `row ${idx + 1} data-label mismatch`
    );
    const natureText = cells[3][2].trim();
    assert.ok(
      ['Dữ liệu cơ bản', 'Dữ liệu nhạy cảm'].includes(natureText),
      `row ${idx + 1} unexpected nature label "${natureText}"`
    );
    const groupText = cells[0][2].trim();
    if (groupText === 'Thông tin xác thực tài khoản') {
      assert.equal(natureText, 'Dữ liệu nhạy cảm', 'Auth credentials row must be marked sensitive');
    } else {
      assert.equal(
        natureText,
        'Dữ liệu cơ bản',
        `row "${groupText}" must not over-classify non-credential data as sensitive`
      );
    }
  }
});

test('Public legal & landing pages do not claim obsolete handwritten homework photo uploads', async () => {
  const forbiddenPatterns = [
    /bài làm viết tay/i,
    /tệp bài tập học sinh nộp lên/i,
    /tải lên bản chụp hoặc tệp PDF bài giải/i,
    /tối đa 10 MB\/tệp/i,
    /tệp hình ảnh hoặc PDF bài tập tự luận tải lên/i
  ];
  for (const relPath of [
    'public/chinh-sach-bao-mat.html',
    'public/dieu-khoan-su-dung.html',
    'public/index.html'
  ]) {
    const html = await fs.readFile(path.join(ROOT_DIR, relPath), 'utf8');
    for (const pattern of forbiddenPatterns) {
      assert.doesNotMatch(html, pattern, `${relPath} still contains obsolete homework upload text: ${pattern}`);
    }
  }
});
