// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Bộ phân tích trực tiếp cặp tệp PDF bộ đề HSA (Đề thi + Hướng dẫn giải)
// Huấn luyện theo cấu trúc lập trình Chromium + KaTeX của bộ đề HSA MC
// Hoạt động đồng nhất trên trình duyệt (kèm cắt ảnh hình vẽ SVG sang PNG qua Canvas) và Node.js (kiểm thử).
import katex from 'katex';
import { checkExamStructure, HSA_ALL_PART3_SUBJECTS } from '../worker/questions.mjs';

const PDF_WORKER_SRC = '/pdfjs/pdf.worker.min.mjs';

const ENG_SUBSECTION_TITLES = [
  'Sentence completion',
  'Synonyms',
  'Antonyms',
  'Dialogue completion',
  'Dialogue arrangement',
  'Sentence rewriting',
  'Sentence combination',
  'Cloze text',
  'Reading comprehension 1',
  'Reading comprehension 2',
  'Logical thinking and problem solving'
];

const SECTION_BAR_BG_COLORS = new Set([
  '#e8f1fd', '#eef4ff', '#eef2ff', '#e0f2fe', '#ecfdf5',
  '#f0fdf4', '#fef3c7', '#f0fdfa', '#f5f3ff', '#e2f6f6',
  '#e6f7f7', '#fef7ed', '#edf2f7'
]);

const DARK_TEXT_COLORS = new Set([
  '#0f1f38', '#334155', '#006a70', '#072657', '#013f93', '#000000', '#1e293b', '#064e52'
]);

const UNICODE_TO_LATEX = new Map([
  ['−', '-'],
  ['–', '-'],
  ['×', '\\times '],
  ['⋅', '\\cdot '],
  ['·', '\\cdot '],
  ['≤', '\\le '],
  ['≥', '\\ge '],
  ['≠', '\\ne '],
  ['≈', '\\approx '],
  ['∈', '\\in '],
  ['∉', '\\notin '],
  ['⊂', '\\subset '],
  ['⊃', '\\supset '],
  ['⊆', '\\subseteq '],
  ['⊇', '\\supseteq '],
  ['∩', '\\cap '],
  ['∪', '\\cup '],
  ['∅', '\\emptyset '],
  ['∞', '\\infty '],
  ['⊥', '\\perp '],
  ['∥', '\\parallel '],
  ['⇒', '\\Rightarrow '],
  ['⇔', '\\Leftrightarrow '],
  ['→', '\\to '],
  ['⟶', '\\longrightarrow '],
  ['⇌', '\\rightleftharpoons '],
  ['↑', '\\uparrow '],
  ['↓', '\\downarrow '],
  ['±', '\\pm '],
  ['∓', '\\mp '],
  ['∣', '\\mid '],
  ['≡', '\\equiv '],
  ['∀', '\\forall '],
  ['∃', '\\exists '],
  ['△', '\\triangle '],
  ['Δ', '\\Delta '],
  ['Ω', '\\Omega '],
  ['Φ', '\\Phi '],
  ['Γ', '\\Gamma '],
  ['Λ', '\\Lambda '],
  ['Π', '\\Pi '],
  ['Σ', '\\Sigma '],
  ['Θ', '\\Theta '],
  ['α', '\\alpha '],
  ['β', '\\beta '],
  ['γ', '\\gamma '],
  ['δ', '\\delta '],
  ['ε', '\\varepsilon '],
  ['ϵ', '\\epsilon '],
  ['ζ', '\\zeta '],
  ['η', '\\eta '],
  ['θ', '\\theta '],
  ['λ', '\\lambda '],
  ['μ', '\\mu '],
  ['ν', '\\nu '],
  ['π', '\\pi '],
  ['ρ', '\\rho '],
  ['σ', '\\sigma '],
  ['τ', '\\tau '],
  ['φ', '\\varphi '],
  ['ϕ', '\\phi '],
  ['ω', '\\omega '],
  ['ℓ', '\\ell '],
  ['…', '\\dots '],
  ['⋯', '\\cdots '],
  ['⌊', '\\lfloor '],
  ['⌋', '\\rfloor '],
  ['⌈', '\\lceil '],
  ['⌉', '\\rceil '],
  ['∼', '\\sim '],
  ['≲', '\\lesssim '],
  ['≫', '\\gg '],
  ['∝', '\\propto '],
  ['•', '\\bullet '],
  ['∖', '\\setminus '],
  ['∫', '\\int '],
  ['∑', '\\sum '],
  ['∏', '\\prod '],
  ['′', "'"],
  ['°', '^\\circ '],
  ['∘', '^\\circ '],
  ['\uE020', '\\not '],
  ['𝔸', '\\mathbb{A}'], ['𝔹', '\\mathbb{B}'], ['ℂ', '\\mathbb{C}'], ['ℕ', '\\mathbb{N}'],
  ['ℚ', '\\mathbb{Q}'], ['ℝ', '\\mathbb{R}'], ['ℤ', '\\mathbb{Z}']
]);

const MATH_FUNC_NAMES = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'ln', 'log', 'lg', 'lim', 'min', 'max', 'sup', 'inf', 'gcd', 'det', 'mod', 'exp'
]);

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function isPdfFileName(name = '') {
  return /\.pdf$/i.test(String(name || '').trim());
}

export function classifyHsaPdfFileName(fileName = '') {
  const norm = String(fileName || '').normalize('NFC').trim();
  const base = norm.replace(/\.pdf$/i, '');
  const ascii = stripDiacritics(base)
    .toLowerCase()
    .replace(/[_–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const examTypeHint = /(?:^|[^a-z0-9])tsa(?:$|[^a-z0-9])/i.test(ascii)
    ? 'tsa'
    : /(?:^|[^a-z0-9])hsa(?:$|[^a-z0-9])/i.test(ascii)
      ? 'hsa'
      : '';
  const hasSolutionWord =
    /\b(?:huong\s*dan\s*giai|hdg|loi\s*giai|giai\s*chi\s*tiet|dap\s*an|answer\s*key|key)\b/i.test(ascii);
  const isMcCombinedTitle =
    !hasSolutionWord &&
    !/\bhoan\s*chinh\b/i.test(ascii) &&
    /\[?\bmc\b\]?\s*bo\s*de\s*(?:hsa|tsa)\s*so\s*0*\d{1,3}\b/i.test(ascii);
  const isCombinedName =
    /\bde\s*(?:\+|va|&|kem)\s*(?:dap\s*an[\s.&+-]*)*(?:huong\s*dan\s*giai|hdg|loi\s*giai|giai|dap\s*an|key)\b/i.test(ascii) ||
    /\b(?:tai\s*lieu\s*gop|bo\s*de\s*full|full\s*de\s*(?:\+|va|&|kem)\s*key)\b/i.test(ascii);
  const isSolution = !isCombinedName && hasSolutionWord;
  const numPattern =
    /(?:^|[^a-z0-9])(?:bo\s*de|ma\s*de|de)(?:[\s._-]*(?:thi|tham\s*khao|hsa|tsa|thptqg|hoan\s*chinh|tong\s*hop|full|so))*[\s._-]*0*(\d{1,3})(?!\d)/i;
  const numMatch = numPattern.exec(ascii);
  const examNum = numMatch ? Number(numMatch[1]) : null;

  // Chuẩn hóa chuỗi phân loại bộ đề (ví dụ "bo de hsa hoan chinh" vs "tu duy dinh luong")
  let seriesPart = ascii
    .replace(/\[?\bmc\b\]?/gi, ' ')
    .replace(/\bde\s*(?:\+|va|&|kem)\s*(?:dap\s*an[\s.&+-]*)*(?:huong\s*dan\s*giai|hdg|loi\s*giai|giai|dap\s*an|key)\b/gi, ' ')
    .replace(/\b(?:huong\s*dan\s*giai|hdg|loi\s*giai|giai\s*chi\s*tiet|dap\s*an|answer\s*key|key)\b/gi, ' ')
    .replace(new RegExp(numPattern.source, 'gi'), ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!seriesPart) seriesPart = examTypeHint || 'hsa';

  const isSectionOnly = /(?:dinh\s*luong|dinh\s*tinh|vat\s*l[iy]|hoa\s*hoc|sinh\s*hoc|lich\s*su|dia\s*l[iy]|tieng\s*anh|tu\s*duy\s*toan\s*hoc|tu\s*duy\s*doc\s*hieu|giai\s*quyet\s*van\s*de)/i.test(seriesPart)
    && !/hoan\s*chinh|tong\s*hop|full/i.test(seriesPart);
  const seriesKey = isSectionOnly
    ? `${examTypeHint || 'exam'}:section:${seriesPart}`
    : isMcCombinedTitle
      ? `${examTypeHint || 'exam'}:mc_full`
      : `${examTypeHint || 'exam'}:full`;

  return {
    role: isCombinedName ? 'combined' : (isSolution ? 'solution' : 'exam'),
    examNum,
    examTypeHint,
    seriesKey,
    isSectionOnly
  };
}

function mulMatrix(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ];
}

function applyMatrix(m, x, y) {
  return [
    m[0] * x + m[2] * y + m[4],
    m[1] * x + m[3] * y + m[5]
  ];
}

function normalizeColorHex(c) {
  if (!c) return '';
  if (typeof c === 'string') return c.trim().toLowerCase();
  if (Array.isArray(c) && c.length >= 3) {
    const toHex = (v) => {
      const n = v <= 1 ? Math.round(v * 255) : Math.round(v);
      return Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    };
    return `#${toHex(c[0])}${toHex(c[1])}${toHex(c[2])}`;
  }
  return '';
}

function isNearZero(v, tol = 0.02) {
  return Math.abs(v) <= tol;
}

function overlapX(a0, a1, b0, b1, pad = 1.5) {
  return Math.min(a1, b1) - Math.max(a0, b0) >= -pad;
}

function intersectBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return [
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
    Math.min(a[2], b[2]),
    Math.min(a[3], b[3])
  ];
}

async function resolvePdfjs(providedLib) {
  if (providedLib) return providedLib;
  const mod = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return mod;
}

async function openPdfDoc(rawBytes, pdfjsLib) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (isBrowser && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
  }
  const opts = isBrowser
    ? {
        data: bytes,
        isEvalSupported: false,
        disableFontFace: true,
        enableXfa: false,
        maxImageSize: 16000000,
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        wasmUrl: '/pdfjs/wasm/'
      }
    : {
        data: bytes,
        isEvalSupported: false,
        useSystemFonts: false,
        verbosity: 0
      };
  const task = pdfjsLib.getDocument(opts);
  const doc = await task.promise;
  return { doc, task };
}

/** Trích xuất text item theo tọa độ + vector operators (căn thức, phân số, mũi tên, bảng, vòng tròn A-D, vùng hình vẽ SVG) từ 1 trang PDF. */
async function extractPageLayout(page, pageNum, pdfjsLib) {
  const OPS = pdfjsLib.OPS;
  const vp = page.getViewport({ scale: 1 });
  const pageW = vp.width || 595.28;
  const pageH = vp.height || 841.89;
  const contentTopY = pageH - 34;   // ~808pt (dưới vạch kẻ header chạy ~812pt, giữ đủ nội dung đầu trang ~798pt)
  const contentBottomY = 29;        // trên vạch kẻ footer chạy ~26pt, giữ đủ nội dung cuối trang ~35pt

  const [tc, ops] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
  const styles = tc.styles || {};

  // 1. Lọc các mục văn bản nằm ngang trong vùng nội dung (bỏ watermark xoay -24deg và header/footer)
  const items = [];
  for (let i = 0; i < tc.items.length; i++) {
    const it = tc.items[i];
    if (!it || typeof it.str !== 'string' || it.str === '') continue;
    const tr = it.transform;
    if (!tr || !isNearZero(tr[1], 0.02) || !isNearZero(tr[2], 0.02)) continue;
    const x0 = tr[4];
    const y = tr[5];
    if (y > contentTopY || y < contentBottomY) continue;
    const h = Math.abs(it.height || tr[3] || 9.9);
    const w = Math.max(0, Number(it.width) || 0);
    const st = styles[it.fontName] || {};
    const ascent = Number(st.ascent ?? 1);
    const descent = Number(st.descent ?? -0.265);
    const isSystemFallbackFont = Math.abs(ascent - 1.0791015625) < 0.015;
    if (isSystemFallbackFont && h <= 6.8 && (y > pageH - 38 || y < 31)) continue;
    const isMathAms = Math.abs(ascent - 1.003) < 0.015 && Math.abs(descent - (-0.463)) < 0.04;
    const isProse = isSystemFallbackFont || (!isMathAms && Math.abs(ascent - 1) < 0.01 && Math.abs(descent - (-0.265)) < 0.03);
    const isMathItalic = Math.abs(ascent - 0.717) < 0.02;
    const isMathMain = Math.abs(ascent - 0.903) < 0.02;
    const isMathSize = ascent > 1.15;
    const isMath = !isProse;
    // Bỏ khoảng trắng rỗng giả do pdfjs tạo giữa các bước nhảy TJ/Td (đặc biệt trong font KaTeX rộng 20-400pt)
    if (it.str.trim() === '') {
      if (isMath || h < 0.5 || w > 8) continue;
    }

    items.push({
      idx: items.length,
      str: it.str,
      x0,
      x1: x0 + w,
      y,
      h,
      w,
      fontName: it.fontName,
      ascent,
      descent,
      isProse,
      isMath,
      isMathItalic,
      isMathMain,
      isMathAms,
      isMathSize
    });
  }

  // 1b. Chuẩn hóa dấu tiếng Việt tách rời và ký tự fallback bên trong KaTeX \text{...}
  const normalizedItems = normalizeExtractedMathTextItems(items);

  // 2. Duyệt OperatorList theo CTM stack và Clip stack
  const ctmStack = [[1, 0, 0, 1, 0, 0]];
  const clipStack = [[0, 0, pageW, pageH]];
  let fillHex = '';
  let strokeHex = '';

  const radicals = [];
  const rightArrows = [];
  const vecArrows = [];
  const wideHats = [];
  const tallBrackets = [];
  const thinRules = [];
  const optCircles = [];
  const optSquares = [];
  const ddChipBoxes = [];
  const rawSlotRects = [];
  const qNumBadges = [];
  const cardDividers = [];
  const clusterLeftBars = [];
  const passageBoxes = [];
  const passageBorders = [];
  const subsectionBars = [];
  const sectionBars = [];
  const statsTableLines = [];
  const akTableLines = [];
  const solRecapBoxes = [];
  const solAnsPills = [];
  const poemLeftBars = [];
  const quoteBoxes = [];
  const fillBoxes = [];
  const graphicPaths = [];

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.save) {
      ctmStack.push([...ctmStack[ctmStack.length - 1]]);
      clipStack.push(clipStack[clipStack.length - 1] ? [...clipStack[clipStack.length - 1]] : null);
    } else if (fn === OPS.restore) {
      if (ctmStack.length > 1) ctmStack.pop();
      if (clipStack.length > 1) clipStack.pop();
    } else if (fn === OPS.transform && Array.isArray(args)) {
      ctmStack[ctmStack.length - 1] = mulMatrix(ctmStack[ctmStack.length - 1], args);
    } else if (fn === OPS.setFillRGBColor) {
      fillHex = normalizeColorHex(args?.[0]);
    } else if (fn === OPS.setStrokeRGBColor) {
      strokeHex = normalizeColorHex(args?.[0]);
    } else if (fn === OPS.constructPath && args?.[2]) {
      const ctm = ctmStack[ctmStack.length - 1];
      const mm = args[2];
      const [px0, py0] = applyMatrix(ctm, mm[0], mm[1]);
      const [px1, py1] = applyMatrix(ctm, mm[2], mm[3]);
      const bx0 = Math.min(px0, px1);
      const by0 = Math.min(py0, py1);
      const bx1 = Math.max(px0, px1);
      const by1 = Math.max(py0, py1);
      const rawW = bx1 - bx0;
      const rawH = by1 - by0;
      const drawOp = args[0];
      const coordsLen = args[1]?.[0]?.length || 0;

      // Clip box: trong pdfjs v6, OPS.clip / OPS.eoClip đứng ngay trước constructPath(OPS.endPath)
      if (drawOp === OPS.endPath) {
        const prevFn = i > 0 ? ops.fnArray[i - 1] : null;
        if (prevFn === OPS.clip || prevFn === OPS.eoClip) {
          clipStack[clipStack.length - 1] = intersectBox(clipStack[clipStack.length - 1], [bx0, by0, bx1, by1]);
        }
        continue;
      }

      // Bỏ nền trắng toàn trang / đường kẻ ngoài vùng nội dung (dùng hộp đã clip để không bỏ sót .cluster-passage cắt qua ngắt trang)
      const curClip = clipStack[clipStack.length - 1];
      const clipped = curClip ? intersectBox([bx0, by0, bx1, by1], curClip) : [bx0, by0, bx1, by1];
      const cw = clipped[2] - clipped[0];
      const ch = clipped[3] - clipped[1];
      const isDarkTextStrokeOrFill = DARK_TEXT_COLORS.has(fillHex) || DARK_TEXT_COLORS.has(strokeHex);
      const isWhiteInsideSolPill =
        drawOp === OPS.fill &&
        fillHex === '#ffffff' &&
        solAnsPills.some((p) => bx0 >= p.x0 - 2 && bx0 <= p.x1 + 2 && by0 >= p.y0 - 4 && by1 <= p.y1 + 4);
      const isSpecialMathSvg =
        drawOp === OPS.fill &&
        (isDarkTextStrokeOrFill || isWhiteInsideSolPill) &&
        (coordsLen === 158 || coordsLen === 169 || (rawW > 1200 && (bx1 > 1000 || bx0 < -400)));
      const isWhitePillThinRule =
        isWhiteInsideSolPill && coordsLen === 13 && rawH <= 1.5 && rawW >= 2.2 && rawW <= 260;
      if (!isSpecialMathSvg && !isWhitePillThinRule) {
        if (ch > 775 || clipped[3] < contentBottomY - 5 || clipped[1] > contentTopY + 5) continue;
        if (fillHex === '#ffffff' && strokeHex === '#ffffff' && drawOp === OPS.fill) continue;
      }

      // A. Toán tử KaTeX SVG: \sqrt (mở rộng sang phải > 1500pt, coordsLen === 158)
      if (drawOp === OPS.fill && (coordsLen === 158 || (rawW > 1200 && bx1 > 1000 && rawH >= 4 && rawH <= 60)) && (DARK_TEXT_COLORS.has(fillHex) || isWhiteInsideSolPill)) {
        radicals.push({
          x0: bx0,
          x1: Math.min(pageW - 20, curClip ? curClip[2] : bx0 + 60),
          y0: by0,
          y1: by1,
          h: rawH
        });
        continue;
      }

      // B. Toán tử KaTeX SVG: \overrightarrow / \xrightarrow (mở rộng sang trái < -500pt, coordsLen === 169)
      if (drawOp === OPS.fill && (coordsLen === 169 || (rawW > 1200 && bx0 < -400 && rawH >= 2 && rawH <= 15)) && DARK_TEXT_COLORS.has(fillHex)) {
        rightArrows.push({
          x0: Math.max(30, curClip ? curClip[0] : bx1 - 24),
          x1: bx1,
          y0: by0,
          y1: by1
        });
        continue;
      }

      // C. Toán tử KaTeX SVG: \vec nhỏ trên 1 ký tự (coordsLen === 146)
      if (drawOp === OPS.fill && coordsLen === 146 && rawW >= 2 && rawW <= 12 && rawH >= 1 && rawH <= 6 && DARK_TEXT_COLORS.has(fillHex)) {
        vecArrows.push({ x0: bx0, x1: bx1, y0: by0, y1: by1 });
        continue;
      }

      // D. Toán tử KaTeX SVG: \widehat (coordsLen === 59)
      if (drawOp === OPS.fill && coordsLen === 59 && rawW >= 5 && rawW <= 65 && rawH >= 1 && rawH <= 7 && DARK_TEXT_COLORS.has(fillHex)) {
        wideHats.push({ x0: bx0, x1: bx1, y0: by0, y1: by1 });
        continue;
      }

      // D2. Toán tử KaTeX SVG: ngoặc vuông cao \left[ của hệ hoặc (coordsLen === 68, rộng 2-6.5pt, cao >= 20pt)
      if (drawOp === OPS.fill && coordsLen === 68 && rawW >= 2 && rawW <= 6.5 && rawH >= 20 && rawH <= 140 && DARK_TEXT_COLORS.has(fillHex)) {
        tallBrackets.push({ x0: bx0, x1: bx1, y0: by0, y1: by1, h: rawH });
        continue;
      }

      // E. Vòng tròn phương án A/B/C/D (.opt-circle) và ô vuông chọn nhiều đáp án A-F (.opt-square của TSA)
      if (drawOp === OPS.stroke && strokeHex === '#013f93' && rawW >= 9.5 && rawW <= 13.5 && rawH >= 9.5 && rawH <= 13.5 && coordsLen >= 100) {
        optCircles.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2 });
        continue;
      }
      if (drawOp === OPS.stroke && strokeHex === '#5b21b6' && rawW >= 9.5 && rawW <= 13.5 && rawH >= 9.5 && rawH <= 13.5) {
        optSquares.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2 });
        continue;
      }
      if (drawOp === OPS.fill && fillHex === '#faf5ff' && rawW >= 9.5 && rawW <= 13.5 && rawH >= 9.5 && rawH <= 13.5) {
        continue;
      }

      // E2. Thẻ kéo thả (.dd-chip) nằm bên trong khung kho thẻ (.dd-bank #fffbeb) của TSA
      if (
        drawOp === OPS.stroke &&
        strokeHex === '#013f93' &&
        rawH >= 13 &&
        rawH <= 42 &&
        rawW >= 13 &&
        rawW <= 500 &&
        quoteBoxes.some((qb) => bx0 >= qb.x0 - 2 && bx1 <= qb.x1 + 2 && by0 >= qb.y0 - 2 && by1 <= qb.y1 + 2)
      ) {
        ddChipBoxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }

      // E3. Ghi nhận ứng viên ô thả thẻ / điền khuyết nội dòng (.drop-slot / .fill-inline-slot của TSA)
      if (drawOp === OPS.fill && (fillHex === '#eef4ff' || fillHex === '#f8fafc') && rawW >= 48 && rawW <= 145 && rawH >= 9.5 && rawH <= 21 && bx0 >= 38) {
        rawSlotRects.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, kind: fillHex === '#eef4ff' ? 'drop' : 'fill' });
      }

      // F. Nhãn số câu (.q-num: fill #eef4ff, cao ~15-19pt, rộng 28-72pt ở lề trái)
      if (drawOp === OPS.fill && fillHex === '#eef4ff' && rawH >= 13 && rawH <= 21 && rawW >= 26 && rawW <= 76 && bx0 >= 38 && bx0 <= 72) {
        qNumBadges.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }

      // G. Thanh phân cách đáy thẻ câu hỏi (.question-card border-bottom #e2e8f0)
      if (drawOp === OPS.fill && fillHex === '#e2e8f0' && rawW > 380 && rawH <= 1.6) {
        cardDividers.push({ x0: bx0, y: (by0 + by1) / 2, x1: bx1 });
        continue;
      }

      // H. Viền trái câu hỏi thuộc chùm ngữ liệu (.question-card.is-cluster-q)
      if (drawOp === OPS.fill && fillHex === '#cbd5e1' && rawW >= 1 && rawW <= 3.5 && rawH >= 20 && bx0 >= 41 && bx0 <= 48) {
        clusterLeftBars.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }

      // I. Khối ngữ liệu (.cluster-passage: nền #f8fbff, viền #93b4e0 / #a5b4fc / #81d4d5 — dùng tọa độ đã kẹp trong vùng trang để hỗ trợ ngữ liệu tràn trang)
      if (drawOp === OPS.fill && fillHex === '#f8fbff' && cw > 350 && ch > 18) {
        passageBoxes.push({
          x0: clipped[0],
          y0: Math.max(contentBottomY, clipped[1]),
          x1: clipped[2],
          y1: Math.min(contentTopY, clipped[3])
        });
        continue;
      }
      const isPassageBorderColor = (hex) => hex === '#93b4e0' || hex === '#a5b4fc' || hex === '#81d4d5';
      if (((drawOp === OPS.fill && isPassageBorderColor(fillHex)) || (drawOp === OPS.stroke && isPassageBorderColor(strokeHex))) && cw > 350 && ch > 18) {
        passageBorders.push({
          x0: clipped[0],
          y0: Math.max(contentBottomY, clipped[1]),
          x1: clipped[2],
          y1: Math.min(contentTopY, clipped[3])
        });
        continue;
      }

      // J. Thanh tiểu mục Tiếng Anh (.subsection-bar: nền #f1f5f9 rộng > 350pt)
      if (drawOp === OPS.fill && fillHex === '#f1f5f9' && rawW > 350 && rawH >= 15 && rawH <= 62) {
        subsectionBars.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }

      // K. Thanh tiêu đề phần thi (.section-bar)
      if (drawOp === OPS.fill && SECTION_BAR_BG_COLORS.has(fillHex) && rawW > 350 && rawH >= 18 && rawH <= 48) {
        sectionBars.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, fill: fillHex });
        continue;
      }

      // L. Hộp trích dẫn / thơ / điền đáp án / recap lời giải
      if (drawOp === OPS.fill && fillHex === '#6366f1' && rawW <= 4.5 && rawH >= 18) {
        poemLeftBars.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }
      if (drawOp === OPS.fill && fillHex === '#fffbeb' && rawW > 200 && rawH >= 16) {
        quoteBoxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }
      if (drawOp === OPS.fill && fillHex === '#f8fafc' && rawW > 350 && rawH >= 18) {
        solRecapBoxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }
      if (drawOp === OPS.fill && fillHex === '#006a70' && rawW >= 25 && rawW <= 525 && rawH >= 11 && rawH <= 44 && bx0 >= 38) {
        solAnsPills.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }
      if (((drawOp === OPS.stroke && strokeHex === '#64748b') || (drawOp === OPS.fill && fillHex === '#64748b')) && rawW >= 140 && rawW <= 360 && rawH >= 14 && rawH <= 32 && bx0 < 85) {
        fillBoxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
        continue;
      }

      // M. Đường lưới bảng số liệu stats-table (#94a3b8) và bảng đáp án nhanh ak-table (#cbd5e1)
      if (drawOp === OPS.fill && fillHex === '#94a3b8' && ((rawH <= 1.5 && rawW >= 8) || (rawW <= 1.5 && rawH >= 8))) {
        statsTableLines.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, horiz: rawH <= 1.5 });
        continue;
      }
      if (drawOp === OPS.fill && fillHex === '#cbd5e1' && ((rawH <= 1.5 && rawW >= 15) || (rawW <= 1.5 && rawH >= 10))) {
        akTableLines.push({ x0: bx0, y0: by0, x1: bx1, y1: by1, horiz: rawH <= 1.5 });
        continue;
      }

      // N. Thanh ngang mảnh tối màu (hoặc màu trắng trong .sol-ans-pill): phân số \frac, gạch ngang trên \overline, gạch chân <u>
      if (drawOp === OPS.fill && coordsLen === 13 && rawH <= 1.5 && rawW >= 2.2 && rawW <= 260 && (DARK_TEXT_COLORS.has(fillHex) || isWhitePillThinRule)) {
        thinRules.push({ x0: bx0, x1: bx1, y0: by0, y1: by1, y: (by0 + by1) / 2, w: rawW });
        continue;
      }

      // O. Bỏ qua các khung UI trang trí chuẩn khác (chỉ kiểm tra fillHex cho lệnh fill và strokeHex cho lệnh stroke)
      const isStrokeOnly = drawOp === OPS.stroke;
      const isRoundedSvgFrame =
        isStrokeOnly &&
        (strokeHex === '#cbd5e1' || strokeHex === '#d5e1f0') &&
        rawW >= 140 &&
        rawW <= 515 &&
        rawH >= 45 &&
        rawH <= 380;
      const isUiChrome =
        !isRoundedSvgFrame && (
          isStrokeOnly
            ? (
                strokeHex === '#c7daf7' ||
                strokeHex === '#fde68a' ||
                strokeHex === '#d5e1f0' ||
                strokeHex === '#b9cce4' ||
                strokeHex === '#bfdbfe' ||
                strokeHex === '#ddd6fe' ||
                strokeHex === '#a7f3d0' ||
                strokeHex === '#fed7aa' ||
                strokeHex === '#93c5fd' ||
                strokeHex === '#a5b4fc' ||
                strokeHex === '#81d4d5' ||
                (strokeHex === '#e2e8f0' && rawW > 480) ||
                (strokeHex === '#475569' && rawW >= 8 && rawW <= 14 && rawH >= 8 && rawH <= 14) ||
                (strokeHex === '#d97706' && rawW > 200 && rawH >= 16)
              )
            : (
                (fillHex === '#eef4ff' && rawH <= 28) ||
                fillHex === '#c7daf7' ||
                fillHex === '#fef3c7' ||
                fillHex === '#fde68a' ||
                fillHex === '#d5e1f0' ||
                fillHex === '#dbeafe' ||
                fillHex === '#eff6ff' ||
                fillHex === '#f5f3ff' ||
                fillHex === '#ecfdf5' ||
                fillHex === '#fff7ed' ||
                fillHex === '#f1f5f9' ||
                fillHex === '#f8fafc' ||
                fillHex === '#b9cce4' ||
                (fillHex === '#d97706' && rawW > 200 && rawH >= 16) ||
                ((fillHex === '#013f93' || fillHex === '#3730a3' || fillHex === '#006a70') && rawW <= 6.5 && rawH >= 15) ||
                ((fillHex === '#072657' || fillHex === '#006a70') && rawW > 350 && rawH <= 120) ||
                (fillHex === '#0f3d7a' && rawW > 350) ||
                (fillHex === '#013f93' && rawW > 350 && rawH <= 60) ||
                (fillHex === '#3730a3' && rawW > 350) ||
                (fillHex === '#d97706' && rawW <= 6 && rawH > 15) ||
                (fillHex === '#f6f9fe' && rawW > 350) ||
                (fillHex === '#cbd5e1' && rawW > 480) ||
                ((fillHex === '#93b4e0' || fillHex === '#a5b4fc' || fillHex === '#81d4d5') && rawW > 350)
              )
        );

      if (!isUiChrome && (cw > 0.5 || ch > 0.5) && Math.max(cw, ch) >= 2.5 && cw < pageW * 0.96 && ch < 460) {
        // Loại bỏ các đường viền chữ cái / nền thẻ rất rộng sát mép lề trái-phải
        const isPageWideFrame = clipped[0] <= 40 && clipped[2] >= 554 && ch > 25;
        if (!isPageWideFrame) {
          graphicPaths.push({
            x0: clipped[0],
            y0: clipped[1],
            x1: clipped[2],
            y1: clipped[3],
            fill: fillHex,
            stroke: strokeHex,
            op: drawOp,
            isSvgFrame: isRoundedSvgFrame
          });
        }
      }
    }
  }

  // Xác thực các ô thả thẻ / điền khuyết nội dòng (.drop-slot / .fill-inline-slot) và đổi nhãn (1), (2)... sang {{1}}, {{2}}...
  const inlineSlotBoxes = [];
  const slotDropItemIdxs = new Set();
  for (const r of rawSlotRects) {
    const inside = normalizedItems
      .filter((it) => it.x0 >= r.x0 - 2 && it.x1 <= r.x1 + 2 && it.y >= r.y0 - 2 && it.y <= r.y1 + 2 && it.str.trim() !== '')
      .sort((a, b) => a.x0 - b.x0);
    if (!inside.length) continue;
    const joined = inside.map((it) => it.str.trim()).join('');
    const sm = /^\((\d{1,2})\)$/.exec(joined);
    if (!sm) continue;
    const slotNum = Number(sm[1]);
    if (slotNum < 1 || slotNum > 10) continue;
    const anchor = inside[0];
    anchor.str = `{{${slotNum}}}`;
    anchor.x0 = r.x0;
    anchor.x1 = r.x1;
    anchor.w = Math.max(1, r.x1 - r.x0);
    anchor.isProse = true;
    anchor.isMath = false;
    for (let k = 1; k < inside.length; k++) slotDropItemIdxs.add(inside[k].idx);
    inlineSlotBoxes.push({ ...r, slotNum });
  }
  const finalItems = slotDropItemIdxs.size
    ? normalizedItems.filter((it) => !slotDropItemIdxs.has(it.idx)).map((it, i) => ({ ...it, idx: i }))
    : normalizedItems;

  const insideInlineSlot = (b) =>
    inlineSlotBoxes.some((s) => b.x0 >= s.x0 - 2.5 && b.x1 <= s.x1 + 2.5 && b.y0 >= s.y0 - 2.5 && b.y1 <= s.y1 + 2.5);
  const ddBankBoxes = quoteBoxes.filter(
    (qb) =>
      ddChipBoxes.some((c) => c.x0 >= qb.x0 - 2 && c.x1 <= qb.x1 + 2 && c.y0 >= qb.y0 - 2 && c.y1 <= qb.y1 + 2) ||
      /KEO\s+THA\s+CAC\s+PHUONG\s+AN/i.test(
        stripDiacritics(
          finalItems
            .filter((it) => it.x0 >= qb.x0 - 2 && it.x1 <= qb.x1 + 2 && it.y >= qb.y0 - 2 && it.y <= qb.y1 + 2)
            .map((it) => it.str)
            .join('')
        )
      )
  );
  const insideDdBank = (b) =>
    ddBankBoxes.some((qb) => b.x0 >= qb.x0 - 3 && b.x1 <= qb.x1 + 3 && b.y0 >= qb.y0 - 3 && b.y1 <= qb.y1 + 3);

  const filteredThinRules = inlineSlotBoxes.length ? thinRules.filter((r) => !insideInlineSlot(r)) : thinRules;
  const filteredStatsTableLines = inlineSlotBoxes.length ? statsTableLines.filter((l) => !insideInlineSlot(l)) : statsTableLines;
  const filteredGraphicPaths = (inlineSlotBoxes.length || ddBankBoxes.length)
    ? graphicPaths.filter((p) => !insideInlineSlot(p) && !insideDdBank(p))
    : graphicPaths;

  // Lọc sectionBars thực sự (loại bỏ hàng tiêu đề bảng stats-table có cùng nền #eef4ff)
  const validatedSectionBars = sectionBars.filter((sb) => {
    const insideStatsTable = filteredStatsTableLines.some(
      (l) => l.horiz && Math.abs(l.y0 - sb.y0) <= 2.5 && l.x0 <= sb.x0 + 4 && l.x1 >= sb.x1 - 4
    );
    if (insideStatsTable) return false;
    const barItems = finalItems
      .filter((it) => it.y >= sb.y0 - 2 && it.y <= sb.y1 + 2 && it.x0 >= sb.x0 - 2 && it.x1 <= sb.x1 + 4)
      .sort((a, b) => a.x0 - b.x0);
    const barPlain = stripDiacritics(joinProseItemsWithUnderlines(barItems, [])).toUpperCase();
    return Boolean(detectSectionFromText(barPlain) || /BANG\s+DAP\s+AN|PHAN\s+DAP\s+AN/.test(barPlain));
  });

  return {
    pageNum,
    pageW,
    pageH,
    items: finalItems,
    radicals,
    rightArrows,
    vecArrows,
    wideHats,
    tallBrackets,
    thinRules: filteredThinRules,
    optCircles,
    optSquares,
    ddChipBoxes,
    ddBankBoxes,
    inlineSlotBoxes,
    qNumBadges,
    cardDividers,
    clusterLeftBars,
    passageBoxes,
    passageBorders,
    subsectionBars,
    sectionBars: validatedSectionBars,
    statsTableLines: filteredStatsTableLines,
    akTableLines,
    solRecapBoxes,
    solAnsPills,
    poemLeftBars,
    quoteBoxes,
    fillBoxes,
    graphicPaths: filteredGraphicPaths
  };
}

