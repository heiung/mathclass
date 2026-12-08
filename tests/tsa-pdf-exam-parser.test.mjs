import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseHsaPdfExamFiles, classifyHsaPdfFileName, applySolutionQuestionToExamQuestion } from '../shared/hsa-pdf-exam-parser.mjs';
import { groupBulkExamSourceFiles } from '../shared/word-exam-parser.mjs';
import { validateQuestions, checkExamStructure } from '../worker/questions.mjs';
import { parseForumMath, renderForumFormula } from '../src/features/forum/forum-math.mjs';
import practiceEngine from '../src/features/practice/practice-engine.js';

const TSA_ROOT = process.env.MC_LOCAL_TSA_PDF_ROOT || '';
const TSA_COMBINED_PDF_DIR = TSA_ROOT ? path.join(TSA_ROOT, '[MC] Bộ đề TSA (Đề và Hướng dẫn giải)') : '';
const TSA_JSON_DIR = process.env.MC_LOCAL_TSA_JSON_DIR || '';

function makeNodeFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    name: path.basename(filePath),
    size: buf.byteLength,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  };
}

test('classifyHsaPdfFileName & groupBulkExamSourceFiles nhận diện và sắp xếp đúng 40 bộ đề PDF TSA', () => {
  const info1 = classifyHsaPdfFileName('[MC] Bộ đề TSA số 1.pdf');
  assert.equal(info1.examNum, 1);
  assert.equal(info1.examTypeHint, 'tsa');
  assert.equal(info1.isSectionOnly, false);

  const infoAscii = classifyHsaPdfFileName('MC_Bo_de_TSA_so_40.pdf');
  assert.equal(infoAscii.examNum, 40);
  assert.equal(infoAscii.examTypeHint, 'tsa');

  const mockFiles = [];
  for (let n = 40; n >= 1; n--) {
    mockFiles.push({ name: `[MC] Bộ đề TSA số ${n}.pdf` });
  }
  const grouped = groupBulkExamSourceFiles(mockFiles, { allowPdf: true });
  assert.equal(grouped.groups.length, 40);
  assert.equal(grouped.groups[0].orderNum, 1);
  assert.equal(grouped.groups[39].orderNum, 40);

  // Ghép cặp Full đề + Key TSA dùng dấu gạch dưới và tách riêng Full đề + Key gộp
  const tsaMixed = groupBulkExamSourceFiles(
    [
      { name: '[MC]_Bộ_đề_TSA_số_1.pdf' },
      { name: 'Hướng_dẫn_giải_Đề_1_-_Bộ_đề_TSA_hoàn_chỉnh.pdf' },
      { name: 'Đề_1_-_Bộ_đề_TSA_hoàn_chỉnh.pdf' }
    ],
    { allowPdf: true }
  );
  assert.equal(tsaMixed.groups.length, 2);
  assert.ok(tsaMixed.groups.some((g) => g.pdfFiles.length === 1 && g.pdfFiles[0].name === '[MC]_Bộ_đề_TSA_số_1.pdf'));
  assert.ok(
    tsaMixed.groups.some(
      (g) =>
        g.pdfFiles.length === 2 &&
        g.pdfFiles[0].name === 'Đề_1_-_Bộ_đề_TSA_hoàn_chỉnh.pdf' &&
        g.pdfFiles[1].name === 'Hướng_dẫn_giải_Đề_1_-_Bộ_đề_TSA_hoàn_chỉnh.pdf'
    )
  );
});

