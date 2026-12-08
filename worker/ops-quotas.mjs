// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { refreshGoogleAccessToken } from './google-oauth.mjs';
import { getD1StorageMetrics } from './d1-practice-store.mjs';

export const FIREBASE_HOSTING_BANDWIDTH_LIMIT_BYTES = 10 * 1024 ** 3; // 10 GB / tháng
export const FIREBASE_HOSTING_STORAGE_LIMIT_BYTES = 10 * 1024 ** 3; // 10 GB
export const FIREBASE_AUTH_MAU_LIMIT = 50_000;
export const CLOUDFLARE_WORKER_DAILY_LIMIT = 100_000;
export const CLOUDFLARE_WORKER_PAID_MONTHLY_LIMIT = 10_000_000;
export const CLOUDFLARE_D1_FREE_LIMIT_BYTES = 500 * 1024 ** 2; // 500 MB (Free)
export const CLOUDFLARE_D1_PAID_LIMIT_BYTES = 5 * 1024 ** 3; // 5 GB (Workers Paid)
export const SUPABASE_DB_LIMIT_BYTES = 500 * 1024 ** 2; // 500 MB
export const SUPABASE_EGRESS_LIMIT_BYTES = 5 * 1024 ** 3; // 5 GB / tháng
export const QUOTA_CACHE_TTL_MS = 10 * 60 * 1000; // 10 phút

export const DEFAULT_CLOUDFLARE_ACCOUNT_ID = '';
export const DEFAULT_GCP_PROJECT_ID = 'mathcenter';
export const DEFAULT_DRIVE_OWNER = 'admin@example.com';
export const DEFAULT_SUPABASE_PROJECT_REF = 'demoprojectref000001';

let quotaCache = null; // { expiresAt, value, key }
let gcpTokenCache = null; // { cacheKey, accessToken, expiresAt }

const usageBuffer = {
  date: '',
  requests: 0,
  apiBytes: 0,
  hostingBytes: 0,
  lastFlushAt: 0,
  flushing: false
};

export function clearQuotaCache() {
  quotaCache = null;
  gcpTokenCache = null;
  usageBuffer.date = '';
  usageBuffer.requests = 0;
  usageBuffer.apiBytes = 0;
  usageBuffer.hostingBytes = 0;
  usageBuffer.lastFlushAt = 0;
  usageBuffer.flushing = false;
}

export function getUtcDateString(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function getUtcMonthStartIso(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.toISOString().slice(0, 7)}-01T00:00:00Z`;
}

export function getUtcDayStartIso(ms = Date.now()) {
  return `${getUtcDateString(ms)}T00:00:00Z`;
}

export function formatMonthLabel(ms = Date.now()) {
  const d = new Date(ms);
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${month}/${year}`;
}

function clampNonNegInt(val, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, Math.round(n));
}

export async function flushOpsUsageBuffer(db, { force = false, now = Date.now() } = {}) {
  if (!db || typeof db.rpc !== 'function' || usageBuffer.flushing) return false;
  if (!usageBuffer.date || (usageBuffer.requests === 0 && usageBuffer.apiBytes === 0 && usageBuffer.hostingBytes === 0)) {
    return false;
  }
  if (!force && now - usageBuffer.lastFlushAt < 60_000 && usageBuffer.requests < 50 && usageBuffer.hostingBytes === 0) {
    return false;
  }

  const pDate = usageBuffer.date;
  const pRequests = usageBuffer.requests;
  const pApiBytes = usageBuffer.apiBytes;
  const pHostingBytes = usageBuffer.hostingBytes;

  usageBuffer.requests = 0;
  usageBuffer.apiBytes = 0;
  usageBuffer.hostingBytes = 0;
  usageBuffer.lastFlushAt = now;
  usageBuffer.flushing = true;

  try {
    const res = await db.rpc('mc_increment_ops_usage', {
      p_date: pDate,
      p_requests: pRequests,
      p_api_bytes: pApiBytes,
      p_hosting_bytes: pHostingBytes
    });
    return !res?.error;
  } catch {
    return false;
  } finally {
    usageBuffer.flushing = false;
  }
}

