// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Background batched compact sync from Cloudflare D1 -> Supabase Free.
// Prevents 1,000 simultaneous exam submissions from overloading Supabase Nano
// while keeping compact score history (~400 bytes/row) & FK integrity for question reports.

import { extractQuestionIdStubs } from './d1-practice-store.mjs';

const DEFAULT_SYNC_BATCH_SIZE = 50;
const DEFAULT_SYNC_THROTTLE_MS = 5000;
const D1_BACKFILL_MARKER_KEY = '__mc_d1_backfill_v1__';

let lastSyncAttemptAt = 0;
let activeSyncPromise = null;
let backfillVerifiedInIsolate = false;
let activeBackfillPromise = null;

export function resetD1SupabaseSyncState() {
  lastSyncAttemptAt = 0;
  activeSyncPromise = null;
  backfillVerifiedInIsolate = false;
  activeBackfillPromise = null;
}

function safeParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function buildCompactSupabaseAttemptRow(d1Row) {
  if (!d1Row || !d1Row.id || !d1Row.exam_id || !d1Row.uid) return null;
  const rawResponses = safeParse(d1Row.responses, {});
  const oldMeta = rawResponses && typeof rawResponses._attemptMeta === 'object' ? rawResponses._attemptMeta : {};
  const status = d1Row.status === 'submitted' ? 'submitted' : 'in_progress';
  const startedAt = Number(d1Row.started_at || oldMeta.startedAt || d1Row.submitted_at || Date.now());
  const submittedAt = status === 'submitted' ? Number(d1Row.submitted_at || Date.now()) : null;
  const maxScore = Math.max(1, Number(d1Row.max_score || 10));
  const score = Math.max(0, Math.min(maxScore, Number(d1Row.score || 0)));
  const fullscreenExitCount = Math.min(99, Math.max(0, Number(d1Row.fullscreen_exit_count || 0)));
  const submissionReason = ['manual', 'time_expired', 'fullscreen_violation_limit'].includes(d1Row.submission_reason)
    ? d1Row.submission_reason
    : 'manual';

  const compactMeta = {
    attemptNo: Number(oldMeta.attemptNo || 1),
    isPreview: Boolean(Number(d1Row.is_preview)),
    practiceMode: d1Row.practice_mode || 'full',
    sectionKey: d1Row.selected_section || oldMeta.sectionKey || 'all',
    selectedCombination: d1Row.selected_combination || null,
    status,
    startedAt,
    expiresAt: Number(d1Row.deadline_at || oldMeta.expiresAt || 0),
    submittedAt,
    fullscreenExitCount,
    submissionReason,
    revision: Number(d1Row.revision || 1),
    compactInD1: true
  };

  return {
    id: d1Row.id,
    exam_id: d1Row.exam_id,
    uid: d1Row.uid,
    is_preview: Boolean(Number(d1Row.is_preview)),
    practice_mode: d1Row.practice_mode || 'full',
    selected_section: d1Row.selected_section || null,
    selected_combination: d1Row.selected_combination || null,
    status,
    started_at: startedAt,
    deadline_at: Number(d1Row.deadline_at || 0) || null,
    submitted_at: submittedAt,
    active_device_token: null,
    section_states: {},
    attempt_questions: [],
    responses: { _attemptMeta: compactMeta },
    draft_meta: { fullscreenExitCount, submissionReason, compactInD1: true },
    score: status === 'submitted' ? score : 0,
    max_score: status === 'submitted' ? maxScore : 0,
    results: [],
    fullscreen_exit_count: fullscreenExitCount,
    submission_reason: submissionReason,
    revision: Number(d1Row.revision || 1)
  };
}

function isSchemaMissing(err) {
  if (!err) return false;
  const code = String(err.code || '');
  if (['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883'].includes(code)) return true;
  return /schema cache|does not exist|Could not find the/i.test(String(err.message || err.details || ''));
}

