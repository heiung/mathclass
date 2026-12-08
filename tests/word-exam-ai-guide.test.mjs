import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AI_SOURCE_MODES,
  EXAM_FORM_SPECS,
  buildAiExamPrompt,
  normalizeSchoolYearLabel
} from '../src/features/practice/word-exam-ai-guide.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function readRepoFile(relPath) {
  return fs.readFile(path.join(ROOT_DIR, relPath), 'utf8');
}

test('normalizeSchoolYearLabel formats year IDs cleanly', () => {
  assert.equal(normalizeSchoolYearLabel('year-2026-2027'), '2026-2027');
  assert.equal(normalizeSchoolYearLabel('2026 - 2027'), '2026-2027');
  assert.equal(normalizeSchoolYearLabel(''), '2026-2027');
});

test('buildAiExamPrompt covers all 3 exam forms and 3 source modes accurately', () => {
  const expectedFiles = {
    thptqg: 'Mau_dang_tai_THPTQG.docx',
    hsa: 'Mau_dang_tai_HSA.docx',
    tsa: 'Mau_dang_tai_TSA.docx'
  };

  for (const examType of ['thptqg', 'hsa', 'tsa']) {
    for (const mode of AI_SOURCE_MODES) {
      const prompt = buildAiExamPrompt({
        examType,
        targetGrade: 11,
        schoolYear: 'year-2026-2027',
        examCode: '08',
        sourceMode: mode.id
      });

      assert.ok(prompt.includes(expectedFiles[examType]), `${examType}/${mode.id} must mention ${expectedFiles[examType]}`);
      assert.ok(prompt.includes('[BẮT ĐẦU ĐỀ]'), `${examType} prompt must require [BẮT ĐẦU ĐỀ]`);
      assert.ok(prompt.includes('[KẾT THÚC ĐỀ]'), `${examType} prompt must require [KẾT THÚC ĐỀ]`);
      assert.ok(prompt.includes(`[KỲ THI] ${EXAM_FORM_SPECS[examType].shortLabel}`), `${examType} prompt must set [KỲ THI]`);
      assert.ok(prompt.includes('[MÃ ĐỀ] 08'), `${examType} prompt must set [MÃ ĐỀ]`);
      assert.ok(prompt.includes('[TÊN ĐỀ]'), `${examType} prompt must set [TÊN ĐỀ]`);
      assert.ok(prompt.includes('[ĐÁP ÁN]'), `${examType} prompt must explain [ĐÁP ÁN]`);
      assert.ok(prompt.includes('[LỜI GIẢI]'), `${examType} prompt must explain [LỜI GIẢI]`);
      assert.ok(prompt.includes('$...$'), `${examType} prompt must mandate LaTeX $...$`);
      assert.ok(prompt.includes('Word Equation'), `${examType} prompt must forbid Word Equation`);
      assert.ok(prompt.includes('In Line with Text'), `${examType} prompt must specify In Line with Text images`);
      assert.ok(prompt.includes('[GHI CHÚ]'), `${examType} prompt must explain [GHI CHÚ] rule`);
      assert.ok(prompt.includes('sau [LỜI GIẢI]'), `${examType} prompt must place [GHI CHÚ] after [LỜI GIẢI]`);
      assert.ok(prompt.includes('.docx'), `${examType} prompt must request .docx output`);
      assert.ok(prompt.includes('Phương án dự phòng'), `${examType} prompt must include copy-paste fallback`);
    }
  }

  const thptqgPrompt = buildAiExamPrompt({ examType: 'thptqg', targetGrade: 11, schoolYear: 'year-2026-2027', examCode: '02' });
  assert.ok(thptqgPrompt.includes('[KHỐI] 11'));
  assert.ok(thptqgPrompt.includes('[NĂM HỌC] 2026-2027'));
  assert.ok(thptqgPrompt.includes('[PHẦN I]'));
  assert.ok(thptqgPrompt.includes('[PHẦN II]'));
  assert.ok(thptqgPrompt.includes('[PHẦN III]'));
  assert.ok(thptqgPrompt.includes('[Ý a]') && thptqgPrompt.includes('[Ý d]'));
  assert.ok(thptqgPrompt.includes('Đ S Đ Đ'));

  const hsaPrompt = buildAiExamPrompt({ examType: 'hsa', examCode: '05' });
  assert.ok(hsaPrompt.includes('[PHẦN 1]'));
  assert.ok(hsaPrompt.includes('[PHẦN 2]'));
  assert.ok(hsaPrompt.includes('[PHẦN 3]'));
  assert.ok(hsaPrompt.includes('[MÔN]'));
  assert.ok(hsaPrompt.includes('[NGỮ LIỆU]') && hsaPrompt.includes('[HẾT NGỮ LIỆU]'));
  assert.ok(hsaPrompt.includes('NGHIÊM CẤM') && hsaPrompt.includes('[Ý a]') && hsaPrompt.includes('[DẠNG]') && hsaPrompt.includes('[THẺ]'));

  const tsaPrompt = buildAiExamPrompt({ examType: 'tsa', examCode: '09' });
  assert.ok(tsaPrompt.includes('[DẠNG] NHIỀU ĐÁP ÁN'));
  assert.ok(tsaPrompt.includes('[DẠNG] ĐÚNG SAI'));
  assert.ok(tsaPrompt.includes('{{1}}'));
  assert.ok(tsaPrompt.includes('[THẺ]'));
  assert.ok(tsaPrompt.includes('(1) T4'));
});