const SPACING_ACCENT_TO_COMBINING = new Map([
  ['\u02CB', '\u0300'], // modifier letter grave accent ˋ
  ['`', '\u0300'],
  ['\u02CA', '\u0301'], // modifier letter acute accent ˊ
  ['\u00B4', '\u0301'],
  ['\u02C6', '\u0302'], // modifier letter circumflex ˆ
  ['\u02DC', '\u0303']  // small tilde ˜
]);

/** Tái ghép dấu tiếng Việt tách rời (a + ˋ -> à), ghép ký tự vào khoảng trống giữ chỗ trong KaTeX_Main ("= 8 ng y" -> "= 8 ngày"), và giữ ký tự fallback tiếng Việt ("ặ" trong "hoặc") ở chế độ math. */
function normalizeExtractedMathTextItems(rawItems) {
  if (!rawItems.length) return [];
  const consumed = new Set();

  // 1. Ghép dấu thanh tách rời (ˋ, ˊ, ˆ, ˜, ˚) với chữ cái đơn ngay bên dưới/trùng tọa độ x
  for (let i = 0; i < rawItems.length; i++) {
    const m = rawItems[i];
    if (consumed.has(i) || !m.isMath) continue;
    const ms = m.str.trim();
    if (ms.length !== 1) continue;
    const comb = SPACING_ACCENT_TO_COMBINING.get(ms);
    const isRing = ms === '\u02DA';
    if (!comb && !isRing) continue;

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let j = 0; j < rawItems.length; j++) {
      if (j === i || consumed.has(j)) continue;
      const b = rawItems[j];
      if (!b.isMathMain) continue;
      const bs = b.str.trim();
      if (isRing ? !/^[Aa]$/.test(bs) : !/^[AEIOUYaeiouy]$/.test(bs)) continue;
      if (Math.abs(m.y - b.y) > 4.2) continue;
      if (!overlapX(m.x0, m.x1, b.x0, b.x1, -0.3)) continue;
      const dist = Math.abs((m.x0 + m.x1) / 2 - (b.x0 + b.x1) / 2) + Math.abs(m.y - b.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1) {
      const target = rawItems[bestIdx];
      const baseCh = target.str.trim();
      target.str = isRing
        ? (baseCh === 'A' ? 'Å' : 'å')
        : (baseCh + comb).normalize('NFC');
      consumed.add(i);
    }
  }

  // 2. Ghép ký tự đơn có dấu (ví dụ "à", "á", "ặ") nằm lọt vào giữa chuỗi KaTeX_Main có khoảng trắng giữ chỗ ("= 8 ng y", "Cu b m")
  for (let i = 0; i < rawItems.length; i++) {
    if (consumed.has(i)) continue;
    const b = rawItems[i];
    const bs = b.str.trim();
    if (bs.length < 1 || bs.length > 2 || !/[À-ỹĐđÅå]/.test(bs)) continue;
    const bCenter = (b.x0 + b.x1) / 2;

    for (let j = 0; j < rawItems.length; j++) {
      if (j === i || consumed.has(j)) continue;
      const s = rawItems[j];
      if (!s.isMathMain || !s.str.includes(' ') || s.str.length < 3) continue;
      if (Math.abs(b.y - s.y) > 2.6) continue;
      if (b.x0 < s.x0 + 0.5 || b.x1 > s.x1 - 0.5) continue;

      // Tìm vị trí dấu cách ' ' gần bCenter nhất theo nội suy tọa độ ký tự
      const chars = Array.from(s.str);
      const charW = (s.w || (s.x1 - s.x0)) / chars.length;
      let bestK = -1;
      let bestKDist = Infinity;
      for (let k = 0; k < chars.length; k++) {
        if (chars[k] !== ' ') continue;
        const cx = s.x0 + (k + 0.5) * charW;
        const dist = Math.abs(cx - bCenter);
        if (dist <= 6.5 && dist < bestKDist) {
          bestKDist = dist;
          bestK = k;
        }
      }
      if (bestK !== -1) {
        chars[bestK] = bs;
        s.str = chars.join('');
        consumed.add(i);
        break;
      }
    }
  }

  // 3. Gộp các ký tự tiếng Việt fallback (như "ặ" trong "< -2 hoặc m > 2") nằm kẹp sát giữa hai token KaTeX_Main thành 1 từ liền mạch
  for (let i = 0; i < rawItems.length; i++) {
    if (consumed.has(i)) continue;
    const v = rawItems[i];
    const vs = v.str.trim();
    if (vs.length < 1 || vs.length > 2 || !/[À-ỹĐđ]/.test(vs)) continue;
    const leftIdx = rawItems.findIndex(
      (o, oi) =>
        oi !== i &&
        !consumed.has(oi) &&
        o.isMathMain &&
        Math.abs(o.y - v.y) <= 1.8 &&
        v.x0 - o.x1 >= -1.2 &&
        v.x0 - o.x1 <= 1.8 &&
        /[A-Za-zÀ-ỹĐđ]$/.test(o.str.trim())
    );
    const rightIdx = rawItems.findIndex(
      (o, oi) =>
        oi !== i &&
        !consumed.has(oi) &&
        o.isMathMain &&
        Math.abs(o.y - v.y) <= 1.8 &&
        o.x0 - v.x1 >= -1.2 &&
        o.x0 - v.x1 <= 1.8 &&
        /^[A-Za-zÀ-ỹĐđ]/.test(o.str.trim())
    );
    if (leftIdx !== -1 && rightIdx !== -1) {
      const leftItem = rawItems[leftIdx];
      const rightItem = rawItems[rightIdx];
      leftItem.str = `${leftItem.str}${vs}${rightItem.str}`;
      leftItem.x1 = Math.max(leftItem.x1, rightItem.x1);
      leftItem.w = leftItem.x1 - leftItem.x0;
      consumed.add(i);
      consumed.add(rightIdx);
    }
  }

  // 3b. Tách các chuỗi math nhiều font xếp chồng ngang nhau (ví dụ "[ ," chồng với "u EF" trong [\vec{u}, \overrightarrow{EF}], hoặc "(∣   ∣ + ∣   ∣)" chồng với "u", "v")
  const preSplit = [];
  for (let i = 0; i < rawItems.length; i++) {
    if (!consumed.has(i)) preSplit.push(rawItems[i]);
  }
  const working = [];
  for (let i = 0; i < preSplit.length; i++) {
    const it = preSplit[i];
    const hasSpace = it.isMath && it.str.includes(' ');
    const isProtectedPhrase =
      /[À-ỹĐđÅå]/.test(it.str) ||
      /^[A-Za-z]{2,}\s+[A-Za-z]{2,}$/.test(it.str.trim());
    if (hasSpace && !isProtectedPhrase) {
      const hasOverlappingPeer = preSplit.some(
        (other, oi) =>
          oi !== i &&
          other.str.trim() !== '' &&
          Math.abs(other.y - it.y) <= 4.5 &&
          Math.min(it.x1, other.x1) - Math.max(it.x0, other.x0) >= 0.8
      );
      if (hasOverlappingPeer) {
        const totalLen = Math.max(1, it.str.length);
        const totalW = Math.max(1, it.x1 - it.x0);
        const segRe = /\S+/g;
        let sm;
        const parts = [];
        while ((sm = segRe.exec(it.str)) !== null) {
          const segX0 = it.x0 + (sm.index / totalLen) * totalW;
          const segX1 = it.x0 + ((sm.index + sm[0].length) / totalLen) * totalW;
          parts.push({
            ...it,
            str: sm[0],
            x0: segX0,
            x1: Math.max(segX0 + 0.5, segX1),
            w: Math.max(0.5, segX1 - segX0)
          });
        }
        if (parts.length >= 2) {
          working.push(...parts);
          continue;
        }
      }
    }
    working.push(it);
  }

  // 4. Tách các chuỗi math trải rộng (có khoảng trắng giữ chỗ) bị xen giữa bởi dấu đạo hàm ′ hoặc dấu câu prose (: ; ,)
  const interleavers = working
    .filter((it) => {
      const s = it.str.trim();
      if (!s) return false;
      if (it.isMath && /^′+$/.test(s)) return true;
      if (it.isProse && s.length <= 3 && /^[:;,.]+$/.test(s)) return true;
      return false;
    })
    .sort((a, b) => a.x0 - b.x0);

  for (const inter of interleavers) {
    const interCx = (inter.x0 + inter.x1) / 2;
    const hostIdx = working.findIndex(
      (h) =>
        h !== inter &&
        h.isMath &&
        h.str.includes(' ') &&
        (h.x1 - h.x0) >= 8 &&
        inter.x0 >= h.x0 + 1.0 &&
        inter.x1 <= h.x1 - 1.0 &&
        Math.abs(inter.y - h.y) <= 5.5
    );
    if (hostIdx === -1) continue;
    const host = working[hostIdx];
    const hostW = Math.max(1, host.x1 - host.x0);
    const targetRatio = (interCx - host.x0) / hostW;
    const spaceRuns = [];
    const spRe = /\s+/g;
    let m;
    while ((m = spRe.exec(host.str)) !== null) {
      const midIdx = m.index + m[0].length / 2;
      spaceRuns.push({
        start: m.index,
        end: m.index + m[0].length,
        ratio: midIdx / Math.max(1, host.str.length)
      });
    }
    if (!spaceRuns.length) continue;
    spaceRuns.sort((a, b) => Math.abs(a.ratio - targetRatio) - Math.abs(b.ratio - targetRatio));
    const best = spaceRuns[0];
    if (Math.abs(best.ratio - targetRatio) > 0.35) continue;
    const leftStr = host.str.slice(0, best.start);
    const rightStr = host.str.slice(best.end);
    if (!leftStr.trim() || !rightStr.trim()) continue;

    const origX1 = host.x1;
    const leftX1 = Math.max(host.x0 + 1, inter.x0 - 0.2);
    const rightX0 = Math.min(origX1 - 1, inter.x1 + 0.2);
    host.str = leftStr;
    host.x1 = leftX1;
    host.w = Math.max(0.5, host.x1 - host.x0);

    const rightItem = {
      ...host,
      str: rightStr,
      x0: rightX0,
      x1: origX1,
      w: Math.max(0.5, origX1 - rightX0)
    };
    working.splice(hostIdx + 1, 0, rightItem);
  }

  const out = [];
  for (let i = 0; i < working.length; i++) {
    const it = working[i];
    it.idx = out.length;
    out.push(it);
  }
  return out;
}