export function recordOpsUsageSample(
  db,
  ctx = null,
  { requests = 0, apiEgressBytes = 0, hostingTransferBytes = 0, now = Date.now() } = {}
) {
  if (!db || typeof db.rpc !== 'function') return;
  const today = getUtcDateString(now);
  if (usageBuffer.date && usageBuffer.date !== today) {
    const flushOld = flushOpsUsageBuffer(db, { force: true, now });
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(flushOld);
    else void flushOld;
  }

  usageBuffer.date = today;
  usageBuffer.requests += clampNonNegInt(requests, 100_000);
  usageBuffer.apiBytes += clampNonNegInt(apiEgressBytes, 100_000_000);
  usageBuffer.hostingBytes += clampNonNegInt(hostingTransferBytes, 50_000_000);

  const shouldFlush =
    now - usageBuffer.lastFlushAt >= 60_000 ||
    usageBuffer.requests >= 50 ||
    hostingTransferBytes > 0;

  if (shouldFlush) {
    const p = flushOpsUsageBuffer(db, { force: hostingTransferBytes > 0 || usageBuffer.requests >= 50, now });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(p);
    }
  }
}

function base64UrlEncodeBytes(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeJson(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return base64UrlEncodeBytes(bytes);
}

function pemToArrayBuffer(pem) {
  const clean = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN[^-]+-----/g, '')
    .replace(/-----END[^-]+-----/g, '')
    .replace(/\s+/g, '');
  if (!clean) throw new Error('empty_pem');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function getGcpMonitoringAccessToken(saJsonRaw, { fetchImpl = fetch, now = Date.now() } = {}) {
  let parsed;
  try {
    parsed = typeof saJsonRaw === 'string' ? JSON.parse(saJsonRaw) : saJsonRaw;
  } catch {
    throw new Error('invalid_sa_json');
  }
  const clientEmail = typeof parsed?.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKeyPem = typeof parsed?.private_key === 'string' ? parsed.private_key : '';
  const projectId =
    typeof parsed?.project_id === 'string' && parsed.project_id.trim()
      ? parsed.project_id.trim()
      : DEFAULT_GCP_PROJECT_ID;

  if (!clientEmail || !privateKeyPem) {
    throw new Error('incomplete_sa_json');
  }

  const cacheKey = `${projectId}|${clientEmail}`;
  if (gcpTokenCache && gcpTokenCache.cacheKey === cacheKey && gcpTokenCache.expiresAt > now + 60_000) {
    return { accessToken: gcpTokenCache.accessToken, projectId };
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const headerB64 = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
  const claimB64 = base64UrlEncodeJson({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/monitoring.read',
    aud: 'https://oauth2.googleapis.com/token',
    iat,
    exp
  });
  const unsignedJwt = `${headerB64}.${claimB64}`;

  const keyBuf = pemToArrayBuffer(privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBuf,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const signedJwt = `${unsignedJwt}.${base64UrlEncodeBytes(new Uint8Array(sigBuf))}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: signedJwt
  });

  const resp = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(5000),
    redirect: 'manual'
  });
  if (!resp.ok) {
    throw new Error(`gcp_oauth_${resp.status}`);
  }
  const tokenJson = await resp.json();
  if (typeof tokenJson?.access_token !== 'string' || !tokenJson.access_token) {
    throw new Error('gcp_oauth_invalid_response');
  }
  const expiresInMs = Math.max(120, Number(tokenJson.expires_in) || 3600) * 1000;
  gcpTokenCache = {
    cacheKey,
    accessToken: tokenJson.access_token,
    expiresAt: now + expiresInMs
  };
  return { accessToken: tokenJson.access_token, projectId };
}

function readMetricPointNumber(point) {
  const val = point?.value;
  if (!val || typeof val !== 'object') return 0;
  if (val.int64Value !== undefined) return Number(val.int64Value) || 0;
  if (val.doubleValue !== undefined) return Number(val.doubleValue) || 0;
  if (val.distributionValue?.mean !== undefined) return Number(val.distributionValue.mean) || 0;
  return 0;
}

export async function fetchFirebaseHostingMetrics(env = {}, { fetchImpl = fetch, now = Date.now() } = {}) {
  if (!env?.GCP_MONITORING_SA_JSON) {
    return { configured: false, ok: false, source: 'estimated' };
  }

  try {
    const { accessToken, projectId } = await getGcpMonitoringAccessToken(env.GCP_MONITORING_SA_JSON, {
      fetchImpl,
      now
    });
    const base = `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/timeSeries`;
    const nowIso = new Date(now).toISOString();
    const monthStartIso = getUtcMonthStartIso(now);
    const dayAgoIso = new Date(now - 24 * 3600 * 1000).toISOString();

    const bwParams = new URLSearchParams({
      filter: 'metric.type="firebasehosting.googleapis.com/network/sent_bytes_count"',
      'interval.startTime': monthStartIso,
      'interval.endTime': nowIso,
      'aggregation.alignmentPeriod': '86400s',
      'aggregation.perSeriesAligner': 'ALIGN_SUM',
      pageSize: '200'
    });
    const storageParams = new URLSearchParams({
      filter: 'metric.type="firebasehosting.googleapis.com/storage/total_bytes"',
      'interval.startTime': dayAgoIso,
      'interval.endTime': nowIso,
      pageSize: '20'
    });

    const headers = { authorization: `Bearer ${accessToken}` };
    const [bwRes, storageRes] = await Promise.all([
      fetchImpl(`${base}?${bwParams.toString()}`, { headers, signal: AbortSignal.timeout(5000), redirect: 'manual' }),
      fetchImpl(`${base}?${storageParams.toString()}`, { headers, signal: AbortSignal.timeout(5000), redirect: 'manual' })
    ]);

    if (!bwRes.ok) {
      return { configured: true, ok: false, source: 'estimated', errorCode: `monitoring_${bwRes.status}` };
    }

    const bwJson = await bwRes.json();
    let bandwidthBytes = 0;
    for (const series of bwJson?.timeSeries || []) {
      for (const pt of series?.points || []) {
        bandwidthBytes += Math.max(0, readMetricPointNumber(pt));
      }
    }

    let storageBytes = null;
    if (storageRes.ok) {
      const stJson = await storageRes.json();
      let latestTs = -1;
      for (const series of stJson?.timeSeries || []) {
        for (const pt of series?.points || []) {
          const ts = Date.parse(pt?.interval?.endTime || '') || 0;
          if (ts >= latestTs) {
            latestTs = ts;
            storageBytes = Math.max(0, Math.round(readMetricPointNumber(pt)));
          }
        }
      }
    }

    return {
      configured: true,
      ok: true,
      source: 'official',
      bandwidthBytes: Math.round(bandwidthBytes),
      storageBytes
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      source: 'estimated',
      errorCode: err?.message || 'monitoring_error'
    };
  }
}

export async function fetchCloudflareWorkerMetrics(env = {}, { fetchImpl = fetch, now = Date.now() } = {}) {
  const token = typeof env?.CLOUDFLARE_ANALYTICS_TOKEN === 'string' ? env.CLOUDFLARE_ANALYTICS_TOKEN.trim() : '';
  if (!token) {
    return { configured: false, ok: false, source: 'estimated' };
  }

  const accountTag =
    typeof env?.CLOUDFLARE_ACCOUNT_ID === 'string' && env.CLOUDFLARE_ACCOUNT_ID.trim()
      ? env.CLOUDFLARE_ACCOUNT_ID.trim()
      : DEFAULT_CLOUDFLARE_ACCOUNT_ID;

  const todayStartIso = getUtcDayStartIso(now);
  const monthStartIso = getUtcMonthStartIso(now);
  const nowIso = new Date(now).toISOString();

  const query = `
    query McOpsQuotas($accountTag: string!, $todayStart: Time!, $monthStart: Time!, $now: Time!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          today: pagesFunctionsInvocationsAdaptiveGroups(
            limit: 100
            filter: { datetime_geq: $todayStart, datetime_leq: $now }
          ) {
            sum { requests errors subrequests }
          }
          month: pagesFunctionsInvocationsAdaptiveGroups(
            limit: 100
            filter: { datetime_geq: $monthStart, datetime_leq: $now }
          ) {
            sum { requests errors subrequests }
          }
        }
      }
    }
  `;

  try {
    const resp = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        query,
        variables: { accountTag, todayStart: todayStartIso, monthStart: monthStartIso, now: nowIso }
      }),
      signal: AbortSignal.timeout(5000),
      redirect: 'manual'
    });
    if (!resp.ok) {
      return { configured: true, ok: false, source: 'estimated', errorCode: `cf_${resp.status}` };
    }
    const payload = await resp.json();
    if (Array.isArray(payload?.errors) && payload.errors.length && !payload?.data?.viewer?.accounts?.length) {
      return { configured: true, ok: false, source: 'estimated', errorCode: 'cf_graphql_error' };
    }
    const accountNode = payload?.data?.viewer?.accounts?.[0] || {};
    const sumGroups = list => {
      let requests = 0;
      let errors = 0;
      for (const item of Array.isArray(list) ? list : []) {
        requests += Number(item?.sum?.requests) || 0;
        errors += Number(item?.sum?.errors) || 0;
      }
      return { requests: Math.round(requests), errors: Math.round(errors) };
    };
    const todaySum = sumGroups(accountNode.today);
    const monthSum = sumGroups(accountNode.month);

    return {
      configured: true,
      ok: true,
      source: 'official',
      requestsToday: todaySum.requests,
      errorsToday: todaySum.errors,
      requestsMonth: monthSum.requests
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      source: 'estimated',
      errorCode: err?.message || 'cf_unavailable'
    };
  }
}

export async function fetchGoogleDriveQuota(env = {}, { fetchImpl = fetch } = {}) {
  const clientId = env?.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = env?.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = env?.GOOGLE_DRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    return { configured: false, ok: false, source: 'unconfigured' };
  }

  try {
    const { accessToken } = await refreshGoogleAccessToken({
      clientId,
      clientSecret,
      refreshToken,
      fetchImpl
    });
    const resp = await fetchImpl(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)',
      {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(5000),
        redirect: 'manual'
      }
    );
    if (!resp.ok) {
      return { configured: true, ok: false, source: 'unconfigured', errorCode: `drive_${resp.status}` };
    }
    const about = await resp.json();
    const ownerEmail = String(about?.user?.emailAddress || '').toLowerCase();
    if (ownerEmail && ownerEmail !== DEFAULT_DRIVE_OWNER) {
      return { configured: true, ok: false, source: 'unconfigured', errorCode: 'drive_wrong_owner' };
    }
    const q = about?.storageQuota || {};
    return {
      configured: true,
      ok: true,
      source: 'official',
      usageBytes: clampNonNegInt(q.usage),
      usageInDriveBytes: clampNonNegInt(q.usageInDrive),
      usageInTrashBytes: clampNonNegInt(q.usageInDriveTrash),
      limitBytes: q.limit !== undefined && q.limit !== null ? clampNonNegInt(q.limit) : null
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      source: 'unconfigured',
      errorCode: err?.code || err?.message || 'drive_unavailable'
    };
  }
}

export async function fetchSupabaseQuotaAndRollups(db, { now = Date.now() } = {}) {
  const todayStr = getUtcDateString(now);
  const monthStartDate = `${todayStr.slice(0, 7)}-01`;

  let dbSizeBytes = null;
  let mcTablesBytes = null;
  let monthlyActiveUsers = null;

  if (db && typeof db.rpc === 'function') {
    try {
      const rpcRes = await db.rpc('mc_get_db_quota_metrics', {});
      const payload = Array.isArray(rpcRes?.data) ? rpcRes.data[0] : rpcRes?.data;
      if (!rpcRes?.error && payload && typeof payload === 'object') {
        if (payload.db_size_bytes !== undefined && payload.db_size_bytes !== null) {
          dbSizeBytes = clampNonNegInt(payload.db_size_bytes);
        }
        if (payload.mc_tables_bytes !== undefined && payload.mc_tables_bytes !== null) {
          mcTablesBytes = clampNonNegInt(payload.mc_tables_bytes);
        }
        if (payload.monthly_active_users !== undefined && payload.monthly_active_users !== null) {
          monthlyActiveUsers = clampNonNegInt(payload.monthly_active_users);
        }
      }
    } catch {}
  }

  let todayRequests = 0;
  let monthRequests = 0;
  let monthApiEgressBytes = 0;
  let monthHostingTransferBytes = 0;
  let rollupsAvailable = false;

  if (db && typeof db.from === 'function') {
    try {
      const res = await db
        .from('mc_ops_usage_daily')
        .select('usage_date,worker_requests,api_egress_bytes,hosting_transfer_bytes')
        .gte('usage_date', monthStartDate)
        .limit(40);
      if (!res?.error && Array.isArray(res?.data)) {
        rollupsAvailable = true;
        for (const row of res.data) {
          const reqs = clampNonNegInt(row.worker_requests);
          const apiB = clampNonNegInt(row.api_egress_bytes);
          const hostB = clampNonNegInt(row.hosting_transfer_bytes);
          monthRequests += reqs;
          monthApiEgressBytes += apiB;
          monthHostingTransferBytes += hostB;
          if (String(row.usage_date || '').slice(0, 10) === todayStr) {
            todayRequests += reqs;
          }
        }
      }
    } catch {}
  }

  return {
    dbSizeBytes,
    mcTablesBytes,
    monthlyActiveUsers,
    rollupsAvailable,
    todayRequests,
    monthRequests,
    monthApiEgressBytes,
    monthHostingTransferBytes
  };
}

function calcPct(used, limit) {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(999, Math.round((used / limit) * 1000) / 10);
}

function quotaStatus(pct, hasValue = true) {
  if (!hasValue || pct === null || pct === undefined) return 'unknown';
  if (pct >= 85) return 'danger';
  if (pct >= 70) return 'warn';
  return 'ok';
}

function formatBytesVi(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1).replace('.', ',')} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1).replace('.', ',')} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace('.', ',')} GB`;
}

function formatCountVi(n) {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('vi-VN');
}

function sourceBadgeLabel(source) {
  if (source === 'official') return 'Chính thức';
  if (source === 'estimated') return 'Ước tính';
  return 'Chưa kết nối';
}

export async function collectInfrastructureQuotas({
  db,
  env = {},
  forceRefresh = false,
  now = Date.now(),
  fetchImpl = fetch
} = {}) {
  const cacheKey = `${Boolean(env?.CLOUDFLARE_ANALYTICS_TOKEN)}|${Boolean(env?.GCP_MONITORING_SA_JSON)}|${Boolean(env?.GOOGLE_DRIVE_REFRESH_TOKEN)}|${String(env?.CLOUDFLARE_WORKER_PLAN || '')}|${Boolean(db?._d1)}`;
  if (!forceRefresh && quotaCache && quotaCache.key === cacheKey && quotaCache.expiresAt > now) {
    return quotaCache.value;
  }

  const [hostingRes, cfRes, driveRes, supaRes, d1Res] = await Promise.allSettled([
    fetchFirebaseHostingMetrics(env, { fetchImpl, now }),
    fetchCloudflareWorkerMetrics(env, { fetchImpl, now }),
    fetchGoogleDriveQuota(env, { fetchImpl }),
    fetchSupabaseQuotaAndRollups(db, { now }),
    db?._d1 ? getD1StorageMetrics(db._d1) : Promise.resolve(null)
  ]);

  const hosting = hostingRes.status === 'fulfilled' ? hostingRes.value : { configured: false, ok: false, source: 'estimated' };
  const cf = cfRes.status === 'fulfilled' ? cfRes.value : { configured: false, ok: false, source: 'estimated' };
  const drive = driveRes.status === 'fulfilled' ? driveRes.value : { configured: false, ok: false, source: 'unconfigured' };
  const supa = supaRes.status === 'fulfilled'
    ? supaRes.value
    : { dbSizeBytes: null, mcTablesBytes: null, monthlyActiveUsers: null, rollupsAvailable: false, todayRequests: 0, monthRequests: 0, monthApiEgressBytes: 0, monthHostingTransferBytes: 0 };
  const d1Metrics = d1Res.status === 'fulfilled' ? d1Res.value : null;

  const monthLabel = formatMonthLabel(now);
  const utcDate = getUtcDateString(now);

  // 1. Firebase Hosting (Bandwith 10 GB/month + Storage 10 GB)
  const hostingUsed = hosting.ok ? hosting.bandwidthBytes : supa.monthHostingTransferBytes;
  const hostingSource = hosting.ok ? 'official' : 'estimated';
  const hostingPct = calcPct(hostingUsed, FIREBASE_HOSTING_BANDWIDTH_LIMIT_BYTES);
  const hostingItem = {
    id: 'firebase_hosting',
    name: `Firebase Hosting (${monthLabel})`,
    unit: 'bytes',
    used: hostingUsed,
    limit: FIREBASE_HOSTING_BANDWIDTH_LIMIT_BYTES,
    usedLabel: formatBytesVi(hostingUsed),
    limitLabel: '10 GB',
    pct: hostingPct,
    status: quotaStatus(hostingPct, true),
    source: hostingSource,
    sourceLabel: sourceBadgeLabel(hostingSource),
    detail: hosting.ok
      ? `Băng thông tháng thực đo${hosting.storageBytes !== null ? ` · Lưu trữ web: ${formatBytesVi(hosting.storageBytes)} / 10 GB` : ''}`
      : 'Ước tính từ dữ liệu tải thực của trình duyệt (bỏ qua file cache)',
    consoleUrl: `https://console.firebase.google.com/project/${DEFAULT_GCP_PROJECT_ID}/hosting/usage`
  };

  // 2. Firebase Auth MAU (50,000/month)
  const mauUsed = supa.monthlyActiveUsers;
  const mauSource = mauUsed !== null ? 'estimated' : 'unconfigured';
  const mauPct = calcPct(mauUsed, FIREBASE_AUTH_MAU_LIMIT);
  const authItem = {
    id: 'firebase_auth',
    name: `Firebase Auth (${monthLabel})`,
    unit: 'count',
    used: mauUsed,
    limit: FIREBASE_AUTH_MAU_LIMIT,
    usedLabel: mauUsed !== null ? `${formatCountVi(mauUsed)} MAU` : '—',
    limitLabel: '50.000',
    pct: mauPct,
    status: quotaStatus(mauPct, mauUsed !== null),
    source: mauSource,
    sourceLabel: mauUsed !== null ? 'Đo hệ thống' : 'Chưa kết nối',
    detail: mauUsed !== null
      ? 'Tài khoản hoạt động duy nhất trong tháng (MAU)'
      : 'Chạy migration SQL để thống kê tài khoản hoạt động tháng',
    consoleUrl: `https://console.firebase.google.com/project/${DEFAULT_GCP_PROJECT_ID}/authentication/usage`
  };

  // 3. Cloudflare Worker / Pages Functions (100,000 req/day Free or 10,000,000 req/month Paid)
  const isCfPaid = String(env?.CLOUDFLARE_WORKER_PLAN || '').trim().toLowerCase() === 'paid';
  const cfUsed = isCfPaid
    ? (cf.ok ? cf.requestsMonth : supa.monthRequests)
    : (cf.ok ? cf.requestsToday : supa.todayRequests);
  const cfLimit = isCfPaid ? CLOUDFLARE_WORKER_PAID_MONTHLY_LIMIT : CLOUDFLARE_WORKER_DAILY_LIMIT;
  const cfSource = cf.ok ? 'official' : 'estimated';
  const cfPct = calcPct(cfUsed, cfLimit);
  const cfItem = {
    id: 'cloudflare_worker',
    name: isCfPaid ? `Cloudflare Worker (${monthLabel})` : `Cloudflare Worker (${utcDate})`,
    unit: 'count',
    used: cfUsed,
    limit: cfLimit,
    usedLabel: `${formatCountVi(cfUsed)} req`,
    limitLabel: isCfPaid ? '10.000.000/tháng' : '100.000/ngày',
    pct: cfPct,
    status: quotaStatus(cfPct, true),
    source: cfSource,
    sourceLabel: sourceBadgeLabel(cfSource),
    detail: cf.ok
      ? `Hôm nay: ${formatCountVi(cf.requestsToday)} req · Tháng này: ${formatCountVi(cf.requestsMonth)} req · Lỗi hôm nay: ${formatCountVi(cf.errorsToday)}`
      : (isCfPaid
          ? `Ước tính tháng này · Hôm nay (${utcDate}): ${formatCountVi(supa.todayRequests)} req`
          : 'Ước tính từ số lượt gọi API ghi nhận trong ngày UTC'),
    consoleUrl: `https://dash.cloudflare.com/${DEFAULT_CLOUDFLARE_ACCOUNT_ID}/pages/view/mc-api/metrics`
  };

  // 4. Supabase Database (500 MB)
  const dbUsed = supa.dbSizeBytes;
  const dbSource = dbUsed !== null ? 'official' : 'unconfigured';
  const dbPct = calcPct(dbUsed, SUPABASE_DB_LIMIT_BYTES);
  const dbItem = {
    id: 'supabase_db',
    name: 'Supabase Database',
    unit: 'bytes',
    used: dbUsed,
    limit: SUPABASE_DB_LIMIT_BYTES,
    usedLabel: dbUsed !== null ? formatBytesVi(dbUsed) : '—',
    limitLabel: '500 MB',
    pct: dbPct,
    status: quotaStatus(dbPct, dbUsed !== null),
    source: dbSource,
    sourceLabel: sourceBadgeLabel(dbSource),
    detail: dbUsed !== null
      ? `Bảng nghiệp vụ MC: ${formatBytesVi(supa.mcTablesBytes ?? 0)}`
      : 'Cần chạy SQL migration để bật hàm đo dung lượng DB',
    consoleUrl: `https://supabase.com/dashboard/project/${DEFAULT_SUPABASE_PROJECT_REF}/settings/billing/usage`
  };

  // 5. Supabase Egress (5 GB/month)
  const egressUsed = supa.monthApiEgressBytes;
  const egressPct = calcPct(egressUsed, SUPABASE_EGRESS_LIMIT_BYTES);
  const egressItem = {
    id: 'supabase_egress',
    name: `Supabase Egress (${monthLabel})`,
    unit: 'bytes',
    used: egressUsed,
    limit: SUPABASE_EGRESS_LIMIT_BYTES,
    usedLabel: formatBytesVi(egressUsed),
    limitLabel: '5 GB',
    pct: egressPct,
    status: quotaStatus(egressPct, true),
    source: 'estimated',
    sourceLabel: 'Ước tính',
    detail: `Tổng cộng qua ${formatCountVi(supa.monthRequests)} phản hồi API tháng này`,
    consoleUrl: `https://supabase.com/dashboard/project/${DEFAULT_SUPABASE_PROJECT_REF}/settings/billing/usage`
  };

  // 6. Google Drive storage quota
  const driveLimit = drive.ok && drive.limitBytes ? drive.limitBytes : 15 * 1024 ** 3;
  const driveUsed = drive.ok ? drive.usageBytes : null;
  const drivePct = calcPct(driveUsed, driveLimit);
  const driveItem = {
    id: 'google_drive',
    name: 'Google Drive học liệu',
    unit: 'bytes',
    used: driveUsed,
    limit: driveLimit,
    usedLabel: driveUsed !== null ? formatBytesVi(driveUsed) : '—',
    limitLabel: formatBytesVi(driveLimit),
    pct: drivePct,
    status: quotaStatus(drivePct, driveUsed !== null),
    source: drive.ok ? 'official' : 'unconfigured',
    sourceLabel: sourceBadgeLabel(drive.ok ? 'official' : 'unconfigured'),
    detail: drive.ok
      ? `Trong Drive: ${formatBytesVi(drive.usageInDriveBytes)} · Thùng rác: ${formatBytesVi(drive.usageInTrashBytes)}`
      : 'Không đọc được dung lượng từ Google Drive API',
    consoleUrl: 'https://drive.google.com/drive/quota'
  };

  const items = [hostingItem, authItem, cfItem, dbItem, egressItem, driveItem];
  if (d1Metrics) {
    const d1Limit = isCfPaid ? CLOUDFLARE_D1_PAID_LIMIT_BYTES : CLOUDFLARE_D1_FREE_LIMIT_BYTES;
    const d1Used = d1Metrics.sizeBytes;
    const d1Pct = calcPct(d1Used, d1Limit);
    items.push({
      id: 'cloudflare_d1',
      name: 'Cloudflare D1 (Phòng thi biên)',
      unit: 'bytes',
      used: d1Used,
      limit: d1Limit,
      usedLabel: d1Used !== null ? formatBytesVi(d1Used) : '—',
      limitLabel: isCfPaid ? '5 GB' : '500 MB',
      pct: d1Pct,
      status: quotaStatus(d1Pct, d1Used !== null),
      source: d1Used !== null ? 'official' : 'estimated',
      sourceLabel: d1Used !== null ? 'Đo trực tiếp' : 'Đang hoạt động',
      detail: `Bài làm trên biên: ${formatCountVi(d1Metrics.attemptCount)} · Chờ đồng bộ Supabase: ${formatCountVi(d1Metrics.pendingSupabaseSyncCount)}`,
      consoleUrl: `https://dash.cloudflare.com/${DEFAULT_CLOUDFLARE_ACCOUNT_ID}/workers/d1`
    });
  }

  const result = {
    measuredAt: now,
    cacheTtlMs: QUOTA_CACHE_TTL_MS,
    monthLabel,
    utcDate,
    items
  };

  quotaCache = {
    key: cacheKey,
    expiresAt: now + QUOTA_CACHE_TTL_MS,
    value: result
  };

  return result;
}
