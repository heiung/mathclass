// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Client-side telemetry & signal quality reporter for active sessions.
import { isDevToolsBlocked, DEVTOOLS_BLOCKED_ERROR_CODE } from '../../app/devtools-guard.mjs';

function detectDeviceType() {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent || '';
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return 'mobile';
  return 'desktop';
}

function detectBrowserLabel() {
  if (typeof navigator === 'undefined') return '';
  const ua = navigator.userAgent || '';
  const rules = [
    ['Edg/', 'Edge'],
    ['OPR/', 'Opera'],
    ['Chrome/', 'Chrome'],
    ['Firefox/', 'Firefox'],
    ['Version/', 'Safari']
  ];
  for (const [token, name] of rules) {
    const idx = ua.indexOf(token);
    if (idx !== -1) {
      const ver = ua.slice(idx + token.length).split(/[.\s]/)[0] || '';
      return ver && /^\d+$/.test(ver) ? `${name} ${ver}` : name;
    }
  }
  return 'Trình duyệt';
}

function readNetworkSnapshot() {
  if (typeof navigator === 'undefined') {
    return { rttMs: null, downlinkMbps: null, effectiveType: '' };
  }
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  if (!conn) return { rttMs: null, downlinkMbps: null, effectiveType: '' };
  const rttMs = Number.isFinite(conn.rtt) && conn.rtt >= 0 ? Math.round(conn.rtt) : null;
  const downlinkMbps =
    Number.isFinite(conn.downlink) && conn.downlink >= 0
      ? Math.round(conn.downlink * 100) / 100
      : null;
  const effectiveType = typeof conn.effectiveType === 'string' ? conn.effectiveType.trim().slice(0, 24) : '';
  return { rttMs, downlinkMbps, effectiveType };
}

function readHostingTransferBytes() {
  if (typeof performance === 'undefined' || typeof window === 'undefined') return 0;
  const origin = window.location?.origin || '';
  let total = 0;
  try {
    const navEntries = performance.getEntriesByType?.('navigation') || [];
    for (const entry of navEntries) {
      if ((!origin || String(entry?.name || '').startsWith(origin)) && Number.isFinite(entry?.transferSize) && entry.transferSize > 0) {
        total += entry.transferSize;
      }
    }
    const resEntries = performance.getEntriesByType?.('resource') || [];
    for (const entry of resEntries) {
      if ((!origin || String(entry?.name || '').startsWith(origin)) && Number.isFinite(entry?.transferSize) && entry.transferSize > 0) {
        total += entry.transferSize;
      }
    }
  } catch {
    return 0;
  }
  return Math.min(50_000_000, Math.max(0, Math.round(total)));
}

export function createTelemetryReporter({
  sendHeartbeat,
  getRoute = () => (typeof window !== 'undefined' ? window.location.pathname : '/overview'),
  getRole = () => ''
} = {}) {
  let active = false;
  let intervalId = null;
  let routeTimerId = null;
  let lastSentAt = 0;
  let inFlight = false;
  let requestCount = 0;
  let clientErrorCount = 0;
  let hostingBytesReported = false;
  const apiLatencySamples = [];

  function pushLatency(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    apiLatencySamples.push(Math.round(ms));
    if (apiLatencySamples.length > 10) apiLatencySamples.shift();
  }

  function avgApiLatency() {
    if (!apiLatencySamples.length) return null;
    const sum = apiLatencySamples.reduce((a, b) => a + b, 0);
    return Math.round(sum / apiLatencySamples.length);
  }

  function recordApiSample(durationMs, ok = true) {
    requestCount++;
    if (!ok) clientErrorCount++;
    pushLatency(durationMs);
  }

  function onWindowError(ev) {
    const code = ev?.error?.code || ev?.reason?.code;
    if (code === DEVTOOLS_BLOCKED_ERROR_CODE) return;
    clientErrorCount++;
  }

  function buildPayload(hostingTransferBytes = 0) {
    const net = readNetworkSnapshot();
    const apiLat = avgApiLatency();
    const effectiveRtt = net.rttMs !== null && net.rttMs > 0 ? net.rttMs : apiLat;
    return {
      currentPath: String(getRoute() || '/overview').slice(0, 180),
      activeRole: String(getRole() || '').slice(0, 32),
      rttMs: effectiveRtt,
      apiLatencyMs: apiLat,
      downlinkMbps: net.downlinkMbps,
      effectiveType: net.effectiveType,
      clientErrorCount,
      requestCount,
      deviceType: detectDeviceType(),
      browserLabel: detectBrowserLabel(),
      visibilityState: typeof document !== 'undefined' && document.hidden ? 'hidden' : 'visible',
      ...(hostingTransferBytes > 0 ? { hostingTransferBytes } : {})
    };
  }

  async function flush({ force = false } = {}) {
    if (!active || typeof sendHeartbeat !== 'function' || inFlight || isDevToolsBlocked()) return;
    const now = Date.now();
    if (!force && now - lastSentAt < 4000) return;
    inFlight = true;
    lastSentAt = now;
    const pendingHostingBytes = hostingBytesReported ? 0 : readHostingTransferBytes();
    try {
      const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
      await sendHeartbeat(buildPayload(pendingHostingBytes));
      hostingBytesReported = true;
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
      if (apiLatencySamples.length === 0) pushLatency(elapsed);
    } catch {
      // Telemetry failures must never interrupt normal user work.
    } finally {
      inFlight = false;
    }
  }

  function nextHeartbeatDelayMs() {
    const inExamLock =
      typeof document !== 'undefined' &&
      Boolean(document.body?.classList?.contains?.('mc-exam-body-lock'));
    if (inExamLock) {
      return 60000 + Math.floor(Math.random() * 5000);
    }
    return 30000 + Math.floor(Math.random() * 3000);
  }

  function startTimer() {
    if (intervalId !== null) return;
    const scheduleNext = () => {
      intervalId = setTimeout(async () => {
        intervalId = null;
        if (!active) return;
        if (typeof document === 'undefined' || !document.hidden) {
          await flush();
        }
        if (active && (typeof document === 'undefined' || !document.hidden)) {
          scheduleNext();
        }
      }, nextHeartbeatDelayMs());
    };
    scheduleNext();
  }

  function clearTimers() {
    if (intervalId !== null) {
      clearTimeout(intervalId);
      intervalId = null;
    }
    if (routeTimerId !== null) {
      clearTimeout(routeTimerId);
      routeTimerId = null;
    }
  }

  function onVisibilityChange() {
    if (!active) return;
    if (typeof document !== 'undefined' && document.hidden) {
      clearTimers();
      return;
    }
    startTimer();
    flush();
  }

  function start() {
    if (active) return;
    active = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('error', onWindowError);
      window.addEventListener('unhandledrejection', onWindowError);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof document === 'undefined' || !document.hidden) {
      startTimer();
      setTimeout(() => flush({ force: true }), 800);
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    clearTimers();
    if (typeof window !== 'undefined') {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onWindowError);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    apiLatencySamples.length = 0;
    requestCount = 0;
    clientErrorCount = 0;
    lastSentAt = 0;
  }

  function notifyRoute() {
    if (!active) return;
    if (routeTimerId !== null) clearTimeout(routeTimerId);
    routeTimerId = setTimeout(() => {
      routeTimerId = null;
      if (typeof document === 'undefined' || !document.hidden) {
        flush();
      }
    }, 1500);
  }

  return {
    start,
    stop,
    notifyRoute,
    recordApiSample
  };
}