/** Chuyển chuỗi ký tự KaTeX thuần sang mã LaTeX hợp lệ. */
function convertMathTokenText(item) {
  const s = item.str;
  if (!s) return '';
  // AMS double-struck: R, Q, Z, N, C -> \mathbb{...}
  if (item.isMathAms && /^[A-Z]+$/.test(s.trim())) {
    return s.trim().split('').map((ch) => `\\mathbb{${ch}}`).join(' ');
  }
  let out = '';
  for (const ch of s) {
    if (UNICODE_TO_LATEX.has(ch)) {
      out += UNICODE_TO_LATEX.get(ch);
    } else if (ch === '{' || ch === '}') {
      out += `\\${ch}`;
    } else if (ch === '%') {
      out += '\\%';
    } else if (ch === '&') {
      out += '\\&';
    } else if (ch === '#') {
      out += '\\#';
    } else if (ch === '_') {
      out += '\\_';
    } else {
      out += ch;
    }
  }
  // Nhận diện tên hàm toán học, đơn vị đo, công thức hóa học và từ tiếng Việt trong font đứng (KaTeX_Main-Regular)
  if (item.isMathMain) {
    out = out.replace(/A\u02DA/g, '\\text{\\AA}').replace(/Å/g, '\\text{\\AA}').replace(/å/g, '\\text{å}');
    const SINGLE_UNIT_LETTERS = new Set(['m', 's', 'g', 'h', 'l', 'L', 'V', 'A', 'W', 'J', 'N', 'K', 'C', 'H', 'O', 'S', 'P', 'I', 'X']);
    const wholeTrim = out.trim();
    if (MATH_FUNC_NAMES.has(wholeTrim)) {
      return `\\${wholeTrim} `;
    }
    out = out.replace(/(\\[A-Za-z]+(?:\{[^{}]*\})*)|([A-Za-zÀ-ỹĐđ]+(?:\s+[A-Za-zÀ-ỹĐđ]+)*)/g, (fullMatch, latexCmd, phrase, offset, sourceStr) => {
      if (latexCmd) return latexCmd;
      const trimmed = phrase.trim();
      if (!trimmed) return fullMatch;
      const words = trimmed.split(/\s+/);
      if (words.length === 1) {
        const w = words[0];
        if (MATH_FUNC_NAMES.has(w)) return `\\${w} `;
        if (/[À-ỹĐđ]/.test(w)) return `\\text{${w}}`;
        if (w.length >= 2) return `\\text{${w}}`;
        // Đơn vị 1 chữ cái đứng độc lập hoặc sau số / ngoặc mở (ví dụ "18, 00 s", "576 m", "(m )")
        const before = sourceStr.slice(0, offset);
        const isWholeToken = before.trim() === '' && sourceStr.slice(offset + fullMatch.length).trim() === '';
        const afterNumberOrParen = /(?:\d|\()\s*$/.test(before);
        if (SINGLE_UNIT_LETTERS.has(w) && (isWholeToken || afterNumberOrParen)) {
          return `\\text{${w}}`;
        }
        return fullMatch;
      }
      // Cụm nhiều từ trong KaTeX_Main (ví dụ "Zn tan", "Cu bám", "hoặc") -> bọc nguyên cụm \text{...} nếu không bắt đầu bằng hàm lượng giác đứng riêng
      if (words.length === 2 && MATH_FUNC_NAMES.has(words[0]) && !/[À-ỹĐđ]/.test(words[1])) {
        return `\\${words[0]} ${words[1].length >= 2 ? `\\text{${words[1]}}` : words[1]}`;
      }
      return `\\text{${trimmed}}`;
    });
  }
  return out;
}

/** Tái tạo một biểu thức toán LaTeX từ tập các text items và toán tử hình học nằm trong biểu thức đó. */
function buildLatexExpression(mathItems, ops, depth = 0) {
  if (!mathItems.length) return '';
  if (depth > 8) {
    return mathItems
      .slice()
      .sort((a, b) => a.x0 - b.x0)
      .map(convertMathTokenText)
      .join('');
  }

  const used = new Set();
  const nodes = []; // { x0, x1, y, h, latex }

  const minX = Math.min(...mathItems.map((it) => it.x0));
  const maxX = Math.max(...mathItems.map((it) => it.x1));
  const minY = Math.min(...mathItems.map((it) => it.y));
  const maxY = Math.max(...mathItems.map((it) => it.y + it.h));

  // 1. Xử lý các thanh phân số (ưu tiên thanh dài hơn ở ngoài cùng trước để hỗ trợ phân số lồng nhau)
  const localFracs = (ops.fracBars || [])
    .filter((b) => overlapX(b.x0, b.x1, minX, maxX, 2) && b.y >= minY - 4 && b.y <= maxY + 4)
    .sort((a, b) => b.w - a.w);

  for (const bar of localFracs) {
    const hasUpperSubBar = localFracs.some(
      (f) => f !== bar && f.w < bar.w && overlapX(f.x0, f.x1, bar.x0, bar.x1, 1.5) && f.y > bar.y + 0.5 && f.y <= bar.y + 15
    );
    const hasLowerSubBar = localFracs.some(
      (f) => f !== bar && f.w < bar.w && overlapX(f.x0, f.x1, bar.x0, bar.x1, 1.5) && f.y < bar.y - 0.5 && f.y >= bar.y - 15
    );
    const maxAbove = hasUpperSubBar ? 19.5 : 12.5;
    const maxBelow = hasLowerSubBar ? 19.5 : 12.5;

    const centerInBar = (it) => {
      const cx = (it.x0 + it.x1) / 2;
      return cx >= bar.x0 - 1.5 && cx <= bar.x1 + 1.5;
    };
    const numItems = mathItems.filter(
      (it) => !used.has(it.idx) && centerInBar(it) && it.y >= bar.y + 0.2 && it.y <= bar.y + maxAbove
    );
    const denItems = mathItems.filter(
      (it) => !used.has(it.idx) && centerInBar(it) && it.y < bar.y - 0.5 && it.y >= bar.y - maxBelow
    );
    if (!numItems.length || !denItems.length) continue;

    // Đánh dấu đã dùng
    for (const it of [...numItems, ...denItems]) used.add(it.idx);
    const numSubOps = {
      ...ops,
      fracBars: localFracs.filter((f) => f !== bar && f.w < bar.w && f.y > bar.y),
      radicals: (ops.radicals || []).filter((r) => !(r.y0 < bar.y - 1 && r.y1 > bar.y + 1) && r.y1 >= bar.y - 1)
    };
    const denSubOps = {
      ...ops,
      fracBars: localFracs.filter((f) => f !== bar && f.w < bar.w && f.y < bar.y),
      radicals: (ops.radicals || []).filter((r) => !(r.y0 < bar.y - 1 && r.y1 > bar.y + 1) && r.y0 <= bar.y + 1)
    };
    const numLatex = buildLatexExpression(numItems, numSubOps, depth + 1).trim();
    const denLatex = buildLatexExpression(denItems, denSubOps, depth + 1).trim();
    nodes.push({
      x0: bar.x0,
      x1: bar.x1,
      y: bar.y - 3.2,
      h: 10,
      isComposite: true,
      latex: `\\frac{${numLatex}}{${denLatex}}`
    });
  }

  // 2. Xử lý căn thức \sqrt{...} / \sqrt[n]{...} (ưu tiên căn lớn bao ngoài trước)
  const localRadicals = (ops.radicals || [])
    .filter((r) => overlapX(r.x0, r.x1, minX, maxX, 4) && r.y1 >= minY - 2 && r.y0 <= maxY + 4)
    .sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0));

  for (const rad of localRadicals) {
    const insideItems = mathItems.filter(
      (it) => !used.has(it.idx) && it.x0 >= rad.x0 + 2 && it.x1 <= rad.x1 + 2.5 && it.y >= rad.y0 - 4 && it.y <= rad.y1 + 2
    );
    const insideNodes = nodes.filter(
      (nd) => !nd._consumed && nd.x0 >= rad.x0 + 1 && nd.x1 <= rad.x1 + 3 && nd.y >= rad.y0 - 6 && nd.y <= rad.y1 + 4
    );
    if (!insideItems.length && !insideNodes.length) continue;

    // Kiểm tra chỉ số căn bậc n nằm nhỏ ở góc trên-trái của móc căn
    const rootIdxItems = mathItems.filter(
      (it) =>
        !used.has(it.idx) &&
        !insideItems.includes(it) &&
        it.x0 >= rad.x0 - 5 &&
        it.x1 <= rad.x0 + 6.5 &&
        it.y >= rad.y0 + 2 &&
        it.y <= rad.y1 + 2 &&
        it.h <= 7.8
    );

    for (const it of insideItems) used.add(it.idx);
    for (const it of rootIdxItems) used.add(it.idx);
    for (const nd of insideNodes) nd._consumed = true;

    const subOps = {
      ...ops,
      radicals: localRadicals.filter((r) => r !== rad && (r.x1 - r.x0) < (rad.x1 - rad.x0))
    };

    // Nếu bên trong căn có cả node phân số lẫn item thường, ghép lại theo thứ tự x0
    const innerExpr = insideNodes.length
      ? combineItemsAndNodes(insideItems, insideNodes, subOps, depth + 1)
      : buildLatexExpression(insideItems, subOps, depth + 1);
    const rootIdxLatex = rootIdxItems.length
      ? buildLatexExpression(rootIdxItems, subOps, depth + 1).trim()
      : '';

    const innerBaseY = insideNodes.length
      ? median(insideNodes.map((n) => n.y))
      : median(insideItems.map((i) => i.y));

    nodes.push({
      x0: rootIdxItems.length ? Math.min(rad.x0, ...rootIdxItems.map((i) => i.x0)) : rad.x0,
      x1: Math.max(rad.x1, ...insideItems.map((i) => i.x1), ...insideNodes.map((n) => n.x1)),
      y: innerBaseY,
      h: Math.max(10, rad.h),
      isComposite: true,
      latex: rootIdxLatex ? `\\sqrt[${rootIdxLatex}]{${innerExpr.trim()}}` : `\\sqrt{${innerExpr.trim()}}`
    });
  }

  // 3. Xử lý mũi tên dài \overrightarrow{...} và \xrightarrow{...}
  const localRightArrows = (ops.rightArrows || [])
    .filter((ar) => overlapX(ar.x0, ar.x1, minX, maxX, 3) && ar.y1 >= minY - 4 && ar.y0 <= maxY + 14);

  for (const ar of localRightArrows) {
    const arrowSubOps = {
      ...ops,
      rightArrows: localRightArrows.filter((o) => o !== ar)
    };

    if (ar.arrowKind === 'reaction') {
      const aboveItems = mathItems.filter((it) => {
        if (used.has(it.idx) || it.h > 9.0 || !(it.y >= ar.y0 + 0.5 && it.y <= ar.y1 + 10.5)) return false;
        const cx = (it.x0 + it.x1) / 2;
        return cx >= ar.x0 - 1.0 && cx <= ar.x1 + 1.0;
      });
      const subItems = mathItems.filter((it) => {
        if (used.has(it.idx) || it.h > 8.5 || !(it.y < ar.y0 - 0.5 && it.y >= ar.y0 - 9.5)) return false;
        const cx = (it.x0 + it.x1) / 2;
        return cx >= ar.x0 - 1.0 && cx <= ar.x1 + 1.0;
      });
      if (aboveItems.length) {
        for (const it of aboveItems) used.add(it.idx);
        const sup = buildLatexExpression(aboveItems, arrowSubOps, depth + 1).trim();
        for (const it of subItems) used.add(it.idx);
        const sub = subItems.length ? buildLatexExpression(subItems, arrowSubOps, depth + 1).trim() : '';
        nodes.push({
          x0: ar.x0,
          x1: ar.x1,
          y: ar.y0 - 2.5,
          h: 10,
          isComposite: true,
          latex: sub ? `\\xrightarrow[${sub}]{${sup}} ` : `\\xrightarrow{${sup}} `
        });
      } else {
        nodes.push({
          x0: ar.x0,
          x1: ar.x1,
          y: ar.y0 - 2.5,
          h: 10,
          isComposite: true,
          latex: '\\longrightarrow '
        });
      }
      continue;
    }

    // Mũi tên nằm TRÊN ký tự (ví dụ \overrightarrow{AB}, \overrightarrow{IA}, \overrightarrow{B'C'})
    const belowItems = mathItems.filter((it) => {
      if (used.has(it.idx) || !(it.y < ar.y0 - 1 && it.y >= ar.y0 - 14.5)) return false;
      const cx = (it.x0 + it.x1) / 2;
      if (cx < ar.x0 - 0.6 || cx > ar.x1 + 0.6) return false;
      const trimmed = it.str.trim();
      if (/^[|∣=+\-−,;()\[\]]+$/.test(trimmed) && (cx < ar.x0 + 0.3 || cx > ar.x1 - 0.3)) {
        return false;
      }
      return true;
    });
    if (ar.arrowKind === 'over') {
      if (!belowItems.length) continue;
      for (const it of belowItems) used.add(it.idx);
      const inner = buildLatexExpression(belowItems, arrowSubOps, depth + 1).trim();
      if (!inner) continue;
      nodes.push({
        x0: Math.min(ar.x0, ...belowItems.map((i) => i.x0)),
        x1: Math.max(ar.x1, ...belowItems.map((i) => i.x1)),
        y: Math.min(...belowItems.map((i) => i.y)),
        h: 10,
        isComposite: true,
        latex: `\\overrightarrow{${inner}}`
      });
      continue;
    }

    // Fallback khi gọi buildLatexExpression không qua pre-binding theo dòng (ví dụ bên trong collapseBraceSystems)
    const aboveItems = mathItems.filter((it) => {
      if (used.has(it.idx) || it.h > 9.0 || !(it.y >= ar.y0 + 1 && it.y <= ar.y1 + 10.5)) return false;
      const cx = (it.x0 + it.x1) / 2;
      return cx >= ar.x0 - 1.0 && cx <= ar.x1 + 1.0;
    });

    if (belowItems.length && !aboveItems.length) {
      for (const it of belowItems) used.add(it.idx);
      const inner = buildLatexExpression(belowItems, arrowSubOps, depth + 1).trim();
      if (!inner) continue;
      nodes.push({
        x0: Math.min(ar.x0, ...belowItems.map((i) => i.x0)),
        x1: Math.max(ar.x1, ...belowItems.map((i) => i.x1)),
        y: Math.min(...belowItems.map((i) => i.y)),
        h: 10,
        isComposite: true,
        latex: `\\overrightarrow{${inner}}`
      });
    } else if (aboveItems.length) {
      for (const it of aboveItems) used.add(it.idx);
      const sup = buildLatexExpression(aboveItems, arrowSubOps, depth + 1).trim();
      const subItems = belowItems.filter((it) => it.h <= 8.5);
      for (const it of subItems) used.add(it.idx);
      const sub = subItems.length ? buildLatexExpression(subItems, arrowSubOps, depth + 1).trim() : '';
      nodes.push({
        x0: ar.x0,
        x1: ar.x1,
        y: ar.y0 - 2.5,
        h: 10,
        isComposite: true,
        latex: sub ? `\\xrightarrow[${sub}]{${sup}} ` : `\\xrightarrow{${sup}} `
      });
    } else if (ar.y0 <= minY + 6.5) {
      nodes.push({
        x0: ar.x0,
        x1: ar.x1,
        y: ar.y0 - 2.5,
        h: 10,
        isComposite: true,
        latex: '\\longrightarrow '
      });
    }
  }

  // 4. Xử lý mũi tên nhỏ \vec{...} (chỉ gắn vào đúng 1 ký hiệu gốc gần tâm nhất, không hút dấu ngoặc/giá trị tuyệt đối)
  const localVecs = (ops.vecArrows || [])
    .filter((v) => overlapX(v.x0, v.x1, minX, maxX, 2) && v.y1 >= minY - 2 && v.y0 <= maxY + 12);
  for (const v of localVecs) {
    const vCx = (v.x0 + v.x1) / 2;
    const vW = v.x1 - v.x0;
    const candidates = mathItems
      .filter((it) => {
        if (used.has(it.idx)) return false;
        if (!(it.y < v.y0 - 0.5 && it.y >= v.y0 - 12.5)) return false;
        if (it.h < 6.8) return false;
        const trimmed = it.str.trim();
        if (!trimmed || /^[|∣=+\-−,;()\[\]′']+$/.test(trimmed)) return false;
        const cx = (it.x0 + it.x1) / 2;
        if (cx < v.x0 - 2.0 || cx > v.x1 + 2.0) return false;
        if ((it.x1 - it.x0) > Math.max(13, vW + 7)) return false;
        return true;
      })
      .sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - vCx) - Math.abs((b.x0 + b.x1) / 2 - vCx));
    if (!candidates.length) continue;
    const best = candidates[0];
    used.add(best.idx);
    const vecSubOps = { ...ops, vecArrows: localVecs.filter((o) => o !== v) };
    const inner = buildLatexExpression([best], vecSubOps, depth + 1).trim();
    if (!inner) continue;
    nodes.push({
      x0: Math.min(v.x0, best.x0),
      x1: Math.max(v.x1, best.x1),
      y: best.y,
      h: Math.max(10, best.h),
      isComposite: true,
      latex: `\\vec{${inner}}`
    });
  }

  // 5. Xử lý góc mũ \widehat{...}
  const localHats = (ops.wideHats || [])
    .filter((ht) => overlapX(ht.x0, ht.x1, minX, maxX, 2) && ht.y1 >= minY - 2 && ht.y0 <= maxY + 10);
  for (const ht of localHats) {
    const target = mathItems.filter((it) => {
      if (used.has(it.idx) || !(it.y < ht.y0 - 1 && it.y >= ht.y0 - 12)) return false;
      const cx = (it.x0 + it.x1) / 2;
      return cx >= ht.x0 - 0.8 && cx <= ht.x1 + 0.8;
    });
    if (!target.length) continue;
    for (const it of target) used.add(it.idx);
    const hatSubOps = { ...ops, wideHats: localHats.filter((o) => o !== ht) };
    const inner = buildLatexExpression(target, hatSubOps, depth + 1).trim();
    nodes.push({
      x0: Math.min(ht.x0, ...target.map((i) => i.x0)),
      x1: Math.max(ht.x1, ...target.map((i) => i.x1)),
      y: Math.min(...target.map((i) => i.y)),
      h: 10,
      isComposite: true,
      latex: `\\widehat{${inner}}`
    });
  }

  // 6. Xử lý gạch ngang trên đầu \overline{...}
  const localOverlines = (ops.overlines || [])
    .filter((ol) => overlapX(ol.x0, ol.x1, minX, maxX, 2) && ol.y >= minY && ol.y <= maxY + 10);
  for (const ol of localOverlines) {
    const target = mathItems.filter((it) => {
      if (used.has(it.idx) || !(it.y < ol.y - 2 && it.y >= ol.y - 12)) return false;
      const cx = (it.x0 + it.x1) / 2;
      return cx >= ol.x0 - 0.8 && cx <= ol.x1 + 0.8;
    });
    if (!target.length) continue;
    for (const it of target) used.add(it.idx);
    const olSubOps = { ...ops, overlines: localOverlines.filter((o) => o !== ol) };
    const inner = buildLatexExpression(target, olSubOps, depth + 1).trim();
    nodes.push({
      x0: Math.min(ol.x0, ...target.map((i) => i.x0)),
      x1: Math.max(ol.x1, ...target.map((i) => i.x1)),
      y: Math.min(...target.map((i) => i.y)),
      h: 10,
      isComposite: true,
      latex: `\\overline{${inner}}`
    });
  }

  // 7. Xử lý ký tự gạch ngang trên biến đơn \bar{x} (macron ˉ / ¯ của KaTeX_Main)
  const macronItems = mathItems.filter((it) => !used.has(it.idx) && /^[ˉ¯]$/.test(it.str.trim()));
  for (const mac of macronItems) {
    if (used.has(mac.idx)) continue;
    const macCx = (mac.x0 + mac.x1) / 2;
    const candidates = mathItems
      .filter(
        (it) =>
          it !== mac &&
          !used.has(it.idx) &&
          !/^[ˉ¯]$/.test(it.str.trim()) &&
          it.h >= mac.h * 0.75 &&
          it.y <= mac.y + 1.5 &&
          it.y >= mac.y - 7 &&
          overlapX(it.x0, it.x1, mac.x0 - 1.5, mac.x1 + 1.5, 0) &&
          Math.abs((it.x0 + it.x1) / 2 - macCx) <= Math.max(4.2, ((it.x1 - it.x0) + (mac.x1 - mac.x0)) * 0.45)
      )
      .sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - macCx) - Math.abs((b.x0 + b.x1) / 2 - macCx));
    if (!candidates.length) continue;
    const baseItem = candidates[0];
    used.add(mac.idx);
    used.add(baseItem.idx);
    const inner = buildLatexExpression([baseItem], ops, depth + 1).trim();
    nodes.push({
      x0: Math.min(mac.x0, baseItem.x0),
      x1: Math.max(mac.x1, baseItem.x1),
      y: baseItem.y,
      h: Math.max(mac.h, baseItem.h),
      isComposite: true,
      latex: `\\bar{${inner}}`
    });
  }

  // 8. Xử lý toán tử giới hạn / tổng / tích có cận xếp thẳng đứng trên-dưới (\lim_{n\to\infty}, \sum_{k=1}^{n}, \prod_{k=1}^{n})
  const limitOps = mathItems
    .filter((it) => {
      if (used.has(it.idx)) return false;
      const s = it.str.trim();
      if (s === '∑' || s === '∏') return true;
      return it.isMathMain && /^(?:lim|max|min|sup|inf)$/.test(s);
    })
    .sort((a, b) => a.x0 - b.x0);
  if (limitOps.length) {
    const opSubBuckets = new Map(limitOps.map((op) => [op.idx, []]));
    const opSupBuckets = new Map(limitOps.map((op) => [op.idx, []]));
    for (const it of mathItems) {
      if (used.has(it.idx)) continue;
      if (limitOps.includes(it)) continue;
      const itCx = (it.x0 + it.x1) / 2;
      let bestOp = null;
      let bestRole = null;
      let bestDist = Infinity;
      for (const op of limitOps) {
        if (it.h > op.h * 0.85) continue;
        const dy = it.y - op.y;
        let role = null;
        if (dy <= -2.0 && dy >= -14.5) role = 'sub';
        else if (dy >= 3.2 && dy <= 16.0) role = 'sup';
        if (!role) continue;
        if (!overlapX(it.x0, it.x1, op.x0 - 6.5, op.x1 + 6.5, 0)) continue;
        const opCx = (op.x0 + op.x1) / 2;
        const dist = Math.abs(itCx - opCx);
        if (dist < bestDist) {
          bestDist = dist;
          bestOp = op;
          bestRole = role;
        }
      }
      if (bestOp && bestRole === 'sub') opSubBuckets.get(bestOp.idx).push(it);
      else if (bestOp && bestRole === 'sup') opSupBuckets.get(bestOp.idx).push(it);
    }
    for (const op of limitOps) {
      if (used.has(op.idx)) continue;
      const subItems = opSubBuckets.get(op.idx) || [];
      const supItems = opSupBuckets.get(op.idx) || [];
      if (!subItems.length && !supItems.length) continue;
      used.add(op.idx);
      for (const it of [...subItems, ...supItems]) used.add(it.idx);
      const opTrim = op.str.trim();
      const opLatex = opTrim === '∑' ? '\\sum' : opTrim === '∏' ? '\\prod' : `\\${opTrim}`;
      const subLatex = subItems.length ? buildLatexExpression(subItems, ops, depth + 1).trim() : '';
      const supLatex = supItems.length ? buildLatexExpression(supItems, ops, depth + 1).trim() : '';
      let fullLatex = opLatex;
      if (subLatex) fullLatex += `_{${subLatex}}`;
      if (supLatex) fullLatex += `^{${supLatex}}`;
      const allAttached = [op, ...subItems, ...supItems];
      nodes.push({
        x0: Math.min(...allAttached.map((i) => i.x0)),
        x1: Math.max(...allAttached.map((i) => i.x1)),
        y: op.y,
        h: op.h,
        isComposite: true,
        latex: `${fullLatex} `
      });
    }
  }

  const remaining = mathItems.filter((it) => !used.has(it.idx));
  const activeNodes = nodes.filter((nd) => !nd._consumed);
  return combineItemsAndNodes(remaining, activeNodes, ops, depth);
}

/** Kết hợp các item thường + composite nodes (\frac, \sqrt, ...) thành chuỗi LaTeX, tự gom chỉ số trên/dưới (sup/sub) và cận tích phân/tổng. */
function combineItemsAndNodes(items, compositeNodes, ops, depth = 0) {
  const tokens = [
    ...items.map((it) => ({
      x0: it.x0,
      x1: it.x1,
      y: it.y,
      h: it.h,
      isBigOp: it.str.trim() === '∫' || it.str.trim() === '∑' || it.str.trim() === '∏',
      isComposite: false,
      raw: it.str,
      item: it,
      latex: convertMathTokenText(it)
    })),
    ...compositeNodes.map((nd) => ({
      x0: nd.x0,
      x1: nd.x1,
      y: nd.y,
      h: nd.h,
      isBigOp: false,
      isComposite: Boolean(nd.isComposite),
      raw: '',
      item: null,
      latex: nd.latex
    }))
  ];

  if (!tokens.length) return '';

  // Xác định baseline chính của cụm công thức từ các token kích thước thường (h >= 8.0) hoặc nhóm token cơ số lớn nhất (khi đang ở bên trong tử/mẫu phân số 7pt)
  const normalTokens = tokens.filter((t) => t.h >= 8.0 && !t.isBigOp && !t.item?.isMathSize);
  let baseCandidates = normalTokens;
  if (!baseCandidates.length) {
    const nonBig = tokens.filter((t) => !t.isBigOp && !t.item?.isMathSize);
    const maxTokH = nonBig.length ? Math.max(...nonBig.map((t) => t.h)) : 0;
    baseCandidates = maxTokH > 0 ? nonBig.filter((t) => t.h >= maxTokH * 0.85) : tokens;
  }
  const baseY = median(baseCandidates.map((t) => t.y));
  const baseH = median(baseCandidates.map((t) => t.h));

  tokens.sort((a, b) => a.x0 - b.x0 || b.y - a.y);

  // Phân loại từng token: baseline / superscript / subscript
  const supMinDy = baseH <= 7.5 ? 1.15 : 1.8;
  const subMaxDy = baseH <= 7.5 ? -0.9 : -1.1;
  const classified = tokens.map((t) => {
    const dy = t.y - baseY;
    const isSmall = t.h < baseH * 0.84;
    let role = 'base';
    if (t.raw === '′') {
      role = 'prime';
    } else if (t.raw === '∘' || t.raw === '°') {
      role = 'deg';
    } else if (t.isComposite) {
      if (dy >= 6.5) role = 'sup';
      else if (dy <= -6.5) role = 'sub';
    } else if ((isSmall && dy >= supMinDy) || dy >= 4.2) {
      role = 'sup';
    } else if ((isSmall && dy <= subMaxDy) || dy <= -3.5) {
      role = 'sub';
    }
    return { ...t, role };
  });

  // Ghép tuần tự từ trái sang phải, gom các token sup/sub liền kề thành ^{...} và _{...}
  let out = '';
  let i = 0;
  while (i < classified.length) {
    const cur = classified[i];
    if (cur.role === 'prime') {
      out += "'";
      i++;
      continue;
    }
    if (cur.role === 'deg') {
      out += '^\\circ ';
      i++;
      continue;
    }
    if (cur.role === 'sup' || cur.role === 'sub') {
      // Gom nhóm sup và sub chồng lấp ngang (ví dụ x_1^2, \int_0^1, hoặc chỉ số hạt nhân {}^{131}_{53}\text{I})
      const supGroup = [];
      const subGroup = [];
      let groupMaxX = cur.x1;
      while (i < classified.length && (classified[i].role === 'sup' || classified[i].role === 'sub')) {
        const t = classified[i];
        if (t.x0 > groupMaxX + 4.5 && (supGroup.length || subGroup.length)) break;
        if (t.role === 'sup') supGroup.push(t);
        else subGroup.push(t);
        groupMaxX = Math.max(groupMaxX, t.x1);
        i++;
      }
      if ((subGroup.length || supGroup.length) && (out === '' || /(?:^|[\s=+\-(,;\[{])$/.test(out))) {
        out += '{}';
      }
      if (subGroup.length) {
        const subStr = subGroup.map((t) => t.latex).join('').trim();
        if (subStr) out += `_{${subStr}}`;
      }
      if (supGroup.length) {
        const supStr = supGroup.map((t) => t.latex).join('').trim();
        if (supStr) out += `^{${supStr}}`;
      }
      continue;
    }
    out += cur.latex;
    i++;
  }

  return normalizeLatexResult(out);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function normalizeLatexResult(raw) {
  let s = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/=\s*\\not\s*/g, '\\ne ')
    .replace(/\\not\s*=/g, '\\ne ')
    .replace(/\\in\s*\\not\s*/g, '\\notin ')
    .replace(/\\not\s*\\in\b/g, '\\notin ')
    .replace(/\\text\{ext([A-Z])/g, '\\text{$1')
    .replace(/\bext(?=[A-Z][A-Za-z]{0,4}\b|I{1,3}\.\d)/g, '')
    .replace(/([a-zA-Z0-9])\s*'\s*/g, "$1'")
    .replace(/\\text\{([A-Za-z]+)\}\s*_\s*\{/g, '\\text{$1}_{')
    .replace(/\\text\{([^{}]+)\}\\text\{([^{}]+)\}/g, '\\text{$1$2}')
    .replace(/(\\(?:Delta|Omega|Sigma|Phi|Psi|Theta|Lambda|Gamma|Pi)|[A-Za-z0-9)\]}])\s*\{\}(?=[_^])/g, '$1')
    .replace(/\{\s*\}/g, (m, offset, str) => (str[offset + m.length] === '_' || str[offset + m.length] === '^' ? m : ''))
    .trim();
  // Khắc phục dấu phẩy thập phân tách khoảng trắng thừa trong toán học (0, 8 -> 0,8)
  s = s.replace(/(\d),\s*(\d)/g, '$1,$2');
  return s;
}

/** Kiểm tra và tự sửa các lỗi cú pháp KaTeX hiếm gặp để đảm bảo 0 lỗi hiển thị trên trình duyệt. */
export function ensureValidKatexFormula(latex, displayMode = false) {
  let expr = String(latex || '').replace(/\uE020/g, '\\not ').trim();
  // Chặn tuyệt đối lỗi lồng lặp mũi tên/gạch đầu hoặc \longrightarrow lặp liên tiếp
  if (expr && (expr.includes('\\overrightarrow') || expr.includes('\\longrightarrow') || expr.includes('\\vec{') || expr.includes('\\overline{') || expr.includes('\\widehat{'))) {
    for (let pass = 0; pass < 16; pass++) {
      const prev = expr;
      expr = expr
        .replace(/\\(overrightarrow|vec|overline|widehat)\s*\{\s*\\\1\s*\{([^{}]*)\}\s*((?:\\longrightarrow\s*)*)\}/g, '\\$1{$2}')
        .replace(/\\overrightarrow\s*\{([^{}]*)\\longrightarrow([^{}]*)\}/g, (_, a, b) => {
          const cleaned = `${a} ${b}`.replace(/\\longrightarrow/g, '').replace(/\s+/g, ' ').trim();
          return cleaned ? `\\overrightarrow{${cleaned}}` : '';
        })
        .replace(/\\overrightarrow\s*\{\s*\}/g, '')
        .replace(/(?:\\longrightarrow\s*){2,}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (expr === prev) break;
    }
  }
  if (!expr) return '';
  const tryRender = (candidate) => {
    try {
      katex.renderToString(candidate, {
        displayMode,
        throwOnError: true,
        strict: 'ignore',
        trust: false,
        maxSize: 10,
        maxExpand: 100
      });
      return true;
    } catch {
      return false;
    }
  };

  if (tryRender(expr)) return expr;

  // Cân bằng ngoặc nhọn { }
  let openBraces = 0;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '\\') { i++; continue; }
    if (expr[i] === '{') openBraces++;
    else if (expr[i] === '}') openBraces--;
  }
  if (openBraces > 0) expr += '}'.repeat(openBraces);
  else if (openBraces < 0) expr = '{'.repeat(-openBraces) + expr;

  // Xử lý dấu ^ hoặc _ kép, hoặc đứng trơ đầu/cuối chuỗi
  expr = expr
    .replace(/\^\s*\{([^{}]*)\}\s*\^\s*\{([^{}]*)\}/g, '^{$1 $2}')
    .replace(/_\s*\{([^{}]*)\}\s*_\s*\{([^{}]*)\}/g, '_{$1 $2}')
    .replace(/\^([A-Za-z0-9])\^([A-Za-z0-9])/g, '^{$1 $2}')
    .replace(/_([A-Za-z0-9])_([A-Za-z0-9])/g, '_{$1 $2}')
    .replace(/\^\s*\^/g, '^')
    .replace(/_\s*_/g, '_')
    .replace(/[\^_]\s*$/g, '')
    .replace(/\\(?:left|right)(?!\s*[()[\]|.{}]|\\[{}\[\]|])/g, '');

  if (tryRender(expr)) return expr;

  // Thử bỏ \left / \right nếu mất cặp hoặc thêm base rỗng {} trước ^ / _ đầu dòng
  const fixedScripts = expr
    .replace(/\\(?:left|right)\s*/g, '')
    .replace(/(^|[\s=+\-(,;])([_^])/g, '$1{}$2');
  if (tryRender(fixedScripts)) return fixedScripts;

  // Fallback cuối cùng: giữ nguyên ký tự đọc được trong \text{...} an toàn để không bao giờ vỡ KaTeX
  const safeText = expr.replace(/[\\{}^_\uE000-\uF8FF]/g, ' ').replace(/\s+/g, ' ').trim();
  return tryRender(`\\text{${safeText}}`) ? `\\text{${safeText}}` : safeText;
}

/** Tái tạo một bảng `stats-table` từ các đường kẻ lưới `#94a3b8` và text items trong vùng bảng. */
function buildStatsTableHtml(tableBounds, regionItems, pageLayout) {
  const { x0, y0, x1, y1, xs, ys } = tableBounds;
  if (xs.length < 2 || ys.length < 2) return '';

  // Gom các text item nằm bên trong bảng
  const rows = [];
  for (let r = 0; r < ys.length - 1; r++) {
    const rowTop = ys[r];
    const rowBottom = ys[r + 1];
    const cells = [];
    for (let c = 0; c < xs.length - 1; c++) {
      const colLeft = xs[c];
      const colRight = xs[c + 1];
      const cellItems = regionItems.filter(
        (it) =>
          it.x0 >= colLeft - 2 &&
          it.x1 <= colRight + 2.5 &&
          it.y >= rowBottom - 2 &&
          it.y <= rowTop + 2
      );
      const cellText = reconstructInlineSegment(cellItems, pageLayout, { yMin: rowBottom - 2, yMax: rowTop + 2, allowDisplayMath: false });
      const tag = r === 0 ? 'th' : 'td';
      cells.push(`<${tag}>${cellText}</${tag}>`);
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }

  return `<table>${rows.join('')}</table>`;
}

function clusterCoords(vals, tol = 2.5) {
  const sorted = vals.slice().sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1] > tol) out.push(v);
    else out[out.length - 1] = (out[out.length - 1] + v) / 2;
  }
  return out;
}

/** Tìm các bảng `stats-table` (`#94a3b8`) nằm trong khoảng y `[yBottom, yTop]`. */
function detectStatsTablesInBand(pageLayout, yBottom, yTop) {
  const svgFrames = pageLayout.graphicPaths.filter((p) => p.isSvgFrame && p.y1 >= yBottom - 4 && p.y0 <= yTop + 4);
  const insideSvgFrame = (l) =>
    svgFrames.some((f) => l.x0 >= f.x0 - 2 && l.x1 <= f.x1 + 2 && l.y0 >= f.y0 - 2 && l.y1 <= f.y1 + 2);

  const lines = pageLayout.statsTableLines.filter(
    (l) => l.y1 >= yBottom - 2 && l.y0 <= yTop + 2 && !insideSvgFrame(l)
  );
  if (lines.length < 4) return [];

  // Nhóm các đường kẻ liền kề nhau theo chiều dọc thành từng bảng độc lập
  const sorted = lines.slice().sort((a, b) => b.y1 - a.y1);
  const groups = [];
  for (const ln of sorted) {
    let placed = false;
    for (const g of groups) {
      if (ln.y1 >= g.y0 - 6 && ln.y0 <= g.y1 + 6 && overlapX(ln.x0, ln.x1, g.x0, g.x1, 6)) {
        g.lines.push(ln);
        g.x0 = Math.min(g.x0, ln.x0);
        g.y0 = Math.min(g.y0, ln.y0);
        g.x1 = Math.max(g.x1, ln.x1);
        g.y1 = Math.max(g.y1, ln.y1);
        placed = true;
        break;
      }
    }
    if (!placed) {
      groups.push({ lines: [ln], x0: ln.x0, y0: ln.y0, x1: ln.x1, y1: ln.y1 });
    }
  }

  const tables = [];
  for (const g of groups) {
    const hLines = g.lines.filter((l) => l.horiz);
    const vLines = g.lines.filter((l) => !l.horiz);
    if (hLines.length < 2 || vLines.length < 2) continue;
    const xs = clusterCoords(vLines.map((l) => (l.x0 + l.x1) / 2), 3);
    const ys = clusterCoords(hLines.map((l) => (l.y0 + l.y1) / 2), 3).sort((a, b) => b - a);
    if (xs.length >= 2 && ys.length >= 2) {
      tables.push({ x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, xs, ys });
    }
  }
  return tables.sort((a, b) => b.y1 - a.y1);
}

/** Phát hiện vùng hình vẽ SVG (`.q-visual`) không thuộc bảng `stats-table` trong một dải y `[yBottom, yTop]`. */
function detectFigureRegionsInBand(pageLayout, yBottom, yTop, tableBoxes = []) {
  const inTable = (p) =>
    tableBoxes.some((t) => p.x1 >= t.x0 - 3 && p.x0 <= t.x1 + 3 && p.y1 >= t.y0 - 3 && p.y0 <= t.y1 + 3);

  const candidates = pageLayout.graphicPaths.filter(
    (p) =>
      p.y1 >= yBottom + 1 &&
      p.y0 <= yTop - 1 &&
      !inTable(p) &&
      // Bỏ thanh dọc đơn lẻ mỏng sát mép
      !(p.x1 - p.x0 <= 3.5 && p.x0 < 52)
  );
  if (candidates.length < 3) return [];

  // Gom cụm các đường vẽ đồ họa cách nhau <= 18pt
  const clusters = [];
  for (const p of candidates) {
    const matching = [];
    for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
      const c = clusters[cIdx];
      if (p.x0 <= c.x1 + 22 && p.x1 >= c.x0 - 22 && p.y0 <= c.y1 + 18 && p.y1 >= c.y0 - 18) {
        matching.push(cIdx);
      }
    }
    if (!matching.length) {
      clusters.push({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, count: 1 });
    } else {
      const base = clusters[matching[0]];
      base.x0 = Math.min(base.x0, p.x0);
      base.y0 = Math.min(base.y0, p.y0);
      base.x1 = Math.max(base.x1, p.x1);
      base.y1 = Math.max(base.y1, p.y1);
      base.count++;
      for (let m = matching.length - 1; m >= 1; m--) {
        const other = clusters.splice(matching[m], 1)[0];
        base.x0 = Math.min(base.x0, other.x0);
        base.y0 = Math.min(base.y0, other.y0);
        base.x1 = Math.max(base.x1, other.x1);
        base.y1 = Math.max(base.y1, other.y1);
        base.count += other.count;
      }
    }
  }

  return clusters
    .filter((c) => (c.count >= 2 && (c.x1 - c.x0) >= 35 && (c.y1 - c.y0) >= 24) || (c.count >= 1 && (c.x1 - c.x0) >= 140 && (c.y1 - c.y0) >= 50))
    .map((c) => ({
      pageNum: pageLayout.pageNum,
      rawX0: c.x0,
      rawY0: c.y0,
      rawX1: c.x1,
      rawY1: c.y1,
      x0: Math.max(36, c.x0 - 8),
      y0: Math.max(30, c.y0 - 8),
      x1: Math.min(pageLayout.pageW - 36, c.x1 + 8),
      y1: Math.min(pageLayout.pageH - 34, c.y1 + 8)
    }))
    .sort((a, b) => b.y1 - a.y1);
}

