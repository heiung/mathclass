import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function readRepoFile(relPath) {
  return fs.readFile(path.join(ROOT_DIR, relPath), 'utf8');
}

test('action-menu.mjs exposes SVG history icon without inline style attributes', async () => {
  const src = await readRepoFile('src/components/action-menu.mjs');
  assert.match(
    src,
    /history\s*:\s*['"`][^'"`]*<(path|circle|polyline|rect|line|polygon)\b/i,
    'MENU_ICONS should define an SVG history icon'
  );
  assert.doesNotMatch(src, /\bstyle\s*=\s*["'][^"']*["']/i);
});

test('practice-rooms.mjs moves attempt history into exam card action menu and history modal', async () => {
  const src = await readRepoFile('src/features/practice/practice-rooms.mjs');

  assert.doesNotMatch(src, /mc-card-history-toggle-row/);
  assert.doesNotMatch(src, /\bhistoryDrawer\b/);
  assert.match(src, /function\s+openExamHistoryModal\s*\(/);
  assert.match(src, /3\.\s*Lịch sử làm bài/);

  const canManageIdx = src.indexOf('const canManageExam =');
  const menuStart = src.indexOf('const cardMenuItems = [];');
  assert.ok(canManageIdx !== -1 && menuStart !== -1, 'canManageExam and cardMenuItems should exist in renderExamCardsGrid');
  assert.ok(canManageIdx < menuStart, 'canManageExam must be declared before cardMenuItems uses it (avoid TDZ)');

  const menuEnd = src.indexOf('const cardCoverSrc =', menuStart);
  assert.ok(menuEnd !== -1, 'Expected cardMenuItems block before cardCoverSrc');

  const menuBlock = src.slice(menuStart, menuEnd);
  const historyIdx = menuBlock.indexOf('if (history.length > 0)');
  const staffIdx = menuBlock.indexOf('if (canManageExam)');
  assert.ok(historyIdx !== -1 && staffIdx !== -1, 'Both history and canManageExam branches should exist');
  assert.ok(
    historyIdx < staffIdx,
    'Student attempt history menu item must be populated independently before canManageExam gate'
  );
  assert.match(menuBlock, /label:\s*['"]Lịch sử làm bài['"]/);
  assert.match(menuBlock, /icon:\s*['"]history['"]/);
  assert.match(menuBlock, /openExamHistoryModal\(ex,\s*history\)/);

  const actionsIdx = src.indexOf('cardMenuItems.length > 0', menuEnd);
  assert.ok(actionsIdx !== -1, 'Action menu should render whenever cardMenuItems.length > 0');

  const historyFnStart = src.indexOf('function openExamHistoryModal(');
  const choiceFnEnd = src.indexOf('function openExamEntryFlow(', historyFnStart);
  assert.ok(historyFnStart !== -1 && choiceFnEnd !== -1);
  const editedModalSlice = src.slice(historyFnStart, choiceFnEnd);
  assert.doesNotMatch(editedModalSlice, /\bstyle\s*=\s*["'][^"']*["']/i);
  assert.doesNotMatch(src, /\bstyle\s*=\s*["'][^"']*["']/i, 'practice-rooms.mjs must not emit inline style attributes under CSP');
});

test('public/app.css unlocks wide/zoom-out fluid grids, fullscreen overlays, and history modal styles', async () => {
  const css = await readRepoFile('src/styles/app.css');

  assert.match(
    css,
    /\.app-frame\s*>\s*\.content,\s*\.content\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;/s
  );
  assert.match(css, /\.content\s+:is\([^)]+\)\s+p,[\s\S]*?max-width:\s*none;/);
  assert.match(css, /@media\s*\(min-width:\s*1025px\)\s*\{[\s\S]*?\.mc-9study-cards-grid[\s\S]*?auto-fill/);
  assert.match(css, /@media\s*\(min-width:\s*1025px\)\s*\{[\s\S]*?\.mc-room-hub-grid\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  assert.doesNotMatch(css, /\.mc-room-hub-grid\s*\{[^}]*auto-fit/s);
  assert.match(css, /@media\s*\(min-width:\s*1025px\)\s*\{[\s\S]*?\.mc-thptqg-layout,[\s\S]*?max-width:\s*none;/);
  assert.match(css, /@media\s*\(min-width:\s*1440px\)\s*\{[\s\S]*?\.ops-grid/);
  assert.match(css, /@media\s*\(min-width:\s*1500px\)\s*\{[\s\S]*?\.enrollment-grid/);
  assert.match(css, /@media\s*\(min-width:\s*1600px\)\s*\{[\s\S]*?\.mc-hsa-standalone-wrap/);
  assert.match(css, /@media\s*\(min-width:\s*1680px\)\s*\{[\s\S]*?\.mc-tsa-passage-pane/);
  assert.match(css, /\.mc-exam-history-modal\s*\{/);
  assert.match(css, /\.mc-history-modal-list\s*\{/);
  assert.match(css, /\.mc-history-modal-footer\s*\{/);
  assert.match(css, /\.mc-exam-choice-icon\.is-hist-thptqg\s*\{/);
  assert.match(css, /\.mc-exam-choice-icon\.is-hist-hsa\s*\{/);
  assert.match(css, /\.mc-exam-choice-icon\.is-hist-tsa\s*\{/);
  assert.match(css, /\.mc-card-actions-row\.is-dual-actions\s+\.session-grid-cta-btn,[\s\S]*?font-size:\s*0\.8125rem;[\s\S]*?white-space:\s*nowrap;/);
});

test('materials and assignments tabs use distinct syllabus & task workspaces, smart modal defaults, and zero inline styles', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const rootDir = resolve(import.meta.dirname, '..');
  const clientJs = readFileSync(resolve(rootDir, 'src/app/app.js'), 'utf8');
  const css = readFileSync(resolve(rootDir, 'src/styles/app.css'), 'utf8');

  assert.match(clientJs, /^function\s+findNearestScheduledSession\(/m);
  const pickerDef = clientJs.match(/^function\s+createSessionPickerField\(/m);
  assert.ok(pickerDef, 'Expected createSessionPickerField');
  const pickerSlice = clientJs.slice(pickerDef.index, pickerDef.index + 650);
  assert.ok(pickerSlice.includes('findNearestScheduledSession'), 'createSessionPickerField must default to nearest scheduled session');
  for (const modalFn of ['lessonFileSetCreatorModal', 'sessionHomeworkUploadModal', 'lessonVideoCreatorModal']) {
    const fnMatch = clientJs.match(new RegExp(`^function\\s+${modalFn}\\(`, 'm'));
    assert.ok(fnMatch, `Expected ${modalFn}`);
    const modalSlice = clientJs.slice(fnMatch.index, fnMatch.index + 650);
    assert.ok(
      modalSlice.includes('findNearestScheduledSession') || modalSlice.includes('createSessionPickerField'),
      `${modalFn} must default to nearest scheduled session`
    );
  }

  const matDef = clientJs.match(/^(?:async\s+)?function\s+renderSplitMaterialsAndLessons\(/m);
  const assignDef = clientJs.match(/^(?:async\s+)?function\s+renderSessionBasedAssignments\(/m);
  const matStart = matDef ? matDef.index : -1;
  const assignStart = assignDef ? assignDef.index : -1;
  assert.ok(matStart > -1 && assignStart > matStart, 'Expected both curriculum tab renderers');
  const nextFnMatch = clientJs.slice(assignStart + 80).match(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  const assignEnd = nextFnMatch ? assignStart + 80 + nextFnMatch.index : clientJs.length;

  const materialsSlice = clientJs.slice(matStart, assignStart);
  const assignSlice = clientJs.slice(assignStart, assignEnd);

  for (const [label, slice] of [['materials', materialsSlice], ['assignments', assignSlice]]) {
    assert.ok(slice.includes('subtab-command-bar'), `${label} missing subtab-command-bar`);
    assert.ok(slice.includes('mc-breadcrumb-step-nav'), `${label} missing mc-breadcrumb-step-nav`);
    assert.ok(slice.includes('session-grid-card'), `${label} must retain .session-grid-card`);
    assert.ok(slice.includes('openCreateSessionModal'), `${label} missing openCreateSessionModal`);
    assert.ok(slice.includes('confirmDeleteSession'), `${label} missing confirmDeleteSession`);
    assert.ok(slice.includes('confirmDeleteSessionFile'), `${label} missing confirmDeleteSessionFile`);
    assert.ok(!slice.includes('buildDriveTreePreviewCard'), `${label} must not render removed buildDriveTreePreviewCard`);
    assert.ok(!slice.includes('drive-sync-pill'), `${label} must not render removed drive-sync-pill`);
    assert.ok(slice.includes('Tạo buổi học mới'), `${label} missing Tạo buổi học mới`);
    assert.ok(!slice.includes('Đã liên kết Drive'), `${label} must not render removed Đã liên kết Drive badge`);
    assert.ok(!slice.includes('Khung lộ trình lớp'), `${label} must not keep old 50-session Khung lộ trình lớp`);
    assert.ok(!slice.includes('Giao theo lịch buổi'), `${label} must not keep old 50-session Giao theo lịch buổi`);
    assert.ok(!slice.includes('Chỉnh lịch học'), `${label} must not include misplaced Chỉnh lịch học`);
    assert.ok(!slice.includes('file bài tập Drive'), `${label} leaks Drive implementation note`);
    assert.ok(!slice.includes('Lưu qua Supabase'), `${label} leaks Supabase implementation note`);
  }

  for (const helperFn of [
    'openCreateSessionModal',
    'confirmDeleteSession',
    'confirmDeleteSessionFile'
  ]) {
    assert.match(clientJs, new RegExp(`^function\\s+${helperFn}\\(`, 'm'), `Missing helper ${helperFn}`);
  }

  assert.match(materialsSlice, /!hasLecture\s*&&\s*hasDocs\s*\?\s*'document'\s*:\s*'lecture'/);
  assert.ok(materialsSlice.includes('materials-studio-board'), 'materials missing studio workspace');
  assert.ok(materialsSlice.includes('materials-syllabus-card'), 'materials missing horizontal syllabus cards');
  assert.ok(!materialsSlice.includes('materials-spotlight-banner'), 'materials must not render removed Bài giảng mới nhất spotlight banner');

  assert.ok(assignSlice.includes('homework-studio-board'), 'assignments missing coordinator studio workspace');
  assert.ok(assignSlice.includes('homework-task-card'), 'assignments missing task & deadline cards');
  assert.ok(assignSlice.includes('is-ready-session'), 'assignments missing ready-session Drive state');
  assert.ok(assignSlice.includes('homework-student-zero-card'), 'assignments missing calm student zero state');
  assert.ok(assignSlice.includes('invalidateClassSessionsCatalogCache'), 'assignments must use invalidateClassSessionsCatalogCache');
  assert.ok(!assignSlice.includes('Vào buổi học'), 'assignments workspace must use task-specific CTAs instead of generic Vào buổi học');
  assert.ok(assignSlice.includes('Giao bài tập'), 'assignments command bar must prioritize Giao bài tập');
  assert.ok(assignSlice.includes('homework-filter-tabs'), 'assignments missing segmented filter tabs');
  assert.ok(assignSlice.includes('homework-task-meta-line'), 'assignments missing plain-text metadata line');
  assert.ok(assignSlice.includes('homework-session-index'), 'assignments missing session index anchor');
  assert.ok(!assignSlice.includes("text: 'Chi tiết'"), 'assignments must not render redundant Chi tiết button');
  assert.ok(assignSlice.includes('makeInteractiveRow(hwCard'), 'assignments task cards must be directly clickable');
  assert.ok(assignSlice.includes('renderStaffAssignmentReviewBoard'), 'assignments missing staff review board component');
  assert.ok(assignSlice.includes('renderLearnerAssignmentReviewPanel'), 'assignments missing learner review panel component');
  assert.ok(assignSlice.includes('openNotifyAssignmentModal'), 'assignments missing email notification modal trigger');
  assert.ok(assignSlice.includes('hw-detail-mode-tabs'), 'assignments session view missing Problem/Review tabs');
  assert.ok(assignSlice.includes('Đề bài') && assignSlice.includes('Nhận xét'), 'assignments session view missing Đề bài and Nhận xét tabs');
  assert.ok(!assignSlice.includes('session-forum-link-btn'), 'assignments session view must omit discussion link button');
  assert.ok(!assignSlice.includes('assignment-submit-form'), 'assignments must not render online student submission upload form');
  assert.ok(!assignSlice.includes('Hạn hoàn thành'), 'assignments must not render completion deadline');
  assert.ok(!assignSlice.includes('Hạn nộp'), 'assignments must not render submission deadline');
  const reviewsUiSrc = await readRepoFile('src/features/assignments/assignment-reviews.mjs');
  assert.ok(!reviewsUiSrc.includes('Hạn hoàn thành') && !reviewsUiSrc.includes('Hạn nộp'), 'assignment-reviews.mjs must not mention deadlines');
  assert.ok(!assignSlice.includes('Mở trang thu & chấm bài'), 'assignments must not render old submission-collection CTA');
  assert.ok(!assignSlice.includes('homework-deadline-chip'), 'assignments must not render redundant homework-deadline-chip pill');
  assert.ok(!assignSlice.includes('syllabus-resource-pill'), 'assignments must not render redundant syllabus-resource-pill PDF chips');
  assert.ok(!assignSlice.includes('đồng bộ theo từng thư mục buổi trên Google Drive'), 'assignments hero must omit verbose Google Drive subtitle');

  assert.doesNotMatch(clientJs, /setAttribute\s*\(\s*['"]style['"]/);
  assert.doesNotMatch(clientJs, /\bstyle\s*=\s*["']/);
  assert.doesNotMatch(clientJs, /class:\s*['"]assignment-submit-form['"]/);

  for (const selector of [
    /\.assignments-sessions-page-root\s*\{/,
    /\.materials-studio-board,\s*\n?\.homework-studio-board\s*\{/,
    /\.materials-syllabus-grid\s*\{/,
    /\.materials-syllabus-card\.session-grid-card\s*\{/,
    /\.homework-board-grid\s*\{/,
    /\.homework-task-card\.session-grid-card\s*\{/,
    /\.homework-task-row\s*\{/,
    /\.homework-task-meta-line\s*\{/,
    /\.homework-filter-tabs\s*\{/,
    /\.homework-task-card\.is-ready-session\s*\{/,
    /\.homework-student-zero-card\.session-grid-card\s*\{/,
    /\.homework-quick-row\.session-grid-card\s*\{/,
    /\.materials-timeline-row\.session-grid-card\s*,?\s*\n?\.homework-quick-row\.session-grid-card\s*\{/,
    /\.session-detail-nav-row\s*\{/,
    /\.mc-breadcrumb-step-nav\s*\{/,
    /\.mc-step-nav-btn\s*\{/,
    /\.drive-structure-preview-card\s*\{/,
    /button\.session-file-delete-btn\s*\{/,
    /\.session-delete-confirm-box\s*\{/,
    /\.session-split-study-grid\s*\{/,
    /button\.mc-video-playlist-item\s*\{/,
    /\.hw-review-workspace\s*\{/,
    /button\.hw-status-btn\s*\{/,
    /\.hw-learner-review-card\s*\{/,
    /\.hw-learner-review-group\s*\{/,
    /button\.homework-notify-btn\s*\{/
  ]) {
    assert.match(css, selector, `Missing CSS rule for ${selector}`);
  }
  assert.doesNotMatch(css, /\.materials-spotlight-banner\s*\{/);
});

test('Academic Media Studio split study, exam source integration, and zero inline styles across solution & materials pages', async () => {
  const clientJs = await readRepoFile('src/app/app.js');
  const solFnStart = clientJs.indexOf('async function renderExamSolutionPage(');
  assert.ok(solFnStart > -1, 'Expected renderExamSolutionPage');
  const solFnEndMatch = clientJs.slice(solFnStart + 80).match(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  const solFnEnd = solFnEndMatch ? solFnStart + 80 + solFnEndMatch.index : clientJs.length;
  const solFnSlice = clientJs.slice(solFnStart, solFnEnd);

  assert.ok(solFnSlice.includes('allSolutionDocs'), 'renderExamSolutionPage must unify inline solution and exam source docs');
  assert.match(solFnSlice, /song song/i, 'renderExamSolutionPage must support split study mode');
  assert.ok(solFnSlice.includes('session-split-study-grid'), 'renderExamSolutionPage must render split study grid');
  assert.ok(solFnSlice.includes('playlist: videos'), 'renderExamSolutionPage must pass playlist to video studio');

  assert.match(clientJs, /song song/i, 'Materials session page must include song song mode');
  assert.ok(clientJs.includes('mc-video-studio-bar') || (await readRepoFile('src/features/lessons/lesson-media-viewer.mjs')).includes('mc-video-studio-bar'));
});

test('practice room hub cards display exact room titles without subtitle captions', async () => {
  const src = await readRepoFile('src/features/practice/practice-rooms.mjs');
  const hubStart = src.indexOf('if (isHubView)');
  assert.ok(hubStart > -1, 'Expected isHubView block in practice-rooms.mjs');
  const hubEnd = src.indexOf('const activeThptqgMeta =', hubStart);
  assert.ok(hubEnd > hubStart, 'Expected end of isHubView block');
  const hubSlice = src.slice(hubStart, hubEnd);

  assert.match(hubSlice, /title:\s*['"]Phòng luyện THPTQG['"]/);
  assert.match(hubSlice, /title:\s*['"]Phòng luyện HSA['"]/);
  assert.match(hubSlice, /title:\s*['"]Phòng luyện TSA['"]/);
  assert.doesNotMatch(hubSlice, /mc-room-hub-desc/);
});

test('active practice room header and upload workspaces strictly isolate THPTQG, HSA, and TSA without quick switchers', async () => {
  const [src, guideSrc] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/features/practice/word-exam-ai-guide.mjs')
  ]);
  assert.doesNotMatch(src, /Chọn nhanh loại phòng luyện/);
  assert.doesNotMatch(src, /mc-room-meta-badge/);
  assert.doesNotMatch(src, /mc-breadcrumb-select/);
  assert.doesNotMatch(src, /Phương thức thi \(áp dụng chung cho cả đợt\)/);
  assert.match(src, /Chọn kho đề THPTQG theo khối/);
  assert.doesNotMatch(guideSrc, /mc-ai-tab-btn/);
  assert.doesNotMatch(guideSrc, /mc-ai-guide-tabs/);
});

test('practice rooms enforce legible typography and full-size MathML Core formula presentation across THPTQG, HSA, and TSA', async () => {
  const [css, practiceSrc] = await Promise.all([
    readRepoFile('src/styles/app.css'),
    readRepoFile('src/features/practice/practice-rooms.mjs')
  ]);

  assert.match(css, /math mtext\s*\{[\s\S]*?font-family:/);
  assert.match(css, /math menclose\[notation~="box"\]\s*\{[\s\S]*?border:/);
  assert.match(css, /math mtable\[columnalign\^="left"\] mtd,\s*\nmath mtable\[columnalign="right"\] mtd\s*\{/);

  assert.match(
    css,
    /\.mc-exam-fullscreen-overlay \.forum-math-inline\s*\{[\s\S]*?display:\s*inline;[\s\S]*?vertical-align:\s*baseline;/
  );
  assert.match(
    css,
    /\.mc-exam-fullscreen-overlay \.forum-math-inline math\s*\{[\s\S]*?font-size:\s*1\.12em;[\s\S]*?math-style:\s*normal;/
  );
  assert.match(
    css,
    /\.mc-exam-fullscreen-overlay math :is\(msup, msub, msubsup, mmultiscripts\) > :not\(:first-child\) :is\(mfrac, msqrt, mroot\)[\s\S]*?math-style:\s*compact;/
  );
  assert.match(
    css,
    /\.mc-exam-fullscreen-overlay \.mc-bbt-cell-label \.forum-math-inline math\s*\{[\s\S]*?math-style:\s*compact;/
  );

  assert.match(css, /\.mc-q-prompt\s*\{[\s\S]*?font-size:\s*1\.0625rem;/);
  assert.match(css, /\.mc-passage-body\s*\{[\s\S]*?font-size:\s*1\.03125rem;/);
  assert.match(css, /\.mc-option-content\s*\{[\s\S]*?font-size:\s*1\.03125rem;/);
  assert.match(css, /\.mc-sol-explanation-body\s*\{[\s\S]*?font-size:\s*1\.03125rem;/);
  assert.match(css, /\.mc-tf-interactive-table\.is-tsa th,\s*\n\.mc-tf-interactive-table\.is-tsa td\s*\{[\s\S]*?font-size:\s*1\.03125rem;/);
  assert.match(css, /\.mc-drag-card-pill\s*\{[\s\S]*?font-size:\s*0\.98rem\s*!important;/);
  assert.match(css, /\.mc-drag-slot\s*\{[\s\S]*?font-size:\s*0\.96rem\s*!important;/);
  assert.match(css, /\.mc-q-image\s*\{[\s\S]*?max-width:\s*min\(780px,\s*100%\);[\s\S]*?max-height:\s*560px;/);
  assert.match(css, /\.mc-passage-body \.mc-q-image\s*\{/);
  assert.match(css, /\.mc-option-content \.mc-q-image,\s*\n\.mc-opt-text \.mc-q-image\s*\{/);
  assert.match(css, /\.mc-img-lightbox-backdrop\s*\{/);
  assert.match(css, /\.mc-img-lightbox-img\.is-zoomed\s*\{/);
  assert.match(css, /\.mc-bbt-cell-label\s*\{[\s\S]*?font-size:\s*15\.5px;/);
  assert.match(css, /\.mc-hsa-cluster-row\s*\{[\s\S]*?width:\s*min\(1320px,\s*100%\);/);

  const inlineFnStart = practiceSrc.indexOf('export function appendFormattedInlineMath(');
  assert.ok(inlineFnStart > -1, 'Expected appendFormattedInlineMath');
  const inlineFnSlice = practiceSrc.slice(inlineFnStart, inlineFnStart + 650);
  assert.match(inlineFnSlice, /parseForumMath\(rawStr,\s*Infinity\)/);
  assert.doesNotMatch(practiceSrc, /class:\s*['"]mc-hsa-stream['"],\s*\n\s*style:/);

  assert.match(practiceSrc, /export function openPracticeImageLightbox\(/);
  const figStart = practiceSrc.indexOf('function createMediaFigure(');
  assert.ok(figStart > -1, 'Expected createMediaFigure');
  const figSlice = practiceSrc.slice(figStart, figStart + 900);
  assert.doesNotMatch(figSlice, /img\.style\.maxWidth/);
  assert.match(practiceSrc, /allowImageZoom:\s*false/);
});

test('fullscreen proctoring and admin operations monitoring & history satisfy CSP and CSS layout coverage', async () => {
  const [fsHelperSrc, practiceSrc, opsSrc, css] = await Promise.all([
    readRepoFile('src/features/practice/practice-fullscreen.mjs'),
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/features/operations/operations-workspace.mjs'),
    readRepoFile('src/styles/app.css')
  ]);

  for (const [name, src] of [
    ['src/features/practice/practice-fullscreen.mjs', fsHelperSrc],
    ['src/features/practice/practice-rooms.mjs', practiceSrc],
    ['src/features/operations/operations-workspace.mjs', opsSrc]
  ]) {
    assert.doesNotMatch(src, /\bstyle\s*=\s*["'][^"']*["']/i, `${name} must not emit inline style attributes under CSP`);
    assert.doesNotMatch(src, /setAttribute\s*\(\s*['"]style['"]/, `${name} must not call setAttribute('style', ...)`);
  }

  assert.match(practiceSrc, /Quay lại bài làm/);
  assert.match(practiceSrc, /fullscreen_violation_limit/);
  assert.match(practiceSrc, /Giám sát trực tiếp/);
  assert.match(practiceSrc, /Kết quả HS/);
  assert.doesNotMatch(opsSrc, /Giám sát phòng luyện/);
  assert.doesNotMatch(opsSrc, /Giám sát trực tiếp/);
  assert.doesNotMatch(opsSrc, /Lịch sử luyện đề/);

  for (const sel of [
    /\.mc-fs-warning-backdrop\s*\{/,
    /\.mc-fs-warning-modal\s*\{/,
    /\.mc-fs-return-btn\s*\{/,
    /\.mc-fs-warning-meter\s*\{/,
    /\.mc-result-proctor-banner\s*\{/,
    /\.ops-proctor-badge\s*\{/,
    /\.ops-console-table\.mc-exam-results-table\b/,
    /\.ops-console-table\.mc-proctor-logs-table\b/,
    /\.mc-er-clickable-row\s*\{/,
    /\.mc-er-violation-count\s*\{/,
    /\.mc-er-missing-status\s*\{/,
    /\.ops-attempt-detail-modal\s*\{/,
    /\.mc-er-primary-row\b/,
    /\.mc-er-filter-toggle\s*\{/,
    /\.mc-er-filter-panel\s*\{/,
    /\.mc-er-filter-summary\s*\{/,
    /\.mc-er-export-label\s*\{/,
    /\.mc-action-menu-wrap\.mc-mobile-only-menu\s*\{/,
    /\.mc-staff-header-actions\.mc-hub-gear-mode\s*\{/
  ]) {
    assert.match(css, sel, `Missing CSS rule for ${sel}`);
  }
});

test('scrollable flex-column lists lock flex-shrink: 0 on child cards so 235-question lists never squash or clip text', async () => {
  const css = await readRepoFile('src/styles/app.css');

  assert.match(css, /\.mc-upload-q-item\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-upload-q-item-top\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-upload-q-snippet\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-upload-editor-pane\s*>\s*\*\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-select-list\s*>\s*\*\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.notice-reads-row\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-history-row\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.ops-proctor-timeline-item\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.mc-result-left-col\s*>\s*\*,\s*\n\.mc-result-right-col\s*>\s*\*\s*\{[\s\S]*?flex-shrink:\s*0;/);
});

test('exam title formatters preserve leading [MC] prefix across upload and display flows', async () => {
  const [practiceSrc, appSrc, practiceMod] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/app/app.js'),
    import('../src/features/practice/practice-rooms.mjs')
  ]);

  assert.equal(
    practiceMod.formatExamTitleDisplay('  [MC] Đề thi thử THPTQG 01  '),
    '[MC] Đề thi thử THPTQG 01'
  );
  assert.equal(
    practiceMod.formatExamTitleDisplay('Đề 1 – Bộ đề HSA hoàn chỉnh'),
    'Đề 1 – Bộ đề HSA hoàn chỉnh'
  );
  assert.doesNotMatch(
    practiceSrc,
    /function\s+formatExamTitleDisplay[\s\S]{0,160}\\\[MC\\\]/
  );
  assert.doesNotMatch(
    appSrc,
    /function\s+formatPracticeExamTitle[\s\S]{0,160}\\\[MC\\\]/
  );
});

test('bulk upload modal removes empty hint box, supports mid-upload interrupt confirmation, and obeys CSP/CSS coverage', async () => {
  const [practiceSrc, css, parserMod] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/styles/app.css'),
    import('../shared/hsa-pdf-exam-parser.mjs')
  ]);

  assert.doesNotMatch(practiceSrc, /mc-bulk-empty-box/, 'Empty bulk hint box must be removed');
  assert.match(practiceSrc, /function\s+openUploadInterruptConfirmModal/);
  assert.match(practiceSrc, /action:\s*'abort_staged_exam'/);
  assert.match(practiceSrc, /addEventListener\('beforeunload'/);
  assert.match(css, /\.mc-confirm-layer\s*\{[\s\S]*?z-index:\s*9800;/);
  assert.match(css, /\.mc-interrupt-confirm-modal\s*\{/);
  assert.match(css, /\.mc-interrupt-detail-list\s*\{/);
  assert.match(css, /\.mc-interrupt-actions\s*\{/);

  // parseHsaPdfExamFiles honors pre-aborted AbortSignal immediately
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(
    parserMod.parseHsaPdfExamFiles([{ name: 'demo.pdf', size: 10, arrayBuffer: async () => new ArrayBuffer(0) }], {
      signal: ctrl.signal
    }),
    (err) => err?.name === 'AbortError'
  );
});

test('error reports manager modal, quick inline fix, editor jump-to-question & CSP/CSS rules stay intact', async () => {
  const [practiceSrc, css] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/styles/app.css')
  ]);

  assert.match(practiceSrc, /function\s+findQuestionIndexByFocus/);
  assert.match(practiceSrc, /export\s+function\s+openReportQuestionModal/);
  assert.match(practiceSrc, /export\s+function\s+openErrorReportsManagerModal/);
  assert.match(practiceSrc, /regradeAffectedAttempts:\s*regradeChecked/);
  assert.match(practiceSrc, /resolveReportIds:\s*targetResolveIds/);
  assert.match(practiceSrc, /mc-editor-report-banner/);
  assert.match(practiceSrc, /mc-upload-q-search-wrap/);
  assert.match(practiceSrc, /mc-report-manager-backdrop/);
  assert.match(practiceSrc, /class:\s*['"]mc-report-manager-modal['"]/);
  assert.doesNotMatch(practiceSrc, /mc-modal-card\s+mc-modal-lg\s+mc-report-manager-modal/);
  assert.doesNotMatch(practiceSrc, /Quản lý Báo lỗi Câu hỏi \(#MC-xxxx\)/);
  assert.doesNotMatch(practiceSrc, /\bstyle\s*=\s*["'][^"']*["']/i, 'practice-rooms.mjs must have zero inline styles');

  assert.doesNotMatch(css, /\.mc-report-item-card\s*\{/);
  assert.doesNotMatch(css, /\.mc-report-row-top\s*\{/);
  assert.match(css, /\.mc-report-manager-modal\s*\{[^}]*gap:\s*0;/s);
  assert.match(css, /\.mc-report-manager-header\s*\{[^}]*align-items:\s*center;[^}]*padding:\s*16px\s+22px;/s);
  assert.match(css, /\.mc-report-manager-title\s*\{/);
  assert.match(css, /\.mc-report-manager-modal\s+\.meta\s*\{\s*margin:\s*0;\s*\}/);

  for (const sel of [
    /\.mc-report-count-pill\s*\{/,
    /\.mc-report-cat-grid\s*\{/,
    /\.mc-report-cat-chip\s*\{/,
    /\.mc-report-manager-modal\s*\{/,
    /\.mc-report-manager-header\s*\{/,
    /\.mc-report-group-card\s*\{/,
    /\.mc-report-inspect-nav\s*\{/,
    /\.mc-report-inspect-footer\s*\{/,
    /\.mc-upload-q-sidebar\s*\{/,
    /\.mc-upload-q-search-wrap\s*\{/,
    /\.mc-editor-report-banner\s*\{/
  ]) {
    assert.match(css, sel, `Missing CSS rule for ${sel}`);
  }
});

test('Ban dieu hanh preview results tab, personal preview history UI, and responsive CSS satisfy CSP', async () => {
  const [practiceSrc, css] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/styles/app.css')
  ]);

  assert.match(practiceSrc, /mc-er-tabs has-staff-tab/);
  assert.match(practiceSrc, /mc-exam-staff-preview-table/);
  assert.match(practiceSrc, /Lịch sử làm thử/);
  assert.match(practiceSrc, /Làm thử lại đề/);
  assert.match(practiceSrc, /mc-er-view-link/);
  assert.match(practiceSrc, /mc-result-preview-owner/);
  assert.doesNotMatch(practiceSrc, /\bstyle\s*=\s*["'][^"']*["']/i, 'practice-rooms.mjs must have zero inline styles');

  for (const sel of [
    /\.mc-er-class-chip\.is-staff-role\s*\{/,
    /\.mc-er-view-link\s*\{/,
    /\.mc-result-preview-owner\s*\{/,
    /\.mc-exam-results-toolbar\s+\.mc-er-tabs\.has-staff-tab\s*\{/,
    /\.ops-console-table\.mc-exam-staff-preview-table\b/
  ]) {
    assert.match(css, sel, `Missing CSS rule for ${sel}`);
  }
});

test('Bulk delete multi-select & scheduled exam release/close UI, modals, and responsive CSS satisfy CSP', async () => {
  const [practiceSrc, css] = await Promise.all([
    readRepoFile('src/features/practice/practice-rooms.mjs'),
    readRepoFile('src/styles/app.css')
  ]);

  assert.match(practiceSrc, /function\s+openBulkDeleteExamsConfirmModal/);
  assert.match(practiceSrc, /function\s+openExamScheduleModal/);
  assert.match(practiceSrc, /action:\s*'bulk_delete_exams'/);
  assert.match(practiceSrc, /action:\s*'update_schedule'/);
  assert.match(practiceSrc, /releaseNow:\s*true/);
  assert.match(practiceSrc, /Mở lại đề ngay/);
  assert.match(practiceSrc, /mc-bulk-selection-bar/);
  assert.match(practiceSrc, /mc-bulk-select-split/);
  assert.match(practiceSrc, /mc-bulk-select-menu/);
  assert.match(practiceSrc, /text:\s*'Tất cả'/);
  assert.match(practiceSrc, /text:\s*'Bỏ chọn tất cả'/);
  assert.match(practiceSrc, /mc-card-select-check/);
  assert.match(practiceSrc, /mc-upload-schedule-grid/);
  assert.match(practiceSrc, /mc-bulk-schedule-grid/);
  assert.match(practiceSrc, /mc-room-exam-schedule-note/);
  assert.match(practiceSrc, /chevronUp:/);
  assert.match(practiceSrc, /chevronDown:/);
  assert.match(practiceSrc, /mc-meta-collapse-btn/);
  assert.match(practiceSrc, /mc-meta-expand-btn/);
  assert.match(practiceSrc, /mc-upload-meta-summary-row/);
  assert.match(practiceSrc, /mc-upload-meta-expanded-body/);
  assert.doesNotMatch(practiceSrc, /\bstyle\s*=\s*["'][^"']*["']/i, 'practice-rooms.mjs must have zero inline styles');

  for (const sel of [
    /\.mc-bulk-select-toggle-btn\s*\{/,
    /\.mc-bulk-selection-bar\s*\{/,
    /\.mc-bulk-select-split\s*\{/,
    /\.mc-bulk-select-menu\s*\{/,
    /\.mc-bulk-select-menu\[hidden\]\s*\{/,
    /\.mc-card-select-check\s*\{/,
    /\.mc-bulk-delete-preview-list\s*\{/,
    /\.mc-schedule-modal\s*\{/,
    /\.mc-schedule-input-row\s*\{/,
    /\.mc-upload-schedule-grid,\s*\.mc-bulk-schedule-grid\s*\{/,
    /\.mc-room-exam-schedule-note\s*\{/,
    /\.mc-room-hub-corner\.is-scheduled\s*\{/,
    /\.mc-room-hub-corner\.is-closed\s*\{/,
    /\.mc-upload-meta-summary-row\s*\{/,
    /\.mc-meta-collapse-btn\s*\{/,
    /\.mc-meta-expand-btn\s*\{/,
    /\.mc-upload-meta-expanded-body\s*\{/
  ]) {
    assert.match(css, sel, `Missing CSS rule for ${sel}`);
  }
});

test('openPracticeImageLightbox zooms small SVG and large PNG with wheel/buttons/click/pan under production CSP', async () => {
  const [firebaseJsonRaw, appCss, bundleResult] = await Promise.all([
    readRepoFile('firebase.json'),
    readRepoFile('src/styles/app.css'),
    esbuild({
      entryPoints: [path.join(ROOT_DIR, 'src/features/practice/practice-rooms.mjs')],
      bundle: true,
      write: false,
      format: 'esm',
      target: 'es2022'
    })
  ]);

  const firebaseCfg = JSON.parse(firebaseJsonRaw);
  const cspHeader = firebaseCfg.hosting.headers
    .find((h) => h.source === '**')
    ?.headers?.find((h) => h.key === 'Content-Security-Policy')?.value;
  assert.ok(cspHeader && cspHeader.includes("style-src 'self'"), 'Expected strict production CSP header');

  const practiceBundle = bundleResult.outputFiles[0].text;
  const svgDiagram = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="290" viewBox="0 0 420 290"><rect width="420" height="290" fill="#ffffff" stroke="#cbd5e1"/><path d="M 40 240 C 120 40, 260 250, 380 40" stroke="#013f93" stroke-width="3" fill="none"/><text x="190" y="28" font-family="sans-serif" font-size="16" font-weight="bold">y = f'(x)</text></svg>`;
  const harnessJs = `
    import { openPracticeImageLightbox } from '/practice-bundle.mjs';
    window.__openLightbox = openPracticeImageLightbox;
  `;
  const harnessHtml = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"></head><body><script type="module" src="/harness.js"></script></body></html>`;

  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': cspHeader });
      res.end(harnessHtml);
      return;
    }
    if (pathname === '/app.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(appCss);
      return;
    }
    if (pathname === '/practice-bundle.mjs') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(practiceBundle);
      return;
    }
    if (pathname === '/harness.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(harnessJs);
      return;
    }
    if (pathname === '/diagram.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(svgDiagram);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const cspViolations = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push(`${e.violatedDirective}:${e.blockedURI}`);
      });
      window.__openLightbox('/diagram.svg', "Đồ thị y = f'(x)");
    });

    await page.waitForFunction(() => {
      const img = document.querySelector('.mc-img-lightbox-img');
      return img && img.complete && img.getBoundingClientRect().width > 100;
    });

    const readState = () => page.evaluate(() => {
      const img = document.querySelector('.mc-img-lightbox-img');
      const stage = document.querySelector('.mc-img-lightbox-stage');
      const level = document.querySelector('.mc-img-lightbox-zoom-level');
      const btn = document.querySelector('.mc-img-lightbox-zoom-btn');
      const r = img.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        level: level?.textContent,
        btnText: btn?.textContent,
        isZoomed: img.classList.contains('is-zoomed'),
        scrollLeft: stage.scrollLeft,
        scrollTop: stage.scrollTop,
        canScrollX: stage.scrollWidth > stage.clientWidth,
        canScrollY: stage.scrollHeight > stage.clientHeight,
        csp: window.__cspViolations
      };
    });

    const initial = await readState();
    assert.equal(initial.level, '100%');
    assert.equal(initial.btnText, 'Phóng to');
    assert.equal(initial.isZoomed, false);
    assert.ok(initial.w >= 415 && initial.w <= 425, `Expected ~420px initial width, got ${initial.w}`);

    // Click primary quick-zoom button -> 175% (~735px)
    await page.click('.mc-img-lightbox-zoom-btn');
    const quickZoomed = await readState();
    assert.equal(quickZoomed.level, '175%');
    assert.equal(quickZoomed.btnText, 'Thu gọn vừa màn hình');
    assert.equal(quickZoomed.isZoomed, true);
    assert.ok(quickZoomed.w >= 725 && quickZoomed.w <= 745, `Expected ~735px at 175%, got ${quickZoomed.w}`);

    // Click '+' button -> 200%, 250%, 300% (exceeds stage so panning works)
    await page.click('button[aria-label="Phóng to hình ảnh"]');
    const at200 = await readState();
    assert.equal(at200.level, '200%');
    assert.ok(at200.w >= 830 && at200.w <= 850, `Expected ~840px at 200%, got ${at200.w}`);

    await page.click('button[aria-label="Phóng to hình ảnh"]');
    await page.click('button[aria-label="Phóng to hình ảnh"]');
    const at300 = await readState();
    assert.equal(at300.level, '300%');
    assert.ok(at300.w >= 1250 && at300.w <= 1270, `Expected ~1260px at 300%, got ${at300.w}`);
    assert.equal(at300.canScrollX, true);
    assert.equal(at300.canScrollY, true);

    // Drag-pan inside stage must scroll without collapsing zoom back to 100%
    const stageBox = await page.locator('.mc-img-lightbox-stage').boundingBox();
    const startX = stageBox.x + stageBox.width / 2;
    const startY = stageBox.y + stageBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 90, startY - 60, { steps: 5 });
    await page.mouse.up();
    const afterDrag = await readState();
    assert.equal(afterDrag.level, '300%', 'Dragging to pan must not accidentally reset zoom');
    assert.notEqual(afterDrag.scrollLeft, at300.scrollLeft, 'Dragging horizontally must scroll stage');

    // Wheel down zooms out from 300% -> 250%
    await page.mouse.wheel(0, 120);
    const afterWheelOut = await readState();
    assert.equal(afterWheelOut.level, '250%');

    // Click 'Thu gọn vừa màn hình' resets back to 100%
    await page.click('.mc-img-lightbox-zoom-btn');
    const reset = await readState();
    assert.equal(reset.level, '100%');
    assert.equal(reset.isZoomed, false);
    assert.ok(reset.w >= 415 && reset.w <= 425, `Expected reset back to ~420px, got ${reset.w}`);

    // Click '-' zooms down to 75% (~315px)
    await page.click('button[aria-label="Thu nhỏ hình ảnh"]');
    const at75 = await readState();
    assert.equal(at75.level, '75%');
    assert.ok(at75.w >= 310 && at75.w <= 320, `Expected ~315px at 75%, got ${at75.w}`);

    // Click directly on image resets back to 100%, then click again zooms to 175%
    await page.click('.mc-img-lightbox-img');
    assert.equal((await readState()).level, '100%');
    await page.click('.mc-img-lightbox-img');
    assert.equal((await readState()).level, '175%');

    cspViolations.push(...(await readState()).csp);
    assert.deepEqual(cspViolations, []);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Schedule modal and upload datetime-local inputs match sibling clear buttons in height and column alignment on Desktop and Mobile', async () => {
  const appCss = await readRepoFile('src/styles/app.css');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${appCss}</style></head><body>
    <div class="mc-modal-backdrop">
      <div class="mc-modal-card mc-schedule-modal">
        <div class="mc-schedule-field-group">
          <div class="mc-field-label">
            <label class="mc-schedule-label" for="m-open">Thời điểm phát hành / mở đề</label>
            <div class="mc-schedule-input-row">
              <input id="m-open" type="datetime-local" class="mc-input" value="2027-01-10T08:00">
              <button id="m-open-btn" type="button" class="mc-btn mc-btn-outline mc-schedule-clear-btn">Mở ngay</button>
            </div>
          </div>
          <div class="mc-field-label">
            <label class="mc-schedule-label" for="m-close">Thời điểm đóng đề</label>
            <div class="mc-schedule-input-row">
              <input id="m-close" type="datetime-local" class="mc-input" value="2027-01-15T22:00">
              <button id="m-close-btn" type="button" class="mc-btn mc-btn-outline mc-schedule-clear-btn">Không đóng</button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="mc-exam-fullscreen-overlay is-upload-workspace">
      <div class="mc-upload-schedule-grid">
        <div class="mc-field-label">
          <label class="mc-schedule-label" for="u-open">Hẹn giờ phát hành</label>
          <div class="mc-schedule-input-row">
            <input id="u-open" type="datetime-local" class="mc-input" value="2027-01-10T08:00">
            <button id="u-open-btn" type="button" class="mc-btn mc-btn-outline mc-schedule-clear-btn">Xóa</button>
          </div>
        </div>
        <div class="mc-field-label">
          <label class="mc-schedule-label" for="u-close">Hẹn giờ đóng đề</label>
          <div class="mc-schedule-input-row">
            <input id="u-close" type="datetime-local" class="mc-input" value="2027-01-15T22:00">
            <button id="u-close-btn" type="button" class="mc-btn mc-btn-outline mc-schedule-clear-btn">Xóa</button>
          </div>
        </div>
      </div>
    </div>
  </body></html>`;

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (const vp of [
      { name: 'Desktop', width: 1440, height: 900, expectedH: 42 },
      { name: 'Mobile', width: 390, height: 844, expectedH: 44 }
    ]) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const boxes = await page.evaluate(() => {
        const ids = ['m-open', 'm-open-btn', 'm-close', 'm-close-btn', 'u-open', 'u-open-btn', 'u-close', 'u-close-btn'];
        const out = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          out[id] = { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right };
        }
        out.overflow = document.documentElement.scrollWidth - window.innerWidth;
        return out;
      });
      assert.ok(boxes.overflow <= 0, `${vp.name}: unexpected horizontal overflow ${boxes.overflow}px`);
      assert.ok(Math.abs(boxes['m-open'].h - vp.expectedH) <= 0.5, `${vp.name} m-open height ${boxes['m-open'].h} !== ${vp.expectedH}`);
      assert.ok(Math.abs(boxes['m-open-btn'].h - vp.expectedH) <= 0.5, `${vp.name} m-open-btn height ${boxes['m-open-btn'].h} !== ${vp.expectedH}`);
      assert.ok(Math.abs(boxes['m-close'].h - vp.expectedH) <= 0.5, `${vp.name} m-close height ${boxes['m-close'].h} !== ${vp.expectedH}`);
      assert.ok(Math.abs(boxes['m-close-btn'].h - vp.expectedH) <= 0.5, `${vp.name} m-close-btn height ${boxes['m-close-btn'].h} !== ${vp.expectedH}`);
      assert.ok(Math.abs(boxes['m-open'].w - boxes['m-close'].w) <= 0.5, `${vp.name} input widths mismatch: ${boxes['m-open'].w} vs ${boxes['m-close'].w}`);
      assert.ok(Math.abs(boxes['m-open'].right - boxes['m-close'].right) <= 0.5, `${vp.name} input right edges misaligned: ${boxes['m-open'].right} vs ${boxes['m-close'].right}`);
      assert.ok(Math.abs(boxes['m-open-btn'].w - boxes['m-close-btn'].w) <= 0.5, `${vp.name} button widths mismatch: ${boxes['m-open-btn'].w} vs ${boxes['m-close-btn'].w}`);
      assert.ok(Math.abs(boxes['u-open'].h - boxes['u-open-btn'].h) <= 0.5, `${vp.name} upload row 1 height mismatch: ${boxes['u-open'].h} vs ${boxes['u-open-btn'].h}`);
      assert.ok(Math.abs(boxes['u-close'].h - boxes['u-close-btn'].h) <= 0.5, `${vp.name} upload row 2 height mismatch: ${boxes['u-close'].h} vs ${boxes['u-close-btn'].h}`);
      await context.close();
    }
  } finally {
    await browser?.close();
  }
});
