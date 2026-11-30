// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Dashboard Điều hành Hệ thống (chỉ dành cho Quản trị viên).
import { isDevToolsBlocked, onDevToolsBlockChange } from '../../app/devtools-guard.mjs';

const ROLE_LABELS = {
  admin: 'Quản trị viên',
  teacher: 'Giáo viên',
  assistant: 'Trợ giảng',
  student: 'Học sinh',
  parent: 'Phụ huynh',
  pending: 'Chờ duyệt',
  unknown: 'Khác'
};

function formatDurationSecondsShort(sec) {
  if (!Number.isFinite(Number(sec)) || Number(sec) <= 0) return '—';
  const total = Math.max(1, Math.round(Number(sec)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p`;
  if (m > 0) return `${m}p ${String(s).padStart(2, '0')}s`;
  return `${s} giây`;
}

const DEVICE_LABELS = {
  desktop: 'Máy tính',
  tablet: 'Máy tính bảng',
  mobile: 'Điện thoại',
  unknown: 'Không rõ'
};

const SIGNAL_META = {
  excellent: { label: 'Rất tốt', bars: 4, tone: 'excellent' },
  good: { label: 'Tốt', bars: 3, tone: 'good' },
  fair: { label: 'Trung bình', bars: 2, tone: 'fair' },
  poor: { label: 'Kém', bars: 1, tone: 'poor' },
  unknown: { label: 'Chưa đo', bars: 0, tone: 'unknown' }
};

const CATEGORY_LABELS = {
  auth: 'Đăng nhập / Bảo mật',
  admin: 'Quản trị hệ thống',
  class: 'Lớp học & Niên khóa',
  attendance: 'Điểm danh',
  notice: 'Thông báo',
  lesson: 'Bài giảng & Học liệu',
  assignment: 'Bài tập về nhà',
  practice: 'Phòng luyện đề',
  forum: 'Diễn đàn lớp',
  enrollment: 'Hồ sơ ghi danh',
  system: 'Tác vụ kỹ thuật'
};

const OUTCOME_LABELS = {
  success: 'Thành công',
  denied: 'Bị chặn',
  error: 'Lỗi'
};

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'class') {
      node.className = v;
    } else if (k === 'text') {
      node.textContent = v;
    } else if (k in node && k !== 'list') {
      node[k] = v;
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }
  return node;
}

function createSignalBarsSvg(bars) {
  const wrap = h('span', { class: 'ops-signal-bars', 'aria-hidden': 'true' });
  const heights = [5, 9, 13, 17];
  const rects = heights
    .map((height, idx) => {
      const x = idx * 5 + 1;
      const y = 18 - height;
      const active = idx < bars ? ' is-on' : ' is-off';
      return `<rect class="ops-signal-bar${active}" x="${x}" y="${y}" width="3.5" height="${height}" rx="1"/>`;
    })
    .join('');
  wrap.innerHTML = `<svg viewBox="0 0 21 19" width="21" height="19" aria-hidden="true">${rects}</svg>`;
  return wrap;
}

function formatTimeHms(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function formatDateDmy(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function formatRelativeAgo(ts, now = Date.now()) {
  if (!ts) return '—';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return 'Vừa xong';
  if (diffSec < 60) return `${diffSec} giây trước`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  return `${Math.floor(diffHour / 24)} ngày trước`;
}

function describeRouteLabel(path) {
  const clean = String(path || '/').split('?')[0];
  if (clean === '/operations') return 'Điều hành hệ thống';
  if (clean === '/' || clean === '/overview') return 'Tổng quan';
  if (clean === '/class') return 'Danh sách lớp học';
  if (clean.startsWith('/class/')) {
    const parts = clean.split('/').filter(Boolean);
    const seg = parts[2] || '';
    const map = {
      notifications: 'Thông báo lớp',
      materials: 'Bài giảng',
      assignments: 'Bài tập',
      practice: 'Phòng luyện lớp',
      attendance: 'Điểm danh',
      forum: 'Diễn đàn'
    };
    return `${parts[1] || 'Lớp'} · ${map[seg] || 'Vào lớp'}`;
  }
  if (clean.startsWith('/practice')) return 'Phòng luyện đề';
  if (clean.startsWith('/admin/enrollments') || clean === '/enrollments') return 'Duyệt hồ sơ vào lớp';
  if (clean.startsWith('/admin/staff')) return 'Yêu cầu giáo viên / trợ giảng';
  if (clean.startsWith('/admin')) return 'Quản trị hệ thống';
  if (clean.startsWith('/archive')) return 'Kho lưu trữ';
  if (clean.startsWith('/settings')) return 'Tài khoản cá nhân';
  return clean;
}

function csvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

export async function renderOperationsWorkspace({
  root,
  api,
  icon,
  btn,
  fmt,
  friendly,
  status,
  modal,
  onNavigate = () => {}
}) {
  if (!root) return { dispose: () => {} };
  root.replaceChildren();

  let disposed = false;
  let autoRefresh = true;
  let refreshTimer = null;
  let logSearchDebounce = null;
  let loading = false;
  let dashboardData = null;

  const uiState = {
    presenceWindow: 'recent', // 'online' | 'recent' | 'all'
    presenceRole: 'all',
    presenceSearch: '',
    logCategory: 'operations',
    logOutcome: 'all',
    logHours: '24',
    logSearch: '',
    logOffset: 0,
    logLimit: 25
  };

  function createActionButton(label, onClick, { iconName = null, primary = false } = {}) {
    const button = h('button', {
      type: 'button',
      class: `ops-action-btn${primary ? ' is-primary' : ''}`,
      onclick: async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
          await onClick();
        } finally {
          if (button.isConnected) button.disabled = false;
        }
      }
    });
    if (iconName) {
      const ic = icon(iconName);
      if (ic) button.append(ic);
    }
    button.append(h('span', { text: label }));
    return button;
  }

  function createSearchBox({ placeholder, ariaLabel, onInput }) {
    const input = h('input', {
      type: 'search',
      class: 'ops-search-input',
      placeholder,
      'aria-label': ariaLabel,
      oninput: onInput
    });
    const iconEl = h('span', { class: 'ops-search-icon', 'aria-hidden': 'true' }, icon('search'));
    const box = h('div', { class: 'ops-search-box' }, iconEl, input);
    return { box, input };
  }

  function createPanelHead({ iconName, title, badgeEl = null, rightEl = null }) {
    return h(
      'div',
      { class: 'ops-panel-head' },
      h(
        'div',
        { class: 'ops-panel-title-wrap' },
        h('span', { class: 'ops-panel-icon', 'aria-hidden': 'true' }, icon(iconName)),
        h('h2', { text: title }),
        badgeEl
      ),
      rightEl
    );
  }

  const pageShell = h('div', { class: 'ops-console-root' });
  const liveDot = h('span', { class: 'ops-live-dot', 'aria-hidden': 'true' });
  const liveLabel = h('span', { class: 'ops-live-label', text: 'Đang đồng bộ…' });
  const livePill = h('span', { class: 'ops-live-pill' }, liveDot, liveLabel);
  const updatedAtEl = h('span', { text: 'Chưa đồng bộ' });

  const autoBtn = h(
    'button',
    {
      type: 'button',
      class: 'ops-hero-pill-btn is-active',
      'aria-pressed': 'true',
      onclick: () => {
        autoRefresh = !autoRefresh;
        syncLiveHeader();
        if (autoRefresh && !document.hidden) {
          scheduleAutoRefresh();
        } else {
          clearAutoRefresh();
        }
      }
    },
    h('span', { class: 'ops-auto-dot', 'aria-hidden': 'true' }),
    h('span', { text: 'Tự động 15s' })
  );

  const refreshBtn = h(
    'button',
    {
      type: 'button',
      class: 'ops-hero-pill-btn is-refresh',
      'aria-label': 'Làm mới dữ liệu điều hành',
      onclick: () => refreshCurrentWorkspace({ manual: true })
    },
    icon('refresh'),
    h('span', { text: 'Làm mới' })
  );

  const heroHeader = h(
    'section',
    { class: 'welcome-card ops-console-hero', 'aria-label': 'Thông tin điều hành hệ thống' },
    h(
      'div',
      { class: 'ops-hero-main' },
      h(
        'div',
        { class: 'ops-hero-meta' },
        livePill,
        h('span', { class: 'overview-date-chip' }, icon('clock'), updatedAtEl)
      ),
      h('h1', { text: 'Điều hành hệ thống' }),
      h('p', {
        class: 'ops-hero-summary',
        text: 'Theo dõi truy cập thời gian thực, chất lượng đường truyền, hạ tầng hệ thống và nhật ký kỹ thuật.'
      })
    ),
    h('div', { class: 'ops-hero-actions' }, autoBtn, refreshBtn)
  );

  const errorHost = h('div', { class: 'ops-console-error-host' });
  const kpiHost = h('section', { class: 'ops-console-kpi-grid', 'aria-label': 'Chỉ số điều hành thời gian thực' });
  const presenceHost = h('section', { class: 'ops-console-presence-panel', 'aria-label': 'Tài khoản đang truy cập' });
  const quotasHost = h('section', { class: 'ops-console-quotas-panel', 'aria-label': 'Hạn mức và tài nguyên hạ tầng' });
  const insightsHost = h('section', { class: 'ops-console-insights-grid', 'aria-label': 'Đường truyền và điều hành kỹ thuật' });
  const logsHost = h('section', { class: 'ops-console-logs-panel', 'aria-label': 'Bảng ghi log thao tác hệ thống' });

  pageShell.append(heroHeader, errorHost, kpiHost, presenceHost, quotasHost, insightsHost, logsHost);
  root.append(pageShell);

  function syncLiveHeader() {
    autoBtn.classList.toggle('is-active', autoRefresh);
    autoBtn.setAttribute('aria-pressed', String(autoRefresh));
    livePill.classList.remove('is-paused', 'is-stale');
    if (loading) {
      liveLabel.textContent = 'Đang đồng bộ…';
    } else if (!autoRefresh) {
      livePill.classList.add('is-paused');
      liveLabel.textContent = 'Đã tạm dừng';
    } else {
      const age = dashboardData?.generatedAt ? Date.now() - dashboardData.generatedAt : 0;
      if (age > 45000) {
        livePill.classList.add('is-stale');
        liveLabel.textContent = 'Dữ liệu cũ';
      } else {
        liveLabel.textContent = 'Trực tiếp';
      }
    }
    if (dashboardData?.generatedAt) {
      updatedAtEl.textContent = `Cập nhật lúc ${formatTimeHms(dashboardData.generatedAt)}`;
    }
  }

  function clearAutoRefresh() {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  function scheduleAutoRefresh() {
    clearAutoRefresh();
    if (!autoRefresh || disposed) return;
    refreshTimer = setInterval(() => {
      if (disposed || !autoRefresh || document.hidden || loading) return;
      refreshCurrentWorkspace({ silent: true });
    }, 15000);
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (document.hidden) {
      clearAutoRefresh();
      return;
    }
    if (autoRefresh) {
      scheduleAutoRefresh();
      refreshCurrentWorkspace({ silent: true });
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  const unsubscribeDevTools = onDevToolsBlockChange(blocked => {
    if (!blocked && !disposed && autoRefresh && !document.hidden) {
      refreshCurrentWorkspace({ silent: true });
    }
  });

  async function refreshCurrentWorkspace({ silent = false, manual = false, refreshQuotas = false } = {}) {
    await fetchDashboard({ silent, manual, refreshQuotas });
  }

  function buildDashboardQuery({ refreshQuotas = false } = {}) {
    const p = new URLSearchParams({
      category: uiState.logCategory,
      outcome: uiState.logOutcome,
      hours: uiState.logHours,
      limit: String(uiState.logLimit),
      offset: String(uiState.logOffset)
    });
    if (uiState.logSearch.trim()) p.set('search', uiState.logSearch.trim());
    if (refreshQuotas) p.set('refreshQuotas', '1');
    return p.toString();
  }

  async function fetchDashboard({ silent = false, manual = false, refreshQuotas = false } = {}) {
    if (disposed || loading || isDevToolsBlocked()) return;
    loading = true;
    refreshBtn.disabled = true;
    syncLiveHeader();
    if (!silent) errorHost.replaceChildren();
    try {
      const res = await api(`/api/admin/operations/dashboard?${buildDashboardQuery({ refreshQuotas })}`);
      if (disposed) return;
      dashboardData = res;
      errorHost.replaceChildren();
      renderAll();
      if (manual) {
        status(refreshQuotas ? 'Đã đo lại hạn mức tài nguyên.' : 'Đã cập nhật số liệu điều hành.', false, 'success');
      }
    } catch (err) {
      if (disposed) return;
      const msg = friendly(err);
      errorHost.replaceChildren(
        h(
          'div',
          { class: 'overview-panel overview-inline-error', role: 'alert' },
          h('p', { class: 'form-error', text: msg }),
          createActionButton('Thử lại', () => fetchDashboard({ manual: true }), { iconName: 'refresh' })
        )
      );
    } finally {
      loading = false;
      refreshBtn.disabled = false;
      syncLiveHeader();
    }
  }

  async function fetchLogsOnly() {
    if (disposed) return;
    try {
      const res = await api(`/api/admin/operations/logs?${buildDashboardQuery()}`);
      if (disposed) return;
      if (dashboardData) {
        dashboardData.audit = {
          ...(dashboardData.audit || {}),
          items: res.items || [],
          total: res.total || 0,
          limit: res.limit || uiState.logLimit,
          offset: res.offset || uiState.logOffset
        };
      }
      renderLogsSection();
    } catch (err) {
      status(friendly(err), true);
    }
  }

  function renderKpis() {
    const d = dashboardData;
    if (!d) {
      kpiHost.replaceChildren(
        ...Array.from({ length: 4 }, () =>
          h('article', { class: 'ops-console-kpi is-skeleton' }, h('span', { class: 'ops-kpi-label', text: 'Đang tải dữ liệu…' }))
        )
      );
      return;
    }

    const t = d.traffic || {};
    const sig = d.signal || {};
    const hl = d.health || {};
    const aStats = d.audit?.stats24h || {};

    const dominantQuality =
      sig.avgRttMs === null || sig.avgRttMs === undefined
        ? 'unknown'
        : sig.avgRttMs <= 180
          ? 'excellent'
          : sig.avgRttMs <= 450
            ? 'good'
            : sig.avgRttMs <= 900
              ? 'fair'
              : 'poor';
    const sigBadgeMeta = SIGNAL_META[dominantQuality] || SIGNAL_META.unknown;

    const card = ({ iconName, tone, label, value, badge, badgeTone, sub }) =>
      h(
        'article',
        { class: `ops-console-kpi is-${tone}` },
        h(
          'div',
          { class: 'ops-kpi-top' },
          h(
            'div',
            { class: 'ops-kpi-head' },
            h('span', { class: 'ops-kpi-icon', 'aria-hidden': 'true' }, icon(iconName)),
            h('span', { class: 'ops-kpi-label', text: label })
          ),
          badge ? h('span', { class: `ops-kpi-pill is-${badgeTone || 'neutral'}`, text: badge }) : null
        ),
        h(
          'div',
          { class: 'ops-kpi-value-row' },
          h('strong', { class: 'ops-kpi-value', text: value })
        ),
        h('p', { class: 'ops-kpi-sub', text: sub })
      );

    kpiHost.replaceChildren(
      card({
        iconName: 'users',
        tone: 'primary',
        label: 'Đang trực tuyến (2p)',
        value: `${t.onlineUsers2m ?? 0} tài khoản`,
        sub: `15 phút qua: ${t.recentUsers15m ?? 0} tài khoản · Còn hạn: ${t.activeSessionsTotal ?? 0} phiên`
      }),
      card({
        iconName: 'wifi',
        tone: 'signal',
        label: 'Đường truyền',
        value: sig.avgRttMs !== null && sig.avgRttMs !== undefined ? `${sig.avgRttMs} ms` : 'Chưa có mẫu',
        badge: sigBadgeMeta.label,
        badgeTone:
          dominantQuality === 'excellent' || dominantQuality === 'good'
            ? 'success'
            : dominantQuality === 'fair'
              ? 'warn'
              : dominantQuality === 'poor'
                ? 'error'
                : 'neutral',
        sub: `P95: ${sig.p95RttMs !== null && sig.p95RttMs !== undefined ? `${sig.p95RttMs} ms` : '—'} · Ổn định: ${sig.stabilityPct !== null && sig.stabilityPct !== undefined ? `${sig.stabilityPct}%` : '—'} · Lỗi: ${sig.totalClientErrors ?? 0}`
      }),
      card({
        iconName: 'database',
        tone: 'infra',
        label: 'Hạ tầng & Dữ liệu',
        value: hl.dbPingMs !== null && hl.dbPingMs !== undefined ? `${hl.dbPingMs} ms` : '—',
        badge: hl.database === 'ok' ? 'Sẵn sàng' : 'Gián đoạn',
        badgeTone: hl.database === 'ok' ? 'success' : 'error',
        sub: `Edge POP: ${hl.workerColo || 'Auto'} · Xử lý API TB: ${aStats.avgDurationMs !== null && aStats.avgDurationMs !== undefined ? `${aStats.avgDurationMs} ms` : '—'}`
      }),
      card({
        iconName: 'terminal',
        tone: 'audit',
        label: 'Nhật ký (24h)',
        value: `${aStats.operations24h ?? aStats.total24h ?? 0} thao tác`,
        badge: (aStats.errors24h || 0) > 0 ? `${aStats.errors24h} lỗi` : 'Ổn định',
        badgeTone: (aStats.errors24h || 0) > 0 ? 'error' : 'success',
        sub: `Đăng nhập: ${aStats.logins24h ?? 0} · Bị chặn: ${aStats.denied24h ?? 0} · Tổng: ${aStats.total24h ?? 0}`
      })
    );
  }

  function openRevokeSessionDialog(item) {
    const body = h(
      'div',
      { class: 'ops-revoke-dialog' },
      h('p', {
        text: `Bạn sắp thu hồi phiên truy cập của tài khoản ${item.name}${item.email ? ` (${item.email})` : ''}. Người dùng sẽ bị đăng xuất ngay lập tức ở lần gọi API kế tiếp.`
      }),
      h(
        'div',
        { class: 'actions' },
        btn(
          'Xác nhận thu hồi phiên',
          async () => {
            try {
              await api('/api/admin/operations/revoke-session', {
                method: 'POST',
                body: { sessionId: item.sessionId }
              });
              const dialog = document.getElementById('editor');
              if (dialog?.open) dialog.close();
              status(`Đã thu hồi phiên truy cập của ${item.name}.`, false, 'success');
              await fetchDashboard({ silent: true });
            } catch (err) {
              status(friendly(err), true);
            }
          },
          true
        ),
        btn('Hủy', () => {
          const dialog = document.getElementById('editor');
          if (dialog?.open) dialog.close();
        })
      )
    );
    modal('Thu hồi phiên truy cập', body);
  }

  let presenceElements = null;

  function ensurePresenceElements() {
    if (presenceElements) return presenceElements;

    const countPill = h('span', { class: 'overview-count-pill', text: '0' });
    const btnOnline = h('button', {
      type: 'button',
      class: 'ops-seg-btn',
      text: '2 phút (0)',
      onclick: () => {
        uiState.presenceWindow = 'online';
        renderPresenceSection();
      }
    });
    const btnRecent = h('button', {
      type: 'button',
      class: 'ops-seg-btn is-active',
      text: '15 phút (0)',
      onclick: () => {
        uiState.presenceWindow = 'recent';
        renderPresenceSection();
      }
    });
    const btnAll = h('button', {
      type: 'button',
      class: 'ops-seg-btn',
      text: '60 phút (0)',
      onclick: () => {
        uiState.presenceWindow = 'all';
        renderPresenceSection();
      }
    });

    const windowTabs = h(
      'div',
      { class: 'ops-seg-group', role: 'group', 'aria-label': 'Khoảng thời gian truy cập' },
      btnOnline,
      btnRecent,
      btnAll
    );

    const roleSelect = h(
      'select',
      {
        class: 'ops-filter-select',
        'aria-label': 'Lọc theo vai trò',
        onchange: e => {
          uiState.presenceRole = e.target.value;
          renderPresenceSection();
        }
      },
      h('option', { value: 'all', text: 'Tất cả vai trò' }),
      ...['admin', 'teacher', 'assistant', 'student', 'parent', 'pending'].map(r =>
        h('option', { value: r, text: ROLE_LABELS[r] })
      )
    );

    const { box: searchBox, input: searchInput } = createSearchBox({
      placeholder: 'Tìm tên, email, trang đang mở…',
      ariaLabel: 'Tìm tài khoản đang truy cập',
      onInput: e => {
        uiState.presenceSearch = e.target.value;
        renderPresenceSection();
      }
    });

    const tableBody = h('tbody');
    const presenceCard = h(
      'article',
      { class: 'ops-console-card ops-presence-card' },
      createPanelHead({
        iconName: 'users',
        title: 'Tài khoản đang truy cập',
        badgeEl: countPill,
        rightEl: windowTabs
      }),
      h('div', { class: 'ops-filter-bar ops-presence-filters' }, searchBox, roleSelect),
      h(
        'div',
        { class: 'ops-console-table-wrap' },
        h(
          'table',
          { class: 'ops-console-table ops-presence-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { scope: 'col', text: 'Tài khoản' }),
              h('th', { scope: 'col', text: 'Vị trí đang xem' }),
              h('th', { scope: 'col', text: 'Đường truyền' }),
              h('th', { scope: 'col', text: 'Thiết bị & Hoạt động' }),
              h('th', { scope: 'col', class: 'is-right', text: 'Phiên' })
            )
          ),
          tableBody
        )
      )
    );

    presenceHost.replaceChildren(presenceCard);
    presenceElements = {
      countPill,
      btnOnline,
      btnRecent,
      btnAll,
      roleSelect,
      searchInput,
      tableBody
    };
    return presenceElements;
  }

  function renderPresenceSection() {
    const d = dashboardData;
    if (!d) {
      presenceElements = null;
      presenceHost.replaceChildren();
      return;
    }

    const els = ensurePresenceElements();
    const allPresence = Array.isArray(d.presence) ? d.presence : [];
    const now = d.generatedAt || Date.now();
    const searchNorm = uiState.presenceSearch.trim().toLowerCase();

    els.btnOnline.textContent = `2 phút (${d.traffic?.onlineSessions2m ?? 0})`;
    els.btnRecent.textContent = `15 phút (${d.traffic?.recentSessions15m ?? 0})`;
    els.btnAll.textContent = `60 phút (${allPresence.length})`;
    els.btnOnline.classList.toggle('is-active', uiState.presenceWindow === 'online');
    els.btnRecent.classList.toggle('is-active', uiState.presenceWindow === 'recent');
    els.btnAll.classList.toggle('is-active', uiState.presenceWindow === 'all');
    if (els.roleSelect.value !== uiState.presenceRole) els.roleSelect.value = uiState.presenceRole;
    if (els.searchInput.value !== uiState.presenceSearch) els.searchInput.value = uiState.presenceSearch;

    const filtered = allPresence.filter(item => {
      if (uiState.presenceWindow === 'online' && !item.isOnline) return false;
      if (uiState.presenceWindow === 'recent' && !item.isRecent) return false;
      if (uiState.presenceRole !== 'all') {
        const hasRole = item.activeRole === uiState.presenceRole || (item.roles || []).includes(uiState.presenceRole);
        if (!hasRole) return false;
      }
      if (searchNorm) {
        const hay = `${item.name} ${item.email} ${item.currentPath} ${describeRouteLabel(item.currentPath)} ${item.cfColo}`.toLowerCase();
        if (!hay.includes(searchNorm)) return false;
      }
      return true;
    });

    els.countPill.textContent = `${filtered.length}`;

    const rows = [];
    if (!filtered.length) {
      rows.push(
        h(
          'tr',
          {},
          h(
            'td',
            { colspan: 5, class: 'ops-table-empty' },
            h(
              'div',
              { class: 'ops-empty-state' },
              icon('users'),
              h('strong', { text: 'Không có phiên truy cập phù hợp' }),
              h('span', { text: 'Chưa ghi nhận tài khoản nào khớp bộ lọc trong khoảng thời gian đã chọn.' })
            )
          )
        )
      );
    } else {
      for (const item of filtered) {
        const sigInfo = SIGNAL_META[item.signalQuality] || SIGNAL_META.unknown;
        const isSelf = d.currentSessionId && item.sessionId === d.currentSessionId;
        const roleLabel = ROLE_LABELS[item.activeRole] || ROLE_LABELS[item.roles?.[0]] || 'Người dùng';
        const netParts = [];
        if (item.apiLatencyMs !== null) netParts.push(`API ${item.apiLatencyMs}ms`);
        if (item.effectiveType) netParts.push(item.effectiveType.toUpperCase());
        if (item.downlinkMbps !== null) netParts.push(`${item.downlinkMbps} Mbps`);
        if (item.cfColo) netParts.push(`POP ${item.cfColo}`);

        rows.push(
          h(
            'tr',
            { class: item.isOnline ? 'is-online-row' : '' },
            h(
              'td',
              {},
              h(
                'div',
                { class: 'ops-user-cell' },
                h(
                  'div',
                  { class: 'ops-user-name-row' },
                  h('span', { class: `ops-status-dot ${item.isOnline ? 'is-online' : 'is-recent'}`, title: item.isOnline ? 'Đang hoạt động' : 'Hoạt động gần đây' }),
                  h('strong', { class: 'ops-user-name', text: item.name, title: item.name }),
                  isSelf ? h('span', { class: 'ops-mini-tag is-self', text: 'Bạn' }) : null
                ),
                item.email ? h('span', { class: 'ops-cell-email', text: item.email, title: item.email }) : null,
                h(
                  'div',
                  { class: 'ops-cell-tags' },
                  h('span', { class: 'ops-mini-tag', text: roleLabel }),
                  h('span', {
                    class: `ops-mini-tag ${item.visibilityState === 'visible' ? 'is-visible' : 'is-hidden'}`,
                    text: item.visibilityState === 'visible' ? 'Đang mở tab' : 'Tab nền'
                  })
                )
              )
            ),
            h(
              'td',
              {},
              h('div', { class: 'ops-route-cell' },
                h('strong', { class: 'ops-cell-nowrap', text: describeRouteLabel(item.currentPath) }),
                h('span', { class: 'ops-cell-mono ops-cell-nowrap', text: item.currentPath })
              )
            ),
            h(
              'td',
              {},
              h(
                'div',
                { class: `ops-signal-cell is-${sigInfo.tone}` },
                h(
                  'div',
                  { class: 'ops-signal-head' },
                  createSignalBarsSvg(sigInfo.bars),
                  h('span', { class: 'ops-signal-label', text: sigInfo.label }),
                  item.rttMs !== null ? h('span', { class: 'ops-signal-rtt', text: `${item.rttMs}ms` }) : null
                ),
                h('span', { class: 'ops-cell-sub ops-cell-nowrap', text: netParts.length ? netParts.join(' · ') : 'Đang thu thập thông số' }),
                item.clientErrorCount > 0
                  ? h('span', { class: 'ops-signal-err-note', text: `${item.clientErrorCount} lỗi trình duyệt` })
                  : null
              )
            ),
            h(
              'td',
              {},
              h('div', { class: 'ops-device-cell' },
                h('strong', { class: 'ops-cell-nowrap', text: `${DEVICE_LABELS[item.deviceType] || 'Thiết bị'} · ${item.browserLabel || 'Web'}` }),
                h('span', { class: 'ops-cell-sub ops-cell-nowrap', text: `${formatRelativeAgo(item.lastSeenAt, now)} · ${item.requestCount || 0} req` })
              )
            ),
            h(
              'td',
              { class: 'ops-actions-col is-right' },
              isSelf
                ? h('span', { class: 'ops-self-note', text: 'Phiên này' })
                : h('button', {
                    type: 'button',
                    class: 'ops-danger-ghost-btn',
                    text: 'Thu hồi',
                    onclick: () => openRevokeSessionDialog(item)
                  })
            )
          )
        );
      }
    }
    els.tableBody.replaceChildren(...rows);
  }

  function renderQuotasSection() {
    const quotas = dashboardData?.quotas;
    const items = Array.isArray(quotas?.items) ? quotas.items : [];
    if (!items.length) {
      quotasHost.replaceChildren();
      return;
    }

    const measuredAtText = quotas?.measuredAt
      ? `Cập nhật lúc ${formatTimeHms(quotas.measuredAt)} · Cache 10 phút`
      : 'Cache 10 phút';

    const recheckBtn = createActionButton(
      'Đo lại hạn mức',
      () => fetchDashboard({ manual: true, refreshQuotas: true }),
      { iconName: 'refresh' }
    );

    const cards = items.map(item => {
      const sourceTone =
        item.source === 'official'
          ? 'is-official'
          : item.source === 'estimated'
            ? 'is-estimated'
            : 'is-unconfigured';
      const tone = item.status === 'danger' || item.status === 'warn' || item.status === 'ok' ? item.status : 'unknown';
      const pctNum = Number.isFinite(item.pct) ? Math.max(0, Math.min(100, item.pct)) : 0;
      const pctText = Number.isFinite(item.pct) ? `${String(item.pct).replace('.', ',')}%` : '—';
      const metricText = `${item.usedLabel || '—'} / ${item.limitLabel || '—'}`;

      return h(
        'article',
        { class: `ops-quota-card is-${tone}` },
        h(
          'div',
          { class: 'ops-quota-head' },
          h('strong', { class: 'ops-quota-name', text: item.name }),
          h('span', { class: `ops-quota-source ${sourceTone}`, text: item.sourceLabel || 'Ước tính' })
        ),
        h(
          'div',
          { class: 'ops-quota-metrics' },
          h('span', { class: 'ops-quota-value', text: metricText }),
          h('span', { class: `ops-quota-pct is-${tone}`, text: pctText })
        ),
        h('progress', {
          class: `ops-quota-progress is-${tone}`,
          max: 100,
          value: pctNum,
          'aria-label': `${item.name}: ${pctText}`
        }),
        h(
          'div',
          { class: 'ops-quota-foot' },
          h('span', { class: 'ops-quota-detail', text: item.detail || '' }),
          item.consoleUrl
            ? h(
                'a',
                {
                  class: 'ops-quota-link',
                  href: item.consoleUrl,
                  target: '_blank',
                  rel: 'noopener noreferrer'
                },
                h('span', { text: 'Quản trị' }),
                icon('externalLink')
              )
            : null
        )
      );
    });

    quotasHost.replaceChildren(
      h(
        'article',
        { class: 'ops-console-card ops-quotas-card' },
        createPanelHead({
          iconName: 'database',
          title: 'Hạn mức & Tài nguyên hạ tầng',
          rightEl: h(
            'div',
            { class: 'ops-quota-head-actions' },
            h('span', { class: 'ops-quota-cache-note', text: measuredAtText }),
            recheckBtn
          )
        }),
        h('div', { class: 'ops-quota-grid' }, ...cards)
      )
    );
  }

  function renderInsightsSection() {
    const d = dashboardData;
    if (!d) {
      insightsHost.replaceChildren();
      return;
    }

    const sig = d.signal || {};
    const dist = sig.qualityDistribution || {};
    const totalMeasured = Math.max(1, d.traffic?.recentSessions15m || 0);
    const qualityRows = [
      ['excellent', 'Rất tốt', '≤ 180ms'],
      ['good', 'Tốt', '181–450ms'],
      ['fair', 'Trung bình', '451–900ms'],
      ['poor', 'Kém', '> 900ms / 2G'],
      ['unknown', 'Chưa đo', 'Chưa có RTT']
    ].map(([key, label, hint]) => {
      const count = dist[key] || 0;
      const pct = d.traffic?.recentSessions15m ? Math.round((count / totalMeasured) * 100) : 0;
      return h(
        'div',
        { class: 'ops-dist-row' },
        h(
          'div',
          { class: 'ops-dist-head' },
          h(
            'span',
            { class: 'ops-dist-name' },
            h('span', { class: `ops-dist-dot is-${key}`, 'aria-hidden': 'true' }),
            h('span', { class: 'ops-dist-label', text: label }),
            h('span', { class: 'ops-dist-hint', text: hint })
          ),
          h('strong', { text: `${count} (${pct}%)` })
        ),
        h('progress', { class: `ops-dist-progress is-${key}`, max: 100, value: pct })
      );
    });

    const roleChips = Object.entries(sig.roleDistribution || {}).map(([roleKey, count]) =>
      h('span', { class: 'ops-stat-chip', text: `${ROLE_LABELS[roleKey] || roleKey}: ${count}` })
    );
    const deviceChips = Object.entries(sig.deviceDistribution || {}).map(([devKey, count]) =>
      h('span', { class: 'ops-stat-chip', text: `${DEVICE_LABELS[devKey] || devKey}: ${count}` })
    );
    const coloChips = (sig.coloDistribution || []).map(item =>
      h('span', { class: 'ops-stat-chip is-mono', text: `${item.colo}: ${item.count}` })
    );

    const signalCard = h(
      'article',
      { class: 'ops-console-card ops-tech-card ops-signal-card' },
      createPanelHead({
        iconName: 'activity',
        title: 'Chất lượng đường truyền',
        rightEl: h('span', { class: 'overview-count-pill', text: '15 phút' })
      }),
      h('div', { class: 'ops-dist-list' }, ...qualityRows),
      h(
        'div',
        { class: 'ops-sub-block' },
        h('h3', { text: 'Vai trò & Thiết bị' }),
        h(
          'div',
          { class: 'ops-chip-wrap' },
          ...(roleChips.length || deviceChips.length
            ? [...roleChips, ...deviceChips]
            : [h('span', { class: 'meta', text: 'Chưa có dữ liệu trong 15 phút qua.' })])
        )
      ),
      h(
        'div',
        { class: 'ops-sub-block' },
        h('h3', { text: 'Nút mạng Cloudflare (POP)' }),
        h(
          'div',
          { class: 'ops-chip-wrap' },
          ...(coloChips.length ? coloChips : [h('span', { class: 'meta', text: 'Chưa ghi nhận POP.' })])
        )
      )
    );

    const hl = d.health || {};
    const mq = d.mailQueue || {};
    const sec = d.security || {};
    const q = d.queues || {};
    const sc = d.scale || {};

    const serviceTile = (label, ok) =>
      h(
        'div',
        { class: `ops-service-tile ${ok ? 'is-ok' : 'is-down'}` },
        h('span', { class: 'ops-service-name', text: label }),
        h('span', { class: `ops-service-state ${ok ? 'is-ok' : 'is-down'}`, text: ok ? 'Hoạt động' : 'Chưa sẵn sàng' })
      );

    const scaleTile = (label, value) =>
      h(
        'div',
        { class: 'ops-scale-tile' },
        h('span', { class: 'ops-scale-label', text: label }),
        h('strong', { class: 'ops-scale-val', text: String(value) })
      );

    const kvRow = (label, val, tone = '') =>
      h(
        'div',
        { class: 'ops-kv-row' },
        h('span', { text: label }),
        h('strong', { class: tone ? `is-${tone}` : '', text: String(val) })
      );

    const infraCard = h(
      'article',
      { class: 'ops-console-card ops-tech-card' },
      createPanelHead({ iconName: 'server', title: 'Hạ tầng & Hàng đợi Email' }),
      h(
        'div',
        { class: 'ops-service-grid' },
        serviceTile('Supabase DB', hl.database === 'ok'),
        serviceTile('Mail Relay', Boolean(hl.mailConfigured)),
        serviceTile('Google Drive', Boolean(hl.driveConfigured)),
        serviceTile('Firebase Auth', Boolean(hl.firebaseConfigured))
      ),
      h(
        'div',
        { class: 'ops-kv-list' },
        kvRow('Mail đang chờ gửi', `${mq.pending ?? 0} (đang gửi: ${mq.sending ?? 0})`, (mq.pending || 0) > 10 ? 'warn' : ''),
        kvRow('Mail đã gửi 24h', mq.sent24h ?? 0),
        kvRow('Mail hết lượt thử lại', mq.exhausted ?? 0, (mq.exhausted || 0) > 0 ? 'error' : '')
      ),
      h(
        'div',
        { class: 'ops-card-footer' },
        createActionButton(
          'Xử lý mail tồn',
          async () => {
            try {
              const res = await api('/api/admin/mail/retry', { method: 'POST', idempotent: true });
              status(`Đã gửi ${res.sent ?? 0} email, còn chờ ${res.pending ?? 0}.`, false, 'success');
              await fetchDashboard({ silent: true });
            } catch (err) {
              status(friendly(err), true);
            }
          },
          { iconName: 'mail' }
        ),
        createActionButton(
          'Đồng bộ Drive',
          async () => {
            try {
              const res = await api('/api/admin/drive/sync', { method: 'POST', body: {} });
              status(
                `Đã đồng bộ Drive (${res.syncedFolders ?? 0} thư mục, còn ${res.remainingFolders ?? 0} thư mục chờ).`,
                false,
                'success'
              );
              await fetchDashboard({ silent: true });
            } catch (err) {
              status(friendly(err), true);
            }
          },
          { iconName: 'refresh' }
        )
      )
    );

    const securityCard = h(
      'article',
      { class: 'ops-console-card ops-tech-card' },
      createPanelHead({ iconName: 'shield', title: 'Phiên & Bảo mật' }),
      h(
        'div',
        { class: 'ops-kv-list' },
        kvRow('Phiên đăng nhập còn hạn', sec.activeSessions ?? 0),
        kvRow('Thử thách OTP đang chờ', sec.pendingOtps ?? 0),
        kvRow('Bộ đếm giới hạn tần suất', sec.activeRateLimits ?? 0),
        kvRow('Độ trễ DB hiện tại', hl.dbPingMs !== null && hl.dbPingMs !== undefined ? `${hl.dbPingMs} ms` : '—'),
        kvRow('Worker Edge POP', hl.workerColo || 'Auto')
      ),
      h(
        'div',
        { class: 'ops-card-footer' },
        createActionButton(
          'Dọn phiên & OTP hết hạn',
          async () => {
            try {
              const res = await api('/api/admin/operations/cleanup', { method: 'POST', idempotent: true });
              status(`Đã dọn dẹp ${res.removed ?? 0} bản ghi phiên/OTP/log quá hạn.`, false, 'success');
              await fetchDashboard({ silent: true });
            } catch (err) {
              status(friendly(err), true);
            }
          },
          { iconName: 'trash' }
        )
      )
    );

    const queuesCard = h(
      'article',
      { class: 'ops-console-card ops-tech-card' },
      createPanelHead({ iconName: 'layers', title: 'Hàng đợi & Quy mô' }),
      h(
        'div',
        { class: 'ops-kv-list' },
        kvRow('Hồ sơ ghi danh chờ duyệt', q.pendingEnrollments ?? 0, (q.pendingEnrollments || 0) > 0 ? 'warn' : ''),
        kvRow('Hồ sơ yêu cầu chỉnh sửa', q.revisionEnrollments ?? 0),
        kvRow('Yêu cầu Giáo viên / Trợ giảng', q.pendingStaffRequests ?? 0, (q.pendingStaffRequests || 0) > 0 ? 'warn' : ''),
        kvRow('Báo lỗi câu hỏi mở', q.openQuestionReports ?? 0, (q.openQuestionReports || 0) > 0 ? 'warn' : '')
      ),
      h(
        'div',
        { class: 'ops-scale-grid' },
        scaleTile('Tài khoản hoạt động', `${sc.activeAccounts ?? 0} / ${sc.totalAccounts ?? 0}`),
        scaleTile('Lớp mở / Lưu trữ', `${sc.activeClasses ?? 0} / ${sc.archivedClasses ?? 0}`),
        scaleTile('Đề thi / Lượt 24h', `${sc.totalExams ?? 0} / ${sc.attempts24h ?? 0}`),
        scaleTile('Tổng buổi bài giảng', sc.totalLessons ?? 0)
      ),
      h(
        'div',
        { class: 'ops-card-footer' },
        createActionButton('Duyệt ghi danh', () => onNavigate('admin', { subPage: 'enrollments' }), { iconName: 'assignment' }),
        createActionButton('Duyệt nhân sự', () => onNavigate('admin', { subPage: 'staff' }), { iconName: 'users' })
      )
    );

    insightsHost.replaceChildren(signalCard, infraCard, securityCard, queuesCard);
  }

  function formatAuditDetailTags(row) {
    const tags = [];
    const seen = new Set();
    const summaryLower = String(row?.summary || '').toLowerCase();
    const push = text => {
      const clean = String(text || '').trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (seen.has(lower) || summaryLower.includes(lower)) return;
      seen.add(lower);
      tags.push(clean);
    };
    if (row?.target_label) push(row.target_label);
    if (row?.target_account_name) push(`Tài khoản: ${row.target_account_name}`);
    const m = row?.meta && typeof row.meta === 'object' ? row.meta : {};
    if (m.date) push(`Ngày ${m.date}`);
    if (m.sessionNumber) push(`Buổi ${m.sessionNumber}`);
    if (Number.isFinite(m.recordsCount)) {
      if (Number.isFinite(m.presentCount)) push(`${m.presentCount}/${m.recordsCount} có mặt`);
      else push(`${m.recordsCount} HS`);
    }
    if (m.fileName) push(`Tệp: ${m.fileName}`);
    if (m.title && m.title !== row?.target_label) push(m.title);
    if (m.name && m.name !== row?.target_label) push(m.name);
    if (m.roles) push(`Vai trò: ${m.roles}`);
    if (m.memberRole) push(`Vai trò lớp: ${ROLE_LABELS[m.memberRole] || m.memberRole}`);
    if (m.status) {
      const statusLabels = { present: 'Có mặt', absent: 'Vắng', late: 'Đi muộn', excused: 'Có phép', active: 'Đang hoạt động', disabled: 'Đã khóa' };
      push(`Trạng thái: ${statusLabels[m.status] || m.status}`);
    }
    if (Number.isFinite(m.classCount)) push(`${m.classCount} lớp`);
    if (Number.isFinite(m.reviewsCount)) push(`${m.reviewsCount} đánh giá`);
    if (Number.isFinite(m.questionCount)) push(`${m.questionCount} câu`);
    if (m.practiceMode) push(`Chế độ: ${m.practiceMode}`);
    if (m.examType) push(String(m.examType).toUpperCase());
    if (m.op) push(m.op);
    if (m.sessionPrefix) push(`Phiên #${m.sessionPrefix}`);
    if (m.updatedFields) push(`Mục: ${m.updatedFields}`);
    return tags.slice(0, 4);
  }

  function exportLogsCsv() {
    const rows = dashboardData?.audit?.items || [];
    if (!rows.length) {
      status('Không có dữ liệu nhật ký trong trang hiện tại để xuất.', true);
      return;
    }
    const headers = ['ID', 'Thoi_gian', 'Tai_khoan', 'Email', 'Vai_tro', 'Nhom', 'Hanh_dong', 'Doi_tuong', 'Mo_ta', 'Chi_tiet', 'Phuong_thuc', 'Tuyen_API', 'Ma_HTTP', 'Ket_qua', 'Thoi_gian_ms', 'POP', 'IP_Hash'];
    const lines = [
      headers.map(csvCell).join(','),
      ...rows.map(r =>
        [
          r.id,
          fmt(r.created_at),
          r.actor_name || '',
          r.actor_email || '',
          r.actor_role || '',
          CATEGORY_LABELS[r.category] || r.category,
          r.action,
          r.target_label || r.target_id || '',
          r.summary,
          formatAuditDetailTags(r).join(' | '),
          r.http_method,
          r.route,
          r.status_code,
          OUTCOME_LABELS[r.outcome] || r.outcome,
          r.duration_ms ?? '',
          r.cf_colo || '',
          r.ip_hash || ''
        ]
          .map(csvCell)
          .join(',')
      )
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mc-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let logsElements = null;

  function ensureLogsElements() {
    if (logsElements) return logsElements;

    const totalPill = h('span', { class: 'overview-count-pill', text: '0' });
    const { box: searchBox, input: searchInput } = createSearchBox({
      placeholder: 'Tìm theo tên, email, thao tác, đường dẫn…',
      ariaLabel: 'Tìm kiếm nhật ký thao tác',
      onInput: e => {
        uiState.logSearch = e.target.value;
        uiState.logOffset = 0;
        if (logSearchDebounce) clearTimeout(logSearchDebounce);
        logSearchDebounce = setTimeout(() => {
          logSearchDebounce = null;
          fetchLogsOnly();
        }, 350);
      }
    });

    const catSelect = h(
      'select',
      {
        class: 'ops-filter-select',
        'aria-label': 'Lọc theo nhóm thao tác',
        onchange: e => {
          uiState.logCategory = e.target.value;
          uiState.logOffset = 0;
          fetchLogsOnly();
        }
      },
      h('option', { value: 'operations', text: 'Thao tác nghiệp vụ' }),
      h('option', { value: 'all', text: 'Tất cả hoạt động' }),
      ...Object.entries(CATEGORY_LABELS)
        .filter(([k]) => k !== 'auth')
        .map(([k, label]) => h('option', { value: k, text: label })),
      h('option', { value: 'auth', text: CATEGORY_LABELS.auth })
    );

    const outcomeSelect = h(
      'select',
      {
        class: 'ops-filter-select',
        'aria-label': 'Lọc theo kết quả',
        onchange: e => {
          uiState.logOutcome = e.target.value;
          uiState.logOffset = 0;
          fetchLogsOnly();
        }
      },
      h('option', { value: 'all', text: 'Tất cả kết quả' }),
      h('option', { value: 'success', text: 'Thành công' }),
      h('option', { value: 'denied', text: 'Bị từ chối (401/403/429)' }),
      h('option', { value: 'error', text: 'Lỗi xử lý (4xx/5xx)' })
    );

    const hoursSelect = h(
      'select',
      {
        class: 'ops-filter-select',
        'aria-label': 'Lọc theo khoảng thời gian',
        onchange: e => {
          uiState.logHours = e.target.value;
          uiState.logOffset = 0;
          fetchLogsOnly();
        }
      },
      h('option', { value: '24', text: '24 giờ gần nhất' }),
      h('option', { value: '168', text: '7 ngày gần nhất' }),
      h('option', { value: '720', text: '30 ngày gần nhất' }),
      h('option', { value: 'all', text: 'Toàn bộ lịch sử (180 ngày)' })
    );

    const tbody = h('tbody');
    const rangeLabel = h('span', { class: 'meta', text: 'Hiển thị 0–0 trên tổng 0 bản ghi' });
    const prevBtn = h('button', {
      type: 'button',
      class: 'ops-page-btn',
      text: 'Trang trước',
      onclick: () => {
        const limit = Number(dashboardData?.audit?.limit) || uiState.logLimit;
        uiState.logOffset = Math.max(0, uiState.logOffset - limit);
        fetchLogsOnly();
      }
    });
    const nextBtn = h('button', {
      type: 'button',
      class: 'ops-page-btn',
      text: 'Trang sau',
      onclick: () => {
        const limit = Number(dashboardData?.audit?.limit) || uiState.logLimit;
        uiState.logOffset = uiState.logOffset + limit;
        fetchLogsOnly();
      }
    });

    const card = h(
      'article',
      { class: 'ops-console-card' },
      createPanelHead({
        iconName: 'terminal',
        title: 'Nhật ký thao tác hệ thống',
        badgeEl: totalPill,
        rightEl: createActionButton('Xuất CSV', exportLogsCsv, { iconName: 'download' })
      }),
      h('div', { class: 'ops-filter-bar ops-logs-filters' }, searchBox, catSelect, outcomeSelect, hoursSelect),
      h(
        'div',
        { class: 'ops-console-table-wrap' },
        h(
          'table',
          { class: 'ops-console-table ops-audit-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { scope: 'col', text: 'Thời gian' }),
              h('th', { scope: 'col', text: 'Người thao tác' }),
              h('th', { scope: 'col', text: 'Nhóm' }),
              h('th', { scope: 'col', text: 'Thao tác & Chi tiết' }),
              h('th', { scope: 'col', text: 'Tuyến API / Kỹ thuật' }),
              h('th', { scope: 'col', class: 'is-right', text: 'Kết quả' })
            )
          ),
          tbody
        )
      ),
      h(
        'div',
        { class: 'ops-pagination-bar' },
        rangeLabel,
        h('div', { class: 'ops-pagination-actions' }, prevBtn, nextBtn)
      )
    );

    logsHost.replaceChildren(card);
    logsElements = {
      totalPill,
      searchInput,
      catSelect,
      outcomeSelect,
      hoursSelect,
      tbody,
      rangeLabel,
      prevBtn,
      nextBtn
    };
    return logsElements;
  }

  function renderLogsSection() {
    const d = dashboardData;
    if (!d) {
      logsElements = null;
      logsHost.replaceChildren();
      return;
    }

    const els = ensureLogsElements();
    const audit = d.audit || {};
    const items = Array.isArray(audit.items) ? audit.items : [];
    const total = Number(audit.total) || 0;
    const offset = Number(audit.offset) || 0;

    els.totalPill.textContent = `${total}`;
    if (els.searchInput.value !== uiState.logSearch) els.searchInput.value = uiState.logSearch;
    if (els.catSelect.value !== uiState.logCategory) els.catSelect.value = uiState.logCategory;
    if (els.outcomeSelect.value !== uiState.logOutcome) els.outcomeSelect.value = uiState.logOutcome;
    if (els.hoursSelect.value !== uiState.logHours) els.hoursSelect.value = uiState.logHours;

    const rows = [];
    if (!items.length) {
      rows.push(
        h(
          'tr',
          {},
          h(
            'td',
            { colspan: 6, class: 'ops-table-empty' },
            h(
              'div',
              { class: 'ops-empty-state' },
              icon('terminal'),
              h('strong', { text: 'Không có bản ghi nhật ký' }),
              h('span', { text: 'Chưa có thao tác nào khớp với điều kiện lọc hiện tại.' })
            )
          )
        )
      );
    } else {
      for (const row of items) {
        const outcomeTone =
          row.outcome === 'success' ? 'badge-success' : row.outcome === 'denied' ? 'badge-warning' : 'badge-error';
        const methodUpper = String(row.http_method || 'GET').toUpperCase();

        const detailTags = formatAuditDetailTags(row);
        const detailTagBox = detailTags.length
          ? h('div', { class: 'ops-log-detail-tags' }, ...detailTags.map(tag => h('span', { class: 'ops-mini-tag', text: tag })))
          : null;
        const actionCodeText = `${row.action}${!row.target_label && row.target_id ? ` · #${row.target_id}` : ''}`;

        rows.push(
          h(
            'tr',
            {},
            h(
              'td',
              {},
              h('div', { class: 'ops-time-cell' },
                h('strong', { class: 'ops-cell-nowrap', text: formatTimeHms(row.created_at) }),
                h('span', { class: 'ops-cell-sub ops-cell-nowrap', text: formatDateDmy(row.created_at) })
              )
            ),
            h(
              'td',
              {},
              h('div', { class: 'ops-user-cell' },
                h('strong', { class: 'ops-user-name', text: row.actor_name || (row.actor_uid ? row.actor_uid : 'Ẩn danh / Chưa xác thực') }),
                row.actor_email ? h('span', { class: 'ops-cell-email', text: row.actor_email, title: row.actor_email }) : null,
                row.actor_role ? h('div', { class: 'ops-cell-tags' }, h('span', { class: 'ops-mini-tag', text: ROLE_LABELS[row.actor_role] || row.actor_role })) : null
              )
            ),
            h(
              'td',
              {},
              h('span', { class: 'ops-cat-pill', text: CATEGORY_LABELS[row.category] || row.category })
            ),
            h(
              'td',
              {},
              h('div', { class: 'ops-log-summary' },
                h('strong', { class: 'ops-log-title', text: row.summary || row.action }),
                detailTagBox,
                h('span', { class: 'ops-log-action-code', text: actionCodeText, title: actionCodeText })
              )
            ),
            h(
              'td',
              {},
              h('div', { class: 'ops-route-cell' },
                h(
                  'div',
                  { class: 'ops-route-line' },
                  h('span', { class: `ops-method-badge ${methodUpper === 'POST' ? 'is-post' : 'is-get'}`, text: methodUpper }),
                  h('span', { class: 'ops-cell-mono ops-route-path', text: row.route, title: row.route })
                ),
                h('span', {
                  class: 'ops-cell-sub ops-cell-nowrap',
                  title: row.ip_hash ? `IP#${row.ip_hash}` : '',
                  text: [
                    `HTTP ${row.status_code}`,
                    row.duration_ms !== null && row.duration_ms !== undefined ? `${row.duration_ms}ms` : null,
                    row.cf_colo ? `POP ${row.cf_colo}` : null
                  ]
                    .filter(Boolean)
                    .join(' · ')
                })
              )
            ),
            h(
              'td',
              { class: 'is-right' },
              h('span', { class: `badge ${outcomeTone}`, text: OUTCOME_LABELS[row.outcome] || row.outcome })
            )
          )
        );
      }
    }
    els.tbody.replaceChildren(...rows);

    const startIdx = total > 0 ? offset + 1 : 0;
    const endIdx = Math.min(total, offset + items.length);
    els.rangeLabel.textContent = `Hiển thị ${startIdx}–${endIdx} trên tổng ${total} bản ghi`;
    els.prevBtn.disabled = offset <= 0;
    els.nextBtn.disabled = offset + items.length >= total;
  }

  function renderAll() {
    syncLiveHeader();
    renderKpis();
    renderPresenceSection();
    renderQuotasSection();
    renderInsightsSection();
    renderLogsSection();
  }

  renderKpis();
  scheduleAutoRefresh();
  await fetchDashboard({ silent: true });

  return {
    dispose: () => {
      disposed = true;
      clearAutoRefresh();
      if (logSearchDebounce !== null) {
        clearTimeout(logSearchDebounce);
        logSearchDebounce = null;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubscribeDevTools();
    }
  };
}