/** Phân loại các thanh ngang mảnh `thinRules` trong vùng thành: phân số, gạch ngang trên đầu, hay gạch chân `<u>`. */
function classifyThinRules(rules, items) {
  const fracBars = [];
  const overlines = [];
  const underlines = [];

  for (const r of rules) {
    const mathAbove = items.filter(
      (it) => it.isMath && overlapX(it.x0, it.x1, r.x0 - 1.5, r.x1 + 1.5, 0.5) && it.y >= r.y - 0.5 && it.y <= r.y + 18
    );
    const mathBelow = items.filter(
      (it) => it.isMath && overlapX(it.x0, it.x1, r.x0 - 1.5, r.x1 + 1.5, 0.5) && it.y < r.y - 0.5 && it.y >= r.y - 18
    );
    const proseAbove = items.filter(
      (it) => it.isProse && overlapX(it.x0, it.x1, r.x0 - 1.5, r.x1 + 1.5, 0) && it.y >= r.y + 0.3 && it.y <= r.y + 5.0
    );

    if (proseAbove.length > 0 && mathBelow.length === 0) {
      underlines.push(r);
    } else if (mathAbove.length > 0 && mathBelow.length > 0) {
      fracBars.push(r);
    } else if (mathBelow.length > 0 && mathAbove.length === 0 && r.w <= 80) {
      overlines.push(r);
    } else if (proseAbove.length > 0) {
      underlines.push(r);
    }
  }

  return { fracBars, overlines, underlines };
}

/** Phát hiện các khối hệ phương trình ngoặc nhọn (`⎧⎨⎩`, `Size3/4 {`) và hệ hoặc ngoặc vuông (`⎡⎢⎣`, `Size3/4 [`, SVG `tallBrackets`) và gom thành token thay thế duy nhất. */
function collapseBraceSystems(items, ops) {
  const clusters = [];

  // 1a. Ngoặc nhiều mảnh ⎧⎨⎩ và ⎡⎢⎣
  for (const [re, kind] of [[/^[⎧⎨⎩]$/, 'cases'], [/^[⎡⎢⎣]$/, 'bracket']]) {
    const pieces = items.filter((it) => it.isMath && re.test(it.str.trim()));
    if (pieces.length < 2) continue;
    const sorted = pieces.slice().sort((a, b) => a.x0 - b.x0 || b.y - a.y);
    const local = [];
    for (const bp of sorted) {
      let joined = false;
      for (const c of local) {
        if (Math.abs(bp.x0 - c.x0) <= 3.5 && bp.y <= c.yMax + 24 && bp.y >= c.yMin - 24) {
          c.pieces.push(bp);
          c.yMin = Math.min(c.yMin, bp.y);
          c.yMax = Math.max(c.yMax, bp.y);
          c.x1 = Math.max(c.x1, bp.x1);
          joined = true;
          break;
        }
      }
      if (!joined) {
        local.push({ kind, pieces: [bp], x0: bp.x0, x1: bp.x1, yMin: bp.y, yMax: bp.y, requireMultiRow: false });
      }
    }
    for (const c of local) {
      if (c.pieces.length >= 2) clusters.push(c);
    }
  }

  // 1b. Ký tự ngoặc cao đơn trong KaTeX_Size3 / KaTeX_Size4 ({ hoặc [)
  for (const it of items) {
    if (!it.isMath || !it.isMathSize || it.ascent < 1.65) continue;
    const s = it.str.trim();
    if (s !== '{' && s !== '[') continue;
    const yMin = it.y - Math.abs(it.descent) * it.h * 0.9;
    const yMax = it.y + it.ascent * it.h * 0.9;
    clusters.push({
      kind: s === '{' ? 'cases' : 'bracket',
      pieces: [it],
      x0: it.x0,
      x1: it.x1,
      yMin,
      yMax,
      anchorY: it.y,
      requireMultiRow: true
    });
  }

  // 1c. Ngoặc vuông cao vẽ bằng SVG path (tallBrackets, coordsLen === 68)
  for (const tb of ops.tallBrackets || []) {
    if (tb.h < 20) continue;
    clusters.push({
      kind: 'bracket',
      pieces: [],
      x0: tb.x0,
      x1: tb.x1,
      yMin: tb.y0,
      yMax: tb.y1,
      anchorY: (tb.y0 + tb.y1) / 2,
      requireMultiRow: true
    });
  }

  if (!clusters.length) return { items, syntheticMath: [] };
  clusters.sort((a, b) => a.x0 - b.x0 || b.yMax - a.yMax);

  const consumedIds = new Set();
  const syntheticMath = [];

  for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
    const c = clusters[cIdx];
    const midY = c.anchorY ?? (c.yMin + c.yMax) / 2;

    // Nếu là ngoặc vuông cao có ngoặc đóng `]` cùng chiều cao bên phải của biểu thức 1 dòng thì bỏ qua
    if (c.kind === 'bracket') {
      const hasCloseBracket = items.some(
        (it) =>
          it.isMath &&
          it.isMathSize &&
          it.str.trim() === ']' &&
          it.x0 > c.x1 + 5 &&
          Math.abs(it.y - midY) <= 6
      );
      if (hasCloseBracket) continue;
    }

    // Tìm giới hạn bên phải: chữ prose, hệ phương trình kế tiếp, hoặc dấu liên kết ⇔ / ⇒ / điều kiện nằm giữa theo midY
    const rightProse = items.filter(
      (it) => it.isProse && it.x0 > c.x1 + 5 && it.y >= c.yMin - 6 && it.y <= c.yMax + 10
    );
    let maxRightX = rightProse.length ? Math.min(...rightProse.map((p) => p.x0)) - 2 : 9999;

    for (let oIdx = cIdx + 1; oIdx < clusters.length; oIdx++) {
      const o = clusters[oIdx];
      if (o.x0 > c.x1 + 8 && o.yMax >= c.yMin - 4 && o.yMin <= c.yMax + 4) {
        maxRightX = Math.min(maxRightX, o.x0 - 2);
      }
    }

    // Tìm dấu liên kết giữa hai hệ (⇔, ⇒, (, ,) nằm gần midY mà phía trên/dưới cùng cột x không có dòng phương trình nào
    const centerCandidates = items
      .filter(
        (it) =>
          it.isMath &&
          !consumedIds.has(it.idx) &&
          !c.pieces.includes(it) &&
          it.x0 > c.x1 + 12 &&
          it.x0 < maxRightX &&
          Math.abs(it.y - midY) <= 4.5 &&
          /^(?:⇔|⇒|⇐|→|\(|,|;)$/.test(it.str.trim())
      )
      .sort((a, b) => a.x0 - b.x0);
    for (const cand of centerCandidates) {
      const hasUpperOrLowerAtX = items.some(
        (o) =>
          o.isMath &&
          o !== cand &&
          !consumedIds.has(o.idx) &&
          o.y >= c.yMin - 4 &&
          o.y <= c.yMax + 8 &&
          Math.abs(o.y - midY) >= 5.5 &&
          overlapX(o.x0, o.x1, cand.x0 - 2, cand.x1 + 2, 0.5)
      );
      if (!hasUpperOrLowerAtX) {
        maxRightX = Math.min(maxRightX, cand.x0 - 2);
        break;
      }
    }

    const systemItems = items.filter(
      (it) =>
        it.isMath &&
        !consumedIds.has(it.idx) &&
        !c.pieces.includes(it) &&
        it.x0 >= c.x1 - 2 &&
        it.x1 <= maxRightX &&
        it.y >= c.yMin - 6 &&
        it.y <= c.yMax + 10
    );
    if (!systemItems.length) continue;

    // Chia các item trong hệ thành từng dòng phương trình theo baseline thực (gom tử/mẫu số về đúng thanh phân số của dòng đó)
    const sysFracBars = (ops.fracBars || []).filter(
      (b) => b.x0 >= c.x1 - 3 && b.x1 <= maxRightX + 3 && b.y >= c.yMin - 4 && b.y <= c.yMax + 8
    );
    const sysFracBound = new Set();
    const sysFracAnchorY = new Map();
    for (const bar of sysFracBars) {
      for (const it of systemItems) {
        const cx = (it.x0 + it.x1) / 2;
        if (cx >= bar.x0 - 2 && cx <= bar.x1 + 2 && Math.abs(it.y - bar.y) <= 11.5) {
          sysFracBound.add(it);
          sysFracAnchorY.set(it, bar.y - 3.2);
        }
      }
    }
    const rowAnchors = systemItems.filter(
      (it) => !sysFracBound.has(it) && it.h >= 8.0 && !it.isMathSize && !/^['′°∘ˉ¯]$/.test(it.str.trim())
    );
    const rowGroups = clusterItemsIntoRows(rowAnchors.length ? rowAnchors : systemItems, 7.0);
    const rowObjs = rowGroups.map((grp) => ({ y: median(grp.map((x) => x.y)), items: [...grp] }));
    const inRowSet = new Set(rowAnchors.length ? rowAnchors : systemItems);
    for (const it of systemItems) {
      if (inRowSet.has(it)) continue;
      const refY = sysFracAnchorY.has(it) ? sysFracAnchorY.get(it) : it.y;
      let best = rowObjs[0];
      let bestDist = Infinity;
      for (const ro of rowObjs) {
        const d = Math.abs(refY - ro.y);
        if (d < bestDist) {
          bestDist = d;
          best = ro;
        }
      }
      if (best) best.items.push(it);
    }
    rowObjs.sort((a, b) => b.y - a.y);

    if (c.requireMultiRow && rowObjs.length < 2) continue;

    const rowLatex = rowObjs.map((ro) => buildLatexExpression(ro.items, ops)).filter(Boolean);
    if (!rowLatex.length) continue;
    if (c.requireMultiRow && rowLatex.length < 2) continue;

    for (const bp of c.pieces) consumedIds.add(bp.idx);
    for (const it of systemItems) consumedIds.add(it.idx);

    const syntheticLatex =
      c.kind === 'bracket'
        ? `\\left[\\begin{matrix} ${rowLatex.join(' \\\\ ')} \\end{matrix}\\right.`
        : `\\begin{cases} ${rowLatex.join(' \\\\ ')} \\end{cases}`;

    syntheticMath.push({
      idx: -1000 - syntheticMath.length,
      x0: c.x0,
      x1: Math.max(...systemItems.map((i) => i.x1)),
      y: midY,
      h: 10,
      isProse: false,
      isMath: true,
      syntheticLatex
    });
  }

  return {
    items: items.filter((it) => !consumedIds.has(it.idx)),
    syntheticMath
  };
}

function clusterItemsIntoRows(items, yTol = 6.5) {
  const sorted = items.slice().sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const rows = [];
  for (const it of sorted) {
    let target = null;
    for (const r of rows) {
      if (Math.abs(it.y - r.anchorY) <= yTol) {
        target = r;
        break;
      }
    }
    if (!target) {
      rows.push({ anchorY: it.y, items: [it] });
    } else {
      target.items.push(it);
    }
  }
  return rows.map((r) => r.items);
}

/** Tái tạo một đoạn văn bản nội dòng (có thể có nhiều dòng, trộn tiếng Việt + công thức KaTeX + gạch chân `<u>`). */
function reconstructInlineSegment(rawItems, pageLayout, { yMin = -Infinity, yMax = Infinity, preserveLineBreaks = false, allowDisplayMath = true } = {}) {
  const items = rawItems.filter((it) => it.y >= yMin - 3 && it.y <= yMax + 3);
  if (!items.length) return '';

  const localThin = pageLayout.thinRules.filter((r) => r.y >= yMin - 5 && r.y <= yMax + 5);
  const { fracBars, overlines, underlines } = classifyThinRules(localThin, items);
  const localOps = {
    fracBars,
    overlines,
    radicals: pageLayout.radicals.filter((r) => r.y1 >= yMin - 4 && r.y0 <= yMax + 4),
    rightArrows: pageLayout.rightArrows.filter((r) => r.y1 >= yMin - 4 && r.y0 <= yMax + 12),
    vecArrows: pageLayout.vecArrows.filter((r) => r.y1 >= yMin - 4 && r.y0 <= yMax + 12),
    wideHats: pageLayout.wideHats.filter((r) => r.y1 >= yMin - 4 && r.y0 <= yMax + 12),
    tallBrackets: (pageLayout.tallBrackets || []).filter((b) => b.y1 >= yMin - 4 && b.y0 <= yMax + 4)
  };

  // 1. Gom các hệ phương trình ngoặc nhọn/ngoặc vuông trước khi chia dòng
  const { items: afterBraceItems, syntheticMath } = collapseBraceSystems(items, localOps);

  // Xác định các mốc baseline của dòng văn bản thường để ngăn phân số dòng dưới hút nhầm ký tự toán ở dòng trên
  const proseRowGroups = clusterItemsIntoRows(
    afterBraceItems.filter((it) => it.isProse && it.str.trim() !== ''),
    4.0
  );
  const proseRowYs = proseRowGroups.map((grp) => median(grp.map((x) => x.y)));

  // Đánh dấu các ký tự tử/mẫu số nằm trong phạm vi 1 thanh phân số (ưu tiên thanh dài ngoài cùng cho phân số lồng nhau)
  const fracBoundItemSet = new Set();
  const fracAnchorYMap = new Map();
  const sortedFracBars = fracBars.slice().sort((a, b) => b.w - a.w);
  for (const bar of sortedFracBars) {
    const hasUpperSubBar = sortedFracBars.some(
      (f) => f !== bar && f.w < bar.w && overlapX(f.x0, f.x1, bar.x0, bar.x1, 1.5) && f.y > bar.y + 0.5 && f.y <= bar.y + 15
    );
    const hasLowerSubBar = sortedFracBars.some(
      (f) => f !== bar && f.w < bar.w && overlapX(f.x0, f.x1, bar.x0, bar.x1, 1.5) && f.y < bar.y - 0.5 && f.y >= bar.y - 15
    );
    const isInlineBar =
      !hasUpperSubBar &&
      !hasLowerSubBar &&
      proseRowYs.some((py) => Math.abs(bar.y - py) <= 6.5);
    const maxAbove = hasUpperSubBar ? 19.5 : isInlineBar ? 8.6 : 12.5;
    const maxBelow = hasLowerSubBar ? 19.5 : isInlineBar ? 8.6 : 12.5;

    for (const it of afterBraceItems) {
      if (!it.isMath) continue;
      const cx = (it.x0 + it.x1) / 2;
      if (cx < bar.x0 - 2.0 || cx > bar.x1 + 2.0) continue;
      const dy = it.y - bar.y;
      if (dy > maxAbove || dy < -maxBelow) continue;
      // Không hút ký tự toán đang nằm ngay trên baseline của một dòng chữ thường khác cách xa thanh phân số
      if (proseRowYs.some((py) => Math.abs(it.y - py) <= 2.2 && Math.abs(bar.y - py) >= 8.0)) continue;
      fracBoundItemSet.add(it);
      if (!fracAnchorYMap.has(it)) {
        fracAnchorYMap.set(it, bar.y - 3.2);
      }
    }
  }

  // 2. Tạo danh sách các dòng dựa trên các item prose và item math kích thước chuẩn (loại bỏ dấu phẩy/mũ/cỡ lớn isMathSize/tử-mẫu số)
  const isNonAnchorMath = (it) =>
    fracBoundItemSet.has(it) ||
    it.h < 8.0 ||
    it.isMathSize ||
    /^['′°∘ˉ¯˚ˆ˜˙¨∫∑∏]$/.test(it.str.trim());

  const anchors = [
    ...afterBraceItems.filter((it) => it.isProse || (it.isMath && !isNonAnchorMath(it))),
    ...syntheticMath
  ].sort((a, b) => b.y - a.y || a.x0 - b.x0);

  const lines = [];
  for (const it of anchors) {
    let bestLine = null;
    let bestDist = Infinity;
    for (const ln of lines) {
      const dist = Math.abs(it.y - ln.y);
      if (dist <= 6.5 && dist < bestDist) {
        bestDist = dist;
        bestLine = ln;
      }
    }
    if (!bestLine) {
      lines.push({ y: it.y, items: [it] });
    } else {
      bestLine.items.push(it);
      // Ưu tiên neo y theo chữ prose chuẩn để không bị lệch do phân số cao
      if (it.isProse) {
        const proseYs = bestLine.items.filter((x) => x.isProse).map((x) => x.y);
        bestLine.y = median(proseYs);
      }
    }
  }

  // Gán các ký tự math còn lại (tử/mẫu số, cận tích phân, dấu đạo hàm ′, ngoặc cỡ lớn) vào dòng gần nhất không băng qua dòng prose khác
  const assignedSet = new Set(anchors);
  for (const it of afterBraceItems) {
    if (assignedSet.has(it)) continue;
    const refY = fracAnchorYMap.has(it) ? fracAnchorYMap.get(it) : it.y;
    let bestLine = null;
    let bestDist = Infinity;
    for (const ln of lines) {
      const dist = Math.abs(refY - ln.y);
      const crossesProse = proseRowYs.some(
        (py) => py > Math.min(refY, ln.y) + 3 && py < Math.max(refY, ln.y) - 3
      );
      if (crossesProse) continue;
      if (dist < bestDist) {
        bestDist = dist;
        bestLine = ln;
      }
    }
    const maxSnapDist = bestLine && !bestLine.items.some((x) => x.isProse && x.str.trim() !== '') ? 21 : 14;
    if (bestLine && bestDist <= maxSnapDist) {
      bestLine.items.push(it);
    } else {
      lines.push({ y: refY, items: [it] });
    }
  }

  lines.sort((a, b) => b.y - a.y);

  // 2b. Gán độc quyền từng toán tử mũi tên / vectơ / mũ góc / gạch ngang trên vào ĐÚNG 1 dòng sở hữu (tránh tràn qua dòng trên/dưới)
  for (const ln of lines) {
    ln.rightArrows = [];
    ln.vecArrows = [];
    ln.wideHats = [];
    ln.overlines = [];
  }

  for (const ar of localOps.rightArrows || []) {
    let bestOverLine = null;
    let bestOverDy = Infinity;
    for (const ln of lines) {
      if (ar.y0 - ln.y < 3.5 || ar.y0 - ln.y > 16.5) continue;
      const below = ln.items.filter((it) => {
        if (it.isProse || !(it.y < ar.y0 - 1.0 && it.y >= ar.y0 - 14.5)) return false;
        const cx = (it.x0 + it.x1) / 2;
        if (cx < ar.x0 - 0.8 || cx > ar.x1 + 0.8) return false;
        const trimmed = it.str.trim();
        if (/^[|∣=+\-−,;()\[\]]+$/.test(trimmed) && (cx < ar.x0 + 0.3 || cx > ar.x1 - 0.3)) return false;
        return true;
      });
      if (!below.length) continue;
      const dy = ar.y0 - median(below.map((b) => b.y));
      if (dy >= 3.5 && dy <= 14.5 && dy < bestOverDy) {
        bestOverDy = dy;
        bestOverLine = ln;
      }
    }
    if (bestOverLine) {
      bestOverLine.rightArrows.push({ ...ar, arrowKind: 'over' });
      continue;
    }
    let bestRxLine = null;
    let bestRxDist = Infinity;
    for (const ln of lines) {
      const dy = ar.y0 - ln.y;
      if (dy < -1.5 || dy > 5.8) continue;
      const hasSameLineMath = ln.items.some((it) => !it.isProse);
      if (!hasSameLineMath) continue;
      const dist = Math.abs(dy - 2.6);
      if (dist < bestRxDist) {
        bestRxDist = dist;
        bestRxLine = ln;
      }
    }
    if (bestRxLine) {
      bestRxLine.rightArrows.push({ ...ar, arrowKind: 'reaction' });
    }
  }

  const assignOverOpToLine = (opList, fieldName, yKey, padX) => {
    for (const op of opList || []) {
      const opY = op[yKey];
      let bestLine = null;
      let bestDy = Infinity;
      for (const ln of lines) {
        const matched = ln.items.filter((it) => {
          if (it.isProse || !(it.y < opY - 0.5 && it.y >= opY - 13.5)) return false;
          const cx = (it.x0 + it.x1) / 2;
          return cx >= op.x0 - padX && cx <= op.x1 + padX;
        });
        if (!matched.length) continue;
        const dy = opY - median(matched.map((m) => m.y));
        if (dy > 0.5 && dy <= 13.5 && dy < bestDy) {
          bestDy = dy;
          bestLine = ln;
        }
      }
      if (bestLine) bestLine[fieldName].push(op);
    }
  };
  assignOverOpToLine(localOps.vecArrows, 'vecArrows', 'y0', 2.0);
  assignOverOpToLine(localOps.wideHats, 'wideHats', 'y0', 1.2);
  assignOverOpToLine(localOps.overlines, 'overlines', 'y', 1.2);

  // 3. Tái tạo từng dòng theo thứ tự x tăng dần (prose vs math)
  const renderedLines = [];
  for (let lIdx = 0; lIdx < lines.length; lIdx++) {
    const ln = lines[lIdx];
    const lineItems = ln.items;
    const lineOps = {
      ...localOps,
      rightArrows: ln.rightArrows,
      vecArrows: ln.vecArrows,
      wideHats: ln.wideHats,
      overlines: ln.overlines
    };
    const hasProse = lineItems.some((it) => it.isProse && it.str.trim() !== '');
    const lineUnderlines = underlines.filter((u) => ln.y >= u.y + 0.3 && ln.y <= u.y + 5.0);

    // Tách dòng thành các cụm liên tục (runs): prose run vs math run
    const sortedLine = lineItems.slice().sort((a, b) => a.x0 - b.x0 || b.y - a.y);

    // Nếu cả dòng chỉ toàn công thức toán và căn giữa (display math $$...$$)
    if (!hasProse) {
      const minX = Math.min(...sortedLine.map((i) => i.x0));
      const maxX = Math.max(...sortedLine.map((i) => i.x1));
      const isCenteredDisplay = allowDisplayMath && minX > 110 && (minX + maxX) / 2 > 220 && (minX + maxX) / 2 < 380;
      const expr = buildLineMathChunk(sortedLine, lineOps);
      if (expr) {
        const validExpr = ensureValidKatexFormula(expr, isCenteredDisplay);
        renderedLines.push({
          y: ln.y,
          isDisplayMath: isCenteredDisplay,
          text: isCenteredDisplay ? `$$${validExpr}$$` : `$${validExpr}$`
        });
      }
      continue;
    }

    // Dòng trộn văn bản thường + công thức toán
    const runs = [];
    for (const it of sortedLine) {
      const kind = it.isProse ? 'prose' : 'math';
      const last = runs[runs.length - 1];
      if (!last || last.kind !== kind) {
        runs.push({ kind, items: [it], x0: it.x0, x1: it.x1 });
      } else if (kind === 'math' && it.x0 - last.x1 > 18) {
        // Hai công thức tách xa nhau trên cùng 1 dòng mà ở giữa không có prose
        runs.push({ kind, items: [it], x0: it.x0, x1: it.x1 });
      } else {
        last.items.push(it);
        last.x1 = Math.max(last.x1, it.x1);
      }
    }

    let lineStr = '';
    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const run = runs[rIdx];
      const prevRun = rIdx > 0 ? runs[rIdx - 1] : null;
      const gap = prevRun ? run.x0 - prevRun.x1 : 0;

      if (run.kind === 'prose') {
        const proseText = joinProseItemsWithUnderlines(run.items, lineUnderlines);
        const startsWithWord = /^[A-Za-z0-9À-ỹĐđ(«“"']/.test(proseText);
        if (prevRun && lineStr && !lineStr.endsWith(' ') && proseText && !/^[.,;:!?)\]}%]/.test(proseText) && (gap >= 0.4 || startsWithWord)) {
          lineStr += ' ';
        }
        lineStr += proseText;
      } else {
        const expr = buildLineMathChunk(run.items, lineOps);
        if (!expr) continue;
        const validExpr = ensureValidKatexFormula(expr, false);
        const endsWithWordOrPunct = /[A-Za-z0-9À-ỹĐđ.,;:?!»”'"]$/.test(lineStr);
        if (prevRun && lineStr && !lineStr.endsWith(' ') && !lineStr.endsWith('(') && !lineStr.endsWith('[') && !lineStr.endsWith('"') && !lineStr.endsWith('“') && (gap >= 0.4 || endsWithWordOrPunct)) {
          lineStr += ' ';
        }
        lineStr += `$${validExpr}$`;
      }
    }

    const cleanedLine = lineStr.replace(/[ \t]+/g, ' ').trim();
    if (cleanedLine) {
      renderedLines.push({ y: ln.y, isDisplayMath: false, text: cleanedLine });
    }
  }

  if (!renderedLines.length) return '';

  // 4. Nối các dòng thành đoạn văn: ngắt đoạn khi khoảng cách dọc lớn (> 16.8pt), display math, thơ, hoặc dòng bắt đầu bằng a./b./c./d./e.
  let result = '';
  for (let i = 0; i < renderedLines.length; i++) {
    const cur = renderedLines[i];
    if (i === 0) {
      result = cur.text;
      continue;
    }
    const prev = renderedLines[i - 1];
    const dy = prev.y - cur.y;
    const forceNewline =
      preserveLineBreaks ||
      cur.isDisplayMath ||
      prev.isDisplayMath ||
      dy >= 16.8 ||
      /^(?:[a-e]\.\s|[-•–]\s|\[?\d{1,2}\]\s|A\s*:|B\s*:|[A-Z][a-z]+:\s)/.test(cur.text) ||
      /:\s*$/.test(prev.text);

    if (forceNewline) {
      result += `\n${cur.text}`;
    } else {
      // Nối câu văn tự động quấn dòng trên A4
      if (result.endsWith('-') && /^[a-zà-ỹ]/i.test(cur.text)) {
        result += cur.text;
      } else {
        result += ` ${cur.text}`;
      }
    }
  }

  return result
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/<\/u>\s*<u>/g, ' ')
    .trim();
}

function buildLineMathChunk(runItems, localOps) {
  const synth = runItems.filter((it) => it.syntheticLatex).sort((a, b) => a.x0 - b.x0);
  const normal = runItems.filter((it) => !it.syntheticLatex);
  if (!synth.length) {
    return buildLatexExpression(normal, localOps);
  }
  if (!normal.length) {
    return synth.map((n) => n.syntheticLatex).join(' ').trim();
  }
  // Cắt các token thường theo từng khoảng nằm trước, giữa và sau các khối synthetic (hỗ trợ nhiều hệ phương trình trên cùng 1 dòng)
  const parts = [];
  let cursorX = -Infinity;
  for (const s of synth) {
    const seg = normal.filter((n) => {
      const cx = (n.x0 + n.x1) / 2;
      return cx > cursorX && cx < s.x0 + 1;
    });
    if (seg.length) parts.push(buildLatexExpression(seg, localOps));
    parts.push(s.syntheticLatex);
    cursorX = Math.max(cursorX, s.x1 - 1);
  }
  const tail = normal.filter((n) => (n.x0 + n.x1) / 2 >= cursorX);
  if (tail.length) parts.push(buildLatexExpression(tail, localOps));
  return parts.filter(Boolean).join(' ').trim();
}