test('buildAiExamPrompt avoids leaking stale title from another exam form when switching tabs', () => {
  const switchedToTsa = buildAiExamPrompt({
    examType: 'tsa',
    examCode: '03',
    schoolYear: 'year-2026-2027',
    title: '[MC] Đề thi thử THPTQG năm 2027 - Mã đề 03'
  });
  assert.ok(switchedToTsa.includes('[TÊN ĐỀ] [MC] Đề thi thử TSA năm 2027 - Mã đề 03'));
  assert.ok(!switchedToTsa.includes('[TÊN ĐỀ] [MC] Đề thi thử THPTQG'));

  const customTitle = buildAiExamPrompt({
    examType: 'tsa',
    examCode: '03',
    title: 'Đề luyện tổng hợp tuần 4'
  });
  assert.ok(customTitle.includes('[TÊN ĐỀ] Đề luyện tổng hợp tuần 4'));
});

test('word-exam-ai-guide.mjs obeys CSP (zero inline style) and matches CSS classes in public/app.css', async () => {
  const [guideSrc, appCss] = await Promise.all([
    readRepoFile('src/features/practice/word-exam-ai-guide.mjs'),
    readRepoFile('src/styles/app.css')
  ]);

  assert.doesNotMatch(guideSrc, /setAttribute\s*\(\s*['"]style['"]/i);
  assert.doesNotMatch(guideSrc, /\bstyle\s*=\s*["'][^"']*["']/i);

  const guideClasses = [...new Set([...guideSrc.matchAll(/mc-[a-zA-Z0-9_-]+/g)].map((m) => m[0]))]
    .filter((c) => !c.endsWith('-'))
    .sort();
  const missingInCss = guideClasses.filter((c) => !appCss.includes(`.${c}`));
  assert.deepEqual(
    missingInCss,
    [],
    `All ${guideClasses.length} mc-* classes in client/word-exam-ai-guide.mjs must be styled in public/app.css`
  );
});

test('practice-rooms.mjs integrates AI guide card and modal in single and bulk upload flows', async () => {
  const roomsSrc = await readRepoFile('src/features/practice/practice-rooms.mjs');

  assert.match(roomsSrc, /from\s+['"]\.\/word-exam-ai-guide\.mjs['"]/);
  assert.match(roomsSrc, /createAiExamGuideCard\s*\(/);
  assert.match(roomsSrc, /openAiExamGuideModal\s*\(/);

  const bulkStart = roomsSrc.indexOf('function openBulkWordExamUploadModal(');
  const bulkEnd = roomsSrc.indexOf('function openStorageDiagnosticsModal(', bulkStart);
  assert.ok(bulkStart !== -1 && bulkEnd > bulkStart, 'Expected openBulkWordExamUploadModal');
  const bulkSlice = roomsSrc.slice(bulkStart, bulkEnd);
  assert.ok(bulkSlice.includes('mc-bulk-ai-guide-bar'), 'Bulk upload modal must include AI guide bar');
  assert.ok(bulkSlice.includes('openAiExamGuideModal('), 'Bulk upload modal must open AI guide modal');
  assert.ok(!roomsSrc.includes('mc-ai-btn-rec-pill'), 'Upload workspace buttons must not embed Khuyên dùng pill inside button');
  assert.ok(roomsSrc.includes('mc-dropzone-methods-box'), 'Empty dropzone must describe the 2 upload methods');

  const partialIdx = roomsSrc.indexOf('mc-upload-partial-card');
  const stripStart = roomsSrc.indexOf("class: 'mc-upload-drop-actions'");
  const stripEnd = roomsSrc.indexOf('const rawPart3 =', stripStart);
  assert.ok(partialIdx !== -1 && partialIdx < stripStart, 'Partial exam option card must appear in metaBar before mc-upload-drop-actions');
  assert.ok(stripStart !== -1 && stripEnd > stripStart, 'Expected mc-upload-drop-actions block in openWordExamUploadModal');
  const stripSlice = roomsSrc.slice(stripStart, stripEnd);
  assert.ok(!stripSlice.includes('mc-btn-ai'), 'Single upload action bar must not duplicate AI guide button next to AI guide card');
  assert.ok(!stripSlice.includes('mc-template-link'), 'Single upload action bar must not duplicate template download link next to AI guide card');
  assert.ok(!stripSlice.includes('mc-inline-check'), 'Single upload action bar must only hold action buttons, not the partial-exam checkbox');

  const guideSrc = await readRepoFile('src/features/practice/word-exam-ai-guide.mjs');
  assert.ok(guideSrc.includes('mc-ai-recommended-badge'), 'AI guide card and modal must display Khuyên dùng badge');
  assert.ok(guideSrc.includes('Khuyên dùng'), 'AI guide must contain Khuyên dùng label');
  assert.ok(!guideSrc.includes('mc-ai-tags-row'), 'AI guide must not render syntax tag chip rows');
  assert.ok(!guideSrc.includes('mc-ai-tag-chip'), 'AI guide must not render syntax tag chips');
  assert.ok(!guideSrc.includes('mc-ai-warning-box'), 'AI guide must not render form warning boxes');
  assert.ok(!guideSrc.includes('→ (2)'), 'AI guide modal steps must not render inline arrow chain');
  assert.ok(guideSrc.includes('mc-ai-modal-steps') && guideSrc.includes('mc-ai-modal-step'), 'AI guide modal must render vertical 4-step list');
});

test('AI_SOURCE_MODES provide concise shortLabels and responsive pill label markup', async () => {
  assert.equal(AI_SOURCE_MODES.length, 3);
  for (const mode of AI_SOURCE_MODES) {
    assert.ok(typeof mode.shortLabel === 'string' && mode.shortLabel.trim().length > 0, `${mode.id} must define shortLabel`);
    assert.ok(mode.shortLabel.trim().length <= 16, `${mode.id} shortLabel "${mode.shortLabel}" must stay <= 16 chars for mobile 3-column pills`);
  }

  const guideSrc = await readRepoFile('src/features/practice/word-exam-ai-guide.mjs');
  assert.ok(guideSrc.includes('function renderAiModePills('), 'AI guide must share renderAiModePills helper');
  assert.ok(guideSrc.includes('mc-label-full') && guideSrc.includes('mc-label-short'), 'AI guide must use responsive full/short labels');
});