async function upsertCompactRowsToSupabase(supabaseDb, compactRows) {
  if (!compactRows.length) return true;
  const table = supabaseDb.from('mc_practice_attempts');
  let res = await table.upsert(compactRows, { onConflict: 'id' });
  if (!res?.error) return true;
  if (isSchemaMissing(res.error)) {
    const noProctor = compactRows.map(({ fullscreen_exit_count: _f, submission_reason: _s, ...rest }) => rest);
    res = await supabaseDb.from('mc_practice_attempts').upsert(noProctor, { onConflict: 'id' });
    if (!res?.error) return true;
    if (isSchemaMissing(res.error)) {
      const noRev = noProctor.map(({ revision: _r, ...rest }) => rest);
      res = await supabaseDb.from('mc_practice_attempts').upsert(noRev, { onConflict: 'id' });
      if (!res?.error) return true;
      if (isSchemaMissing(res.error)) {
        const base = compactRows.map(r => ({
          id: r.id,
          exam_id: r.exam_id,
          uid: r.uid,
          submitted_at: r.submitted_at || r.started_at || Date.now(),
          responses: r.responses,
          score: r.score,
          max_score: Math.max(1, r.max_score || 10),
          results: []
        }));
        res = await supabaseDb.from('mc_practice_attempts').upsert(base, { onConflict: 'id' });
        return !res?.error;
      }
    }
  }
  return false;
}