function joinProseItemsWithUnderlines(proseItems, lineUnderlines) {
  if (!proseItems.length) return '';
  const sorted = proseItems.slice().sort((a, b) => a.x0 - b.x0);

  if (!lineUnderlines.length) {
    let plain = '';
    let prev = null;
    for (const it of sorted) {
      const gap = prev ? it.x0 - prev.x1 : 0;
      if (prev && gap >= 1.5 && !plain.endsWith(' ') && !it.str.startsWith(' ')) plain += ' ';
      plain += it.str;
      prev = it;
    }
    return plain;
  }

  // Nội suy tọa độ từng ký tự trong item nhiều chữ để bọc <u> chính xác từng từ bị gạch chân
  const charSegments = []; // { ch, xMid }
  let prev = null;
  for (const it of sorted) {
    const gap = prev ? it.x0 - prev.x1 : 0;
    if (prev && gap >= 1.5 && charSegments.length && charSegments[charSegments.length - 1].ch !== ' ' && !it.str.startsWith(' ')) {
      charSegments.push({ ch: ' ', xMid: (prev.x1 + it.x0) / 2 });
    }
    const chars = Array.from(it.str);
    const charW = chars.length ? (it.w || (it.x1 - it.x0)) / chars.length : 0;
    for (let c = 0; c < chars.length; c++) {
      charSegments.push({
        ch: chars[c],
        xMid: it.x0 + (c + 0.5) * charW
      });
    }
    prev = it;
  }

  // Đánh dấu ký tự nằm trên gạch chân rồi làm tròn theo biên từ gần nhất để tránh cắt giữa chữ
  const marks = charSegments.map((seg) =>
    seg.ch !== ' ' && lineUnderlines.some((u) => seg.xMid >= u.x0 - 0.6 && seg.xMid <= u.x1 + 0.6)
  );
  // Nối khoảng trắng nằm giữa hai ký tự cùng thuộc một thanh gạch chân
  for (let i = 1; i < charSegments.length - 1; i++) {
    if (charSegments[i].ch === ' ' && marks[i - 1] && marks[i + 1]) {
      const sameBar = lineUnderlines.some(
        (u) => charSegments[i - 1].xMid >= u.x0 - 1 && charSegments[i + 1].xMid <= u.x1 + 1
      );
      if (sameBar) marks[i] = true;
    }
  }
  // Làm tròn từng từ (nếu >= 55% ký tự của từ bị gạch chân -> gạch chân cả từ, ngược lại bỏ phần rìa 1 ký tự)
  let wStart = 0;
  while (wStart < charSegments.length) {
    if (/[\s"“”'‘’().,;:!?]/.test(charSegments[wStart].ch)) {
      marks[wStart] = false;
      wStart++;
      continue;
    }
    let wEnd = wStart;
    while (wEnd < charSegments.length && !/[\s"“”'‘’().,;:!?]/.test(charSegments[wEnd].ch)) wEnd++;
    let markedCnt = 0;
    for (let k = wStart; k < wEnd; k++) if (marks[k]) markedCnt++;
    const wordUnderlined = markedCnt / (wEnd - wStart) >= 0.55;
    for (let k = wStart; k < wEnd; k++) marks[k] = wordUnderlined;
    wStart = wEnd;
  }
  // Nối lại khoảng trắng giữa 2 từ cùng nằm trên 1 thanh gạch chân
  for (let i = 1; i < charSegments.length - 1; i++) {
    if (charSegments[i].ch === ' ' && marks[i - 1] && marks[i + 1]) {
      const sameBar = lineUnderlines.some(
        (u) => charSegments[i - 1].xMid >= u.x0 - 2 && charSegments[i + 1].xMid <= u.x1 + 2
      );
      if (sameBar) marks[i] = true;
    }
  }

  let out = '';
  let inU = false;
  for (let i = 0; i < charSegments.length; i++) {
    if (marks[i] && !inU) {
      out += '<u>';
      inU = true;
    } else if (!marks[i] && inU) {
      out += '</u>';
      inU = false;
    }
    out += charSegments[i].ch;
  }
  if (inU) out += '</u>';
  return out;
}

/** Tái tạo một vùng nội dung giàu dữ liệu (có thể chứa đoạn văn, bảng `stats-table`, và hình vẽ `.q-visual` SVG). */
function reconstructRichBand(pageLayout, yBottom, yTop, { xMin = 36, xMax = 562, preserveLineBreaks = false, detectFigures = true } = {}) {
  const tables = detectStatsTablesInBand(pageLayout, yBottom, yTop);
  const figures = detectFigures ? detectFigureRegionsInBand(pageLayout, yBottom, yTop, tables) : [];

  const inRect = (it, rect, pad = 2) =>
    it.x0 >= rect.x0 - pad && it.x1 <= rect.x1 + pad && it.y >= rect.y0 - pad && it.y <= rect.y1 + pad;

  // Chỉ loại các nhãn chữ nằm gọn bên trong vùng vẽ thô (rawX0..rawY1) của hình vẽ SVG, tuyệt đối không loại câu đề bài nằm phía trên/dưới
  const isInsideSvgRaw = (it, fig) => {
    const rx0 = fig.rawX0 ?? fig.x0;
    const ry0 = fig.rawY0 ?? fig.y0;
    const rx1 = fig.rawX1 ?? fig.x1;
    const ry1 = fig.rawY1 ?? fig.y1;
    return it.x0 >= rx0 - 1 && it.x1 <= rx1 + 1 && it.y >= ry0 - 1 && it.y <= ry1 - 1;
  };

  const bandItems = pageLayout.items.filter(
    (it) =>
      it.x0 >= xMin - 2 &&
      it.x1 <= xMax + 4 &&
      it.y >= yBottom - 2 &&
      it.y <= yTop + 2 &&
      !figures.some((fig) => isInsideSvgRaw(it, fig))
  );

  // Cắt vùng thành các lát dọc theo thứ tự từ trên xuống dưới: văn bản - bảng - văn bản - hình
  const blocks = [];
  const cuts = [];
  for (const tbl of tables) cuts.push({ yTop: tbl.y1, yBottom: tbl.y0, kind: 'table', tbl });
  for (const fig of figures) cuts.push({ yTop: fig.rawY1 ?? fig.y1, yBottom: fig.rawY0 ?? fig.y0, kind: 'figure', fig });
  cuts.sort((a, b) => b.yTop - a.yTop);

  let cursorTop = yTop;
  for (const cut of cuts) {
    if (cursorTop > cut.yTop + 2) {
      const sliceItems = bandItems.filter(
        (it) => it.y <= cursorTop + 2 && it.y > cut.yTop + 1 && !tables.some((t) => inRect(it, t, 2))
      );
      const txt = reconstructInlineSegment(sliceItems, pageLayout, { yMin: cut.yTop + 1, yMax: cursorTop, preserveLineBreaks });
      if (txt) blocks.push({ kind: 'text', text: txt });
    }
    if (cut.kind === 'table') {
      const tblItems = bandItems.filter((it) => inRect(it, cut.tbl, 3));
      const html = buildStatsTableHtml(cut.tbl, tblItems, pageLayout);
      if (html) blocks.push({ kind: 'table', text: html });
    } else if (cut.kind === 'figure') {
      blocks.push({ kind: 'figure', figure: cut.fig });
    }
    cursorTop = Math.min(cursorTop, cut.yBottom - 1);
  }

  if (cursorTop >= yBottom - 1) {
    const tailItems = bandItems.filter(
      (it) => it.y <= cursorTop + 2 && it.y >= yBottom - 2 && !tables.some((t) => inRect(it, t, 2))
    );
    const txt = reconstructInlineSegment(tailItems, pageLayout, { yMin: yBottom, yMax: cursorTop, preserveLineBreaks });
    if (txt) blocks.push({ kind: 'text', text: txt });
  }

  return { blocks, figures, tables };
}

function detectSectionFromText(rawText, docExamType = '') {
  const ascii = stripDiacritics(rawText).toUpperCase().replace(/\s+/g, ' ').trim();
  if (!ascii) return null;

  if (docExamType === 'tsa' || /TU\s*DUY\s*TOAN\s*HOC|TU\s*DUY\s*DOC\s*HIEU|TU\s*DUY\s*KHOA\s*HOC|GIAI\s*QUYET\s*VAN\s*DE/.test(ascii)) {
    if (/PHAN\s*1\b|TU\s*DUY\s*TOAN\s*HOC/.test(ascii)) return { section: 'part_1', subject: '' };
    if (/PHAN\s*2\b|TU\s*DUY\s*DOC\s*HIEU/.test(ascii)) return { section: 'part_2', subject: '' };
    if (/PHAN\s*3\b|TU\s*DUY\s*KHOA\s*HOC|GIAI\s*QUYET\s*VAN\s*DE/.test(ascii)) return { section: 'part_3', subject: '' };
  }

  if (/PHAN\s*1\b|TU\s*DUY\s*DINH\s*LUONG|TOAN\s*HOC\s*VA\s*XU\s*L[IY]\s*SO\s*LIEU/.test(ascii)) {
    return { section: 'part_1', subject: '' };
  }
  if (/PHAN\s*2\b|TU\s*DUY\s*DINH\s*TINH|NGON\s*NGU\s*[-–]\s*VAN\s*HOC/.test(ascii)) {
    return { section: 'part_2', subject: '' };
  }
  if (/PHAN\s*3B\b|TIENG\s*ANH/.test(ascii)) {
    return { section: 'part_3', subject: 'english' };
  }
  if (/VAT\s*L[IY]\b/.test(ascii)) return { section: 'part_3', subject: 'physics' };
  if (/HOA\s*HOC\b/.test(ascii)) return { section: 'part_3', subject: 'chemistry' };
  if (/SINH\s*HOC\b/.test(ascii)) return { section: 'part_3', subject: 'biology' };
  if (/LICH\s*SU\b/.test(ascii)) return { section: 'part_3', subject: 'history' };
  if (/DIA\s*L[IY]\b/.test(ascii)) return { section: 'part_3', subject: 'geography' };
  return null;
}

function inferTsaSectionByQNum(qNum) {
  if (qNum >= 1 && qNum <= 40) return { section: 'part_1', subject: '' };
  if (qNum >= 41 && qNum <= 60) return { section: 'part_2', subject: '' };
  if (qNum >= 61 && qNum <= 100) return { section: 'part_3', subject: '' };
  return null;
}

function isTsaTrueFalseTable(tbl, layout) {
  if (!tbl || !Array.isArray(tbl.xs) || !Array.isArray(tbl.ys)) return false;
  if (tbl.xs.length !== 5 || tbl.ys.length < 3) return false;
  const headerTop = tbl.ys[0];
  const headerBottom = tbl.ys[1];
  const headerItems = layout.items.filter(
    (it) => it.x0 >= tbl.x0 - 2 && it.x1 <= tbl.x1 + 2 && it.y >= headerBottom - 2 && it.y <= headerTop + 2
  );
  const headerAscii = stripDiacritics(joinProseItemsWithUnderlines(headerItems, [])).toUpperCase();
  if (/STT/.test(headerAscii) && /DUNG/.test(headerAscii) && /SAI/.test(headerAscii)) return true;
  // Dự phòng: cột cuối là ô trống chứa vòng radio Đúng/Sai và cột 0 là số thứ tự 1..5 (hỗ trợ cả mảnh bảng nối tiếp qua trang)
  const row1Col0 = layout.items.filter(
    (it) => it.x0 >= tbl.xs[0] - 2 && it.x1 <= tbl.xs[1] + 2 && it.y >= tbl.ys[2] - 2 && it.y <= tbl.ys[1] + 2
  ).map((it) => it.str.trim()).join('');
  const row1Col23 = layout.items.filter(
    (it) => it.x0 >= tbl.xs[2] - 1 && it.x1 <= tbl.xs[4] + 1 && it.y >= tbl.ys[2] - 2 && it.y <= tbl.ys[1] + 2 && it.str.trim() !== ''
  );
  return /^[1-5]$/.test(row1Col0) && row1Col23.length === 0;
}

function mergeContinuationPassageText(prevText, nextText) {
  const prev = String(prevText || '').trim();
  const next = String(nextText || '').trim();
  if (!prev) return next;
  if (!next) return prev;
  // Hợp nhất bảng số liệu bị tách qua ngắt trang nếu bảng nối tiếp lặp lại đúng dòng tiêu đề <tr><th>...</th></tr>
  if (prev.endsWith('</table>') && next.startsWith('<table>')) {
    const lastTblIdx = prev.lastIndexOf('<table>');
    const firstEndIdx = next.indexOf('</table>');
    if (lastTblIdx !== -1 && firstEndIdx !== -1) {
      const prevTbl = prev.slice(lastTblIdx);
      const nextTbl = next.slice(0, firstEndIdx + '</table>'.length);
      const prevHead = /^<table>(<tr><th\b[\s\S]*?<\/tr>)/i.exec(prevTbl)?.[1];
      const nextHeadMatch = /^<table>(<tr><th\b[\s\S]*?<\/tr>)([\s\S]*?)<\/table>$/i.exec(nextTbl);
      if (prevHead && nextHeadMatch) {
        const norm = (s) =>
          s
            .replace(/\\text\{([^{}]*)\}/g, '$1')
            .replace(/[$_{}\\\s]+/g, '')
            .toLowerCase();
        if (norm(prevHead) === norm(nextHeadMatch[1])) {
          const restAfterNextTbl = next.slice(firstEndIdx + '</table>'.length).trim();
          const mergedTable = `${prev.slice(0, -'</table>'.length)}${nextHeadMatch[2]}</table>`;
          return restAfterNextTbl ? `${mergedTable}\n${restAfterNextTbl}` : mergedTable;
        }
      }
    }
  }
  return `${prev}\n${next}`;
}

function normalizeDragDropPromptSlots(promptText) {
  const txt = String(promptText || '').trim();
  if (!txt) return txt;
  const nlIdx = txt.indexOf('\n');
  if (nlIdx === -1) return txt;
  const lead = txt.slice(0, nlIdx);
  const body = txt.slice(nlIdx + 1);
  if (!/^Kéo\s+thả(?:\s|$)/i.test(lead) || !/:\s*$/.test(lead.trim())) return txt;
  const leadSlots = [...lead.matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((m) => m[1]);
  if (!leadSlots.length) return txt;
  const bodySlotSet = new Set([...body.matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((m) => m[1]));
  if (leadSlots.every((k) => bodySlotSet.has(k))) {
    const cleanLead = lead.replace(/\{\{\s*(\d{1,2})\s*\}\}/g, '($1)');
    return `${cleanLead}\n${body}`;
  }
  return txt;
}

function promptAlreadyContainsUnit(promptText, unitHint) {
  const hint = String(unitHint || '').trim();
  if (!hint) return true;
  const prompt = String(promptText || '');
  if (prompt.toLowerCase().includes(hint.toLowerCase())) return true;
  const normUnit = (s) =>
    String(s || '')
      .normalize('NFC')
      .replace(/⁻/g, '-')
      .replace(/¹/g, '1')
      .replace(/²/g, '2')
      .replace(/³/g, '3')
      .replace(/⁴/g, '4')
      .replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
      .replace(/\\mu\b/g, 'μ')
      .replace(/\\cdot/g, '')
      .replace(/[$^{}\\·⋅\s]/g, '')
      .toLowerCase();
  const u = normUnit(hint);
  if (u && normUnit(prompt).includes(u)) return true;
  return /(?:đơn\s*vị|theo\s+đơn\s*vị|tính\s+theo)\s*[:(]?\s*(?:\$[^$]+\$|[^,.)]{1,25})/i.test(prompt);
}

function extractTrueFalseStatements(tbl, layout) {
  const statements = [];
  for (let r = 0; r < tbl.ys.length - 1; r++) {
    const rowTop = tbl.ys[r];
    const rowBottom = tbl.ys[r + 1];
    const col0Items = layout.items.filter(
      (it) => it.x0 >= tbl.xs[0] - 2 && it.x1 <= tbl.xs[1] + 2 && it.y >= rowBottom - 2 && it.y <= rowTop + 2
    );
    const col0Text = stripDiacritics(col0Items.map((it) => it.str).join('')).toUpperCase().trim();
    if (r === 0 && /STT|PHAT/.test(col0Text)) continue;
    const col1Items = layout.items.filter(
      (it) => it.x0 >= tbl.xs[1] - 2 && it.x1 <= tbl.xs[2] + 2.5 && it.y >= rowBottom - 2 && it.y <= rowTop + 2
    );
    const stmtText = reconstructInlineSegment(col1Items, layout, {
      yMin: rowBottom - 2,
      yMax: rowTop + 2,
      allowDisplayMath: false
    }).trim();
    if (stmtText) statements.push(stmtText);
  }
  return statements;
}

function extractDragDropCards(ddBank, layout) {
  if (!ddBank) return [];
  const chips = (layout.ddChipBoxes || []).filter(
    (c) => c.x0 >= ddBank.x0 - 2 && c.x1 <= ddBank.x1 + 2 && c.y0 >= ddBank.y0 - 2 && c.y1 <= ddBank.y1 + 2
  );
  if (!chips.length) return [];
  const rows = [];
  for (const c of chips) {
    const cy = (c.y0 + c.y1) / 2;
    const row = rows.find((r) => Math.abs(r.cy - cy) <= 7);
    if (row) {
      row.chips.push(c);
      row.cy = median(row.chips.map((k) => (k.y0 + k.y1) / 2));
    } else {
      rows.push({ cy, chips: [c] });
    }
  }
  rows.sort((a, b) => b.cy - a.cy);
  const ordered = [];
  for (const r of rows) {
    r.chips.sort((a, b) => a.x0 - b.x0);
    ordered.push(...r.chips);
  }
  const cards = [];
  for (const chip of ordered) {
    const chipItems = layout.items.filter(
      (it) => it.x0 >= chip.x0 - 1.5 && it.x1 <= chip.x1 + 1.5 && it.y >= chip.y0 - 1.5 && it.y <= chip.y1 + 2
    );
    const txt = reconstructInlineSegment(chipItems, layout, {
      yMin: chip.y0 - 1.5,
      yMax: chip.y1 + 2,
      allowDisplayMath: false
    }).trim();
    if (txt) cards.push(txt);
  }
  return cards;
}

function parseTsaSlotPairs(rawAns = '') {
  const s = String(rawAns || '').trim();
  if (!s) return new Map();
  const map = new Map();
  const re = /(?:^|;\s*)\((\d{1,2})\)\s*/g;
  const markers = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    markers.push({ idx: Number(m[1]), start: m.index, valStart: m.index + m[0].length });
  }
  if (!markers.length) return map;
  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const end = i + 1 < markers.length ? markers[i + 1].start : s.length;
    const val = s.slice(cur.valStart, end).replace(/;\s*$/, '').trim();
    if (val) map.set(cur.idx, val);
  }
  return map;
}

function canonicalizeForCardMatch(str = '') {
  return String(str || '')
    .normalize('NFC')
    .replace(/\$/g, '')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    .replace(/\\dfrac/g, '\\frac')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\le\b/g, '<=')
    .replace(/\\ge\b/g, '>=')
    .replace(/−|–|—/g, '-')
    .replace(/\{,\}/g, ',')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function matchDragDropCardToken(answerVal, cards) {
  if (!answerVal || !Array.isArray(cards) || !cards.length) return '';
  const exactNorm = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const targetExact = exactNorm(answerVal);
  for (let i = 0; i < cards.length; i++) {
    if (exactNorm(cards[i]) === targetExact) return `T${i + 1}`;
  }
  const targetCanon = canonicalizeForCardMatch(answerVal);
  for (let i = 0; i < cards.length; i++) {
    if (canonicalizeForCardMatch(cards[i]) === targetCanon) return `T${i + 1}`;
  }
  const stripScripts = (s) => canonicalizeForCardMatch(s).replace(/[_^{}]/g, '');
  const targetNoScripts = stripScripts(answerVal);
  for (let i = 0; i < cards.length; i++) {
    if (stripScripts(cards[i]) === targetNoScripts) return `T${i + 1}`;
  }
  const targetAscii = stripDiacritics(targetNoScripts).replace(/[.,;:]/g, '');
  for (let i = 0; i < cards.length; i++) {
    if (stripDiacritics(stripScripts(cards[i])).replace(/[.,;:]/g, '') === targetAscii) return `T${i + 1}`;
  }
  return '';
}

function buildTsaAcceptedVariants(rawAnswer = '') {
  let s = String(rawAnswer || '')
    .normalize('NFC')
    .replace(/\$/g, '')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/−|–/g, '-')
    .replace(/\{,\}/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return [];
  // Nếu là giá trị số/phân số thuần túy, bỏ khoảng trắng giữa dấu âm hoặc phân số và sinh cả bản dấu phẩy/dấu chấm
  const compactNum = s.replace(/\s+/g, '');
  if (/^-?\d+(?:[.,/]\d+)?$/.test(compactNum)) {
    const variants = new Set([compactNum]);
    if (compactNum.includes(',')) variants.add(compactNum.replace(/,/g, '.'));
    if (compactNum.includes('.')) variants.add(compactNum.replace(/\./g, ','));
    return [...variants];
  }
  const variants = new Set([s]);
  if (s.includes(',') && /^-?\d/.test(s)) variants.add(s.replace(/,/g, '.'));
  return [...variants];
}

function inferHsaSectionByQNum(qNum) {
  if (qNum >= 1 && qNum <= 50) return { section: 'part_1', subject: '' };
  if (qNum >= 51 && qNum <= 100) return { section: 'part_2', subject: '' };
  if (qNum >= 101 && qNum <= 150) return { section: 'part_3', subject: 'physics' };
  if (qNum >= 201 && qNum <= 250) return { section: 'part_3', subject: 'chemistry' };
  if (qNum >= 301 && qNum <= 350) return { section: 'part_3', subject: 'biology' };
  if (qNum >= 401 && qNum <= 450) return { section: 'part_3', subject: 'history' };
  if (qNum >= 501 && qNum <= 550) return { section: 'part_3', subject: 'geography' };
  if (qNum >= 601 && qNum <= 660) return { section: 'part_3', subject: 'english' };
  return null;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Đã dừng đọc tệp PDF.');
    err.name = 'AbortError';
    throw err;
  }
}

/** Phân tích tài liệu PDF Đề thi (`Đề X - Bộ đề HSA/TSA hoàn chỉnh.pdf` hoặc đề lẻ từng phần). */
async function parseExamPdfDocument(doc, pdfjsLib, onProgress = null, pageRange = null, { docExamType = 'hsa', signal = null } = {}) {
  const isTsa = docExamType === 'tsa';
  const numPages = doc.numPages || 0;
  const startPage = Math.max(1, pageRange?.startPage || 1);
  const endPage = Math.min(numPages, pageRange?.endPage || numPages);
  const totalInRange = Math.max(1, endPage - startPage + 1);
  const pageLayouts = [];
  for (let p = startPage; p <= endPage; p++) {
    throwIfAborted(signal);
    onProgress?.({ stage: 'exam_pages', page: p - startPage + 1, total: totalInRange });
    const page = await doc.getPage(p);
    pageLayouts.push(await extractPageLayout(page, p, pdfjsLib));
  }

  let examTitle = '';
  let examNum = null;

  // Đọc tiêu đề từ banner trang đầu tiên
  if (pageLayouts[0]) {
    const p1 = pageLayouts[0];
    const titleItems = p1.items.filter((it) => it.isProse && it.y >= 705 && it.y <= 732 && it.h >= 12);
    if (titleItems.length) {
      examTitle = joinProseItemsWithUnderlines(titleItems, []).replace(/\s+/g, ' ').trim();
      const nm = /(?:Đề|số)\s+(\d{1,3})\b/i.exec(examTitle);
      if (nm) examNum = Number(nm[1]);
    }
  }

  let currentSection = 'part_1';
  let currentSubject = '';
  let pendingSubsection = null; // { title, dir }
  let activePassage = null;     // { id, clusterId, passageContent, figures, targetStart, targetEnd, usedByQuestion }
  let passageCounter = 0;

  const rawQuestions = [];
  let lastQuestion = null;
  let lastEventKind = '';

  const extractOptionsFromCircles = (layout, qCircles, cardBottomY) => {
    const extracted = [];
    const circleRows = [];
    for (const c of qCircles) {
      const existingRow = circleRows.find((r) => Math.abs(r.cy - c.cy) <= 6);
      if (existingRow) existingRow.circles.push(c);
      else circleRows.push({ cy: c.cy, circles: [c] });
    }
    circleRows.sort((a, b) => b.cy - a.cy);

    for (let rIdx = 0; rIdx < circleRows.length; rIdx++) {
      const row = circleRows[rIdx];
      row.circles.sort((a, b) => a.cx - b.cx);
      const rowTopY = Math.max(...row.circles.map((c) => c.y1)) + 4.5;
      const nextRow = circleRows[rIdx + 1];
      const rowBottomY = nextRow ? Math.max(...nextRow.circles.map((c) => c.y1)) + 3 : cardBottomY;

      for (let cIdx = 0; cIdx < row.circles.length; cIdx++) {
        const circle = row.circles[cIdx];
        const nextCircle = row.circles[cIdx + 1];
        const optXMin = circle.x1 + 1.5;
        const optXMax = nextCircle ? nextCircle.x0 - 3 : 562;

        const optItems = layout.items.filter(
          (it) =>
            it.x0 >= optXMin - 1 &&
            it.x1 <= optXMax + 2 &&
            it.y >= rowBottomY - 2 &&
            it.y <= rowTopY + 1
        );
        const optText = reconstructInlineSegment(optItems, layout, { yMin: rowBottomY, yMax: rowTopY, allowDisplayMath: false });
        extracted.push(optText);
      }
    }
    return extracted;
  };

  for (const layout of pageLayouts) {
    // 1. Thu thập tất cả các mốc sự kiện theo trục y từ trên xuống dưới trên trang
    const events = [];

    // Bỏ phần banner + bảng cấu trúc tổng quan trên trang đầu tiên của phần đề
    let pageStartY = layout.pageH - 34;
    if (layout.pageNum === startPage) {
      const firstSection = layout.sectionBars[0];
      const firstQBadge = layout.qNumBadges[0];
      if (firstSection) pageStartY = firstSection.y1 + 2;
      else if (firstQBadge) pageStartY = firstQBadge.y1 + 2;
    }

    for (const sb of layout.sectionBars) {
      if (sb.y1 > pageStartY + 2) continue;
      const barText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= sb.y0 - 2 && it.y <= sb.y1 + 2),
        layout,
        { yMin: sb.y0 - 2, yMax: sb.y1 + 2 }
      );
      if (/BANG\s+DAP\s+AN/i.test(stripDiacritics(barText))) continue;
      events.push({ kind: 'section', yTop: sb.y1, yBottom: sb.y0, text: barText, box: sb });
    }

    for (const sub of layout.subsectionBars) {
      if (sub.y1 > pageStartY + 2) continue;
      const subText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= sub.y0 - 2 && it.y <= sub.y1 + 2),
        layout,
        { yMin: sub.y0 - 2, yMax: sub.y1 + 2, preserveLineBreaks: true }
      );
      events.push({ kind: 'subsection', yTop: sub.y1, yBottom: sub.y0, text: subText, box: sub });
    }

    for (const pb of layout.passageBoxes) {
      if (pb.y1 > pageStartY + 2) continue;
      // Kiểm tra có viền #93b4e0 hoặc tiêu đề Đọc thông tin / Read the following (tránh nhầm .overview-card trên trang 1)
      const hasPassageBorder = layout.passageBorders.some(
        (b) => Math.abs(b.y0 - pb.y0) <= 4 && Math.abs(b.y1 - pb.y1) <= 4
      );
      const headText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= pb.y1 - 24 && it.y <= pb.y1 + 2),
        layout,
        { yMin: pb.y1 - 24, yMax: pb.y1 + 2 }
      );
      if (/CAU\s+TRUC\s+(?:BO\s+DE|BAI\s+THI)|BANG\s+DAP\s+AN\s+TRA\s+CUU/i.test(stripDiacritics(headText))) continue;
      if (!hasPassageBorder && !/DOC\s+|READ\s+THE\s+FOLLOWING|THONG\s+TIN|NGU\s+LIEU/i.test(stripDiacritics(headText))) {
        continue;
      }
      events.push({ kind: 'passage', yTop: pb.y1, yBottom: pb.y0, box: pb });
    }

    for (const qb of layout.qNumBadges) {
      if (qb.y1 > pageStartY + 2) continue;
      // Tìm văn bản "Câu <N>" bên trong badge
      const badgeItems = layout.items.filter(
        (it) => it.x0 >= qb.x0 - 2 && it.x1 <= qb.x1 + 4 && it.y >= qb.y0 - 2 && it.y <= qb.y1 + 2
      );
      const badgeText = joinProseItemsWithUnderlines(badgeItems, []).trim();
      const qm = /^Câu\s+(\d{1,3})$/i.exec(badgeText);
      if (!qm) continue;
      const origQNum = Number(qm[1]);
      // Kiểm tra nhãn dạng câu hỏi cùng hàng ở bên phải badge (.q-type-tag)
      const rowRightItems = layout.items.filter(
        (it) => it.x0 > qb.x1 && it.x0 < qb.x1 + 145 && Math.abs(it.y - (qb.y0 + 5)) <= 6
      );
      const rowRightText = stripDiacritics(joinProseItemsWithUnderlines(rowRightItems, [])).toUpperCase();
      const hasFillTag = /DIEN\s+DAP\s+AN/.test(rowRightText);
      let tsaKind = '';
      if (isTsa) {
        if (/CHON\s+NHIEU/.test(rowRightText)) tsaKind = 'multiple';
        else if (/DUNG\s*\/?\s*SAI/.test(rowRightText)) tsaKind = 'true_false';
        else if (/KEO\s+THA/.test(rowRightText)) tsaKind = 'drag_drop';
        else if (/DIEN\s+DAP\s+AN/.test(rowRightText)) tsaKind = 'fill_in';
        else if (/CHON\s+1/.test(rowRightText)) tsaKind = 'single';
      }
      events.push({
        kind: 'question',
        yTop: qb.y1,
        yBottom: qb.y0,
        origQNum,
        hasFillTag,
        tsaKind,
        box: qb
      });
    }

    events.sort((a, b) => b.yTop - a.yTop);

    // 1b. Nối phần tràn trang (continuation) ở đầu trang cho ngữ liệu hoặc câu hỏi cuối cùng của trang trước
    if (layout.pageNum > startPage) {
      const firstEvTop = events.length ? events[0].yTop + 2 : 30;
      const topLimitY = layout.pageH - 34;
      if (lastEventKind === 'passage' && activePassage && !activePassage.usedByQuestion && topLimitY - firstEvTop > 12) {
        const contBand = reconstructRichBand(layout, firstEvTop, topLimitY, {
          xMin: 36,
          xMax: 562,
          preserveLineBreaks: false,
          detectFigures: true
        });
        const contText = contBand.blocks
          .filter((b) => b.kind !== 'figure')
          .map((b) => b.text)
          .join('\n')
          .trim();
        if (contText) {
          activePassage.passageContent = mergeContinuationPassageText(activePassage.passageContent, contText);
        }
        if (contBand.figures?.length) {
          activePassage.figures = [...(activePassage.figures || []), ...contBand.figures];
        }
      } else if (lastQuestion && topLimitY - firstEvTop > 12) {
        const dividerTop = layout.cardDividers
          .filter((d) => d.y < topLimitY && d.y >= firstEvTop - 4)
          .sort((a, b) => b.y - a.y)[0];
        const contBottomY = dividerTop ? dividerTop.y + 1 : firstEvTop;

        const contCircles = layout.optCircles
          .filter((c) => c.cy <= topLimitY && c.cy >= contBottomY - 2)
          .sort((a, b) => b.cy - a.cy || a.cx - b.cx);
        const contSquares = isTsa
          ? (layout.optSquares || [])
              .filter((c) => c.cy <= topLimitY && c.cy >= contBottomY - 2)
              .sort((a, b) => b.cy - a.cy || a.cx - b.cx)
          : [];

        let contBodyBottomY = contBottomY;
        const canAcceptChoiceContinuation = !lastQuestion._lockedNonChoice;
        if (isTsa && canAcceptChoiceContinuation && contSquares.length > 0) {
          contBodyBottomY = Math.max(...contSquares.map((c) => c.y1)) + 3;
          const extraOpts = extractOptionsFromCircles(layout, contSquares, contBottomY);
          if (extraOpts.length) {
            lastQuestion.type = 'multiple';
            lastQuestion.options = [...(lastQuestion.options || []), ...extraOpts].slice(0, 6);
          }
        } else if (canAcceptChoiceContinuation && contCircles.length > 0) {
          contBodyBottomY = Math.max(...contCircles.map((c) => c.y1)) + 3;
          const extraOpts = extractOptionsFromCircles(layout, contCircles, contBottomY);
          if (extraOpts.length) {
            lastQuestion.type = 'single';
            lastQuestion.options = [...(lastQuestion.options || []), ...extraOpts].slice(0, 4);
          }
        } else if (isTsa && lastQuestion.type === 'true_false') {
          const contTables = detectStatsTablesInBand(layout, contBottomY, topLimitY);
          const tfTbl = contTables.find((t) => isTsaTrueFalseTable(t, layout));
          if (tfTbl) {
            const extraStmts = extractTrueFalseStatements(tfTbl, layout);
            if (extraStmts.length) {
              lastQuestion.statements = [...(lastQuestion.statements || []), ...extraStmts];
            }
            contBodyBottomY = tfTbl.y1 + 3;
          }
        }

        if (topLimitY - contBodyBottomY > 8) {
          const contBand = reconstructRichBand(layout, contBodyBottomY, topLimitY, {
            xMin: 36,
            xMax: 562,
            preserveLineBreaks: false,
            detectFigures: true
          });
          const contText = contBand.blocks
            .filter((b) => b.kind !== 'figure')
            .map((b) => b.text)
            .join('\n')
            .replace(/\n?\s*Đáp\s*án(?:\s*\([^)]+\))?\s*:\s*[._…\s]{4,}\s*$/i, '')
            .trim();
          if (contText) {
            lastQuestion.prompt = lastQuestion.prompt ? `${lastQuestion.prompt}\n${contText}` : contText;
            if (isTsa && lastQuestion.type === 'drag_drop') {
              lastQuestion.prompt = normalizeDragDropPromptSlots(lastQuestion.prompt);
            }
          }
          if (contBand.figures?.length) {
            lastQuestion.figures = [...(lastQuestion.figures || []), ...contBand.figures];
          }
        }
      }
    }

    // 2. Xử lý từng sự kiện theo thứ tự từ trên xuống dưới
    for (let eIdx = 0; eIdx < events.length; eIdx++) {
      const ev = events[eIdx];
      const nextEv = events[eIdx + 1] || null;

      if (ev.kind === 'section') {
        const det = detectSectionFromText(ev.text, docExamType);
        if (det) {
          currentSection = det.section;
          currentSubject = det.subject;
        }
        activePassage = null;
        pendingSubsection = null;
        lastQuestion = null;
        lastEventKind = 'section';
        continue;
      }

      if (ev.kind === 'subsection') {
        const lines = ev.text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
        pendingSubsection = {
          title: lines[0] || '',
          dir: lines.slice(1).join(' ').trim()
        };
        lastQuestion = null;
        lastEventKind = 'subsection';
        continue;
      }

      if (ev.kind === 'passage') {
        const pb = ev.box;
        const hasPoem = layout.poemLeftBars.some((b) => b.y1 <= pb.y1 + 2 && b.y0 >= pb.y0 - 2);
        const band = reconstructRichBand(layout, pb.y0 + 2, pb.y1 - 2, {
          xMin: pb.x0 + 2,
          xMax: pb.x1 - 2,
          preserveLineBreaks: hasPoem,
          detectFigures: true
        });
        const fullText = band.blocks
          .filter((b) => b.kind !== 'figure')
          .map((b) => b.text)
          .join('\n')
          .trim();

        // Trích khoảng câu hỏi (từ Câu X đến Câu Y hoặc questions X–Y)
        const asciiPassage = stripDiacritics(fullText);
        let targetStart = null;
        let targetEnd = null;
        const rm = /(?:(?:tu\s*)?cau(?:\s*hoi)?\s*|questions?\s*(?:from\s*)?)(\d{1,3})\s*(?:den\s*(?:cau\s*)?|[-–—]\s*(?:cau\s*)?|to\s*)(\d{1,3})\b/i.exec(asciiPassage);
        if (rm) {
          targetStart = Number(rm[1]);
          targetEnd = Number(rm[2]);
        }

        // Nếu khối ngữ liệu bị tách sang trang mới (chưa có câu hỏi nào gắn vào và không mở khoảng câu mới) -> nối tiếp vào activePassage
        if (activePassage && !activePassage.usedByQuestion && targetStart == null) {
          if (fullText) {
            activePassage.passageContent = mergeContinuationPassageText(activePassage.passageContent, fullText);
          }
          if (band.figures?.length) {
            activePassage.figures = [...(activePassage.figures || []), ...band.figures];
          }
          lastQuestion = null;
          lastEventKind = 'passage';
          continue;
        }

        passageCounter++;
        let passageContent = fullText;
        if (pendingSubsection) {
          const subHeader = pendingSubsection.dir
            ? `**${pendingSubsection.title}** — //${pendingSubsection.dir}//`
            : `**${pendingSubsection.title}**`;
          passageContent = `${subHeader}\n${passageContent}`;
          pendingSubsection = null;
        }

        activePassage = {
          id: `passage_${passageCounter}`,
          clusterId: `cluster_${passageCounter}`,
          passageContent,
          figures: band.figures,
          targetStart,
          targetEnd,
          usedByQuestion: false
        };
        lastQuestion = null;
        lastEventKind = 'passage';
        continue;
      }

      if (ev.kind === 'question') {
        // Xác định đáy của thẻ câu hỏi (dựa trên cardDivider #e2e8f0 đầu tiên bên dưới badge, hoặc sự kiện kế tiếp)
        const nextBoundaryY = nextEv ? nextEv.yTop + 2 : 30;
        const dividerBelow = layout.cardDividers
          .filter((d) => d.y < ev.yBottom && d.y >= nextBoundaryY - 4)
          .sort((a, b) => b.y - a.y)[0];
        const cardBottomY = dividerBelow ? dividerBelow.y + 1 : nextBoundaryY;

        const isClusterStyled = layout.clusterLeftBars.some(
          (bar) => bar.y1 >= ev.yBottom - 6 && bar.y0 <= cardBottomY + 8
        );

        // Suy luận section/subject từ số câu (HSA & TSA)
        const inferred = isTsa ? inferTsaSectionByQNum(ev.origQNum) : inferHsaSectionByQNum(ev.origQNum);
        const qSection = inferred ? inferred.section : currentSection;
        const qSubject = isTsa ? '' : (inferred ? inferred.subject : currentSubject);

        // Xác định xem câu có thuộc activePassage hay không
        let attachedPassage = null;
        if (activePassage) {
          const inRange =
            activePassage.targetStart != null && activePassage.targetEnd != null
              ? ev.origQNum >= activePassage.targetStart && ev.origQNum <= activePassage.targetEnd
              : isClusterStyled;
          if (inRange) {
            attachedPassage = activePassage;
            activePassage.usedByQuestion = true;
          } else if (activePassage.targetEnd != null && ev.origQNum > activePassage.targetEnd) {
            activePassage = null;
          } else if (!isClusterStyled) {
            activePassage = null;
          }
        }

        // Tìm vòng tròn (.opt-circle) hoặc ô vuông (.opt-square) phương án thuộc câu hỏi này
        const qCircles = layout.optCircles
          .filter((c) => c.cy < ev.yBottom && c.cy >= cardBottomY - 2)
          .sort((a, b) => b.cy - a.cy || a.cx - b.cx);
        const qSquares = isTsa
          ? (layout.optSquares || [])
              .filter((c) => c.cy < ev.yBottom && c.cy >= cardBottomY - 2)
              .sort((a, b) => b.cy - a.cy || a.cx - b.cx)
          : [];

        // Tìm hộp điền đáp án (.fill-box) nếu là câu điền đáp án
        const qFillBox = layout.fillBoxes.find((fb) => fb.y1 < ev.yBottom && fb.y0 >= cardBottomY - 2);
        const fillLabelItem = layout.items.find(
          (it) =>
            it.isProse &&
            it.y < ev.yBottom &&
            it.y >= cardBottomY - 2 &&
            it.x0 <= 75 &&
            /^Đáp án(?:\s*\([^)]+\))?:?$/i.test(it.str.trim())
        );

        let promptTopY = ev.yBottom - 2;
        let bodyBottomY = cardBottomY;
        const options = [];
        let statements = undefined;
        let cards = undefined;
        let qType = ev.hasFillTag ? 'short' : 'single';
        let fillUnitHint = '';
        const lockedNonChoice = Boolean(
          ev.hasFillTag || (isTsa && ['true_false', 'drag_drop', 'fill_in'].includes(ev.tsaKind))
        );

        if (isTsa && (ev.tsaKind === 'multiple' || (!lockedNonChoice && qSquares.length >= 1))) {
          qType = 'multiple';
          if (qSquares.length >= 1) {
            const topSqY = Math.max(...qSquares.map((c) => c.y1));
            bodyBottomY = topSqY + 3;
            options.push(...extractOptionsFromCircles(layout, qSquares, cardBottomY));
          }
        } else if (isTsa && ev.tsaKind === 'true_false') {
          qType = 'true_false';
          const cardTables = detectStatsTablesInBand(layout, cardBottomY, promptTopY);
          const tfTable = cardTables.slice().reverse().find((t) => isTsaTrueFalseTable(t, layout));
          if (tfTable) {
            statements = extractTrueFalseStatements(tfTable, layout);
            bodyBottomY = tfTable.y1 + 3;
          } else {
            statements = [];
          }
        } else if (isTsa && ev.tsaKind === 'drag_drop') {
          qType = 'drag_drop';
          const ddBank = (layout.ddBankBoxes || layout.quoteBoxes || []).find(
            (qb) => qb.y1 <= ev.yBottom + 2 && qb.y0 >= cardBottomY - 2
          );
          if (ddBank) {
            cards = extractDragDropCards(ddBank, layout);
            promptTopY = Math.min(promptTopY, ddBank.y0 - 2);
          } else {
            cards = [];
          }
        } else if (isTsa && ev.tsaKind === 'fill_in') {
          qType = 'short';
          if (qFillBox) {
            const fbItems = layout.items.filter(
              (it) => it.x0 >= qFillBox.x0 - 2 && it.x1 <= qFillBox.x1 + 2 && it.y >= qFillBox.y0 - 2 && it.y <= qFillBox.y1 + 2
            );
            const fbText = joinProseItemsWithUnderlines(fbItems, []).trim();
            const um = /^Đáp\s*án\s*\(([^)]+)\)\s*:/i.exec(fbText);
            if (um) fillUnitHint = um[1].trim();
            bodyBottomY = qFillBox.y1 + 3;
          } else if (fillLabelItem) {
            bodyBottomY = fillLabelItem.y + 11;
          }
        } else if (!lockedNonChoice && qCircles.length >= 1) {
          qType = 'single';
          const topCircleY = Math.max(...qCircles.map((c) => c.y1));
          bodyBottomY = topCircleY + 3;
          options.push(...extractOptionsFromCircles(layout, qCircles, cardBottomY));
        } else {
          qType = 'short';
          if (qFillBox) bodyBottomY = qFillBox.y1 + 3;
          else if (fillLabelItem) bodyBottomY = fillLabelItem.y + 11;
        }

        // Tái tạo phần đề bài (từ đáy badge .q-num hoặc đáy .dd-bank xuống bodyBottomY)
        const promptBand = reconstructRichBand(layout, bodyBottomY, promptTopY, {
          xMin: 36,
          xMax: 562,
          preserveLineBreaks: false,
          detectFigures: true
        });

        let promptText = promptBand.blocks
          .filter((b) => b.kind !== 'figure')
          .map((b) => b.text)
          .join('\n')
          .replace(/\n?\s*Đáp\s*án(?:\s*\([^)]+\))?\s*:\s*[._…\s]{4,}\s*$/i, '')
          .trim();

        if (isTsa && (qType === 'drag_drop' || qType === 'short')) {
          // Chuyển các mốc [[1]], [[2]] nằm bên trong biểu thức toán $...$ (khi PDF kết xuất nguyên chữ [[k]]) sang chuẩn {{k}} của MC
          promptText = promptText.replace(/\[\[\s*(\d{1,2})\s*\]\]/g, '{{$1}}');
        }
        if (isTsa && qType === 'drag_drop') {
          promptText = normalizeDragDropPromptSlots(promptText);
        }

        if (isTsa && qType === 'short') {
          if (/\{\{\s*\d{1,2}\s*\}\}/.test(promptText)) {
            qType = 'fill_blank';
          } else if (fillUnitHint && !promptAlreadyContainsUnit(promptText, fillUnitHint)) {
            promptText = `${promptText} (Đơn vị: ${fillUnitHint})`.trim();
          }
        }

        // Gắn dòng hướng dẫn của subsection Tiếng Anh (nếu có) vào câu đầu tiên của tiểu mục
        if (pendingSubsection) {
          const subHeader = pendingSubsection.dir
            ? `**${pendingSubsection.title}** — //${pendingSubsection.dir}//`
            : `**${pendingSubsection.title}**`;
          promptText = promptText ? `${subHeader}\n${promptText}` : subHeader;
          pendingSubsection = null;
        }

        const nextRawQ = {
          origQNum: ev.origQNum,
          section: qSection,
          subject: qSubject,
          type: qType,
          _lockedNonChoice: lockedNonChoice,
          prompt: promptText,
          options: qType === 'single' ? options.slice(0, 4) : qType === 'multiple' ? options.slice(0, 6) : undefined,
          statements: qType === 'true_false' ? statements : undefined,
          cards: qType === 'drag_drop' ? cards : undefined,
          figures: promptBand.figures,
          passage: attachedPassage
        };
        rawQuestions.push(nextRawQ);
        lastQuestion = nextRawQ;
        lastEventKind = 'question';
      }
    }
  }

  return {
    title: examTitle,
    examNum,
    questions: rawQuestions,
    pageCount: totalInRange
  };
}

