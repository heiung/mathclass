#!/usr/bin/env node
// Copyright (c) 2026 HeiuNG. All Rights Reserved.
/**
 * Khởi tạo kiến trúc Hybrid Cloudflare D1 (mc-auth) cho dự án Trung tâm bồi dưỡng năng khiếu (MC):
 * 1. Áp dụng lược đồ worker/schema.sql lên D1 `mc-auth` (tài khoản admin@example.com).
 * 2. Gắn binding `MC_D1` vào Cloudflare Pages project `mc-api` (bảo toàn mọi biến môi trường hiện có).
 * 3. Tùy chọn `--backfill`: Đồng bộ một lần (INSERT OR IGNORE) lịch sử `mc_practice_attempts`
 *    và `mc_practice_proctor_events` từ Supabase sang D1 với `supabase_synced = 1`.
 */

import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createClient } from '@supabase/supabase-js';
import { extractQuestionIdStubs } from '../worker/d1-practice-store.mjs';

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const D1_NAME = process.env.MC_D1_NAME || 'mc-auth';
const D1_ID = process.env.MC_D1_ID || '';
const PAGES_PROJECT = process.env.CLOUDFLARE_PAGES_PROJECT || 'mc-api';
const SUPABASE_URL_EXPECTED = process.env.SUPABASE_URL || '';

const args = new Set(process.argv.slice(2));
const doSchema = !args.has('--skip-schema');
const doBind = !args.has('--skip-bind');
const doBackfill = args.has('--backfill');

function runWrangler(wranglerArgs) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'npx.cmd' : 'npx';
  return execFileSync(cmd, ['wrangler', ...wranglerArgs], {
    stdio: 'inherit',
    shell: isWin
  });
}

async function readWranglerOAuthToken() {
  const candidates = [
    join(process.env.APPDATA || '', 'xdg.config', '.wrangler', 'config', 'default.toml'),
    join(homedir(), '.config', '.wrangler', 'config', 'default.toml')
  ].filter(Boolean);
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    const raw = await readFile(filePath, 'utf8');
    const match = /^\s*oauth_token\s*=\s*"([^"]+)"/m.exec(raw);
    if (match?.[1]) return match[1];
  }
  throw new Error('Không tìm thấy phiên đăng nhập Wrangler. Hãy chạy `npx wrangler login` bằng tài khoản admin@example.com.');
}

async function attachD1BindingToPages() {
  // Trigger wrangler whoami first so Wrangler automatically refreshes OAuth token if near expiry.
  runWrangler(['whoami']);
  const token = await readWranglerOAuthToken();
  const baseUrl = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}`;

  const getResp = await fetch(baseUrl, {
    headers: { authorization: `Bearer ${token}` }
  });
  const getJson = await getResp.json();
  if (!getResp.ok || !getJson?.success) {
    throw new Error(`Không thể đọc cấu hình dự án Pages ${PAGES_PROJECT} (HTTP ${getResp.status}).`);
  }

  const prodD1 = { ...(getJson.result?.deployment_configs?.production?.d1_databases || {}) };
  const prevD1 = { ...(getJson.result?.deployment_configs?.preview?.d1_databases || {}) };

  const alreadyBound =
    prodD1.MC_D1?.id === D1_ID &&
    prevD1.MC_D1?.id === D1_ID;

  if (alreadyBound) {
    console.log(`[D1 Bind] Binding MC_D1 (${D1_ID}) đã được gắn sẵn trên cả production và preview của ${PAGES_PROJECT}.`);
    return;
  }

  prodD1.MC_D1 = { id: D1_ID };
  prevD1.MC_D1 = { id: D1_ID };

  const patchResp = await fetch(baseUrl, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      deployment_configs: {
        production: { d1_databases: prodD1 },
        preview: { d1_databases: prevD1 }
      }
    })
  });
  const patchJson = await patchResp.json();
  if (!patchResp.ok || !patchJson?.success) {
    throw new Error(`Không thể gắn binding MC_D1 lên ${PAGES_PROJECT} (HTTP ${patchResp.status}).`);
  }
  console.log(`[D1 Bind] Đã gắn thành công binding MC_D1 -> ${D1_NAME} (${D1_ID}) lên ${PAGES_PROJECT} (bảo toàn nguyên biến môi trường).`);
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  const s = typeof val === 'string' ? val : JSON.stringify(val);
  return `'${s.replaceAll("'", "''")}'`;
}