export async function flushSubmittedAttemptsToSupabase(
  d1,
  supabaseDb,
  {
    batchSize = DEFAULT_SYNC_BATCH_SIZE,
    throttleMs = DEFAULT_SYNC_THROTTLE_MS,
    force = false,
    now = Date.now()
  } = {}
) {
  if (!d1 || typeof d1.prepare !== 'function' || !supabaseDb || typeof supabaseDb.from !== 'function') {
    return { synced: 0, skipped: true };
  }
  if (activeSyncPromise) return activeSyncPromise;
  if (!force && now - lastSyncAttemptAt < throttleMs) {
    return { synced: 0, throttled: true };
  }
  lastSyncAttemptAt = now;

  activeSyncPromise = (async () => {
    try {
      const res = await d1
        .prepare(
          `SELECT id, exam_id, uid, is_preview, practice_mode, selected_section, selected_combination,
                  status, started_at, deadline_at, submitted_at, responses, score, max_score,
                  fullscreen_exit_count, submission_reason, revision
           FROM practice_attempts
           WHERE status = 'submitted' AND supabase_synced = 0
           ORDER BY submitted_at ASC
           LIMIT ?`
        )
        .bind(Math.max(1, Math.min(100, Math.floor(batchSize))))
        .all();
      const rows = res?.results || [];
      if (!rows.length) return { synced: 0 };

      const compactRows = rows.map(buildCompactSupabaseAttemptRow).filter(Boolean);
      if (!compactRows.length) return { synced: 0 };

      const ok = await upsertCompactRowsToSupabase(supabaseDb, compactRows);
      if (!ok) return { synced: 0, error: true };

      const syncedIds = compactRows.map(r => r.id);
      for (let i = 0; i < syncedIds.length; i += 75) {
        const chunk = syncedIds.slice(i, i + 75);
        await d1
          .prepare(`UPDATE practice_attempts SET supabase_synced = 1 WHERE id IN (${chunk.map(() => '?').join(', ')})`)
          .bind(...chunk)
          .run();
      }
      return { synced: syncedIds.length };
    } catch {
      return { synced: 0, error: true };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export function scheduleCompactAttemptSync(d1, supabaseDb, ctx = null, options = {}) {
  if (!d1 || !supabaseDb) return;
  const promise = flushSubmittedAttemptsToSupabase(d1, supabaseDb, options);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(promise.catch(() => {}));
  } else {
    void promise.catch(() => {});
  }
}

/**
 * Ensures a compact parent row exists in Supabase `mc_practice_attempts`
 * before inserting a foreign-key-constrained `mc_question_reports` row.
 */
export async function ensureSupabaseAttemptStub(d1, supabaseDb, attemptId) {
  if (!d1 || typeof d1.prepare !== 'function' || !supabaseDb || typeof supabaseDb.from !== 'function' || !attemptId) {
    return true;
  }
  try {
    const d1Row = await d1
      .prepare(
        `SELECT id, exam_id, uid, is_preview, practice_mode, selected_section, selected_combination,
                status, started_at, deadline_at, submitted_at, responses, score, max_score,
                fullscreen_exit_count, submission_reason, revision
         FROM practice_attempts
         WHERE id = ?`
      )
      .bind(attemptId)
      .first();
    if (!d1Row) return true;
    const compact = buildCompactSupabaseAttemptRow(d1Row);
    if (!compact) return true;
    const ok = await upsertCompactRowsToSupabase(supabaseDb, [compact]);
    if (ok && d1Row.status === 'submitted') {
      await d1.prepare('UPDATE practice_attempts SET supabase_synced = 1 WHERE id = ?').bind(attemptId).run();
    }
    return ok;
  } catch {
    return false;
  }
}

/**
 * One-time idempotent cutover backfill from Supabase -> Cloudflare D1.
 * Preserves active sessions, historical practice attempts, proctor events, and daily usage rollups
 * using the Worker's existing runtime Supabase credentials (zero secrets needed on local disk).
 */
export async function ensureD1BackfilledFromSupabase(d1, supabaseDb, { now = Date.now() } = {}) {
  if (!d1 || typeof d1.prepare !== 'function' || !supabaseDb || typeof supabaseDb.from !== 'function') {
    return { skipped: true };
  }
  if (backfillVerifiedInIsolate) return { alreadyDone: true };
  if (activeBackfillPromise) return activeBackfillPromise;

  activeBackfillPromise = (async () => {
    try {
      const marker = await d1
        .prepare('SELECT sha256 FROM exam_pack_cache WHERE drive_file_id = ?')
        .bind(D1_BACKFILL_MARKER_KEY)
        .first();
      if (marker && marker.sha256 === 'done') {
        backfillVerifiedInIsolate = true;
        return { alreadyDone: true };
      }

      let sessionsCopied = 0;
      let attemptsCopied = 0;
      let proctorCopied = 0;
      let usageCopied = 0;

      // 1. Active sessions (prevent logging out active users during D1 cutover)
      const sessRes = await supabaseDb
        .from('mc_sessions')
        .select('id,uid,created_at,expires_at')
        .gt('expires_at', now)
        .limit(2000);
      if (!sessRes?.error && Array.isArray(sessRes.data)) {
        for (const s of sessRes.data) {
          if (!s?.id || !s?.uid) continue;
          await d1
            .prepare('INSERT OR IGNORE INTO sessions (id, uid, created_at, expires_at) VALUES (?, ?, ?, ?)')
            .bind(s.id, s.uid, Number(s.created_at || now), Number(s.expires_at || now))
            .run();
          sessionsCopied++;
        }
      }

      // 2. Daily ops usage rollups (preserve current month quota estimates)
      const usageRes = await supabaseDb
        .from('mc_ops_usage_daily')
        .select('usage_date,worker_requests,api_egress_bytes,hosting_transfer_bytes')
        .limit(60);
      if (!usageRes?.error && Array.isArray(usageRes.data)) {
        for (const u of usageRes.data) {
          if (!u?.usage_date) continue;
          await d1
            .prepare(
              'INSERT OR IGNORE INTO ops_usage_daily (usage_date, worker_requests, api_egress_bytes, hosting_transfer_bytes, updated_at) VALUES (?, ?, ?, ?, ?)'
            )
            .bind(
              String(u.usage_date).slice(0, 10),
              Number(u.worker_requests || 0),
              Number(u.api_egress_bytes || 0),
              Number(u.hosting_transfer_bytes || 0),
              now
            )
            .run();
          usageCopied++;
        }
      }

      // 3. Historical practice attempts (paginated 200/page)
      for (let from = 0; from < 5000; from += 200) {
        const attRes = await supabaseDb
          .from('mc_practice_attempts')
          .select('*')
          .range(from, from + 199);
        if (attRes?.error || !Array.isArray(attRes.data) || !attRes.data.length) break;
        for (const r of attRes.data) {
          if (!r?.id || !r?.exam_id || !r?.uid) continue;
          const qArr = Array.isArray(r.attempt_questions) ? r.attempt_questions : [];
          const qStubs = extractQuestionIdStubs(qArr);
          const status = r.status || (r.submitted_at ? 'submitted' : 'in_progress');
          await d1
            .prepare(
              `INSERT OR IGNORE INTO practice_attempts (
                id, exam_id, uid, is_preview, practice_mode, selected_section, selected_combination,
                status, started_at, deadline_at, submitted_at, active_device_token, current_section,
                section_states, attempt_questions, question_ids_json, responses, draft_meta,
                draft_updated_at, score, max_score, results, fullscreen_exit_count,
                submission_reason, revision, supabase_synced
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
            )
            .bind(
              r.id,
              r.exam_id,
              r.uid,
              r.is_preview ? 1 : 0,
              r.practice_mode || 'full',
              r.selected_section || null,
              r.selected_combination || null,
              status,
              Number(r.started_at ?? r.submitted_at ?? now),
              r.deadline_at !== null && r.deadline_at !== undefined ? Number(r.deadline_at) : null,
              r.submitted_at !== null && r.submitted_at !== undefined ? Number(r.submitted_at) : null,
              r.active_device_token || null,
              Number(r.current_section || 1),
              JSON.stringify(r.section_states || {}),
              JSON.stringify(qArr),
              JSON.stringify(qStubs),
              JSON.stringify(r.responses || {}),
              JSON.stringify(r.draft_meta || {}),
              Number(r.draft_updated_at ?? r.submitted_at ?? r.started_at ?? now),
              Number(r.score ?? 0),
              Number(r.max_score ?? 0),
              JSON.stringify(Array.isArray(r.results) ? r.results : []),
              Number(r.fullscreen_exit_count ?? 0),
              r.submission_reason || 'manual',
              Number(r.revision ?? 1)
            )
            .run();
          attemptsCopied++;
        }
        if (attRes.data.length < 200) break;
      }

      // 4. Historical proctor events (only if table currently has 0 rows)
      const existingEvCount = await d1.prepare('SELECT COUNT(*) AS cnt FROM practice_proctor_events').first();
      if (Number(existingEvCount?.cnt || 0) === 0) {
        for (let from = 0; from < 5000; from += 500) {
          const evRes = await supabaseDb
            .from('mc_practice_proctor_events')
            .select('*')
            .range(from, from + 499);
          if (evRes?.error || !Array.isArray(evRes.data) || !evRes.data.length) break;
          for (const ev of evRes.data) {
            if (!ev?.attempt_id || !ev?.exam_id || !ev?.uid || !ev?.event_type) continue;
            await d1
              .prepare(
                `INSERT INTO practice_proctor_events (
                  created_at, attempt_id, exam_id, uid, exam_type, exam_title, event_type,
                  warning_count, max_warnings, section_key, question_number, device_type,
                  viewport, detail, meta
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                Number(ev.created_at || now),
                ev.attempt_id,
                ev.exam_id,
                ev.uid,
                ev.exam_type || 'thptqg',
                ev.exam_title || '',
                ev.event_type,
                Number(ev.warning_count || 0),
                Number(ev.max_warnings || 3),
                ev.section_key || 'all',
                ev.question_number !== null && ev.question_number !== undefined ? Number(ev.question_number) : null,
                ev.device_type || 'unknown',
                ev.viewport || '',
                ev.detail || '',
                JSON.stringify(ev.meta || {})
              )
              .run();
            proctorCopied++;
          }
          if (evRes.data.length < 500) break;
        }
      }

      await d1
        .prepare(
          `INSERT INTO exam_pack_cache (drive_file_id, sha256, payload_json, updated_at)
           VALUES (?, 'done', ?, ?)
           ON CONFLICT(drive_file_id) DO UPDATE SET sha256 = 'done', payload_json = excluded.payload_json, updated_at = excluded.updated_at`
        )
        .bind(
          D1_BACKFILL_MARKER_KEY,
          JSON.stringify({ sessionsCopied, attemptsCopied, proctorCopied, usageCopied, completedAt: now }),
          now
        )
        .run();

      backfillVerifiedInIsolate = true;
      return { migrated: true, sessionsCopied, attemptsCopied, proctorCopied, usageCopied };
    } catch {
      return { error: true };
    } finally {
      activeBackfillPromise = null;
    }
  })();

  return activeBackfillPromise;
}