/** Tách 4 mốc phương án `A.`, `B.`, `C.`, `D.` trong `.sol-options-compact` trên các lát trang thuộc vùng đề bài recap của `.solution-card`. */
function extractCompactOptionsFromRecapSlices(recapSlices) {
  const candidates = [];
  for (let sIdx = 0; sIdx < recapSlices.length; sIdx++) {
    const { layout, yBottom, yTop } = recapSlices[sIdx];
    const sliceItems = layout.items.filter(
      (it) => it.y >= yBottom - 2 && it.y <= yTop + 2 && it.x0 >= 44 && it.x1 <= 562
    );
    for (const it of sliceItems) {
      if (!it.isProse) continue;
      if (Math.abs(it.h - 8.65) > 0.75) continue;
      const m = /^([ABCD])\.$/.exec(it.str.trim());
      if (!m) continue;
      const letter = m[1];
      // Kiểm tra biên trái: nằm sát lề trái `.sol-prompt-recap` (x0 <= 64) hoặc cách mục bên trái cùng dòng >= 6.5pt (gap flex 13px)
      let passLeft = it.x0 <= 64;
      if (!passLeft) {
        const leftSameRow = sliceItems
          .filter((o) => o !== it && Math.abs(o.y - it.y) <= 3.5 && o.x1 <= it.x0 + 1.2)
          .sort((a, b) => b.x1 - a.x1)[0];
        passLeft = !leftSameRow || it.x0 - leftSameRow.x1 >= 6.5;
      }
      if (!passLeft) continue;
      // Kiểm tra có nội dung phương án ngay bên phải cùng dòng (loại bỏ dấu "C." ở cuối câu như "âm 233 độ C.")
      const hasRightContent = sliceItems.some(
        (o) =>
          o !== it &&
          o.x0 >= it.x1 - 1 &&
          o.x0 <= it.x1 + 22 &&
          Math.abs(o.y - it.y) <= 8.5 &&
          o.str.trim() !== ''
      );
      if (!hasRightContent) continue;
      candidates.push({ letter, item: it, sliceIdx: sIdx, y: it.y, x0: it.x0, x1: it.x1, h: it.h });
    }
  }

  if (candidates.length < 4) return null;
  // Gom các ứng viên cùng hàng ngang (sai số 6pt vì phương án chứa \dfrac dịch baseline xuống 2-4pt) trước khi sắp thứ tự đọc trái -> phải
  const candRows = [];
  for (const c of candidates) {
    const row = candRows.find((r) => r.sliceIdx === c.sliceIdx && Math.abs(r.y - c.y) <= 6.0);
    if (row) {
      row.items.push(c);
      row.y = median(row.items.map((x) => x.y));
    } else {
      candRows.push({ sliceIdx: c.sliceIdx, y: c.y, items: [c] });
    }
  }
  candRows.sort((a, b) => a.sliceIdx - b.sliceIdx || b.y - a.y);
  const orderedCandidates = [];
  for (const row of candRows) {
    row.items.sort((a, b) => a.x0 - b.x0);
    orderedCandidates.push(...row.items);
  }

  // Duyệt ngược từ D -> C -> B -> A để luôn chọn đúng cụm `.sol-options-compact` ở cuối vùng recap
  const letters = ['A', 'B', 'C', 'D'];
  let bestQuad = null;
  for (let dIdx = orderedCandidates.length - 1; dIdx >= 0; dIdx--) {
    if (orderedCandidates[dIdx].letter !== 'D') continue;
    const picked = [null, null, null, orderedCandidates[dIdx]];
    let cursor = dIdx - 1;
    let ok = true;
    for (let li = 2; li >= 0; li--) {
      let found = -1;
      for (let k = cursor; k >= 0; k--) {
        if (orderedCandidates[k].letter === letters[li]) {
          found = k;
          break;
        }
      }
      if (found === -1) {
        ok = false;
        break;
      }
      picked[li] = orderedCandidates[found];
      cursor = found - 1;
    }
    if (ok) {
      bestQuad = picked;
      break;
    }
  }
  if (!bestQuad) return null;

  // Tính đỉnh thực sự của một hàng phương án (tính cả tử số phân số nếu phương án có \frac / \dfrac)
  const computeRowTopY = (slice, rowY) => {
    const nearBars = slice.layout.thinRules.filter(
      (r) => r.y >= rowY - 2 && r.y <= rowY + 6.5 && r.y <= slice.yTop
    );
    const maxFracTop = nearBars.length ? Math.max(...nearBars.map((b) => b.y)) + 11.5 : 0;
    return Math.min(slice.yTop, Math.max(rowY + 6.8, maxFracTop));
  };

  // Gom 4 mốc A, B, C, D thành các hàng theo (sliceIdx, y) với dung sai 6pt cho \dfrac
  const rows = [];
  for (let idx = 0; idx < bestQuad.length; idx++) {
    const mk = bestQuad[idx];
    const existing = rows.find((r) => r.sliceIdx === mk.sliceIdx && Math.abs(r.y - mk.y) <= 6.0);
    if (existing) {
      existing.markers.push({ ...mk, optIdx: idx });
      existing.y = median(existing.markers.map((m) => m.y));
    } else {
      rows.push({ sliceIdx: mk.sliceIdx, y: mk.y, markers: [{ ...mk, optIdx: idx }] });
    }
  }
  rows.sort((a, b) => a.sliceIdx - b.sliceIdx || b.y - a.y);
  for (const r of rows) {
    r.markers.sort((a, b) => a.x0 - b.x0);
    r.rowTopY = computeRowTopY(recapSlices[r.sliceIdx], r.y);
  }

  const options = ['', '', '', ''];
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const slice = recapSlices[row.sliceIdx];
    const nextRow = rows[rIdx + 1] || null;
    const sameSliceNextRow = nextRow && nextRow.sliceIdx === row.sliceIdx ? nextRow : null;
    const rowBottomY = sameSliceNextRow ? sameSliceNextRow.rowTopY + 0.5 : slice.yBottom;

    for (let mIdx = 0; mIdx < row.markers.length; mIdx++) {
      const mk = row.markers[mIdx];
      const nextInRow = row.markers[mIdx + 1] || null;

      if (nextInRow) {
        // Nhiều phương án cùng nằm trên 1 hàng ngang (flex-wrap)
        const optXMin = mk.x1 + 0.5;
        const optXMax = nextInRow.x0 - 2.0;
        const optItems = slice.layout.items.filter(
          (it) =>
            it !== mk.item &&
            it.x0 >= optXMin - 1 &&
            it.x1 <= optXMax + 2 &&
            it.y >= rowBottomY - 2 &&
            it.y <= row.rowTopY + 1
        );
        options[mk.optIdx] = reconstructInlineSegment(optItems, slice.layout, {
          yMin: rowBottomY,
          yMax: row.rowTopY,
          allowDisplayMath: false
        }).trim();
      } else {
        // Phương án duy nhất hoặc cuối cùng trên hàng: dòng đầu bắt đầu sau `X.`, các dòng quấn xuống bên dưới lấy full width (x0 >= 48)
        const firstLineCutY = mk.y - 4.8;
        const optItems = slice.layout.items.filter((it) => {
          if (it === mk.item) return false;
          if (it.y < rowBottomY - 2 || it.y > row.rowTopY + 1) return false;
          if (it.y >= firstLineCutY) {
            return it.x0 >= mk.x1 - 0.5 && it.x1 <= 562;
          }
          return it.x0 >= 46 && it.x1 <= 562;
        });
        let text = reconstructInlineSegment(optItems, slice.layout, {
          yMin: rowBottomY,
          yMax: row.rowTopY,
          allowDisplayMath: false
        }).trim();

        // Nếu phương án này bị quấn sang trang kế tiếp trước mốc phương án tiếp theo (hoặc cuối recap)
        const endSliceIdx = nextRow ? nextRow.sliceIdx : recapSlices.length - 1;
        for (let extraS = row.sliceIdx + 1; extraS <= endSliceIdx; extraS++) {
          const exSlice = recapSlices[extraS];
          const exBottom = nextRow && extraS === nextRow.sliceIdx ? nextRow.rowTopY + 0.5 : exSlice.yBottom;
          if (exSlice.yTop - exBottom <= 6) continue;
          const exItems = exSlice.layout.items.filter(
            (it) => it.x0 >= 46 && it.x1 <= 562 && it.y >= exBottom - 2 && it.y <= exSlice.yTop + 2
          );
          const exText = reconstructInlineSegment(exItems, exSlice.layout, {
            yMin: exBottom,
            yMax: exSlice.yTop,
            allowDisplayMath: false
          }).trim();
          if (exText) text = text ? `${text} ${exText}` : exText;
        }
        options[mk.optIdx] = text;
      }
    }
  }

  return {
    options,
    firstSliceIdx: rows[0].sliceIdx,
    firstRowTopY: rows[0].rowTopY
  };
}

