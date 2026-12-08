import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseHsaPdfExamFiles,
  classifyHsaPdfFileName,
  ensureValidKatexFormula,
  applySolutionQuestionToExamQuestion
} from '../shared/hsa-pdf-exam-parser.mjs';
import { groupBulkExamSourceFiles } from '../shared/word-exam-parser.mjs';
import { validateQuestions, checkExamStructure } from '../worker/questions.mjs';
import { parseForumMath, renderForumFormula, sanitizeLegacyForumLatex, sanitizeLegacyForumText } from '../src/features/forum/forum-math.mjs';
import practiceEngine from '../src/features/practice/practice-engine.js';

const SINH_DE_ROOT = process.env.MC_LOCAL_HSA_PDF_ROOT || '';
const FULL_EXAMS_PDF_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, 'Bộ đề HSA hoàn chỉnh') : '';
const FULL_SOLS_PDF_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, 'Hướng dẫn giải HSA hoàn chỉnh') : '';
const FULL_COMBINED_PDF_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, '[MC] Bộ đề HSA (Đề và Hướng dẫn giải)') : '';
const FULL_JSON_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, 'src/data/full_exams') : '';
const QUANT_EXAMS_PDF_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, 'Đề định lượng') : '';
const QUANT_SOLS_PDF_DIR = SINH_DE_ROOT ? path.join(SINH_DE_ROOT, 'Hướng dẫn giải') : '';

function makeNodeFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    name: path.basename(filePath),
    size: buf.byteLength,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  };
}

function normalizeTruthAnswer(raw) {
  return String(raw ?? '')
    .replace(/\$/g, '')
    .replace(/\{,\}/g, ',')
    .replace(/−/g, '-')
    .trim();
}

test('classifyHsaPdfFileName & groupBulkExamSourceFiles tự động ghép đúng 10 cặp PDF HSA hoàn chỉnh theo thứ tự', () => {
  const examInfo = classifyHsaPdfFileName('Đề 1 - Bộ đề HSA hoàn chỉnh.pdf');
  assert.equal(examInfo.role, 'exam');
  assert.equal(examInfo.examNum, 1);
  assert.equal(examInfo.isSectionOnly, false);

  const solInfo = classifyHsaPdfFileName('Hướng dẫn giải Đề 10 - Bộ đề HSA hoàn chỉnh.pdf');
  assert.equal(solInfo.role, 'solution');
  assert.equal(solInfo.examNum, 10);

  const mockFiles = [];
  for (let n = 10; n >= 1; n--) {
    mockFiles.push({ name: `Hướng dẫn giải Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf` });
    mockFiles.push({ name: `Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf` });
  }
  mockFiles.push({ name: '~$temp.docx' });
  mockFiles.push({ name: 'readme.txt' });

  const grouped = groupBulkExamSourceFiles(mockFiles);
  assert.equal(grouped.groups.length, 10);
  assert.equal(grouped.ignoredCount, 1);
  for (let i = 0; i < 10; i++) {
    const g = grouped.groups[i];
    assert.equal(g.kind, 'pdf');
    assert.equal(g.orderNum, i + 1);
    assert.equal(g.pdfFiles.length, 2);
    assert.match(g.pdfFiles[0].name, new RegExp(`^Đề ${i + 1} `));
    assert.match(g.pdfFiles[1].name, new RegExp(`^Hướng dẫn giải Đề ${i + 1} `));
  }
});

test('ensureValidKatexFormula tự làm sạch ký tự phủ định KaTeX và ngoặc mất cân bằng', () => {
  const neq = ensureValidKatexFormula('m^2 - 4 =\uE020 0');
  assert.doesNotThrow(() => renderForumFormula(neq, false));

  const unbalanced = ensureValidKatexFormula('\\frac{1}{2');
  assert.doesNotThrow(() => renderForumFormula(unbalanced, false));

  const doubleSub = ensureValidKatexFormula('x_1_2 + y^2^3');
  assert.doesNotThrow(() => renderForumFormula(doubleSub, false));

  // Tự chữa công thức lỗi lồng 8 lớp mũi tên cũ (tái hiện ảnh lỗi #MC-798384673635)
  const legacyStaircase =
    'I \\overrightarrow{\\overrightarrow{\\overrightarrow{\\longrightarrow} \\longrightarrow} \\longrightarrow} \\longrightarrow \\longrightarrow \\longrightarrow';
  assert.equal(sanitizeLegacyForumLatex(legacyStaircase), 'I');

  const legacyVecSum =
    '\\overrightarrow{\\overrightarrow{\\overrightarrow{IA \\longrightarrow} \\longrightarrow} \\longrightarrow} + \\overrightarrow{\\overrightarrow{IB}} + \\overrightarrow{\\overrightarrow{IC}} = \\vec{\\vec{\\vec{0}}}';
  assert.equal(
    sanitizeLegacyForumLatex(legacyVecSum),
    '\\overrightarrow{IA} + \\overrightarrow{IB} + \\overrightarrow{IC} = \\vec{0}'
  );
  assert.doesNotThrow(() => renderForumFormula(legacyVecSum, false));

  const healedPrompt = sanitizeLegacyForumText(
    `Gọi $${legacyStaircase}$ là điểm thỏa mãn $${legacyVecSum}$.`
  );
  assert.equal(
    healedPrompt,
    'Gọi $I$ là điểm thỏa mãn $\\overrightarrow{IA} + \\overrightarrow{IB} + \\overrightarrow{IC} = \\vec{0}$.'
  );
});

