// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash, createHmac, randomUUID } from 'node:crypto';

export const CONSENT_SCOPE_LABELS = Object.freeze({
  account_signup: 'Đăng ký tài khoản hệ thống',
  staff_request: 'Đăng ký vai trò Giáo viên / Trợ giảng',
  enrollment_submit: 'Nộp hồ sơ đăng ký học tập',
  guardian_verification: 'Giáo viên / Quản trị viên xác minh đồng ý của phụ huynh (HS dưới 16 tuổi)'
});

const VALID_SCOPES = new Set(Object.keys(CONSENT_SCOPE_LABELS));

export function normalizePolicyVersion(raw, fallback = '1.2') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 20 || /[\u0000-\u001f\u007f]/.test(trimmed)) return fallback;
  return trimmed;
}

export function hashConsentEmail(email, secret) {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return '';
  if (typeof secret !== 'string' || secret.length < 16) return '';
  const key = createHmac('sha256', secret).update('mc:consent-email:v1').digest();
  return createHmac('sha256', key).update(cleanEmail).digest('hex');
}

export function isMissingConsentSchemaError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (['PGRST202', 'PGRST204', 'PGRST205', '42883', '42P01', '42703'].includes(code)) return true;
  const text = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
  return (
    text.includes('mc_record_consent') ||
    text.includes('mc_consent_logs') ||
    text.includes('consented_at') ||
    text.includes('consented_policy_version') ||
    text.includes('staff_consented_at') ||
    text.includes('no such table: consent_logs')
  );
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (typeof k !== 'string' || !k || k.length > 40) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 160);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function makeConsentId(idempotencyKey) {
  if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
    return 'cns_' + createHash('sha256').update(idempotencyKey.trim()).digest('hex').slice(0, 32);
  }
  return 'cns_' + randomUUID().replace(/-/g, '');
}

function toMs(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  if (typeof val === 'string' && val.trim()) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export async function recordDurableConsent({
  db,
  d1 = null,
  env = null,
  uid,
  email = '',
  scope,
  policyVersion = '1.2',
  consentedAt = Date.now(),
  authProvider = '',
  ipHash = '',
  meta = {},
  idempotencyKey = '',
  skipSupabase = false
} = {}) {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid || cleanUid.length > 128 || !VALID_SCOPES.has(scope)) {
    return { savedD1: false, savedSupabase: false, id: null };
  }
  const cleanPolicy = normalizePolicyVersion(policyVersion, '1.2');
  const ts = Number.isFinite(Number(consentedAt)) && Number(consentedAt) > 0 ? Math.round(Number(consentedAt)) : Date.now();
  const cleanProvider = typeof authProvider === 'string' ? authProvider.trim().slice(0, 40) : '';
  const cleanIpHash = typeof ipHash === 'string' ? ipHash.trim().slice(0, 64) : '';
  const emailHash = hashConsentEmail(email, env?.MAIL_SECRET);
  const safeMeta = sanitizeMeta(meta);
  const id = makeConsentId(idempotencyKey);

  let savedD1 = false;
  const edgeD1 = d1 || db?._d1 || null;
  if (edgeD1 && typeof edgeD1.prepare === 'function') {
    try {
      await edgeD1
        .prepare(
          'INSERT OR IGNORE INTO consent_logs (id, uid, consent_scope, policy_version, consented_at, auth_provider, email_hash, ip_hash, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(id, cleanUid, scope, cleanPolicy, ts, cleanProvider, emailHash, cleanIpHash, JSON.stringify(safeMeta))
        .run();
      savedD1 = true;
    } catch {}
  }

  let savedSupabase = false;
  if (skipSupabase) {
    return { savedD1, savedSupabase, id };
  }
  let triedRpcMissing = false;
  if (db && typeof db.rpc === 'function') {
    try {
      const rpcRes = await db.rpc('mc_record_consent', {
        p_id: id,
        p_uid: cleanUid,
        p_scope: scope,
        p_policy: cleanPolicy,
        p_consented_at: ts,
        p_provider: cleanProvider,
        p_email_hash: emailHash,
        p_ip_hash: cleanIpHash,
        p_meta: safeMeta
      });
      if (!rpcRes?.error) {
        savedSupabase = true;
      } else if (isMissingConsentSchemaError(rpcRes.error)) {
        triedRpcMissing = true;
      }
    } catch {
      triedRpcMissing = true;
    }
  } else {
    triedRpcMissing = true;
  }

  if (!savedSupabase && triedRpcMissing && db && typeof db.from === 'function') {
    try {
      const tbl = db.from('mc_consent_logs');
      if (tbl && typeof tbl.insert === 'function') {
        const insRes = await tbl.insert({
          id,
          uid: cleanUid,
          consent_scope: scope,
          policy_version: cleanPolicy,
          consented_at: ts,
          auth_provider: cleanProvider,
          email_hash: emailHash,
          ip_hash: cleanIpHash,
          meta: safeMeta
        });
        if (!insRes?.error || insRes.error.code === '23505') {
          savedSupabase = true;
        }
      }
    } catch {}
  }

  return { savedD1, savedSupabase, id };
}

export async function syncSignupConsentToAccount({ db, d1 = null, uid } = {}) {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid || !db || typeof db.rpc !== 'function') return false;

  let signupRow = null;
  const edgeD1 = d1 || db?._d1 || null;
  if (edgeD1 && typeof edgeD1.prepare === 'function') {
    try {
      const row = await edgeD1
        .prepare(
          "SELECT id, consent_scope, policy_version, consented_at, auth_provider, email_hash, ip_hash, meta FROM consent_logs WHERE uid = ? AND consent_scope = 'account_signup' ORDER BY consented_at ASC LIMIT 1"
        )
        .bind(cleanUid)
        .first();
      if (row) {
        let parsedMeta = {};
        try {
          parsedMeta = typeof row.meta === 'string' ? JSON.parse(row.meta) : (row.meta || {});
        } catch {}
        signupRow = {
          id: row.id,
          scope: row.consent_scope || 'account_signup',
          policyVersion: row.policy_version || '1.2',
          consentedAt: toMs(row.consented_at) || Date.now(),
          authProvider: row.auth_provider || '',
          emailHash: row.email_hash || '',
          ipHash: row.ip_hash || '',
          meta: sanitizeMeta(parsedMeta)
        };
      }
    } catch {}
  }

  if (!signupRow && typeof db.from === 'function') {
    try {
      const tbl = db.from('mc_consent_logs');
      if (tbl && typeof tbl.select === 'function') {
        const res = await tbl
          .select('id,consent_scope,policy_version,consented_at,auth_provider,email_hash,ip_hash,meta')
          .eq('uid', cleanUid)
          .eq('consent_scope', 'account_signup')
          .order('consented_at', { ascending: true })
          .limit(1);
        const row = Array.isArray(res?.data) ? res.data[0] : null;
        if (!res?.error && row) {
          signupRow = {
            id: row.id,
            scope: row.consent_scope || 'account_signup',
            policyVersion: row.policy_version || '1.2',
            consentedAt: toMs(row.consented_at) || Date.now(),
            authProvider: row.auth_provider || '',
            emailHash: row.email_hash || '',
            ipHash: row.ip_hash || '',
            meta: sanitizeMeta(row.meta)
          };
        }
      }
    } catch {}
  }

  if (!signupRow) return false;

  try {
    const rpcRes = await db.rpc('mc_record_consent', {
      p_id: signupRow.id,
      p_uid: cleanUid,
      p_scope: signupRow.scope,
      p_policy: normalizePolicyVersion(signupRow.policyVersion, '1.2'),
      p_consented_at: signupRow.consentedAt,
      p_provider: signupRow.authProvider,
      p_email_hash: signupRow.emailHash,
      p_ip_hash: signupRow.ipHash,
      p_meta: signupRow.meta
    });
    return !rpcRes?.error;
  } catch {
    return false;
  }
}