/** Phân tích tài liệu PDF Hướng dẫn giải (`Hướng dẫn giải Đề X...pdf`, hỗ trợ đầy đủ cả chế độ ghép cặp lẫn tải lên độc lập 1 tệp cho HSA & TSA). */
async function parseSolutionPdfDocument(doc, pdfjsLib, onProgress = null, pageRange = null, { docExamType = 'hsa', signal = null } = {}) {
  const isTsa = docExamType === 'tsa';
  const numPages = doc.numPages || 0;
  const startPage = Math.max(1, pageRange?.startPage || 1);
  const endPage = Math.min(numPages, pageRange?.endPage || numPages);
  const totalInRange = Math.max(1, endPage - startPage + 1);
  const pageLayouts = [];
  for (let p = startPage; p <= endPage; p++) {
    throwIfAborted(signal);
    onProgress?.({ stage: 'solution_pages', page: p - startPage + 1, total: totalInRange });
    const page = await doc.getPage(p);
    pageLayouts.push(await extractPageLayout(page, p, pdfjsLib));
  }

  let solTitle = '';
  let examNum = null;
  if (pageLayouts[0]) {
    const titleItems = pageLayouts[0].items.filter((it) => it.isProse && it.y >= 705 && it.y <= 732 && it.h >= 12);
    if (titleItems.length) {
      solTitle = joinProseItemsWithUnderlines(titleItems, []).replace(/\s+/g, ' ').trim();
      const nm = /(?:Đề|số)\s+(\d{1,3})\b/i.exec(solTitle);
      if (nm) examNum = Number(nm[1]);
    }
  }

  const quickKeyByQNum = new Map();
  const cardDataByQNum = new Map();
  const orderedCards = [];

  let inSolutionCards = false;
  let currentSection = 'part_1';
  let currentSubject = '';
  let pendingSubsection = null;
  let activePassage = null;
  let passageCounter = 0;
  let activeCard = null;
  let lastEventKind = '';

  for (const layout of pageLayouts) {
    // 1. Thu thập tất cả các sự kiện trên trang (section, subsection, passage, question)
    const events = [];
    let pageStartY = layout.pageH - 34;
    if (layout.pageNum === startPage) {
      const firstSection = layout.sectionBars[0];
      const firstQBadge = layout.qNumBadges[0];
      if (firstSection) pageStartY = firstSection.y1 + 2;
      else if (firstQBadge) pageStartY = firstQBadge.y1 + 2;
    }

    const qBadges = [];
    for (const qb of layout.qNumBadges) {
      if (qb.y1 > pageStartY + 2) continue;
      const badgeItems = layout.items.filter(
        (it) => it.x0 >= qb.x0 - 2 && it.x1 <= qb.x1 + 4 && it.y >= qb.y0 - 2 && it.y <= qb.y1 + 2
      );
      const badgeText = joinProseItemsWithUnderlines(badgeItems, []).trim();
      const qm = /^Câu\s+(\d{1,3})$/i.exec(badgeText);
      if (qm) {
        const entry = { origQNum: Number(qm[1]), box: qb };
        qBadges.push(entry);
        events.push({ kind: 'question', yTop: qb.y1, yBottom: qb.y0, origQNum: entry.origQNum, box: qb });
      }
    }
    qBadges.sort((a, b) => b.box.y1 - a.box.y1);

    for (const sb of layout.sectionBars) {
      if (sb.y1 > pageStartY + 2) continue;
      const barText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= sb.y0 - 2 && it.y <= sb.y1 + 2),
        layout,
        { yMin: sb.y0 - 2, yMax: sb.y1 + 2 }
      );
      if (/BANG\s+DAP\s+AN/i.test(stripDiacritics(barText))) continue;
      events.push({ kind: 'section', yTop: sb.y1, yBottom: sb.y0, text: barText, box: sb });
    }

    for (const sub of layout.subsectionBars) {
      if (sub.y1 > pageStartY + 2) continue;
      const subText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= sub.y0 - 2 && it.y <= sub.y1 + 2),
        layout,
        { yMin: sub.y0 - 2, yMax: sub.y1 + 2, preserveLineBreaks: true }
      );
      events.push({ kind: 'subsection', yTop: sub.y1, yBottom: sub.y0, text: subText, box: sub });
    }

    for (const pb of layout.passageBoxes) {
      if (pb.y1 > pageStartY + 2) continue;
      const hasPassageBorder = layout.passageBorders.some(
        (b) => Math.abs(b.y0 - pb.y0) <= 4 && Math.abs(b.y1 - pb.y1) <= 4
      );
      const headText = reconstructInlineSegment(
        layout.items.filter((it) => it.y >= pb.y1 - 24 && it.y <= pb.y1 + 2),
        layout,
        { yMin: pb.y1 - 24, yMax: pb.y1 + 2 }
      );
      if (/CAU\s+TRUC\s+(?:BO\s+DE|BAI\s+THI)|BANG\s+DAP\s+AN\s+TRA\s+CUU/i.test(stripDiacritics(headText))) continue;
      if (!hasPassageBorder && !/DOC\s+|READ\s+THE\s+FOLLOWING|THONG\s+TIN|NGU\s+LIEU/i.test(stripDiacritics(headText))) {
        continue;
      }
      events.push({ kind: 'passage', yTop: pb.y1, yBottom: pb.y0, box: pb });
    }

    events.sort((a, b) => b.yTop - a.yTop);

    // Trích xuất Bảng đáp án tra cứu nhanh (`table.ak-table`) ở các trang đầu trước khi vào phần lời giải chi tiết
    const firstDetailEv = events.find((e) => e.kind === 'question' || e.kind === 'section' || e.kind === 'passage' || e.kind === 'subsection');
    if (!inSolutionCards && !firstDetailEv) {
      extractQuickAnswerKeyFromPage(layout, quickKeyByQNum, 29, { docExamType });
      continue;
    }
    if (!inSolutionCards && firstDetailEv) {
      extractQuickAnswerKeyFromPage(layout, quickKeyByQNum, firstDetailEv.yTop + 8, { docExamType });
      inSolutionCards = true;
    }

    // 2. Xử lý phần tràn trang ở đầu trang mới (cho ngữ liệu đang mở hoặc solution-card cuối trang trước)
    if (layout.pageNum > startPage) {
      const topLimitY = layout.pageH - 34;
      const firstEvTop = events.length ? events[0].yTop + 4 : 30;
      if (topLimitY - firstEvTop > 10) {
        if (lastEventKind === 'passage' && activePassage && !activePassage.usedByQuestion) {
          const contBand = reconstructRichBand(layout, firstEvTop, topLimitY, {
            xMin: 36,
            xMax: 562,
            preserveLineBreaks: false,
            detectFigures: true
          });
          const contText = contBand.blocks
            .filter((b) => b.kind !== 'figure')
            .map((b) => b.text)
            .join('\n')
            .trim();
          if (contText) {
            activePassage.passageContent = mergeContinuationPassageText(activePassage.passageContent, contText);
          }
          if (contBand.figures?.length) {
            activePassage.figures = [...(activePassage.figures || []), ...contBand.figures];
          }
        } else if (activeCard) {
          activeCard.slices.push({ layout, yBottom: firstEvTop, yTop: topLimitY });
        }
      }
      if (events.length > 0 && events[0].kind !== 'question') {
        activeCard = null;
      }
    }

    // 3. Duyệt từng sự kiện trên trang
    for (let eIdx = 0; eIdx < events.length; eIdx++) {
      const ev = events[eIdx];
      const nextEv = events[eIdx + 1] || null;

      if (ev.kind === 'section') {
        const det = detectSectionFromText(ev.text, docExamType);
        if (det) {
          currentSection = det.section;
          currentSubject = det.subject;
        }
        activePassage = null;
        pendingSubsection = null;
        activeCard = null;
        lastEventKind = 'section';
        continue;
      }

      if (ev.kind === 'subsection') {
        const lines = ev.text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
        pendingSubsection = {
          title: lines[0] || '',
          dir: lines.slice(1).join(' ').trim()
        };
        activeCard = null;
        lastEventKind = 'subsection';
        continue;
      }

      if (ev.kind === 'passage') {
        const pb = ev.box;
        const hasPoem = layout.poemLeftBars.some((b) => b.y1 <= pb.y1 + 2 && b.y0 >= pb.y0 - 2);
        const band = reconstructRichBand(layout, pb.y0 + 2, pb.y1 - 2, {
          xMin: pb.x0 + 2,
          xMax: pb.x1 - 2,
          preserveLineBreaks: hasPoem,
          detectFigures: true
        });
        const fullText = band.blocks
          .filter((b) => b.kind !== 'figure')
          .map((b) => b.text)
          .join('\n')
          .trim();

        const asciiPassage = stripDiacritics(fullText);
        let targetStart = null;
        let targetEnd = null;
        const rm = /(?:(?:tu\s*)?cau(?:\s*hoi)?\s*|questions?\s*(?:from\s*)?)(\d{1,3})\s*(?:den\s*(?:cau\s*)?|[-–—]\s*(?:cau\s*)?|to\s*)(\d{1,3})\b/i.exec(asciiPassage);
        if (rm) {
          targetStart = Number(rm[1]);
          targetEnd = Number(rm[2]);
        }

        if (activePassage && !activePassage.usedByQuestion && targetStart == null) {
          if (fullText) {
            activePassage.passageContent = mergeContinuationPassageText(activePassage.passageContent, fullText);
          }
          if (band.figures?.length) {
            activePassage.figures = [...(activePassage.figures || []), ...band.figures];
          }
          activeCard = null;
          lastEventKind = 'passage';
          continue;
        }

        passageCounter++;
        let passageContent = fullText;
        if (pendingSubsection) {
          const subHeader = pendingSubsection.dir
            ? `**${pendingSubsection.title}** — //${pendingSubsection.dir}//`
            : `**${pendingSubsection.title}**`;
          passageContent = `${subHeader}\n${passageContent}`;
          pendingSubsection = null;
        }

        activePassage = {
          id: `passage_${passageCounter}`,
          clusterId: `cluster_${passageCounter}`,
          passageContent,
          figures: band.figures,
          targetStart,
          targetEnd,
          usedByQuestion: false
        };
        activeCard = null;
        lastEventKind = 'passage';
        continue;
      }

      if (ev.kind === 'question') {
        const cardBottomY = nextEv ? nextEv.yTop + 4 : 30;
        const isClusterStyled = layout.clusterLeftBars.some(
          (bar) => bar.y1 >= ev.yBottom - 6 && bar.y0 <= cardBottomY + 8
        );

        const inferred = isTsa ? inferTsaSectionByQNum(ev.origQNum) : inferHsaSectionByQNum(ev.origQNum);
        const qSection = isTsa ? (currentSection || inferred?.section || 'part_1') : (inferred ? inferred.section : currentSection);
        const qSubject = isTsa ? '' : (inferred ? inferred.subject : currentSubject);

        let attachedPassage = null;
        if (activePassage) {
          const inRange =
            activePassage.targetStart != null && activePassage.targetEnd != null
              ? ev.origQNum >= activePassage.targetStart && ev.origQNum <= activePassage.targetEnd
              : isClusterStyled;
          if (inRange) {
            attachedPassage = activePassage;
            activePassage.usedByQuestion = true;
          } else if (activePassage.targetEnd != null && ev.origQNum > activePassage.targetEnd) {
            activePassage = null;
          } else if (!isClusterStyled) {
            activePassage = null;
          }
        }

        // Tìm nhãn đáp án `.sol-ans-pill` cùng hàng bên phải `.q-num` (hoặc quấn xuống dòng 2-3 trong `.sol-head` của TSA)
        const badgeMidY = (ev.box.y0 + ev.box.y1) / 2;
        const pill = isTsa
          ? layout.solAnsPills
              .filter((p) => p.y1 <= ev.box.y1 + 6 && p.y0 >= Math.max(cardBottomY, ev.box.y0 - 75))
              .sort((a, b) => b.y1 - a.y1)[0]
          : layout.solAnsPills.find((p) => Math.abs((p.y0 + p.y1) / 2 - badgeMidY) <= 8);
        let pillAnswer = '';
        let pillIsMc = false;
        if (pill) {
          const pillItems = layout.items.filter(
            (it) => it.x0 >= pill.x0 - 2 && it.x1 <= pill.x1 + 3 && it.y >= pill.y0 - 2 && it.y <= pill.y1 + 2
          );
          const pillText = reconstructInlineSegment(pillItems, layout, {
            yMin: pill.y0 - 2,
            yMax: pill.y1 + 2,
            allowDisplayMath: false
          }).trim();
          const mcMatch = /^Chọn\s+([A-D])$/i.exec(pillText);
          if (mcMatch) {
            pillAnswer = mcMatch[1].toUpperCase();
            pillIsMc = true;
          } else {
            const fillMatch = /^Đáp\s*án\s*:\s*([\s\S]+)$/i.exec(pillText);
            if (fillMatch) {
              pillAnswer = isTsa ? fillMatch[1].replace(/\s+/g, ' ').trim() : cleanShortAnswerValue(fillMatch[1]);
              if (isTsa && /^[A-D]$/i.test(pillAnswer)) {
                pillAnswer = pillAnswer.toUpperCase();
                pillIsMc = true;
              }
            }
          }
        }

        const subsectionForCard = pendingSubsection ? { ...pendingSubsection } : null;
        if (pendingSubsection) pendingSubsection = null;

        const cardEntry = {
          origQNum: ev.origQNum,
          section: qSection,
          subject: qSubject,
          answer: pillAnswer,
          isMc: pillIsMc,
          passage: attachedPassage,
          subsection: subsectionForCard,
          slices: [{ layout, yBottom: cardBottomY, yTop: ev.box.y0 - 2 }],
          prompt: '',
          options: undefined,
          figures: [],
          solutionParts: [],
          solutionFigures: []
        };
        cardDataByQNum.set(ev.origQNum, cardEntry);
        orderedCards.push(cardEntry);
        activeCard = cardEntry;
        lastEventKind = 'question';
      }
    }
  }

  // 4. Phân tích nội dung chi tiết từng `.solution-card` từ chuỗi lát trang `card.slices` (Recap đề bài + phương án A-D + Hướng dẫn giải)
  const rawQuestions = [];
  for (const card of orderedCards) {
    // Tìm mốc dòng "Hướng dẫn giải:" trong các lát của thẻ
    let solSliceIdx = -1;
    let solLabelY = null;
    for (let sIdx = 0; sIdx < card.slices.length; sIdx++) {
      const sl = card.slices[sIdx];
      const ly = findSolLabelY(sl.layout, sl.yBottom, sl.yTop);
      if (ly != null) {
        solSliceIdx = sIdx;
        solLabelY = ly;
        break;
      }
    }

    // 4a. Trích vùng Hướng dẫn giải (từ sau "Hướng dẫn giải:" xuống hết thẻ)
    if (solSliceIdx !== -1) {
      const solSlices = [
        { layout: card.slices[solSliceIdx].layout, yBottom: card.slices[solSliceIdx].yBottom, yTop: solLabelY - 3 },
        ...card.slices.slice(solSliceIdx + 1)
      ];
      for (const sl of solSlices) {
        if (sl.yTop - sl.yBottom <= 4) continue;
        const solBand = reconstructRichBand(sl.layout, sl.yBottom, sl.yTop, {
          xMin: 38,
          xMax: 560,
          detectFigures: true
        });
        const txt = solBand.blocks.filter((b) => b.kind !== 'figure').map((b) => b.text).join('\n').trim();
        if (txt) card.solutionParts.push(txt);
        if (solBand.figures?.length) card.solutionFigures.push(...solBand.figures);
      }
    }

    // 4b. Trích vùng Recap đề bài (`.sol-prompt-recap`: đề bài, bảng, hình vẽ SVG, và 4 phương án A-D gọn nếu là trắc nghiệm)
    const recapSlices = [];
    if (solSliceIdx !== -1) {
      for (let sIdx = 0; sIdx < solSliceIdx; sIdx++) {
        recapSlices.push(card.slices[sIdx]);
      }
      const curSl = card.slices[solSliceIdx];
      const recapBottomOnSolSlice = solLabelY + 7;
      if (curSl.yTop - recapBottomOnSolSlice > 4) {
        recapSlices.push({ layout: curSl.layout, yBottom: recapBottomOnSolSlice, yTop: curSl.yTop });
      }
    } else {
      recapSlices.push(...card.slices);
    }

    const quickAns = quickKeyByQNum.get(card.origQNum) || '';
    const inferredMc = card.isMc || /^[A-D]$/i.test(quickAns);
    let compactOpts = inferredMc ? extractCompactOptionsFromRecapSlices(recapSlices) : null;
    if (!inferredMc && !compactOpts) {
      // Dự phòng trường hợp pill bị thiếu nhưng recap vẫn có đủ 4 phương án A. B. C. D.
      const probe = extractCompactOptionsFromRecapSlices(recapSlices);
      if (probe && probe.options.every((o) => o && o.trim())) {
        compactOpts = probe;
      }
    }

    const qType = compactOpts ? 'single' : inferredMc ? 'single' : 'short';
    const promptParts = [];
    const promptFigures = [];
    const promptEndSliceIdx = compactOpts ? compactOpts.firstSliceIdx : recapSlices.length - 1;

    for (let sIdx = 0; sIdx <= promptEndSliceIdx && sIdx < recapSlices.length; sIdx++) {
      const sl = recapSlices[sIdx];
      const pBottom = compactOpts && sIdx === compactOpts.firstSliceIdx
        ? compactOpts.firstRowTopY + 1
        : sl.yBottom;
      if (sl.yTop - pBottom <= 3) continue;
      const pBand = reconstructRichBand(sl.layout, pBottom, sl.yTop, {
        xMin: 44,
        xMax: 560,
        preserveLineBreaks: false,
        detectFigures: true
      });
      const txt = pBand.blocks.filter((b) => b.kind !== 'figure').map((b) => b.text).join('\n').trim();
      if (txt) promptParts.push(txt);
      if (pBand.figures?.length) promptFigures.push(...pBand.figures);
    }

    let promptText = promptParts.join('\n').trim();
    if (card.subsection) {
      const subHeader = card.subsection.dir
        ? `**${card.subsection.title}** — //${card.subsection.dir}//`
        : `**${card.subsection.title}**`;
      promptText = promptText ? `${subHeader}\n${promptText}` : subHeader;
    }

    card.prompt = promptText;
    card.options = qType === 'single' ? (compactOpts ? compactOpts.options : ['', '', '', '']) : undefined;
    card.figures = promptFigures;
    card.type = qType;

    rawQuestions.push({
      origQNum: card.origQNum,
      section: card.section,
      subject: card.subject,
      type: qType,
      prompt: promptText,
      options: card.options,
      figures: promptFigures,
      passage: card.passage
    });
  }

  return {
    title: solTitle,
    examNum,
    quickKeyByQNum,
    cardDataByQNum,
    questions: rawQuestions,
    pageCount: totalInRange
  };
}

function findSolLabelY(layout, yBottom, yTop) {
  // Gom dòng prose ở mép trái (x0 <= 70) để tìm chính xác chữ "Hướng dẫn giải:"
  const leftProse = layout.items
    .filter((it) => it.isProse && it.x0 <= 135 && it.y >= yBottom && it.y <= yTop)
    .sort((a, b) => b.y - a.y || a.x0 - b.x0);

  const rows = clusterItemsIntoRows(leftProse, 3.5);
  for (const row of rows) {
    const line = joinProseItemsWithUnderlines(row, []).trim();
    if (/^HUONG\s+DAN\s+GIAI\s*:?$/i.test(stripDiacritics(line))) {
      return median(row.map((i) => i.y));
    }
  }
  return null;
}

/** Đọc tất cả ô `Câu <N>` + `<Đáp án>` từ bảng tra cứu nhanh `.ak-table` trên một trang của PDF Hướng dẫn giải. */
function extractQuickAnswerKeyFromPage(layout, mapOut, minYBound = 29, { docExamType = 'hsa' } = {}) {
  const isTsa = docExamType === 'tsa';
  const qHeaders = layout.items
    .filter((it) => it.isProse && it.y >= minYBound && /^Câu\s+\d{1,3}$/i.test(it.str.trim()))
    .sort((a, b) => b.y - a.y || a.x0 - b.x0);

  if (!qHeaders.length) return;

  // Gom các tiêu đề "Câu N" theo từng hàng của bảng ak-table
  const rows = [];
  for (const qh of qHeaders) {
    const existing = rows.find((r) => Math.abs(r.y - qh.y) <= 4);
    if (existing) existing.headers.push(qh);
    else rows.push({ y: qh.y, headers: [qh] });
  }
  rows.sort((a, b) => b.y - a.y);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const nextRow = rows[rIdx + 1] || null;
    row.headers.sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i < row.headers.length; i++) {
      const h = row.headers[i];
      const m = /^Câu\s+(\d{1,3})$/i.exec(h.str.trim());
      if (!m) continue;
      const qNum = Number(m[1]);
      const prevH = row.headers[i - 1];
      const nextH = row.headers[i + 1];
      const cellLeft = prevH ? (prevH.x1 + h.x0) / 2 : (isTsa ? Math.max(40, h.x0 - 52) : h.x0 - 22);
      const cellRight = nextH ? (h.x1 + nextH.x0) / 2 : (isTsa ? Math.min(556, h.x1 + 55) : h.x1 + 24);
      const cellBottom = isTsa
        ? Math.max(nextRow ? nextRow.y + 7 : 29, h.y - 34)
        : h.y - 17;

      // Giá trị đáp án nằm ngay bên dưới chữ "Câu N" trong cùng ô
      const valItems = layout.items.filter(
        (it) =>
          it !== h &&
          (it.x0 + it.x1) / 2 >= cellLeft &&
          (it.x0 + it.x1) / 2 <= cellRight &&
          it.y < h.y - 3 &&
          it.y >= cellBottom &&
          !/^Câu\s+\d+/i.test(it.str.trim())
      );
      if (!valItems.length) continue;
      let cleaned = '';
      if (isTsa) {
        cleaned = reconstructInlineSegment(valItems, layout, {
          yMin: cellBottom,
          yMax: h.y - 2,
          allowDisplayMath: false
        }).replace(/\s+/g, ' ').trim();
      } else {
        valItems.sort((a, b) => a.x0 - b.x0);
        const rawVal = valItems.map((it) => it.str).join('').trim();
        cleaned = cleanShortAnswerValue(rawVal);
      }
      if (cleaned && !mapOut.has(qNum)) {
        mapOut.set(qNum, cleaned);
      }
    }
  }
}

function cleanShortAnswerValue(raw) {
  let s = String(raw || '')
    .replace(/\$/g, '')
    .replace(/−/g, '-')
    .replace(/–/g, '-')
    .replace(/\s+/g, '')
    .trim();
  // Bỏ ngoặc nhọn dư thừa như 0{,}8 -> 0,8
  s = s.replace(/\{,\}/g, ',');
  return s;
}

function buildAcceptedVariants(rawAnswer) {
  const clean = cleanShortAnswerValue(rawAnswer);
  if (!clean) return [];
  const variants = new Set([clean]);
  if (clean.includes(',')) variants.add(clean.replace(/,/g, '.'));
  if (clean.includes('.')) variants.add(clean.replace(/\./g, ','));
  return [...variants];
}

/** Cắt một vùng hình minh họa `.q-visual` từ trang PDF thành PNG `dataUrl` sắc nét trên trình duyệt. */
async function renderBrowserRegionToPngDataUrl(pdfDoc, { pageNum, x0, y0, x1, y1 }, cacheMap) {
  if (typeof document === 'undefined') return null;
  const scale = 2.5;
  let fullCanvas = cacheMap.get(pageNum);
  if (!fullCanvas) {
    const page = await pdfDoc.getPage(pageNum);
    const vp = page.getViewport({ scale });
    fullCanvas = document.createElement('canvas');
    fullCanvas.width = Math.max(1, Math.ceil(vp.width));
    fullCanvas.height = Math.max(1, Math.ceil(vp.height));
    const ctx = fullCanvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
    await page.render({ canvas: fullCanvas, canvasContext: ctx, viewport: vp }).promise;
    cacheMap.set(pageNum, { canvas: fullCanvas, vp });
  }
  const { canvas: srcCanvas, vp } = cacheMap.get(pageNum);
  const [vx0, vy0] = vp.convertToViewportPoint(x0, y1); // top-left
  const [vx1, vy1] = vp.convertToViewportPoint(x1, y0); // bottom-right

  const sx = Math.max(0, Math.floor(Math.min(vx0, vx1)));
  const sy = Math.max(0, Math.floor(Math.min(vy0, vy1)));
  const sw = Math.min(srcCanvas.width - sx, Math.ceil(Math.abs(vx1 - vx0)));
  const sh = Math.min(srcCanvas.height - sy, Math.ceil(Math.abs(vy1 - vy0)));
  if (sw < 10 || sh < 10) return null;

  const crop = document.createElement('canvas');
  crop.width = sw;
  crop.height = sh;
  const cctx = crop.getContext('2d');
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, sw, sh);
  cctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  // Làm sạch vết watermark siêu mờ (#f5f7fb..#ffffff) trên nền trắng để hình vẽ tinh gọn
  try {
    const imgData = cctx.getImageData(0, 0, sw, sh);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] >= 242 && d[i + 1] >= 245 && d[i + 2] >= 249) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      }
    }
    cctx.putImageData(imgData, 0, 0);
  } catch {}

  return {
    dataUrl: crop.toDataURL('image/png'),
    mimeType: 'image/png',
    width: sw,
    height: sh
  };
}