const hasLocalDataset = Boolean(FULL_EXAMS_PDF_DIR && fs.existsSync(FULL_EXAMS_PDF_DIR)) && Boolean(FULL_SOLS_PDF_DIR && fs.existsSync(FULL_SOLS_PDF_DIR)) && Boolean(FULL_JSON_DIR && fs.existsSync(FULL_JSON_DIR));

test('Nhận diện trực tiếp cặp PDF Đề lẻ (Đề 1 - Tư duy Định lượng) đủ 50 câu chuẩn HSA', { skip: !hasLocalDataset }, async () => {
  const examPdf = path.join(QUANT_EXAMS_PDF_DIR, 'Đề 1 - Tư duy Định lượng.pdf');
  const solPdf = path.join(QUANT_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 1 - Tư duy Định lượng.pdf');
  if (!fs.existsSync(examPdf) || !fs.existsSync(solPdf)) return;

  const parsed = await parseHsaPdfExamFiles([makeNodeFile(examPdf), makeNodeFile(solPdf)]);
  assert.equal(parsed.meta.examType, 'hsa');
  assert.equal(parsed.meta.examMode, 'section');
  assert.equal(parsed.meta.examCode, '01');
  assert.equal(parsed.questions.length, 50);
  assert.equal(parsed.errors.length, 0, `Lỗi không mong muốn: ${parsed.errors.join('; ')}`);

  const validated = validateQuestions(parsed.questions, { examType: 'hsa' });
  assert.equal(validated.length, 50);
  const struct = checkExamStructure('hsa', validated, { requireFull: true });
  assert.equal(struct.valid, true, struct.errors.join('; '));
  assert.equal(struct.counts.part_1, 50);
});

test('Cảnh báo rõ khi chỉ tải 1 tệp Đề PDF lẻ và báo lỗi khi ghép lệch mã đề (Đề 1 + Hướng dẫn giải Đề 2)', { skip: !hasLocalDataset }, async () => {
  const exam1 = path.join(FULL_EXAMS_PDF_DIR, 'Đề 1 - Bộ đề HSA hoàn chỉnh.pdf');
  const sol2 = path.join(FULL_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 2 - Bộ đề HSA hoàn chỉnh.pdf');

  const singleOnly = await parseHsaPdfExamFiles([makeNodeFile(exam1)]);
  assert.equal(singleOnly.questions.length, 235);
  assert.ok(singleOnly.warnings.some((w) => /Hướng dẫn giải/i.test(w)));
  assert.ok(singleOnly.errors.some((e) => /Hướng dẫn giải/i.test(e)));

  const mismatched = await parseHsaPdfExamFiles([makeNodeFile(exam1), makeNodeFile(sol2)]);
  assert.ok(mismatched.errors.some((e) => /không khớp/i.test(e)));
});

test('Đối chiếu 100% cả 10 bộ đề HSA hoàn chỉnh (2.350 câu hỏi) giữa cặp PDF và dữ liệu lập trình gốc', { skip: !hasLocalDataset }, async () => {
  let totalQuestions = 0;
  let totalAnswersMatched = 0;
  let totalMathRendered = 0;

  for (let n = 1; n <= 10; n++) {
    const examPdf = path.join(FULL_EXAMS_PDF_DIR, `Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf`);
    const solPdf = path.join(FULL_SOLS_PDF_DIR, `Hướng dẫn giải Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf`);
    const truthJson = path.join(FULL_JSON_DIR, `full_exam_${String(n).padStart(2, '0')}.json`);

    const truth = JSON.parse(fs.readFileSync(truthJson, 'utf8'));
    const truthByQNum = new Map();
    for (const sec of truth.sections) {
      for (const q of sec.questions) truthByQNum.set(q.q_num, q);
    }

    const parsed = await parseHsaPdfExamFiles([makeNodeFile(examPdf), makeNodeFile(solPdf)]);
    assert.equal(parsed.meta.examType, 'hsa', `Đề ${n}: sai examType`);
    assert.equal(parsed.meta.examMode, 'full', `Đề ${n}: sai examMode`);
    assert.equal(parsed.meta.examCode, String(n).padStart(2, '0'), `Đề ${n}: sai examCode`);
    assert.equal(parsed.questions.length, 235, `Đề ${n}: thiếu câu hỏi (${parsed.questions.length}/235)`);
    assert.equal(parsed.errors.length, 0, `Đề ${n}: có lỗi phân tích: ${parsed.errors.join(' | ')}`);

    const validated = validateQuestions(parsed.questions, { examType: 'hsa' });
    assert.equal(validated.length, 235, `Đề ${n}: validateQuestions không đủ 235 câu`);

    const struct = checkExamStructure('hsa', validated, { requireFull: true });
    assert.equal(struct.valid, true, `Đề ${n}: cấu trúc HSA chưa hợp lệ: ${struct.errors.join(' | ')}`);
    assert.equal(struct.counts.part_1, 50);
    assert.equal(struct.counts.part_2, 50);
    assert.equal(struct.counts.part_3.physics, 17);
    assert.equal(struct.counts.part_3.chemistry, 17);
    assert.equal(struct.counts.part_3.biology, 17);
    assert.equal(struct.counts.part_3.history, 17);
    assert.equal(struct.counts.part_3.geography, 17);
    assert.equal(struct.counts.part_3.english, 50);

    for (const pq of parsed.questions) {
      totalQuestions++;
      const tq = truthByQNum.get(pq.origQNum);
      assert.ok(tq, `Đề ${n} Câu ${pq.origQNum}: không tồn tại trong JSON gốc`);
      assert.ok(pq.prompt && pq.prompt.trim().length > 0, `Đề ${n} Câu ${pq.origQNum}: đề bài rỗng`);
      assert.ok(pq.solution && pq.solution.trim().length > 0, `Đề ${n} Câu ${pq.origQNum}: lời giải rỗng`);

      const expectedAns = normalizeTruthAnswer(tq.answer);
      if (pq.type === 'single') {
        assert.equal(pq.answer, expectedAns, `Đề ${n} Câu ${pq.origQNum}: lệch đáp án TN`);
      } else {
        const graded = practiceEngine.scoreQuestion(pq, expectedAns);
        assert.equal(graded.correct, true, `Đề ${n} Câu ${pq.origQNum}: lệch đáp án điền ngắn (got=${JSON.stringify(pq.accepted)}, exp=${expectedAns})`);
      }
      totalAnswersMatched++;

      if (tq.table_html) {
        assert.ok(pq.prompt.includes('<table'), `Đề ${n} Câu ${pq.origQNum}: thiếu bảng stats-table`);
      }
      if (tq.figure_svg) {
        assert.ok(pq._figureRegionsCount >= 1, `Đề ${n} Câu ${pq.origQNum}: bỏ sót vùng hình vẽ SVG`);
      }

      for (const blob of [pq.prompt, pq.solution, pq.passageContent, ...(pq.options || [])].filter(Boolean)) {
        for (const part of parseForumMath(blob, Infinity)) {
          if (part.type === 'math') {
            assert.doesNotThrow(
              () => renderForumFormula(part.latex, part.display),
              `Đề ${n} Câu ${pq.origQNum}: công thức KaTeX lỗi: ${part.latex}`
            );
            totalMathRendered++;
          }
        }
      }
    }
  }

  assert.equal(totalQuestions, 2350);
  assert.equal(totalAnswersMatched, 2350);
  assert.ok(totalMathRendered > 5000, `Phải render kiểm chứng hàng nghìn công thức KaTeX (thực tế: ${totalMathRendered})`);
});

test('groupBulkExamSourceFiles hỗ trợ nhóm hàng loạt chỉ gồm các tệp Hướng dẫn giải PDF độc lập', () => {
  const solOnlyFiles = [];
  for (let n = 10; n >= 1; n--) {
    solOnlyFiles.push({ name: `Hướng dẫn giải Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf` });
  }
  const grouped = groupBulkExamSourceFiles(solOnlyFiles);
  assert.equal(grouped.groups.length, 10);
  for (let i = 0; i < 10; i++) {
    const g = grouped.groups[i];
    assert.equal(g.kind, 'pdf');
    assert.equal(g.orderNum, i + 1);
    assert.equal(g.pdfFiles.length, 1);
    assert.match(g.pdfFiles[0].name, new RegExp(`^Hướng dẫn giải Đề ${i + 1} `));
  }
});

test('Đọc độc lập 1 tệp Hướng dẫn giải Đề lẻ (Tư duy Định lượng) đủ 50 câu chuẩn HSA', { skip: !hasLocalDataset }, async () => {
  const solPdf = path.join(QUANT_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 1 - Tư duy Định lượng.pdf');
  if (!fs.existsSync(solPdf)) return;

  const parsed = await parseHsaPdfExamFiles([makeNodeFile(solPdf)]);
  assert.equal(parsed.meta.examType, 'hsa');
  assert.equal(parsed.meta.examMode, 'section');
  assert.equal(parsed.meta.examCode, '01');
  assert.equal(parsed.detectedRoles.isSolutionOnly, true);
  assert.doesNotMatch(parsed.meta.title, /^Hướng dẫn giải/i);
  assert.equal(parsed.questions.length, 50);
  assert.equal(parsed.errors.length, 0, `Lỗi không mong muốn: ${parsed.errors.join('; ')}`);

  const validated = validateQuestions(parsed.questions, { examType: 'hsa' });
  assert.equal(validated.length, 50);
  assert.ok(parsed.questions.every((q) => q.prompt.trim().length > 0 && q.solution.trim().length > 0));
});

test('Kiểm chứng độ chính xác tái tạo công thức toán học trong file Hướng dẫn giải Đề 1', { skip: !hasLocalDataset }, async () => {
  const solPdf = path.join(FULL_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 1 - Bộ đề HSA hoàn chỉnh.pdf');
  const parsed = await parseHsaPdfExamFiles([makeNodeFile(solPdf)]);
  assert.equal(parsed.errors.length, 0, parsed.errors.join(' | '));
  assert.equal(parsed.meta.title, 'Đề 1 – Bộ đề HSA hoàn chỉnh');

  const byNum = new Map(parsed.questions.map((q) => [q.origQNum, q]));

  // Q2: đạo hàm f'(3) không tách dòng, phân số 1/3 và 3/20 không dính subscript, \sqrt{10} giữ đúng dòng
  const q2 = byNum.get(2);
  assert.doesNotMatch(q2.solution, /\$\$'\$\$/);
  assert.match(q2.solution, /f'\(3\)/);
  assert.doesNotMatch(q2.solution, /\\frac\{1\}\{_\{3\}\}/);
  assert.match(q2.solution, /\\sqrt\{5\},\s*\\sqrt\{10\}/);

  // Q6: hệ hoặc ngoặc vuông \left[\begin{matrix} và 2 dòng điều kiện không mất mẫu số
  const q6 = byNum.get(6);
  assert.match(q6.solution, /\\left\[\\begin\{matrix\}/);
  assert.match(q6.solution, /\\frac\{\\pi\}\{6\}/);
  assert.match(q6.solution, /\\frac\{5\\pi\}\{18\}/);

  // Q9: phân số lồng Bayes \frac{\frac{1}{3}}{\frac{5}{12}} và biến cố B giữ nguyên dòng 1
  const q9 = byNum.get(9);
  assert.match(q9.solution, /\\frac\{\\frac\{1\}\{3\}\}\{\\frac\{5\}\{12\}\}/);
  assert.match(q9.solution, /và \$B\$ là biến cố/);

  // Q10 & Q18: tích phân có cận trên dưới nằm chung 1 dòng display math
  const q10 = byNum.get(10);
  assert.match(q10.solution, /\\int\s*\{\}_\{0\}\^\{18\}|\\int_\{0\}\^\{18\}/);
  assert.match(q10.solution, /\\frac\{x\^\{3\}\}\{3\}/);
  const q18 = byNum.get(18);
  assert.match(q18.solution, /\\int\s*\{\}_\{0\}\^\{\\frac\{\\pi\}\{2\}\}|\\int_\{0\}\^\{\\frac\{\\pi\}\{2\}\}/);

  // Q27 (đề bài): đoạn thẳng IM không bị rò rỉ \longrightarrow từ dòng trên
  const q27 = byNum.get(27);
  assert.match(q27.prompt, /đoạn thẳng \$IM\$ có độ dài nhỏ nhất/);
  assert.doesNotMatch(q27.prompt, /\\longrightarrow/);

  // Q29 & Q46: tích có hướng [\vec{u}, \overrightarrow{EF}] và Mincốp-xki không dính dấu | hay mũi tên dòng trên
  const q29 = byNum.get(29);
  assert.match(q29.solution, /\\vec\{n\}=\[\\vec\{u\},\\overrightarrow\{EF\}\]/);
  assert.match(q29.solution, /\\vec\{n\}_\{0\}/);
  const q46 = byNum.get(46);
  assert.match(q46.solution, /\\mid\s*\\vec\{u\}\+\\vec\{v\}\\mid/);
  assert.doesNotMatch(q46.solution, /\\longrightarrow|\\vec\{\\mid|\\vec\{\\vec/);

  // Q31: \overline{abcd} chỉ 1 lớp, không lồng lặp
  const q31 = byNum.get(31);
  assert.match(q31.solution, /\\overline\{abcd\}/);
  assert.doesNotMatch(q31.solution, /\\overline\{\\overline/);

  // Q103 & Q110: tiền chỉ số hạt nhân + "ngày" ghép dấu đúng
  const q103 = byNum.get(103);
  assert.match(q103.solution, /\{\}_\{Z\}\^\{A\}/);
  const q110 = byNum.get(110);
  assert.match(q110.solution, /\{\}_\{53\}\^\{131\}/);
  assert.match(q110.solution, /24\s*\\text\{ngày\}|24\s+ngày/);
  assert.doesNotMatch(q110.solution, /ng\s+ya/);

  // Q112: \bar{t}, \bar{T}, \bar{g} và \sqrt{\frac{\ell}{g}} không nhân đôi \sqrt
  const q112 = byNum.get(112);
  assert.match(q112.solution, /\\bar\{t\}/);
  assert.match(q112.solution, /\\bar\{T\}/);
  assert.match(q112.solution, /\\bar\{g\}/);
  assert.match(q112.solution, /\\sqrt\{\\frac\{\\ell\}\{g\}\}/);

  // Q216: "Zn tan", "Cu bám" chuẩn xác và không còn lỗi "extZn" trong phương án
  const q216 = byNum.get(216);
  assert.match(q216.solution, /\\text\{Zn tan\}/);
  assert.match(q216.solution, /\\text\{Cu bám\}/);
  assert.ok(q216.options.every((o) => !/\bextZn\b/.test(o)));

  // Q312 & Q317: lọc lỗi "extTSH" và không tràn thanh tiêu đề phần Lịch sử vào cuối câu 317
  const q312 = byNum.get(312);
  assert.doesNotMatch(q312.solution, /\bextT/);
  const q317 = byNum.get(317);
  assert.doesNotMatch(q317.solution, /PHẦN 3A|LỊCH SỬ/i);
  assert.match(q317.solution, /\\frac\{4\/9\}\{4\/9\+4\/9\}=\\frac\{1\}\{2\}/);
});

test('Đọc độc lập 100% cả 10 tệp Hướng dẫn giải HSA hoàn chỉnh (1 tệp/đề, 2.350 câu hỏi, 0 lỗi)', { skip: !hasLocalDataset }, async () => {
  let totalQuestions = 0;
  let totalAnswersMatched = 0;
  let totalMathRendered = 0;

  for (let n = 1; n <= 10; n++) {
    const solPdf = path.join(FULL_SOLS_PDF_DIR, `Hướng dẫn giải Đề ${n} - Bộ đề HSA hoàn chỉnh.pdf`);
    const truthJson = path.join(FULL_JSON_DIR, `full_exam_${String(n).padStart(2, '0')}.json`);
    const truth = JSON.parse(fs.readFileSync(truthJson, 'utf8'));
    const truthByQNum = new Map();
    for (const sec of truth.sections) {
      for (const q of sec.questions) truthByQNum.set(q.q_num, q);
    }

    const parsed = await parseHsaPdfExamFiles([makeNodeFile(solPdf)]);
    assert.equal(parsed.meta.examType, 'hsa', `HDG Đề ${n}: sai examType`);
    assert.equal(parsed.meta.examMode, 'full', `HDG Đề ${n}: sai examMode`);
    assert.equal(parsed.meta.examCode, String(n).padStart(2, '0'), `HDG Đề ${n}: sai examCode`);
    assert.equal(parsed.detectedRoles.isSolutionOnly, true, `HDG Đề ${n}: phải nhận diện isSolutionOnly`);
    assert.doesNotMatch(parsed.meta.title, /^Hướng dẫn giải/i, `HDG Đề ${n}: tiêu đề chưa rút gọn`);
    assert.equal(parsed.questions.length, 235, `HDG Đề ${n}: thiếu câu hỏi (${parsed.questions.length}/235)`);
    assert.equal(parsed.errors.length, 0, `HDG Đề ${n}: có lỗi: ${parsed.errors.join(' | ')}`);
    assert.equal(parsed.publishReady, true, `HDG Đề ${n}: chưa publishReady`);

    const validated = validateQuestions(parsed.questions, { examType: 'hsa' });
    assert.equal(validated.length, 235, `HDG Đề ${n}: validateQuestions không đủ 235 câu`);
    const struct = checkExamStructure('hsa', validated, { requireFull: true });
    assert.equal(struct.valid, true, `HDG Đề ${n}: cấu trúc HSA chưa hợp lệ: ${struct.errors.join(' | ')}`);

    for (const pq of parsed.questions) {
      totalQuestions++;
      const tq = truthByQNum.get(pq.origQNum);
      assert.ok(tq, `HDG Đề ${n} Câu ${pq.origQNum}: không tồn tại trong JSON gốc`);
      assert.ok(pq.prompt && pq.prompt.trim().length > 0, `HDG Đề ${n} Câu ${pq.origQNum}: đề bài rỗng`);
      assert.ok(pq.solution && pq.solution.trim().length > 0, `HDG Đề ${n} Câu ${pq.origQNum}: lời giải rỗng`);

      const expectedAns = normalizeTruthAnswer(tq.answer);
      if (pq.type === 'single') {
        assert.equal(pq.answer, expectedAns, `HDG Đề ${n} Câu ${pq.origQNum}: lệch đáp án TN`);
        assert.equal(pq.options.length, 4, `HDG Đề ${n} Câu ${pq.origQNum}: không đủ 4 phương án`);
        assert.ok(pq.options.every((o) => o && o.trim().length > 0), `HDG Đề ${n} Câu ${pq.origQNum}: có phương án rỗng`);
      } else {
        const graded = practiceEngine.scoreQuestion(pq, expectedAns);
        assert.equal(graded.correct, true, `HDG Đề ${n} Câu ${pq.origQNum}: lệch đáp án điền ngắn`);
      }
      totalAnswersMatched++;

      if (tq.table_html) {
        assert.ok(pq.prompt.includes('<table'), `HDG Đề ${n} Câu ${pq.origQNum}: thiếu bảng stats-table`);
      }
      if (tq.figure_svg) {
        assert.ok(pq._figureRegionsCount >= 1, `HDG Đề ${n} Câu ${pq.origQNum}: thiếu hình vẽ SVG`);
      }

      for (const blob of [pq.prompt, pq.solution, pq.passageContent, ...(pq.options || [])].filter(Boolean)) {
        for (const part of parseForumMath(blob, Infinity)) {
          if (part.type === 'math') {
            assert.doesNotThrow(
              () => renderForumFormula(part.latex, part.display),
              `HDG Đề ${n} Câu ${pq.origQNum}: công thức KaTeX lỗi: ${part.latex}`
            );
            totalMathRendered++;
          }
        }
      }
    }
  }

  assert.equal(totalQuestions, 2350);
  assert.equal(totalAnswersMatched, 2350);
  assert.ok(totalMathRendered > 5000, `Phải render kiểm chứng hàng nghìn công thức KaTeX (thực tế: ${totalMathRendered})`);
});

test('classifyHsaPdfFileName & groupBulkExamSourceFiles nhận diện và xếp đúng thứ tự 1..10 cho bộ tệp full [MC] Bộ đề HSA số X.pdf', () => {
  const combined1 = classifyHsaPdfFileName('[MC] Bộ đề HSA số 1.pdf');
  assert.equal(combined1.examNum, 1);
  assert.equal(combined1.role, 'exam');
  assert.equal(combined1.isSectionOnly, false);

  const combinedNamed = classifyHsaPdfFileName('[MC] Bộ đề HSA số 3 (Đề và Hướng dẫn giải).pdf');
  assert.equal(combinedNamed.examNum, 3);
  assert.equal(combinedNamed.role, 'combined');

  // Thứ tự từ điển kiểu hệ điều hành: 1, 10, 2, 3, ..., 9
  const osOrderFiles = [1, 10, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
    name: `[MC] Bộ đề HSA số ${n}.pdf`
  }));
  const grouped = groupBulkExamSourceFiles(osOrderFiles);
  assert.equal(grouped.groups.length, 10);
  assert.equal(grouped.unmatchedPdfs.length, 0);
  for (let i = 0; i < 10; i++) {
    const g = grouped.groups[i];
    assert.equal(g.kind, 'pdf');
    assert.equal(g.orderNum, i + 1);
    assert.equal(g.pdfFiles.length, 1);
    assert.equal(g.pdfFiles[0].name, `[MC] Bộ đề HSA số ${i + 1}.pdf`);
  }

  // Không gộp nhầm tệp combined vào cặp riêng khi nằm chung thư mục
  const mixed = groupBulkExamSourceFiles([
    { name: '[MC] Bộ đề HSA số 3 (Đề và Hướng dẫn giải).pdf' },
    { name: 'Đề 3 - Bộ đề HSA hoàn chỉnh.pdf' },
    { name: 'Hướng dẫn giải Đề 3 - Bộ đề HSA hoàn chỉnh.pdf' }
  ]);
  assert.equal(mixed.groups.length, 2);
  assert.equal(mixed.unmatchedPdfs.length, 0);
});

const hasCombinedDataset = Boolean(FULL_COMBINED_PDF_DIR && fs.existsSync(FULL_COMBINED_PDF_DIR)) && Boolean(FULL_JSON_DIR && fs.existsSync(FULL_JSON_DIR));

test('Kiểm chứng hồi quy công thức & xử lý trùng tệp khi tải Bộ đề full [MC] Bộ đề HSA số 1.pdf', { skip: !hasCombinedDataset }, async () => {
  const full1Pdf = path.join(FULL_COMBINED_PDF_DIR, '[MC] Bộ đề HSA số 1.pdf');
  const progressEvents = [];
  const parsed = await parseHsaPdfExamFiles([makeNodeFile(full1Pdf)], {
    onProgress: (ev) => progressEvents.push(ev)
  });

  assert.equal(parsed.meta.examType, 'hsa');
  assert.equal(parsed.meta.examMode, 'full');
  assert.equal(parsed.meta.examCode, '01');
  assert.equal(parsed.meta.title, '[MC] Bộ đề HSA số 1');
  assert.equal(parsed.detectedRoles.isCombined, true);
  assert.equal(parsed.detectedRoles.isSolutionOnly, false);
  assert.equal(parsed.questions.length, 235);
  assert.equal(parsed.errors.length, 0, parsed.errors.join(' | '));
  assert.equal(parsed.publishReady, true);
  assert.ok(progressEvents.some((e) => e.isCombined && e.stage === 'exam_pages'));
  assert.ok(progressEvents.some((e) => e.isCombined && e.stage === 'solution_pages'));

  const byNum = new Map(parsed.questions.map((q) => [q.origQNum, q]));

  // Q5: dấu đạo hàm \Delta' không bị đảo thành \Delta ='
  assert.match(byNum.get(5).solution, /\\Delta'=/);
  // Q20: hệ số 2 đứng ngoài \overrightarrow{DB}
  assert.match(byNum.get(20).solution, /2\\overrightarrow\{DB\}/);
  assert.doesNotMatch(byNum.get(20).solution, /\\overrightarrow\{2DB\}/);
  // Q22: điểm A'B giữ nguyên vị trí dấu phẩy trên
  assert.match(byNum.get(22).solution, /A'B/);
  // Q27: vector Oxyz và dấu hai chấm sau (P) không tách công thức
  assert.match(byNum.get(27).prompt, /\\overrightarrow\{IA\}\+\\overrightarrow\{IB\}/);
  assert.match(byNum.get(27).solution, /\$\(P\)\$:\s*\$2\(2\s*\+\s*2t\)/);
  assert.doesNotMatch(byNum.get(27).solution, /2\(2\s*\+\s*2\$:\s*\$t\)/);
  // Q28: không hút | hay hệ số 3 vào trong \overrightarrow
  assert.match(byNum.get(28).prompt, /\\mid\s*\\overrightarrow\{M\s*E\}/);
  assert.doesNotMatch(byNum.get(28).prompt, /\\overrightarrow\{\\mid/);
  assert.match(byNum.get(28).solution, /3\\overrightarrow\{M\s*G\}/);
  // Q43: không dư {} trước _{Q}
  assert.match(byNum.get(43).solution, /\\Delta_\{Q\}/);
  // Q641..645: ngữ liệu Reading comprehension 2 tràn trang kèm biểu đồ SVG
  const q641 = byNum.get(641);
  assert.ok(q641?.passageContent && q641.passageContent.length > 500, 'Câu 641 phải có ngữ liệu Reading comprehension 2');
  assert.ok(q641._passageFigureRegionsCount >= 1, 'Câu 641 phải giữ được vùng biểu đồ của ngữ liệu trang 63');

  // Chọn nhầm Bộ đề full 1 kèm thêm Hướng dẫn giải Đề 1 -> không nhân đôi thành 470 câu, chỉ cảnh báo bỏ qua tệp trùng
  const sol1Pdf = path.join(FULL_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 1 - Bộ đề HSA hoàn chỉnh.pdf');
  const sol2Pdf = path.join(FULL_SOLS_PDF_DIR, 'Hướng dẫn giải Đề 2 - Bộ đề HSA hoàn chỉnh.pdf');
  if (fs.existsSync(sol1Pdf)) {
    const dupParsed = await parseHsaPdfExamFiles([makeNodeFile(full1Pdf), makeNodeFile(sol1Pdf)]);
    assert.equal(dupParsed.questions.length, 235);
    assert.equal(dupParsed.errors.length, 0, dupParsed.errors.join(' | '));
    assert.equal(dupParsed.detectedRoles.isCombined, true);
    assert.ok(dupParsed.warnings.some((w) => /Bộ đề full/i.test(w)));
  }
  if (fs.existsSync(sol2Pdf)) {
    const mismatchParsed = await parseHsaPdfExamFiles([makeNodeFile(full1Pdf), makeNodeFile(sol2Pdf)]);
    assert.ok(mismatchParsed.errors.some((e) => /không khớp/i.test(e)));
  }
});

test('Đọc trực tiếp 100% cả 10 tệp Bộ đề full [MC] Bộ đề HSA số 1..10.pdf (1 tệp/đề, 2.350 câu hỏi, 0 lỗi)', { skip: !hasCombinedDataset }, async () => {
  let totalQuestions = 0;
  let totalAnswersMatched = 0;
  let totalMathRendered = 0;

  for (let n = 1; n <= 10; n++) {
    const combinedPdf = path.join(FULL_COMBINED_PDF_DIR, `[MC] Bộ đề HSA số ${n}.pdf`);
    const truthJson = path.join(FULL_JSON_DIR, `full_exam_${String(n).padStart(2, '0')}.json`);
    const truth = JSON.parse(fs.readFileSync(truthJson, 'utf8'));
    const truthByQNum = new Map();
    for (const sec of truth.sections) {
      for (const q of sec.questions) truthByQNum.set(q.q_num, q);
    }

    const parsed = await parseHsaPdfExamFiles([makeNodeFile(combinedPdf)]);
    assert.equal(parsed.meta.examType, 'hsa', `Full Đề ${n}: sai examType`);
    assert.equal(parsed.meta.examMode, 'full', `Full Đề ${n}: sai examMode`);
    assert.equal(parsed.meta.examCode, String(n).padStart(2, '0'), `Full Đề ${n}: sai examCode`);
    assert.equal(parsed.meta.title, `[MC] Bộ đề HSA số ${n}`, `Full Đề ${n}: phải giữ nguyên tiền tố [MC]`);
    assert.equal(parsed.detectedRoles.isCombined, true, `Full Đề ${n}: phải nhận diện isCombined`);
    assert.equal(parsed.questions.length, 235, `Full Đề ${n}: thiếu câu hỏi (${parsed.questions.length}/235)`);
    assert.equal(parsed.errors.length, 0, `Full Đề ${n}: có lỗi: ${parsed.errors.join(' | ')}`);
    assert.equal(parsed.publishReady, true, `Full Đề ${n}: chưa publishReady`);

    const validated = validateQuestions(parsed.questions, { examType: 'hsa' });
    assert.equal(validated.length, 235, `Full Đề ${n}: validateQuestions không đủ 235 câu`);
    const struct = checkExamStructure('hsa', validated, { requireFull: true });
    assert.equal(struct.valid, true, `Full Đề ${n}: cấu trúc HSA chưa hợp lệ: ${struct.errors.join(' | ')}`);

    for (const pq of parsed.questions) {
      totalQuestions++;
      const tq = truthByQNum.get(pq.origQNum);
      assert.ok(tq, `Full Đề ${n} Câu ${pq.origQNum}: không tồn tại trong JSON gốc`);
      assert.ok(pq.prompt && pq.prompt.trim().length > 0, `Full Đề ${n} Câu ${pq.origQNum}: đề bài rỗng`);
      assert.ok(pq.solution && pq.solution.trim().length > 0, `Full Đề ${n} Câu ${pq.origQNum}: lời giải rỗng`);

      const expectedAns = normalizeTruthAnswer(tq.answer);
      if (pq.type === 'single') {
        assert.equal(pq.answer, expectedAns, `Full Đề ${n} Câu ${pq.origQNum}: lệch đáp án TN`);
        assert.equal(pq.options.length, 4, `Full Đề ${n} Câu ${pq.origQNum}: không đủ 4 phương án`);
        assert.ok(pq.options.every((o) => o && o.trim().length > 0), `Full Đề ${n} Câu ${pq.origQNum}: có phương án rỗng`);
      } else {
        const graded = practiceEngine.scoreQuestion(pq, expectedAns);
        assert.equal(graded.correct, true, `Full Đề ${n} Câu ${pq.origQNum}: lệch đáp án điền ngắn`);
      }
      totalAnswersMatched++;

      if (tq.table_html) {
        assert.ok(pq.prompt.includes('<table'), `Full Đề ${n} Câu ${pq.origQNum}: thiếu bảng stats-table`);
      }
      if (tq.figure_svg) {
        assert.ok(pq._figureRegionsCount >= 1, `Full Đề ${n} Câu ${pq.origQNum}: thiếu hình vẽ SVG`);
      }

      for (const blob of [pq.prompt, pq.solution, pq.passageContent, ...(pq.options || [])].filter(Boolean)) {
        for (const part of parseForumMath(blob, Infinity)) {
          if (part.type === 'math') {
            assert.doesNotThrow(
              () => renderForumFormula(part.latex, part.display),
              `Full Đề ${n} Câu ${pq.origQNum}: công thức KaTeX lỗi: ${part.latex}`
            );
            totalMathRendered++;
          }
        }
      }
    }
  }

  assert.equal(totalQuestions, 2350);
  assert.equal(totalAnswersMatched, 2350);
  assert.ok(totalMathRendered > 5000, `Phải render kiểm chứng hàng nghìn công thức KaTeX (thực tế: ${totalMathRendered})`);
});

test('classifyHsaPdfFileName & groupBulkExamSourceFiles xử lý chuẩn tên tệp có dấu gạch dưới và 3 kiểu bộ đề HSA/TSA', () => {
  const combinedHsa = classifyHsaPdfFileName('[MC]_Bộ_đề_HSA_số_1.pdf');
  assert.equal(combinedHsa.role, 'exam');
  assert.equal(combinedHsa.examTypeHint, 'hsa');
  assert.equal(combinedHsa.examNum, 1);
  assert.equal(combinedHsa.seriesKey, 'hsa:mc_full');

  const examHsaUnder = classifyHsaPdfFileName('Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf');
  const solHsaUnder = classifyHsaPdfFileName('Hướng_dẫn_giải_Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf');
  assert.equal(examHsaUnder.role, 'exam');
  assert.equal(solHsaUnder.role, 'solution');
  assert.equal(examHsaUnder.seriesKey, solHsaUnder.seriesKey);
  assert.equal(examHsaUnder.examNum, solHsaUnder.examNum);

  const grouped = groupBulkExamSourceFiles([
    { name: '[MC]_Bộ_đề_HSA_số_1.pdf' },
    { name: 'Hướng_dẫn_giải_Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf' },
    { name: 'Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf' }
  ]);
  assert.equal(grouped.groups.length, 2);
  const combinedGroup = grouped.groups.find((g) => g.pdfFiles.length === 1);
  const pairGroup = grouped.groups.find((g) => g.pdfFiles.length === 2);
  assert.ok(combinedGroup && pairGroup);
  assert.equal(combinedGroup.pdfFiles[0].name, '[MC]_Bộ_đề_HSA_số_1.pdf');
  assert.equal(pairGroup.pdfFiles[0].name, 'Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf');
  assert.equal(pairGroup.pdfFiles[1].name, 'Hướng_dẫn_giải_Đề_1_-_Bộ_đề_HSA_hoàn_chỉnh.pdf');

  const applied = applySolutionQuestionToExamQuestion(
    { id: 'q_1', origQNum: 1, type: 'short', prompt: 'Tính giá trị $T$.', accepted: [] },
    { origQNum: 1, _rawAnswer: '15,93', solution: 'Ta tính được $T = 15,93$.' },
    { examType: 'hsa' }
  );
  assert.equal(applied.error, '');
  assert.deepEqual(applied.question.accepted, ['15,93', '15.93']);
  assert.equal(applied.question.solution, 'Ta tính được $T = 15,93$.');
});
