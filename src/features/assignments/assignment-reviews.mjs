// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import {
  HOMEWORK_REVIEW_MAX_NOTE_LENGTH,
  HOMEWORK_REVIEW_STATUSES,
  homeworkReviewStatusLabel,
  normalizeHomeworkReviewStatus,
  sanitizeHomeworkReviewNote,
  summarizeAssignmentReviews
} from '../../../shared/assignment-reviews.mjs';
import { normalizeSearchText, sortStudentsRoster } from '../attendance/attendance-workspace.mjs';

function hwEl(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'class') {
      node.className = v;
    } else if (k === 'text') {
      node.textContent = v;
    } else if (k === 'hidden' || k === 'disabled' || k === 'checked' || k === 'readOnly' || k === 'required') {
      node[k] = Boolean(v);
    } else if (k === 'value') {
      node.value = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(child);
    }
  }
  return node;
}

function hwSvgIcon(name, size = 16) {
  const paths = {
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22 6 12 13 2 6"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'
  };
  const body = paths[name];
  if (!body) return null;
  const wrap = document.createElement('span');
  wrap.className = 'icon-wrap';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return wrap;
}

export function formatHomeworkTimestamp(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num <= 0) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(num));
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.hour}:${map.minute} ${map.day}/${map.month}/${map.year}`;
  } catch {
    return '';
  }
}

export function openNotifyAssignmentModal({
  modal,
  closeModal,
  api,
  status,
  classId,
  assignment,
  session = null,
  studentCount = 0,
  onNotified = null
}) {
  if (!assignment?.id || !classId) return;

  const sessionLabel = session?.sessionNumber
    ? `Buổi ${session.sessionNumber}${session.lessonName ? `: ${session.lessonName}` : ''}`
    : '';
  const prevNotified = assignment.notified_at ? formatHomeworkTimestamp(assignment.notified_at) : '';
  const cleanInstr = String(assignment.cleanInstructions || '').trim();

  const errNode = hwEl('p', { class: 'form-error', role: 'alert', tabIndex: -1, hidden: true });
  const statusNode = hwEl('p', { class: 'meta hw-notify-progress', role: 'status', 'aria-live': 'polite', hidden: true });

  const infoBox = hwEl(
    'div',
    { class: 'notice session-modal-banner' },
    hwEl('strong', { text: assignment.title || 'Bài tập về nhà' }),
    sessionLabel ? hwEl('p', { class: 'meta', text: sessionLabel }) : null,
    cleanInstr
      ? hwEl('p', {
          class: 'meta hw-notify-instr-preview',
          text: cleanInstr.length > 220 ? `${cleanInstr.slice(0, 220)}…` : cleanInstr
        })
      : null
  );

  const scopeNote = hwEl(
    'p',
    { class: 'hw-notify-scope-desc' },
    studentCount > 0
      ? `Gửi email thông báo tới ${studentCount} học sinh và phụ huynh liên kết của lớp (kèm yêu cầu và tên tệp đính kèm).`
      : 'Gửi email thông báo tới học sinh và phụ huynh liên kết của lớp.'
  );

  const prevNote = prevNotified
    ? hwEl('p', {
        class: 'meta hw-notify-prev-note',
        text: `Gửi gần nhất: ${prevNotified}. Có thể gửi lại nếu vừa sửa đề hoặc ghi chú.`
      })
    : null;

  const sendFullLabel = prevNotified ? 'Gửi lại email thông báo' : 'Gửi email thông báo';
  const sendBtn = hwEl(
    'button',
    {
      type: 'button',
      class: 'primary',
      'aria-label': sendFullLabel,
      onclick: async () => {
        errNode.hidden = true;
        sendBtn.disabled = true;
        statusNode.textContent = 'Đang gửi email thông báo tới học sinh và phụ huynh…';
        statusNode.hidden = false;
        try {
          const res = await api(`/api/classes/${classId}/assignments/${assignment.id}/notify`, {
            method: 'POST',
            body: {},
            timeoutMs: 60000
          });
          closeModal?.();
          if (res?.notificationStatus === 'no_recipients') {
            status?.('Lớp học chưa có học sinh hoặc phụ huynh đang hoạt động có email để gửi.', true);
          } else if (res?.notificationStatus === 'not_configured') {
            status?.('Dịch vụ gửi email chưa được cấu hình trên máy chủ.', true);
          } else if (res?.sent > 0) {
            status?.(
              `Đã gửi ${res.sent}/${res.total} email thông báo bài tập tới học sinh & phụ huynh.`,
              res.sent < res.total,
              res.sent === res.total ? 'success' : 'warning'
            );
          } else {
            status?.('Chưa gửi được email thông báo. Vui lòng thử lại sau.', true);
          }
          if (typeof onNotified === 'function') await onNotified(res);
        } catch (err) {
          errNode.textContent = err?.message || 'Không thể gửi email thông báo lúc này.';
          errNode.hidden = false;
          errNode.focus();
        } finally {
          sendBtn.disabled = false;
          statusNode.hidden = true;
        }
      }
    },
    hwSvgIcon('mail', 16),
    hwEl('span', { text: sendFullLabel })
  );

  const body = hwEl(
    'div',
    { class: 'hw-notify-modal-body' },
    errNode,
    infoBox,
    scopeNote,
    prevNote,
    statusNode,
    hwEl('div', { class: 'hw-notify-modal-actions' }, sendBtn)
  );

  modal('Gửi email thông báo bài tập', body);
}

export function renderStaffAssignmentReviewBoard({
  container,
  assignment,
  classId,
  students = [],
  initialReviews = [],
  api,
  status,
  modal,
  closeModal,
  onReviewsUpdated = null
}) {
  if (!container || !assignment?.id) return;

  const sortedStudents = sortStudentsRoster(students);
  const savedMap = new Map();
  const draftMap = new Map();

  const seedFromReviews = (reviews = []) => {
    savedMap.clear();
    for (const r of reviews) {
      if (!r?.student_uid || r.assignment_id !== assignment.id) continue;
      savedMap.set(r.student_uid, {
        ...r,
        completion_status: normalizeHomeworkReviewStatus(r.completion_status),
        note: sanitizeHomeworkReviewNote(r.note || '')
      });
    }
    for (const st of sortedStudents) {
      const saved = savedMap.get(st.uid);
      draftMap.set(st.uid, {
        completion_status: saved?.completion_status || null,
        note: saved?.note || ''
      });
    }
  };
  seedFromReviews(initialReviews);

  let activeFilter = 'all';
  let searchQuery = '';
  let isBusy = false;

  const root = hwEl('section', {
    class: 'hw-review-workspace',
    'aria-label': 'Kiểm tra và nhận xét bài tập theo học sinh'
  });

  const headBlock = hwEl(
    'div',
    { class: 'hw-review-head' },
    hwEl('h4', { class: 'hw-review-title', text: 'Kiểm tra & nhận xét bài tập từng học sinh' }),
    hwEl('p', {
      class: 'hw-review-subtitle',
      text: 'Chọn mức hoàn thành, thêm nhận xét nếu cần rồi lưu hoặc gửi email tới từng học sinh.'
    })
  );

  const summaryHost = hwEl('div', { class: 'hw-review-summary' });
  const toolbarHost = hwEl('div', { class: 'hw-review-toolbar' });
  const listHost = hwEl('div', { class: 'hw-review-list' });
  const liveStatus = hwEl('p', { class: 'hw-review-live-status', role: 'status', 'aria-live': 'polite' });
  const errBanner = hwEl('p', { class: 'form-error', role: 'alert', tabIndex: -1, hidden: true });

  const searchInput = hwEl('input', {
    type: 'search',
    class: 'hw-review-search-input',
    placeholder: 'Tìm tên, mã HS…',
    'aria-label': 'Tìm học sinh trong danh sách nhận xét'
  });

  const filterSelect = hwEl('select', {
    class: 'hw-review-filter-select',
    'aria-label': 'Lọc học sinh theo kết quả bài tập'
  });
  for (const [key, label] of [
    ['all', 'Tất cả'],
    ['unreviewed', 'Chưa chấm'],
    ['complete', 'Đủ bài'],
    ['incomplete', 'Thiếu bài'],
    ['not_done', 'Chưa làm']
  ]) {
    filterSelect.append(hwEl('option', { value: key, text: label, selected: key === activeFilter }));
  }
  filterSelect.addEventListener('change', () => {
    activeFilter = filterSelect.value || 'all';
    renderStudentRows();
  });
  const filterSlot = hwEl('div', { class: 'hw-review-filter-slot' }, filterSelect);

  const quickCompleteBtn = hwEl('button', {
    type: 'button',
    class: 'hw-quick-complete-btn',
    text: 'Đủ bài cho HS chưa chấm'
  });

  const saveOnlyBtn = hwEl('button', {
    type: 'button',
    class: 'hw-review-save-btn',
    text: 'Lưu kết quả'
  });

  const saveAndSendBtn = hwEl(
    'button',
    {
      type: 'button',
      class: 'primary hw-review-send-btn',
      'aria-label': 'Lưu và gửi email nhận xét'
    },
    hwSvgIcon('send', 15),
    hwEl('span', { class: 'mc-label-full', text: 'Lưu & gửi email nhận xét' }),
    hwEl('span', { class: 'mc-label-short', 'aria-hidden': 'true', text: 'Lưu & gửi mail' })
  );

  const actionsFooter = hwEl(
    'div',
    { class: 'hw-review-actions-bar' },
    liveStatus,
    hwEl('div', { class: 'hw-review-action-buttons' }, saveOnlyBtn, saveAndSendBtn)
  );

  function computeDraftStats() {
    const draftList = [];
    let dirtyCount = 0;
    let unsentCount = 0;
    for (const st of sortedStudents) {
      const draft = draftMap.get(st.uid) || { completion_status: null, note: '' };
      const saved = savedMap.get(st.uid) || null;
      if (draft.completion_status) {
        draftList.push({
          student_uid: st.uid,
          completion_status: draft.completion_status,
          note: sanitizeHomeworkReviewNote(draft.note),
          updated_at: saved?.updated_at || 0,
          notified_at: saved?.notified_at || null
        });
        const isDirty = !saved || saved.completion_status !== draft.completion_status || saved.note !== sanitizeHomeworkReviewNote(draft.note);
        if (isDirty) dirtyCount++;
        const needsMail = isDirty || !saved?.notified_at || Number(saved.notified_at) < Number(saved.updated_at || 0);
        if (needsMail) unsentCount++;
      }
    }
    const summary = summarizeAssignmentReviews(draftList, sortedStudents.length);
    return { summary, dirtyCount, unsentCount };
  }

  function refreshSummaryAndButtons() {
    const { summary, dirtyCount, unsentCount } = computeDraftStats();
    const parts = [
      ['Đã chấm', `${summary.reviewedCount}/${summary.totalStudents}`, 'is-reviewed'],
      ['Đủ bài', String(summary.completeCount), 'is-complete'],
      ['Thiếu bài', String(summary.incompleteCount), 'is-incomplete'],
      ['Chưa làm', String(summary.notDoneCount), 'is-not-done']
    ];
    if (summary.reviewedCount > 0 && unsentCount > 0) {
      parts.push(['Chờ gửi mail', String(unsentCount), 'is-pending-mail']);
    }
    summaryHost.replaceChildren(
      ...parts.map(([label, value, modClass]) =>
        hwEl(
          'span',
          { class: `hw-review-summary-item ${modClass}` },
          hwEl('span', { class: 'hw-review-summary-label', text: label }),
          hwEl('strong', { class: 'hw-review-summary-value', text: value })
        )
      )
    );

    filterSelect.disabled = isBusy;
    quickCompleteBtn.disabled = isBusy || summary.unreviewedCount === 0;
    saveOnlyBtn.disabled = isBusy || summary.reviewedCount === 0;
    saveAndSendBtn.disabled = isBusy || summary.reviewedCount === 0;

    if (isBusy) return;
    if (dirtyCount > 0) {
      liveStatus.textContent = `Có ${dirtyCount} thay đổi chưa lưu.`;
    } else if (summary.reviewedCount > 0 && unsentCount > 0) {
      liveStatus.textContent = `Đã lưu. Còn ${unsentCount} học sinh chưa gửi email cập nhật mới nhất.`;
    } else if (summary.reviewedCount > 0) {
      liveStatus.textContent = `Đã lưu và gửi email nhận xét cho ${summary.notifiedCount}/${summary.reviewedCount} học sinh đã chấm.`;
    } else {
      liveStatus.textContent = sortedStudents.length
        ? 'Chọn trạng thái bài tập cho từng học sinh sau buổi học.'
        : 'Lớp hiện chưa có học sinh nào.';
    }
  }

  function buildStudentRow(st) {
    const draft = draftMap.get(st.uid) || { completion_status: null, note: '' };
    const saved = savedMap.get(st.uid) || null;
    const cleanDraftNote = sanitizeHomeworkReviewNote(draft.note);
    const isDirty = Boolean(
      draft.completion_status &&
      (!saved || saved.completion_status !== draft.completion_status || saved.note !== cleanDraftNote)
    );

    let stateText = 'Chưa kiểm tra';
    let stateClass = 'is-unreviewed';
    if (isDirty) {
      stateText = 'Chưa lưu';
      stateClass = 'is-dirty';
    } else if (saved) {
      if (saved.notified_at && Number(saved.notified_at) >= Number(saved.updated_at || 0)) {
        stateText = `Đã gửi mail · ${formatHomeworkTimestamp(saved.notified_at)}`;
        stateClass = 'is-emailed';
      } else {
        stateText = 'Đã lưu · chờ gửi mail';
        stateClass = 'is-saved-pending';
      }
    }

    const rowStateNode = hwEl('span', { class: `hw-review-mail-state ${stateClass}`, text: stateText });
    const rowEl = hwEl('div', { class: `hw-review-row${draft.completion_status ? ` is-status-${draft.completion_status}` : ''}` });

    const statusBtns = [];
    const updateRowStateDisplay = () => {
      const curDraft = draftMap.get(st.uid) || { completion_status: null, note: '' };
      const curNote = sanitizeHomeworkReviewNote(curDraft.note);
      const dirtyNow = Boolean(
        curDraft.completion_status &&
        (!saved || saved.completion_status !== curDraft.completion_status || saved.note !== curNote)
      );
      rowEl.className = `hw-review-row${curDraft.completion_status ? ` is-status-${curDraft.completion_status}` : ''}`;
      if (dirtyNow) {
        rowStateNode.textContent = 'Chưa lưu';
        rowStateNode.className = 'hw-review-mail-state is-dirty';
      } else if (saved) {
        if (saved.notified_at && Number(saved.notified_at) >= Number(saved.updated_at || 0)) {
          rowStateNode.textContent = `Đã gửi mail · ${formatHomeworkTimestamp(saved.notified_at)}`;
          rowStateNode.className = 'hw-review-mail-state is-emailed';
        } else {
          rowStateNode.textContent = 'Đã lưu · chờ gửi mail';
          rowStateNode.className = 'hw-review-mail-state is-saved-pending';
        }
      } else {
        rowStateNode.textContent = 'Chưa kiểm tra';
        rowStateNode.className = 'hw-review-mail-state is-unreviewed';
      }
      for (const b of statusBtns) {
        const active = curDraft.completion_status === b.dataset.statusKey;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-checked', String(active));
      }
    };

    const statusGroup = hwEl('div', {
      class: 'hw-status-group',
      role: 'radiogroup',
      'aria-label': `Mức độ hoàn thành bài tập của ${st.name || 'học sinh'}`
    });

    for (const def of HOMEWORK_REVIEW_STATUSES) {
      const isAct = draft.completion_status === def.key;
      const btnNode = hwEl('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': String(isAct),
        class: `hw-status-btn is-${def.tone}${isAct ? ' is-active' : ''}`,
        text: def.label,
        disabled: isBusy,
        onclick: () => {
          if (isBusy) return;
          errBanner.hidden = true;
          const cur = draftMap.get(st.uid) || { completion_status: null, note: '' };
          if (cur.completion_status === def.key && !saved) {
            cur.completion_status = null;
          } else {
            cur.completion_status = def.key;
          }
          draftMap.set(st.uid, cur);
          updateRowStateDisplay();
          refreshSummaryAndButtons();
        }
      });
      btnNode.dataset.statusKey = def.key;
      statusBtns.push(btnNode);
      statusGroup.append(btnNode);
    }

    const noteInputId = `hw-note-${assignment.id}-${st.uid}`.replace(/[^A-Za-z0-9_-]/g, '-');
    const noteInput = hwEl('input', {
      id: noteInputId,
      type: 'text',
      class: 'hw-review-note-input',
      maxLength: HOMEWORK_REVIEW_MAX_NOTE_LENGTH,
      value: draft.note,
      readOnly: isBusy,
      placeholder: 'Nhận xét / ghi chú gửi riêng phụ huynh & học sinh…'
    });
    noteInput.addEventListener('input', () => {
      const cur = draftMap.get(st.uid) || { completion_status: null, note: '' };
      cur.note = noteInput.value;
      draftMap.set(st.uid, cur);
      updateRowStateDisplay();
      refreshSummaryAndButtons();
    });

    const studentHead = hwEl(
      'div',
      { class: 'hw-review-student-head' },
      hwEl(
        'div',
        { class: 'hw-review-student-identity' },
        hwEl('strong', { class: 'hw-review-student-name', text: st.name || st.display_name || st.uid }),
        st.student_code ? hwEl('span', { class: 'hw-review-student-code', text: st.student_code }) : null
      ),
      rowStateNode
    );

    const controlsBlock = hwEl(
      'div',
      { class: 'hw-review-controls' },
      statusGroup,
      hwEl('label', { class: 'sr-only', for: noteInputId, text: `Nhận xét bài tập cho ${st.name || 'học sinh'}` }),
      noteInput
    );

    rowEl.append(studentHead, controlsBlock);
    return rowEl;
  }

  function renderStudentRows() {
    if (!sortedStudents.length) {
      listHost.replaceChildren(
        hwEl('p', { class: 'meta hw-review-empty', text: 'Lớp học hiện chưa có học sinh nào để kiểm tra bài tập.' })
      );
      return;
    }

    const normQ = normalizeSearchText(searchQuery);
    const filtered = sortedStudents.filter(st => {
      const draft = draftMap.get(st.uid) || { completion_status: null, note: '' };
      if (activeFilter === 'unreviewed' && draft.completion_status) return false;
      if (['complete', 'incomplete', 'not_done'].includes(activeFilter) && draft.completion_status !== activeFilter) {
        return false;
      }
      if (!normQ) return true;
      const hay = normalizeSearchText(`${st.name || ''} ${st.student_code || ''}`);
      return hay.includes(normQ);
    });

    if (!filtered.length) {
      listHost.replaceChildren(
        hwEl('p', { class: 'meta hw-review-empty', text: 'Không có học sinh nào khớp bộ lọc hiện tại.' })
      );
      return;
    }

    listHost.replaceChildren(...filtered.map(buildStudentRow));
  }

  async function submitReviews({ sendMail = false, mailScope = 'unsent' } = {}) {
    if (isBusy) return;
    errBanner.hidden = true;

    const payloadItems = [];
    for (const st of sortedStudents) {
      const draft = draftMap.get(st.uid);
      if (!draft?.completion_status) continue;
      payloadItems.push({
        studentUid: st.uid,
        status: draft.completion_status,
        note: sanitizeHomeworkReviewNote(draft.note)
      });
    }

    if (!payloadItems.length) {
      errBanner.textContent = 'Vui lòng đánh giá ít nhất 1 học sinh (Đủ bài, Thiếu bài hoặc Chưa làm) trước khi lưu.';
      errBanner.hidden = false;
      errBanner.focus();
      return;
    }

    isBusy = true;
    quickCompleteBtn.disabled = true;
    saveOnlyBtn.disabled = true;
    saveAndSendBtn.disabled = true;
    searchInput.disabled = true;
    renderStudentRows();
    liveStatus.textContent = sendMail
      ? 'Đang lưu kết quả và gửi email nhận xét riêng tới từng học sinh & phụ huynh…'
      : 'Đang lưu kết quả kiểm tra bài tập…';

    try {
      const res = await api(`/api/classes/${classId}/assignments/${assignment.id}/reviews`, {
        method: 'POST',
        body: { reviews: payloadItems, sendMail, mailScope },
        timeoutMs: sendMail ? 60000 : 25000
      });

      if (Array.isArray(res?.reviews)) {
        seedFromReviews(res.reviews);
      }

      if (sendMail && res?.mail) {
        const mail = res.mail;
        if (mail.status === 'no_recipients') {
          status?.('Đã lưu kết quả. Không tìm thấy email phụ huynh hoặc học sinh đang hoạt động cần gửi.', false, 'success');
        } else if (mail.status === 'not_configured') {
          status?.('Đã lưu kết quả, nhưng dịch vụ gửi email chưa được cấu hình trên máy chủ.', true);
        } else if (mail.sent > 0) {
          status?.(
            `Đã lưu kết quả và gửi ${mail.sent}/${mail.total} email nhận xét cá nhân hóa tới phụ huynh & học sinh.`,
            mail.sent < mail.total,
            mail.sent === mail.total ? 'success' : 'warning'
          );
        } else {
          status?.('Đã lưu kết quả nhưng chưa gửi được email. Vui lòng thử lại.', true);
        }
      } else {
        status?.('Đã lưu kết quả kiểm tra và nhận xét bài tập.', false, 'success');
      }

      if (typeof onReviewsUpdated === 'function') {
        await onReviewsUpdated(res?.reviews || [...savedMap.values()]);
      }
    } catch (err) {
      errBanner.textContent = err?.message || 'Không thể lưu kết quả bài tập. Vui lòng thử lại.';
      errBanner.hidden = false;
      errBanner.focus();
    } finally {
      isBusy = false;
      searchInput.disabled = false;
      renderStudentRows();
      refreshSummaryAndButtons();
    }
  }

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderStudentRows();
  });

  quickCompleteBtn.addEventListener('click', () => {
    if (isBusy) return;
    errBanner.hidden = true;
    for (const st of sortedStudents) {
      const cur = draftMap.get(st.uid) || { completion_status: null, note: '' };
      if (!cur.completion_status) {
        cur.completion_status = 'complete';
        draftMap.set(st.uid, cur);
      }
    }
    renderStudentRows();
    refreshSummaryAndButtons();
  });

  saveOnlyBtn.addEventListener('click', () => submitReviews({ sendMail: false }));

  saveAndSendBtn.addEventListener('click', () => {
    const { summary, unsentCount } = computeDraftStats();
    if (summary.reviewedCount === 0) {
      submitReviews({ sendMail: true, mailScope: 'unsent' });
      return;
    }
    if (unsentCount > 0) {
      submitReviews({ sendMail: true, mailScope: 'unsent' });
      return;
    }
    const confirmSend = hwEl('button', {
      type: 'button',
      class: 'primary',
      text: `Gửi lại email (${summary.reviewedCount} HS)`,
      onclick: async () => {
        closeModal?.();
        await submitReviews({ sendMail: true, mailScope: 'all' });
      }
    });
    modal(
      'Gửi lại email nhận xét bài tập',
      hwEl(
        'div',
        { class: 'hw-notify-modal-body' },
        hwEl('p', {
          text: `Cả ${summary.reviewedCount} học sinh đã chấm đều đã nhận email với nội dung này. Bạn có muốn gửi lại cho tất cả?`
        }),
        hwEl('div', { class: 'hw-notify-modal-actions' }, confirmSend)
      )
    );
  });

  toolbarHost.append(
    hwEl('label', { class: 'hw-review-search-box' }, hwSvgIcon('search', 16), searchInput),
    filterSlot,
    quickCompleteBtn
  );

  renderStudentRows();
  refreshSummaryAndButtons();

  root.append(headBlock, errBanner, summaryHost, toolbarHost, listHost, actionsFooter);
  container.append(root);
}

export function renderLearnerAssignmentReviewPanel({
  container,
  assignment,
  reviews = [],
  viewRole = 'student',
  people = [],
  me = null
}) {
  if (!container || !assignment?.id) return;

  const matching = (Array.isArray(reviews) ? reviews : []).filter(
    r => r && r.assignment_id === assignment.id && normalizeHomeworkReviewStatus(r.completion_status)
  );

  if (!matching.length) {
    container.append(
      hwEl(
        'div',
        { class: 'hw-learner-review-card is-pending' },
        hwEl(
          'div',
          { class: 'hw-learner-review-head' },
          hwEl('span', { class: 'hw-learner-status-icon', 'aria-hidden': 'true' }, hwSvgIcon('clock', 18)),
          hwEl(
            'div',
            { class: 'hw-learner-review-titles' },
            hwEl('strong', { class: 'hw-learner-review-status', text: 'Chưa có kết quả kiểm tra bài tập' }),
            hwEl('p', {
              class: 'hw-learner-review-desc',
              text: 'Không nộp bài trực tuyến. Em làm vào vở hoặc phiếu để Thầy/Cô kiểm tra và gửi nhận xét sau buổi.'
            })
          )
        )
      )
    );
    return;
  }

  for (const rev of matching) {
    const statusKey = normalizeHomeworkReviewStatus(rev.completion_status);
    const statusLabel = homeworkReviewStatusLabel(statusKey);
    const updatedLabel = rev.updated_at ? formatHomeworkTimestamp(rev.updated_at) : '';
    const studentName = people.find(p => p.uid === rev.student_uid)?.display_name
      || (rev.student_uid === me?.uid ? me?.display_name : '')
      || 'Học sinh';
    const showStudentName = viewRole === 'parent' || matching.length > 1;

    const defaultSummaryText =
      statusKey === 'complete'
        ? 'Em đã hoàn thành đầy đủ bài tập được giao.'
        : statusKey === 'incomplete'
          ? 'Em đã làm bài nhưng còn thiếu một số phần, cần hoàn thiện bổ sung.'
          : 'Em chưa hoàn thành bài tập được giao.';

    container.append(
      hwEl(
        'div',
        { class: `hw-learner-review-card is-${statusKey}` },
        hwEl(
          'div',
          { class: 'hw-learner-review-head' },
          hwEl('span', { class: 'hw-learner-status-icon', 'aria-hidden': 'true' }, hwSvgIcon(statusKey === 'complete' ? 'check' : 'clock', 18)),
          hwEl(
            'div',
            { class: 'hw-learner-review-titles' },
            showStudentName ? hwEl('span', { class: 'hw-learner-child-name', text: `Học sinh: ${studentName}` }) : null,
            hwEl(
              'div',
              { class: 'hw-learner-status-line' },
              hwEl('strong', { class: 'hw-learner-review-status', text: `Kết quả bài tập: ${statusLabel}` }),
              updatedLabel ? hwEl('span', { class: 'meta', text: `Cập nhật: ${updatedLabel}` }) : null
            )
          )
        ),
        rev.note
          ? hwEl(
              'div',
              { class: 'hw-learner-review-note' },
              hwEl('span', { class: 'hw-learner-note-label', text: 'Nhận xét của Thầy/Cô' }),
              hwEl('p', { class: 'hw-learner-note-text', text: rev.note })
            )
          : hwEl('p', { class: 'hw-learner-review-desc', text: defaultSummaryText })
      )
    );
  }
}