export async function listUserConsentHistory({
  db,
  d1 = null,
  uid,
  accountRow = null,
  enrollmentAuditRows = []
} = {}) {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid) return [];

  const collected = [];

  const pushEntry = ({ id = '', scope, policyVersion, recordedAtMs, authProvider = '', requestId = null, version = null, role = null }) => {
    if (!VALID_SCOPES.has(scope)) return;
    const pv = normalizePolicyVersion(policyVersion, '');
    if (!pv) return;
    const ms = toMs(recordedAtMs);
    collected.push({
      id: String(id || '').trim(),
      scope,
      scopeLabel: CONSENT_SCOPE_LABELS[scope],
      policyVersion: pv,
      recordedAtMs: ms,
      recordedAt: ms ? new Date(ms).toISOString() : null,
      ...(authProvider ? { authProvider } : {}),
      ...(requestId ? { requestId } : {}),
      ...(version !== null && version !== undefined ? { version } : {}),
      ...(role ? { role } : {})
    });
  };

  // 1. Cloudflare D1 durable consent_logs
  const edgeD1 = d1 || db?._d1 || null;
  if (edgeD1 && typeof edgeD1.prepare === 'function') {
    try {
      const res = await edgeD1
        .prepare('SELECT id, consent_scope, policy_version, consented_at, auth_provider, meta FROM consent_logs WHERE uid = ? ORDER BY consented_at DESC LIMIT 100')
        .bind(cleanUid)
        .all();
      for (const row of res?.results || []) {
        let meta = {};
        try {
          meta = typeof row.meta === 'string' ? JSON.parse(row.meta) : (row.meta || {});
        } catch {}
        pushEntry({
          id: row.id,
          scope: row.consent_scope,
          policyVersion: row.policy_version,
          recordedAtMs: row.consented_at,
          authProvider: row.auth_provider || '',
          requestId: meta?.requestId || null,
          version: meta?.version ?? null,
          role: meta?.role || meta?.applicantRole || null
        });
      }
    } catch {}
  }

  // 2. Supabase durable mc_consent_logs
  if (db && typeof db.from === 'function') {
    try {
      const tbl = db.from('mc_consent_logs');
      if (tbl && typeof tbl.select === 'function') {
        const res = await tbl
          .select('id,consent_scope,policy_version,consented_at,auth_provider,meta')
          .eq('uid', cleanUid)
          .order('consented_at', { ascending: false })
          .limit(100);
        if (!res?.error && Array.isArray(res?.data)) {
          for (const row of res.data) {
            const meta = row.meta && typeof row.meta === 'object' ? row.meta : {};
            pushEntry({
              id: row.id,
              scope: row.consent_scope,
              policyVersion: row.policy_version,
              recordedAtMs: row.consented_at,
              authProvider: row.auth_provider || '',
              requestId: meta?.requestId || null,
              version: meta?.version ?? null,
              role: meta?.role || meta?.applicantRole || null
            });
          }
        }
      }
    } catch {}
  }

  // 3. Account-level stamped consent columns on mc_accounts
  if (accountRow && typeof accountRow === 'object') {
    if (accountRow.consented_at && accountRow.consented_policy_version) {
      pushEntry({
        scope: 'account_signup',
        policyVersion: accountRow.consented_policy_version,
        recordedAtMs: accountRow.consented_at
      });
    }
    if (accountRow.staff_consented_at && accountRow.staff_consented_policy_version) {
      pushEntry({
        scope: 'staff_request',
        policyVersion: accountRow.staff_consented_policy_version,
        recordedAtMs: accountRow.staff_consented_at
      });
    }
  }

  // 4. Legacy/primary enrollment audit rows (mc_enrollment_audit)
  for (const row of Array.isArray(enrollmentAuditRows) ? enrollmentAuditRows : []) {
    if (typeof row?.event === 'string' && row.event.startsWith('consent_privacy:')) {
      pushEntry({
        scope: 'enrollment_submit',
        policyVersion: row.event.slice('consent_privacy:'.length),
        recordedAtMs: row.created_at,
        requestId: row.request_id || null,
        version: row.version ?? null
      });
    }
  }

  // Deduplicate across D1 + Supabase + mc_accounts + mc_enrollment_audit
  const byKey = new Map();
  for (const entry of collected) {
    const bucket = entry.recordedAtMs ? Math.floor(entry.recordedAtMs / 60000) : 0;
    const dedupKey =
      entry.scope === 'enrollment_submit' && entry.version !== null && entry.version !== undefined
        ? `${entry.scope}:${entry.policyVersion}:v${entry.version}`
        : `${entry.scope}:${entry.policyVersion}:${bucket}`;
    const existing = byKey.get(dedupKey);
    if (!existing) {
      byKey.set(dedupKey, entry);
    } else {
      // Merge richer metadata (e.g. requestId/authProvider/role) if present
      byKey.set(dedupKey, {
        ...existing,
        ...(entry.authProvider && !existing.authProvider ? { authProvider: entry.authProvider } : {}),
        ...(entry.requestId && !existing.requestId ? { requestId: entry.requestId } : {}),
        ...(entry.version !== undefined && existing.version === undefined ? { version: entry.version } : {}),
        ...(entry.role && !existing.role ? { role: entry.role } : {})
      });
    }
  }

  return [...byKey.values()]
    .sort((a, b) => (b.recordedAtMs || 0) - (a.recordedAtMs || 0))
    .map(({ id: _id, recordedAtMs: _ms, ...rest }) => rest);
}

export async function readEnrollmentConsentMetaMap(d1, uids = []) {
  const result = new Map();
  const edgeD1 = d1?._d1 || d1 || null;
  if (!edgeD1 || typeof edgeD1.prepare !== 'function') return result;
  const cleanUids = [...new Set((Array.isArray(uids) ? uids : []).filter(u => typeof u === 'string' && u.trim()))];
  if (!cleanUids.length) return result;

  const CHUNK_SIZE = 50;
  for (let i = 0; i < cleanUids.length; i += CHUNK_SIZE) {
    const chunk = cleanUids.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    try {
      const res = await edgeD1
        .prepare(
          `SELECT uid, meta FROM consent_logs WHERE consent_scope = 'enrollment_submit' AND uid IN (${placeholders}) ORDER BY consented_at DESC`
        )
        .bind(...chunk)
        .all();
      for (const row of res?.results || []) {
        if (!row?.uid || result.has(row.uid)) continue;
        let parsed = {};
        try {
          parsed = typeof row.meta === 'string' ? JSON.parse(row.meta) : (row.meta || {});
        } catch {}
        result.set(row.uid, parsed && typeof parsed === 'object' ? parsed : {});
      }
    } catch {}
  }
  return result;
}
