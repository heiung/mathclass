import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