test('applySolutionQuestionToExamQuestion ghép chuẩn 5 dạng câu hỏi TSA từ tệp Key độc lập vào Full đề', () => {
  const mult = applySolutionQuestionToExamQuestion(
    { id: 'q_17', origQNum: 17, type: 'multiple', prompt: 'Chọn các khẳng định đúng:', options: ['A1', 'B1', 'C1', 'D1', 'E1'], answers: [] },
    { origQNum: 17, _rawAnswer: 'A, C, E', solution: 'Giải thích chọn nhiều.' },
    { examType: 'tsa' }
  );
  assert.equal(mult.error, '');
  assert.deepEqual(mult.question.answers, ['A', 'C', 'E']);

  const tf = applySolutionQuestionToExamQuestion(
    { id: 'q_26', origQNum: 26, type: 'true_false', prompt: 'Xét tính đúng sai:', statements: ['S1', 'S2', 'S3', 'S4'], answers: [] },
    { origQNum: 26, _rawAnswer: '1-Đ, 2-Đ, 3-S, 4-Đ', solution: 'Giải thích đúng sai.' },
    { examType: 'tsa' }
  );
  assert.equal(tf.error, '');
  assert.deepEqual(tf.question.answers, [true, true, false, true]);

  const dd = applySolutionQuestionToExamQuestion(
    { id: 'q_47', origQNum: 47, type: 'drag_drop', prompt: 'Điền {{1}} và {{2}}.', cards: ['sự công phu', 'tri thức', 'nhiễu'], answer: [] },
    { origQNum: 47, _rawAnswer: '(1) sự công phu; (2) tri thức', solution: 'Giải thích kéo thả.' },
    { examType: 'tsa' }
  );
  assert.equal(dd.error, '');
  assert.deepEqual(dd.question.answer, ['T1', 'T2']);

  const textShort = applySolutionQuestionToExamQuestion(
    { id: 'q_43', origQNum: 43, type: 'short', prompt: 'Điền cụm từ:', accepted: [] },
    { origQNum: 43, _rawAnswer: 'triết nhân', solution: 'Đoạn [3] nêu rõ "triết nhân".' },
    { examType: 'tsa' }
  );
  assert.equal(textShort.error, '');
  assert.deepEqual(textShort.question.accepted, ['triết nhân']);
});

const hasLocalTsaDataset = Boolean(TSA_COMBINED_PDF_DIR && TSA_JSON_DIR && fs.existsSync(TSA_COMBINED_PDF_DIR) && fs.existsSync(TSA_JSON_DIR));

test('Nhận diện trực tiếp PDF gộp TSA (Đề 1 & Đề 40) đủ 100 câu, 5 dạng câu hỏi và khớp 100% đáp án', { skip: !hasLocalTsaDataset }, async () => {
  for (const n of [1, 40]) {
    const pdfPath = path.join(TSA_COMBINED_PDF_DIR, `[MC] Bộ đề TSA số ${n}.pdf`);
    const jsonPath = path.join(TSA_JSON_DIR, `tsa_exam_${String(n).padStart(2, '0')}.json`);
    if (!fs.existsSync(pdfPath) || !fs.existsSync(jsonPath)) continue;

    const parsed = await parseHsaPdfExamFiles([makeNodeFile(pdfPath)], { expectedExamType: 'tsa' });
    assert.equal(parsed.meta.examType, 'tsa');
    assert.equal(parsed.meta.examMode, 'full');
    assert.equal(parsed.meta.examCode, String(n).padStart(2, '0'));
    assert.equal(parsed.meta.title, `[MC] Bộ đề TSA số ${n}`);
    assert.equal(parsed.parseMode, 'tsa_pdf');
    assert.equal(parsed.detectedRoles.isCombined, true);
    assert.equal(parsed.errors.length, 0, `TSA #${n} lỗi: ${parsed.errors.join('; ')}`);
    assert.equal(parsed.questions.length, 100);

    const validated = validateQuestions(parsed.questions, { examType: 'tsa' });
    const struct = checkExamStructure('tsa', validated, { requireFull: true });
    assert.equal(struct.valid, true, struct.errors.join('; '));
    assert.deepEqual(struct.counts, { part_1: 40, part_2: 20, part_3: 40 });

    const truth = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const truthQs = truth.sections.flatMap((s) => s.questions);
    assert.equal(truthQs.length, 100);

    for (let i = 0; i < 100; i++) {
      const pq = validated[i];
      const tq = truthQs[i];
      let resp;
      if (pq.type === 'single') resp = tq.answer;
      else if (pq.type === 'multiple') resp = tq.answer;
      else if (pq.type === 'true_false') resp = tq.answer;
      else if (pq.type === 'short') resp = String(tq.answer);
      else if (pq.type === 'fill_blank') resp = tq.blanks.map((b) => b.answer);
      else if (pq.type === 'drag_drop') resp = tq.blanks.map((b) => `T${tq.word_bank.indexOf(b.answer) + 1}`);
      const graded = practiceEngine.scoreQuestion(pq, resp);
      assert.equal(graded.correct, true, `TSA #${n} Câu ${tq.q_num} (${pq.type}) không khớp đáp án gốc`);

      for (const txt of [pq.prompt, pq.solution, pq.passageContent, ...(pq.options || []), ...(pq.statements || []), ...(pq.cards || [])].filter(Boolean)) {
        for (const part of parseForumMath(txt, Infinity)) {
          if (part.type !== 'text') {
            assert.doesNotThrow(() => renderForumFormula(part.latex, part.type === 'display'));
          }
        }
      }
    }
  }
});