async function backfillSupabaseToD1() {
  const supabaseUrl = process.env.SUPABASE_URL || SUPABASE_URL_EXPECTED;
  const supabaseSecret = process.env.SUPABASE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseSecret) {
    console.log('[Backfill] Bỏ qua vì chưa có biến môi trường SUPABASE_SECRET trong phiên hiện tại.');
    return;
  }
  const db = createClient(supabaseUrl, supabaseSecret, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const sqlLines = [];
  let attemptCount = 0;
  let proctorCount = 0;

  // 1. Backfill mc_practice_attempts
  for (let from = 0; ; from += 500) {
    const { data: rows, error } = await db
      .from('mc_practice_attempts')
      .select('*')
      .range(from, from + 499);
    if (error) throw new Error(`Lỗi đọc mc_practice_attempts từ Supabase: ${error.message}`);
    if (!rows || !rows.length) break;

    for (const r of rows) {
      const qStubs = extractQuestionIdStubs(Array.isArray(r.attempt_questions) ? r.attempt_questions : []);
      const cols = [
        'id', 'exam_id', 'uid', 'is_preview', 'practice_mode', 'selected_section',
        'selected_combination', 'status', 'started_at', 'deadline_at', 'submitted_at',
        'active_device_token', 'current_section', 'section_states', 'attempt_questions',
        'question_ids_json', 'responses', 'draft_meta', 'draft_updated_at',
        'score', 'max_score', 'results', 'fullscreen_exit_count', 'submission_reason',
        'revision', 'supabase_synced'
      ];
      const vals = [
        r.id,
        r.exam_id,
        r.uid,
        Boolean(r.is_preview),
        r.practice_mode || 'full',
        r.selected_section || null,
        r.selected_combination || null,
        r.status || (r.submitted_at ? 'submitted' : 'in_progress'),
        r.started_at ?? r.submitted_at ?? Date.now(),
        r.deadline_at ?? null,
        r.submitted_at ?? null,
        r.active_device_token ?? null,
        Number(r.current_section || 1),
        JSON.stringify(r.section_states || {}),
        JSON.stringify(Array.isArray(r.attempt_questions) ? r.attempt_questions : []),
        JSON.stringify(qStubs),
        JSON.stringify(r.responses || {}),
        JSON.stringify(r.draft_meta || {}),
        r.draft_updated_at ?? r.submitted_at ?? r.started_at ?? Date.now(),
        Number(r.score ?? 0),
        Number(r.max_score ?? 0),
        JSON.stringify(Array.isArray(r.results) ? r.results : []),
        Number(r.fullscreen_exit_count ?? 0),
        r.submission_reason || 'manual',
        Number(r.revision ?? 1),
        1
      ];
      sqlLines.push(
        `INSERT OR IGNORE INTO practice_attempts (${cols.join(', ')}) VALUES (${vals.map(sqlLiteral).join(', ')});`
      );
      attemptCount++;
    }
    if (rows.length < 500) break;
  }

  // 2. Backfill mc_practice_proctor_events
  for (let from = 0; ; from += 500) {
    const { data: rows, error } = await db
      .from('mc_practice_proctor_events')
      .select('*')
      .range(from, from + 499);
    if (error) {
      if (String(error.code || '') === '42P01' || /does not exist/i.test(String(error.message || ''))) break;
      throw new Error(`Lỗi đọc mc_practice_proctor_events từ Supabase: ${error.message}`);
    }
    if (!rows || !rows.length) break;

    for (const r of rows) {
      const cols = [
        'created_at', 'attempt_id', 'exam_id', 'uid', 'exam_type', 'exam_title',
        'event_type', 'warning_count', 'max_warnings', 'section_key', 'question_number',
        'device_type', 'viewport', 'detail', 'meta'
      ];
      const vals = [
        Number(r.created_at || Date.now()),
        r.attempt_id,
        r.exam_id,
        r.uid,
        r.exam_type || 'thptqg',
        r.exam_title || '',
        r.event_type,
        Number(r.warning_count || 0),
        Number(r.max_warnings || 3),
        r.section_key || 'all',
        r.question_number ?? null,
        r.device_type || 'unknown',
        r.viewport || '',
        r.detail || '',
        JSON.stringify(r.meta || {})
      ];
      sqlLines.push(
        `INSERT INTO practice_proctor_events (${cols.join(', ')}) SELECT ${vals.map(sqlLiteral).join(', ')} WHERE NOT EXISTS (SELECT 1 FROM practice_proctor_events WHERE created_at = ${sqlLiteral(vals[0])} AND attempt_id = ${sqlLiteral(vals[1])} AND event_type = ${sqlLiteral(vals[6])});`
      );
      proctorCount++;
    }
    if (rows.length < 500) break;
  }

  if (!sqlLines.length) {
    console.log('[Backfill] Không có dữ liệu bài thi/giám sát lịch sử nào cần đồng bộ sang D1.');
    return;
  }

  await mkdir(resolve('.local'), { recursive: true });
  const relTmpFile = join('.local', `d1-backfill-${Date.now()}.sql`);
  const tmpFile = resolve(relTmpFile);
  try {
    // Execute in batches of 150 SQL statements so Wrangler D1 remote stays well within payload limits.
    for (let i = 0; i < sqlLines.length; i += 150) {
      const slice = sqlLines.slice(i, i + 150).join('\n');
      await writeFile(tmpFile, slice, 'utf8');
      runWrangler(['d1', 'execute', D1_NAME, '--remote', '--yes', '--file', relTmpFile]);
    }
    console.log(`[Backfill] Đã đồng bộ xong ${attemptCount} lượt làm bài và ${proctorCount} sự kiện giám sát sang D1 ${D1_NAME}.`);
  } finally {
    await unlink(tmpFile).catch(() => {});
  }
}

async function main() {
  if (doSchema) {
    console.log(`[D1 Schema] Đang áp dụng worker/schema.sql lên cơ sở dữ liệu D1 ${D1_NAME}...`);
    runWrangler(['d1', 'execute', D1_NAME, '--remote', '--yes', '--file', 'worker/schema.sql']);
  }
  if (doBind) {
    await attachD1BindingToPages();
  }
  if (doBackfill) {
    await backfillSupabaseToD1();
  }
  console.log('[Hoàn tất] Hạ tầng Cloudflare D1 Hybrid đã sẵn sàng.');
}

main().catch(err => {
  console.error('[Lỗi thiết lập D1 Hybrid]', err?.message || err);
  process.exit(1);
});