function cleanSolutionTitleToExamTitle(rawTitle = '') {
  const trimmed = String(rawTitle || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(
      /^(\[MC\]\s*)?(?:Hướng\s*dẫn\s*giải(?:\s*chi\s*tiết)?|Lời\s*giải(?:\s*chi\s*tiết)?|Đáp\s*án\s*(?:và|&)\s*hướng\s*dẫn\s*giải)\s*[:–—-]?\s*/i,
      '$1'
    )
    .trim();
}

async function findCombinedSolutionStartPage(doc, signal = null) {
  const total = doc.numPages || 0;
  if (total < 4) return null;
  for (let p = 2; p <= total; p++) {
    throwIfAborted(signal);
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const ascii = stripDiacritics(tc.items.map((i) => i.str).join('')).toUpperCase();
    if (/PHAN\s*DAP\s*AN\s*&\s*HUONG\s*DAN\s*GIAI|BANG\s*DAP\s*AN\s*TRA\s*CUU\s*NHANH/.test(ascii)) {
      return p;
    }
  }
  return null;
}

/**
 * Hàm chính phân tích cặp tệp PDF bộ đề HSA/TSA (Đề + Hướng dẫn giải), 1 tệp Hướng dẫn giải độc lập, hoặc 1 tệp Đề+Giải gộp.
 * Trả về cấu trúc chuẩn tương thích trực tiếp với `parseWordExamFiles` và `uploadAndSavePracticeExam`.
 */
export async function parseHsaPdfExamFiles(files, options = {}) {
  const signal = options.signal || null;
  throwIfAborted(signal);
  const inputFiles = Array.from(files || []).filter(Boolean);
  if (!inputFiles.length) {
    throw new Error('Vui lòng chọn ít nhất 1 tệp PDF bộ đề.');
  }
  if (inputFiles.length > 2) {
    throw new Error('Mỗi bộ đề PDF gồm tối đa 2 tệp (1 tệp Đề thi và 1 tệp Hướng dẫn giải).');
  }

  const pdfjsLib = await resolvePdfjs(options.pdfjsLib);
  const errors = [];
  const warnings = [];
  const counts = [];
  const openedDocs = [];

  try {
    // 1. Mở các tệp PDF và phân loại vai trò (exam vs solution vs combined) + kỳ thi (HSA vs TSA) từ tên tệp lẫn trang 1
    let examEntry = null;
    let solutionEntry = null;
    let combinedEntry = null;
    let detectedExamType = '';

    for (const file of inputFiles) {
      throwIfAborted(signal);
      if (!isPdfFileName(file.name)) {
        throw new Error(`${file.name}: không phải tệp .pdf hợp lệ.`);
      }
      const buf = await file.arrayBuffer();
      throwIfAborted(signal);
      const { doc, task } = await openPdfDoc(buf, pdfjsLib);
      openedDocs.push({ doc, task });

      const p1 = await doc.getPage(1);
      const tc1 = await p1.getTextContent();
      const p1Ascii = stripDiacritics(tc1.items.map((i) => i.str).join('')).toUpperCase();
      const nameInfo = classifyHsaPdfFileName(file.name);

      if (!detectedExamType) {
        if (/\bTSA\b|DANH\s*GIA\s*TU\s*DUY|DHBK\s*HA\s*NOI/.test(p1Ascii) || nameInfo.examTypeHint === 'tsa') {
          detectedExamType = 'tsa';
        } else if (/\bHSA\b|DANH\s*GIA\s*NANG\s*LUC|DHQG\s*HA\s*NOI/.test(p1Ascii) || nameInfo.examTypeHint === 'hsa') {
          detectedExamType = 'hsa';
        }
      }

      const isCombinedByContent =
        /DE\s*\+\s*GIAI|TAI\s*LIEU\s*GOP|HOAN\s*CHINH\s*\+\s*HUONG\s*DAN\s*GIAI|DE\s*THI\s*(?:&|VA)\s*HUONG\s*DAN\s*GIAI/.test(p1Ascii);
      if (isCombinedByContent) {
        const solStartPage = await findCombinedSolutionStartPage(doc, signal);
        if (solStartPage && solStartPage > 1) {
          if (combinedEntry) {
            throw new Error('Bạn đã chọn 2 tệp Bộ đề full (Đề + Giải). Vui lòng chọn 1 tệp Bộ đề full hoặc dùng "Đăng tải nhiều đề".');
          }
          combinedEntry = { file, doc, role: 'combined', nameInfo, solStartPage };
          continue;
        }
      }

      const isSolByContent =
        !isCombinedByContent && /HUONG\s*DAN\s*GIAI|BANG\s*DAP\s*AN\s*TRA\s*CUU\s*NHANH/.test(p1Ascii);
      const role = isSolByContent || nameInfo.role === 'solution' ? 'solution' : 'exam';
      const entry = { file, doc, role, nameInfo };

      if (role === 'solution') {
        if (solutionEntry) {
          throw new Error('Bạn đã chọn 2 tệp Hướng dẫn giải. Vui lòng chọn 1 tệp Hướng dẫn giải độc lập hoặc ghép 1 tệp Đề thi + 1 tệp Hướng dẫn giải cùng mã đề.');
        }
        solutionEntry = entry;
      } else {
        if (examEntry) {
          throw new Error('Bạn đã chọn 2 tệp Đề thi. Vui lòng chọn 1 tệp Đề thi và 1 tệp Hướng dẫn giải cùng mã đề (hoặc dùng "Đăng tải nhiều đề").');
        }
        examEntry = entry;
      }
    }

    const docExamType = detectedExamType || (options.expectedExamType === 'tsa' ? 'tsa' : 'hsa');
    const isTsa = docExamType === 'tsa';

    // 2. Phân tích theo 1 trong 3 chế độ: gộp (combined), ghép cặp (exam + solution), hoặc độc lập (solution-only / exam-only)
    let examParsed = null;
    let solParsed = null;
    let primaryDoc = null;
    let solDoc = null;

    if (combinedEntry) {
      const combinedProgress =
        typeof options.onProgress === 'function'
          ? (ev) => options.onProgress({ ...ev, isCombined: true })
          : undefined;
      examParsed = await parseExamPdfDocument(combinedEntry.doc, pdfjsLib, combinedProgress, {
        startPage: 1,
        endPage: combinedEntry.solStartPage - 1
      }, { docExamType, signal });
      solParsed = await parseSolutionPdfDocument(combinedEntry.doc, pdfjsLib, combinedProgress, {
        startPage: combinedEntry.solStartPage,
        endPage: combinedEntry.doc.numPages
      }, { docExamType, signal });
      counts.push({ name: combinedEntry.file.name, count: examParsed.questions.length });
      primaryDoc = combinedEntry.doc;
      solDoc = combinedEntry.doc;

      const companionEntry = examEntry || solutionEntry;
      if (companionEntry) {
        const cNum = examParsed.examNum ?? combinedEntry.nameInfo.examNum;
        const otherNum = companionEntry.nameInfo?.examNum ?? null;
        if (cNum != null && otherNum != null && cNum !== otherNum) {
          errors.push(
            `Tệp Bộ đề full số ${cNum} ("${combinedEntry.file.name}") không khớp với tệp đi kèm số ${otherNum} ("${companionEntry.file.name}").`
          );
        } else {
          warnings.push(
            `Tệp "${combinedEntry.file.name}" đã là Bộ đề full gồm đủ Đề thi và Hướng dẫn giải, nên hệ thống tự bỏ qua tệp trùng lặp "${companionEntry.file.name}".`
          );
        }
      }
    } else if (examEntry) {
      examParsed = await parseExamPdfDocument(examEntry.doc, pdfjsLib, options.onProgress, null, { docExamType, signal });
      counts.push({ name: examEntry.file.name, count: examParsed.questions.length });
      primaryDoc = examEntry.doc;

      if (solutionEntry) {
        solParsed = await parseSolutionPdfDocument(solutionEntry.doc, pdfjsLib, options.onProgress, null, { docExamType, signal });
        solDoc = solutionEntry.doc;
        const solCount = Math.max(solParsed.quickKeyByQNum.size, solParsed.cardDataByQNum.size);
        counts.push({ name: solutionEntry.file.name, count: solCount });

        const eNum = examParsed.examNum ?? examEntry.nameInfo.examNum;
        const sNum = solParsed.examNum ?? solutionEntry.nameInfo.examNum;
        if (eNum != null && sNum != null && eNum !== sNum) {
          errors.push(`Tệp Đề số ${eNum} ("${examEntry.file.name}") không khớp với tệp Hướng dẫn giải Đề số ${sNum} ("${solutionEntry.file.name}").`);
        }
      } else {
        warnings.push(
          `Chưa có tệp Hướng dẫn giải đi kèm cho "${examEntry.file.name}". Hãy chọn thêm tệp "Hướng dẫn giải..." cùng mã đề để hệ thống tự động ghép đáp án và lời giải chi tiết.`
        );
        errors.push('Thiếu tệp PDF Hướng dẫn giải đi kèm nên chưa có đáp án cho các câu hỏi.');
      }
    } else if (solutionEntry) {
      // Chế độ tải lên độc lập 1 tệp Hướng dẫn giải PDF (trích đủ đề bài, ngữ liệu, hình vẽ, phương án, đáp án & lời giải)
      solParsed = await parseSolutionPdfDocument(solutionEntry.doc, pdfjsLib, options.onProgress, null, { docExamType, signal });
      counts.push({ name: solutionEntry.file.name, count: solParsed.questions.length });
      primaryDoc = solutionEntry.doc;
      solDoc = solutionEntry.doc;
    }

    const hasSolutionSource = Boolean(solParsed);
    const baseQuestions = examParsed ? examParsed.questions : (solParsed?.questions || []);

    // 3. Cắt hình vẽ SVG -> PNG (trên trình duyệt hoặc qua hook renderRegionToDataUrl)
    const primaryCanvasCache = new Map();
    const solCanvasCache = new Map();
    const renderHook =
      typeof options.renderRegionToDataUrl === 'function'
        ? options.renderRegionToDataUrl
        : typeof document !== 'undefined' && primaryDoc
          ? (region, meta) => {
              const useSolDoc = meta?.kind === 'solution' && solDoc && solDoc !== primaryDoc;
              return renderBrowserRegionToPngDataUrl(
                useSolDoc ? solDoc : primaryDoc,
                region,
                useSolDoc ? solCanvasCache : primaryCanvasCache
              );
            }
          : null;
    const passageMediaCache = new Map();

    // 4. Ghép đề bài + đáp án + lời giải + ảnh minh họa thành mảng câu hỏi chuẩn MC
    const questions = [];
    const sortedRaw = baseQuestions.slice().sort((a, b) => {
      const secCmp = String(a.section || '').localeCompare(String(b.section || ''));
      if (secCmp !== 0) return secCmp;
      const subjA = HSA_ALL_PART3_SUBJECTS.indexOf(a.subject || '');
      const subjB = HSA_ALL_PART3_SUBJECTS.indexOf(b.subject || '');
      if (subjA !== subjB) return subjA - subjB;
      return a.origQNum - b.origQNum;
    });

    const isKeyWithoutStems = Boolean(
      !examParsed &&
      solParsed &&
      sortedRaw.length > 0 &&
      sortedRaw.filter((q) => !String(q.prompt || '').trim()).length / sortedRaw.length >= 0.8
    );

    if (isKeyWithoutStems && solutionEntry) {
      const keyTotal = Math.max(solParsed.cardDataByQNum.size, solParsed.quickKeyByQNum.size, sortedRaw.length);
      warnings.push(
        `Tệp "${solutionEntry.file.name}" là bản Hướng dẫn giải ${docExamType.toUpperCase()} (gồm bảng đáp án và lời giải chi tiết cho ${keyTotal} câu, không lặp lại đề bài). Hãy chọn thêm tệp Đề thi ${docExamType.toUpperCase()} cùng mã đề để hệ thống tự động ghép thành bộ đề hoàn chỉnh.`
      );
      errors.push(
        `Tệp Hướng dẫn giải ${docExamType.toUpperCase()} không chứa nội dung đề bài. Vui lòng chọn kèm tệp PDF Đề thi ${docExamType.toUpperCase()} cùng mã đề.`
      );
    }

    for (let idx = 0; idx < sortedRaw.length; idx++) {
      throwIfAborted(signal);
      const rq = sortedRaw[idx];
      const qId = `q_${idx + 1}`;
      const solCard = solParsed?.cardDataByQNum.get(rq.origQNum) || null;
      const quickAns = solParsed?.quickKeyByQNum.get(rq.origQNum) || '';
      const rawAns = solCard?.answer || quickAns || '';

      // Xử lý hình minh họa của câu hỏi (bù từ solCard nếu thiếu ở đề gốc)
      let prompt = rq.prompt || solCard?.prompt || '';
      const media = [];
      if (rq.figures?.length) {
        for (let fIdx = 0; fIdx < rq.figures.length; fIdx++) {
          const imgId = `img_q${rq.origQNum}_${fIdx + 1}`;
          const rendered = renderHook ? await renderHook(rq.figures[fIdx], { kind: 'question', origQNum: rq.origQNum, index: fIdx }) : null;
          if (rendered?.dataUrl) {
            media.push({
              id: imgId,
              dataUrl: rendered.dataUrl,
              mimeType: rendered.mimeType || 'image/png',
              width: rendered.width,
              height: rendered.height
            });
            prompt = prompt ? `${prompt}\n[[img:${imgId}]]` : `[[img:${imgId}]]`;
          }
        }
      }

      // Xử lý hình minh họa nằm trong phần lời giải (nếu có)
      let solution = solCard?.solutionParts?.join('\n').trim() || '';
      if (solCard?.solutionFigures?.length) {
        for (let fIdx = 0; fIdx < solCard.solutionFigures.length; fIdx++) {
          const imgId = `img_sol_q${rq.origQNum}_${fIdx + 1}`;
          const rendered = renderHook ? await renderHook(solCard.solutionFigures[fIdx], { kind: 'solution', origQNum: rq.origQNum, index: fIdx }) : null;
          if (rendered?.dataUrl) {
            media.push({
              id: imgId,
              dataUrl: rendered.dataUrl,
              mimeType: rendered.mimeType || 'image/png',
              width: rendered.width,
              height: rendered.height,
              inSolution: true
            });
            solution = solution ? `${solution}\n[[img:${imgId}]]` : `[[img:${imgId}]]`;
          }
        }
      }

      // Xử lý ngữ liệu & hình minh họa của ngữ liệu (nếu có)
      let passageContent = '';
      let passageMedia = undefined;
      if (rq.passage) {
        passageContent = rq.passage.passageContent || '';
        if (rq.passage.figures?.length) {
          let cached = passageMediaCache.get(rq.passage.id);
          if (!cached) {
            const pMedia = [];
            const pTokens = [];
            for (let fIdx = 0; fIdx < rq.passage.figures.length; fIdx++) {
              const imgId = `img_${rq.passage.id}_${fIdx + 1}`;
              const rendered = renderHook ? await renderHook(rq.passage.figures[fIdx], { kind: 'passage', passageId: rq.passage.id, index: fIdx }) : null;
              if (rendered?.dataUrl) {
                pMedia.push({
                  id: imgId,
                  dataUrl: rendered.dataUrl,
                  mimeType: rendered.mimeType || 'image/png',
                  width: rendered.width,
                  height: rendered.height
                });
                pTokens.push(`[[img:${imgId}]]`);
              }
            }
            cached = { pMedia, pTokens };
            passageMediaCache.set(rq.passage.id, cached);
          }
          if (cached.pMedia.length) {
            passageMedia = cached.pMedia.map((m) => ({ ...m }));
            passageContent = passageContent ? `${passageContent}\n${cached.pTokens.join('\n')}` : cached.pTokens.join('\n');
          }
        }
      }

      const qObj = {
        id: qId,
        order: idx + 1,
        origQNum: rq.origQNum,
        type: rq.type,
        section: rq.section || 'part_1',
        subject: rq.subject || '',
        points: 1,
        prompt,
        solution,
        ...(rawAns ? { _rawAnswer: rawAns } : {}),
        ...(media.length ? { media } : {}),
        ...(rq.passage
          ? {
              clusterId: rq.passage.clusterId,
              passageId: rq.passage.id,
              passageContent,
              ...(passageMedia?.length ? { passageMedia } : {})
            }
          : {}),
        _figureRegionsCount: rq.figures?.length || 0,
        _passageFigureRegionsCount: rq.passage?.figures?.length || 0
      };

      if (rq.type === 'single') {
        const opts = Array.isArray(rq.options) ? rq.options.slice(0, 4) : [];
        const fallbackOpts = Array.isArray(solCard?.options) ? solCard.options : [];
        for (let oi = 0; oi < 4; oi++) {
          if (!opts[oi] || !String(opts[oi]).trim()) {
            opts[oi] = fallbackOpts[oi] || '';
          }
        }
        qObj.options = opts;
        const cleanSingle = String(rawAns || '').trim().toUpperCase();
        const letter = /^[A-D]$/.test(cleanSingle) ? cleanSingle : '';
        qObj.answer = letter;
        if (hasSolutionSource && !letter) {
          errors.push(`Câu ${rq.origQNum}: không tìm thấy đáp án trắc nghiệm A/B/C/D trong tệp Hướng dẫn giải.`);
        }
        if (!isKeyWithoutStems && opts.some((o) => !o || !o.trim())) {
          errors.push(`Câu ${rq.origQNum}: thiếu nội dung ở một hoặc nhiều phương án A, B, C, D.`);
        }
      } else if (rq.type === 'multiple') {
        const opts = Array.isArray(rq.options) ? rq.options.slice(0, 6) : [];
        qObj.options = opts;
        const validLetters = 'ABCDEF'.slice(0, opts.length);
        const rawTokens = [...new Set(String(rawAns || '').toUpperCase().match(/[A-F]/g) || [])].filter((ch) =>
          validLetters.includes(ch)
        );
        qObj.answers = rawTokens;
        if (!isKeyWithoutStems && (opts.length < 2 || opts.some((o) => !o || !o.trim()))) {
          errors.push(`Câu ${rq.origQNum}: thiếu nội dung ở các phương án câu chọn nhiều đáp án.`);
        }
        if (hasSolutionSource && !rawTokens.length) {
          errors.push(`Câu ${rq.origQNum}: không tìm thấy đáp án câu chọn nhiều đáp án (${rawAns}).`);
        }
      } else if (rq.type === 'true_false') {
        const stmts = Array.isArray(rq.statements) ? rq.statements.filter((s) => s && s.trim()) : [];
        qObj.statements = stmts;
        const m = stmts.length;
        const ansPairs = [...String(rawAns || '').matchAll(/(\d{1,2})\s*[-–:]\s*([ĐDS])/gi)];
        let tfAnswers = [];
        if (ansPairs.length >= m && m > 0) {
          const byIdx = new Map(ansPairs.map((pm) => [Number(pm[1]), stripDiacritics(pm[2]).toUpperCase() === 'D']));
          tfAnswers = Array.from({ length: m }, (_, i) => byIdx.get(i + 1));
        } else {
          const tokens = stripDiacritics(String(rawAns || '')).toUpperCase().match(/\b[DS]\b|[DS]/g) || [];
          tfAnswers = tokens.slice(0, m).map((t) => t === 'D');
        }
        qObj.answers = tfAnswers;
        qObj.weights = m > 0 ? [...Array(m).fill(0), 1] : [0, 1];
        if (!isKeyWithoutStems && !m) {
          errors.push(`Câu ${rq.origQNum}: không nhận diện được bảng phát biểu Đúng/Sai.`);
        }
        if (!isKeyWithoutStems && hasSolutionSource && (tfAnswers.length !== m || tfAnswers.some((v) => typeof v !== 'boolean'))) {
          errors.push(`Câu ${rq.origQNum}: đáp án Đúng/Sai "${rawAns}" không khớp ${m} mệnh đề.`);
        }
      } else if (rq.type === 'drag_drop') {
        const cards = Array.isArray(rq.cards) ? rq.cards.filter((c) => c && c.trim()) : [];
        qObj.cards = cards;
        const slotMatches = [...prompt.matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((sm) => Number(sm[1]));
        const slotCount = slotMatches.length ? Math.max(...slotMatches) : 0;
        const pairMap = parseTsaSlotPairs(rawAns);
        const tokens = [];
        for (let si = 1; si <= slotCount; si++) {
          const targetVal = pairMap.get(si) || (slotCount === 1 ? rawAns : '');
          const tok = matchDragDropCardToken(targetVal, cards);
          tokens.push(tok);
        }
        qObj.answer = tokens;
        if (!isKeyWithoutStems && cards.length < 2) {
          errors.push(`Câu ${rq.origQNum}: không nhận diện đủ kho thẻ kéo thả (hiện có ${cards.length} thẻ).`);
        }
        if (!isKeyWithoutStems && slotCount < 1) {
          errors.push(`Câu ${rq.origQNum}: không nhận diện được vị trí ô thả {{1}} trong đề bài kéo thả.`);
        }
        if (!isKeyWithoutStems && hasSolutionSource && (tokens.length !== slotCount || tokens.some((t) => !t))) {
          errors.push(`Câu ${rq.origQNum}: không ghép được đáp án kéo thả "${rawAns}" vào kho thẻ [${cards.join(' | ')}].`);
        }
      } else if (rq.type === 'fill_blank') {
        const slotMatches = [...prompt.matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((sm) => Number(sm[1]));
        const slotCount = Math.max(1, slotMatches.length ? Math.max(...slotMatches) : 1);
        const pairMap = parseTsaSlotPairs(rawAns);
        const blanks = [];
        for (let si = 1; si <= slotCount; si++) {
          const val = pairMap.get(si) || (slotCount === 1 ? rawAns : '');
          const accepted = buildTsaAcceptedVariants(val);
          const isNum = accepted.length > 0 && accepted.every((v) => /^-?\d+(?:[.,/]\d+)?$/.test(v));
          blanks.push({ accepted, kind: isNum ? 'number' : 'text' });
          if (hasSolutionSource && !accepted.length) {
            errors.push(`Câu ${rq.origQNum}: thiếu đáp án điền khuyết cho ô trống ({{${si}}}).`);
          }
        }
        qObj.blanks = blanks;
      } else {
        const accepted = isTsa ? buildTsaAcceptedVariants(rawAns) : buildAcceptedVariants(rawAns);
        qObj.accepted = accepted;
        if (hasSolutionSource && !accepted.length) {
          errors.push(`Câu ${rq.origQNum}: không tìm thấy đáp án điền ngắn trong tệp Hướng dẫn giải.`);
        }
      }

      if (!isKeyWithoutStems && !prompt.trim()) {
        errors.push(`Câu ${rq.origQNum}: thiếu nội dung câu hỏi.`);
      }

      questions.push(qObj);
    }

    const resolvedExamNum =
      examParsed?.examNum ??
      examEntry?.nameInfo?.examNum ??
      combinedEntry?.nameInfo?.examNum ??
      solParsed?.examNum ??
      solutionEntry?.nameInfo?.examNum ??
      null;
    const examCode = resolvedExamNum != null ? String(resolvedExamNum).padStart(2, '0') : '01';
    const rawPrimaryTitle =
      examParsed?.title ||
      examEntry?.file?.name?.replace(/\.pdf$/i, '').trim() ||
      combinedEntry?.file?.name?.replace(/\.pdf$/i, '').trim() ||
      cleanSolutionTitleToExamTitle(solParsed?.title || solutionEntry?.file?.name?.replace(/\.pdf$/i, '').trim() || '');
    let cleanTitle = rawPrimaryTitle;
    if (isTsa && resolvedExamNum != null && /BỘ\s+ĐỀ\s+TSA\s+SỐ/i.test(cleanTitle)) {
      cleanTitle = `[MC] Bộ đề TSA số ${resolvedExamNum}`;
    } else if (!isTsa && resolvedExamNum != null && /BỘ\s+ĐỀ\s+HSA\s+SỐ/i.test(cleanTitle)) {
      cleanTitle = `[MC] Bộ đề HSA số ${resolvedExamNum}`;
    }
    cleanTitle = cleanTitle || (
      isTsa
        ? `[MC] Bộ đề TSA số ${resolvedExamNum ?? examCode}`
        : `Đề ${examCode} – Bộ đề thi Đánh giá năng lực HSA`
    );

    const distinctSections = new Set(questions.map((q) => q.section));
    const examMode = distinctSections.size >= 3 ? 'full' : 'section';
    const structure = checkExamStructure(docExamType, questions, { requireFull: false });
    const publishStructure = checkExamStructure(docExamType, questions, { requireFull: true });

    return {
      meta: {
        examType: docExamType,
        examMode,
        examCode,
        title: cleanTitle,
        grade: 12
      },
      parseMode: isTsa ? 'tsa_pdf' : 'hsa_pdf',
      hasExamTypeCommand: true,
      questions,
      errors,
      warnings,
      counts,
      detectedRoles: {
        hasExam: Boolean(examEntry || combinedEntry),
        hasSolution: Boolean(solutionEntry || combinedEntry),
        isCombined: Boolean(combinedEntry),
        isSolutionOnly: Boolean(!examEntry && !combinedEntry && solutionEntry),
        isKeyWithoutStems,
        examFileName: examEntry?.file?.name || combinedEntry?.file?.name || '',
        solutionFileName: solutionEntry?.file?.name || combinedEntry?.file?.name || ''
      },
      structure,
      publishReady: errors.length === 0 && publishStructure.valid,
      publishErrors: publishStructure.errors
    };
  } finally {
    for (const { doc, task } of openedDocs) {
      try { await doc.destroy(); } catch {}
      try { await task.destroy(); } catch {}
    }
  }
}

/**
 * Ghép đáp án & hướng dẫn giải từ một câu trích xuất từ PDF Key/Hướng dẫn giải (`solQ`) vào câu đề bài đã có (`examQ`).
 * Hỗ trợ đầy đủ cả 6 dạng câu hỏi của HSA & TSA (single, multiple, true_false, drag_drop, fill_blank, short).
 */
export function applySolutionQuestionToExamQuestion(examQ, solQ, { examType = 'hsa' } = {}) {
  if (!examQ || !solQ) return { question: examQ, error: '' };
  const isTsa = String(examType || '').toLowerCase() === 'tsa';
  const merged = { ...examQ };
  const labelNum = merged.origQNum ?? merged.order ?? '';
  let error = '';

  if (solQ.solution && String(solQ.solution).trim()) {
    merged.solution = String(solQ.solution).trim();
  }
  if (!String(merged.prompt || '').trim() && String(solQ.prompt || '').trim()) {
    merged.prompt = String(solQ.prompt).trim();
  }

  const rawAns = String(
    solQ._rawAnswer ??
    (typeof solQ.answer === 'string' ? solQ.answer : '') ??
    (Array.isArray(solQ.accepted) && solQ.accepted[0] ? solQ.accepted[0] : '') ??
    ''
  ).trim();

  if (merged.type === 'single') {
    if (Array.isArray(solQ.options)) {
      const curOpts = Array.isArray(merged.options) ? [...merged.options] : ['', '', '', ''];
      for (let oi = 0; oi < 4; oi++) {
        if (!String(curOpts[oi] || '').trim() && String(solQ.options[oi] || '').trim()) {
          curOpts[oi] = solQ.options[oi];
        }
      }
      merged.options = curOpts;
    }
    const cleanSingle = String(solQ.answer || rawAns).trim().toUpperCase();
    const letter = /^[A-D]$/.test(cleanSingle) ? cleanSingle : '';
    if (letter) merged.answer = letter;
    else if (!merged.answer) error = `Câu ${labelNum}: không tìm thấy đáp án trắc nghiệm A/B/C/D trong tệp Hướng dẫn giải.`;
  } else if (merged.type === 'multiple') {
    if (Array.isArray(solQ.options) && solQ.options.length && !merged.options?.length) {
      merged.options = [...solQ.options];
    }
    const opts = Array.isArray(merged.options) ? merged.options : [];
    const validLetters = 'ABCDEF'.slice(0, Math.max(opts.length, 4));
    const parsedLetters =
      Array.isArray(solQ.answers) && solQ.answers.length
        ? solQ.answers.map((c) => String(c).trim().toUpperCase()).filter((ch) => validLetters.includes(ch))
        : [...new Set(rawAns.toUpperCase().match(/[A-F]/g) || [])].filter((ch) => validLetters.includes(ch));
    if (parsedLetters.length) merged.answers = [...new Set(parsedLetters)];
    else if (!merged.answers?.length) error = `Câu ${labelNum}: không tìm thấy đáp án câu chọn nhiều đáp án (${rawAns}).`;
  } else if (merged.type === 'true_false') {
    if (Array.isArray(solQ.statements) && solQ.statements.length && !merged.statements?.length) {
      merged.statements = [...solQ.statements];
    }
    const stmts = Array.isArray(merged.statements) ? merged.statements : [];
    const m = stmts.length;
    let tfAnswers =
      Array.isArray(solQ.answers) && solQ.answers.length === m && solQ.answers.every((v) => typeof v === 'boolean')
        ? [...solQ.answers]
        : [];
    if (!tfAnswers.length && rawAns && m > 0) {
      const ansPairs = [...rawAns.matchAll(/(\d{1,2})\s*[-–:]\s*([ĐDS])/gi)];
      if (ansPairs.length >= m) {
        const byIdx = new Map(ansPairs.map((pm) => [Number(pm[1]), stripDiacritics(pm[2]).toUpperCase() === 'D']));
        tfAnswers = Array.from({ length: m }, (_, i) => byIdx.get(i + 1));
      } else {
        const tokens = stripDiacritics(rawAns).toUpperCase().match(/\b[DS]\b|[DS]/g) || [];
        tfAnswers = tokens.slice(0, m).map((t) => t === 'D');
      }
    }
    if (tfAnswers.length === m && m > 0 && tfAnswers.every((v) => typeof v === 'boolean')) {
      merged.answers = tfAnswers;
      merged.weights = Array.isArray(solQ.weights) && solQ.weights.length === m + 1
        ? [...solQ.weights]
        : (Array.isArray(merged.weights) && merged.weights.length === m + 1 ? merged.weights : [...Array(m).fill(0), 1]);
    } else if (!Array.isArray(merged.answers) || merged.answers.length !== m) {
      error = `Câu ${labelNum}: đáp án Đúng/Sai "${rawAns}" không khớp ${m} mệnh đề.`;
    }
  } else if (merged.type === 'drag_drop') {
    if (Array.isArray(solQ.cards) && solQ.cards.length && !merged.cards?.length) {
      merged.cards = [...solQ.cards];
    }
    const cards = Array.isArray(merged.cards) ? merged.cards : [];
    const slotMatches = [...String(merged.prompt || '').matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((sm) => Number(sm[1]));
    const slotCount = slotMatches.length ? Math.max(...slotMatches) : 0;
    let tokens =
      Array.isArray(solQ.answer) && solQ.answer.length === slotCount && solQ.answer.every(Boolean)
        ? [...solQ.answer]
        : [];
    if (!tokens.length && rawAns && slotCount > 0 && cards.length >= 2) {
      const pairMap = parseTsaSlotPairs(rawAns);
      tokens = [];
      for (let si = 1; si <= slotCount; si++) {
        const targetVal = pairMap.get(si) || (slotCount === 1 ? rawAns : '');
        tokens.push(matchDragDropCardToken(targetVal, cards));
      }
    }
    if (tokens.length === slotCount && slotCount > 0 && tokens.every(Boolean)) {
      merged.answer = tokens;
    } else if (!Array.isArray(merged.answer) || merged.answer.length !== slotCount || merged.answer.some((t) => !t)) {
      error = `Câu ${labelNum}: không ghép được đáp án kéo thả "${rawAns}" vào kho thẻ [${cards.join(' | ')}].`;
    }
  } else if (merged.type === 'fill_blank') {
    const slotMatches = [...String(merged.prompt || '').matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((sm) => Number(sm[1]));
    const slotCount = Math.max(1, slotMatches.length ? Math.max(...slotMatches) : (merged.blanks?.length || 1));
    if (Array.isArray(solQ.blanks) && solQ.blanks.length === slotCount) {
      merged.blanks = solQ.blanks.map((b) => ({ ...b, accepted: [...(b.accepted || [])] }));
    } else if (rawAns) {
      const pairMap = parseTsaSlotPairs(rawAns);
      const blanks = [];
      for (let si = 1; si <= slotCount; si++) {
        const val = pairMap.get(si) || (slotCount === 1 ? rawAns : '');
        const accepted = buildTsaAcceptedVariants(val);
        const isNum = accepted.length > 0 && accepted.every((v) => /^-?\d+(?:[.,/]\d+)?$/.test(v));
        blanks.push({ accepted, kind: isNum ? 'number' : 'text' });
        if (!accepted.length) error = `Câu ${labelNum}: thiếu đáp án điền khuyết cho ô trống ({{${si}}}).`;
      }
      merged.blanks = blanks;
    }
  } else {
    const accepted = rawAns
      ? (isTsa ? buildTsaAcceptedVariants(rawAns) : buildAcceptedVariants(rawAns))
      : (Array.isArray(solQ.accepted) ? [...solQ.accepted] : []);
    if (accepted.length) merged.accepted = accepted;
    else if (!merged.accepted?.length) error = `Câu ${labelNum}: không tìm thấy đáp án điền ngắn trong tệp Hướng dẫn giải.`;
  }

  const solMedia = Array.isArray(solQ.media) ? solQ.media.filter((m) => m?.inSolution) : [];
  if (solMedia.length) {
    const existingIds = new Set((merged.media || []).map((m) => m.id));
    merged.media = [...(merged.media || []), ...solMedia.filter((m) => !existingIds.has(m.id))];
  }

  return { question: merged, error };
}
