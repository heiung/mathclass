// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Cloudflare D1 Practice Store & Hybrid Database Router for MC.
// Routes hot runtime tables (attempts, proctoring, sessions, presence, rate limits, ops usage)
// to Cloudflare D1 while keeping management/catalog tables on Supabase Free.

import { ApiError } from './policy-primitives.mjs';

const D1_MAX_IN_CHUNK = 75;

const TABLE_SPECS = {
  mc_sessions: {
    d1Table: 'sessions',
    pk: 'id',
    columns: new Set(['id', 'uid', 'created_at', 'expires_at']),
    jsonCols: new Set(),
    boolCols: new Set()
  },
  mc_otp_challenges: {
    d1Table: 'otp_challenges',
    pk: 'uid',
    columns: new Set(['uid', 'version', 'payload']),
    jsonCols: new Set(['payload']),
    boolCols: new Set()
  },
  mc_rate_limits: {
    d1Table: 'rate_limits',
    pk: 'id',
    columns: new Set(['id', 'count', 'expires_at']),
    jsonCols: new Set(),
    boolCols: new Set()
  },
  mc_active_presence: {
    d1Table: 'active_presence',
    pk: 'session_id',
    columns: new Set([
      'session_id', 'uid', 'active_role', 'current_path', 'last_seen_at', 'started_at',
      'rtt_ms', 'api_latency_ms', 'downlink_mbps', 'effective_type', 'signal_quality',
      'client_error_count', 'request_count', 'device_type', 'browser_label',
      'cf_colo', 'cf_country', 'ip_hash', 'visibility_state'
    ]),
    jsonCols: new Set(),
    boolCols: new Set()
  },
  mc_ops_usage_daily: {
    d1Table: 'ops_usage_daily',
    pk: 'usage_date',
    columns: new Set(['usage_date', 'worker_requests', 'api_egress_bytes', 'hosting_transfer_bytes', 'updated_at']),
    jsonCols: new Set(),
    boolCols: new Set()
  },
  mc_practice_attempts: {
    d1Table: 'practice_attempts',
    pk: 'id',
    columns: new Set([
      'id', 'exam_id', 'uid', 'is_preview', 'practice_mode', 'selected_section',
      'selected_combination', 'status', 'started_at', 'deadline_at', 'submitted_at',
      'active_device_token', 'current_section', 'section_states', 'attempt_questions',
      'question_ids_json', 'responses', 'draft_meta', 'draft_updated_at',
      'score', 'max_score', 'results', 'fullscreen_exit_count', 'submission_reason',
      'revision', 'supabase_synced'
    ]),
    jsonCols: new Set(['section_states', 'attempt_questions', 'question_ids_json', 'responses', 'draft_meta', 'results']),
    boolCols: new Set(['is_preview'])
  },
  mc_practice_proctor_events: {
    d1Table: 'practice_proctor_events',
    pk: 'id',
    columns: new Set([
      'id', 'created_at', 'attempt_id', 'exam_id', 'uid', 'exam_type', 'exam_title',
      'event_type', 'warning_count', 'max_warnings', 'section_key', 'question_number',
      'device_type', 'viewport', 'detail', 'meta'
    ]),
    jsonCols: new Set(['meta']),
    boolCols: new Set()
  }
};

function safeJsonParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function extractQuestionIdStubs(attemptQuestions) {
  if (!Array.isArray(attemptQuestions)) return [];
  return attemptQuestions
    .filter(q => q && typeof q.id === 'string' && q.id)
    .map(q => ({ id: q.id, section: q.section || 'part_1' }));
}

function serializeValue(spec, col, val) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (spec.boolCols.has(col)) return val ? 1 : 0;
  if (spec.jsonCols.has(col)) {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

function deserializeRow(spec, rawRow, aliasPaths = []) {
  if (!rawRow || typeof rawRow !== 'object') return rawRow;
  const out = {};
  for (const [k, v] of Object.entries(rawRow)) {
    if (v === null || v === undefined) {
      out[k] = v;
    } else if (spec.boolCols.has(k)) {
      out[k] = Boolean(Number(v));
    } else if (spec.jsonCols.has(k)) {
      out[k] = safeJsonParse(v, k === 'attempt_questions' || k === 'results' || k === 'question_ids_json' ? [] : {});
    } else {
      out[k] = v;
    }
  }
  for (const ap of aliasPaths) {
    if (typeof out[ap.alias] === 'string' && (out[ap.alias].startsWith('{') || out[ap.alias].startsWith('['))) {
      out[ap.alias] = safeJsonParse(out[ap.alias], out[ap.alias]);
    }
  }
  return out;
}

function assertValidCol(spec, col) {
  if (!spec.columns.has(col)) {
    throw new Error(`Invalid column "${col}" for D1 table "${spec.d1Table}"`);
  }
  return col;
}

function parseSelectExpression(spec, selectStr) {
  const raw = String(selectStr || '*').trim();
  if (!raw || raw === '*') {
    return { sqlCols: '*', aliasPaths: [] };
  }
  const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
  const sqlParts = [];
  const aliasPaths = [];
  for (const part of parts) {
    const jsonAliasMatch = /^([A-Za-z_][A-Za-z0-9_]*):([A-Za-z_][A-Za-z0-9_]*)((?:->[A-Za-z0-9_]+)+)$/.exec(part);
    if (jsonAliasMatch) {
      const alias = jsonAliasMatch[1];
      const baseCol = assertValidCol(spec, jsonAliasMatch[2]);
      const segments = jsonAliasMatch[3].split('->').filter(Boolean);
      const jsonPath = `$.${segments.join('.')}`;
      sqlParts.push(`json_extract(${baseCol}, '${jsonPath}') AS ${alias}`);
      aliasPaths.push({ alias, baseCol, jsonPath });
      continue;
    }
    const cleanCol = part.replace(/^"|"$/g, '');
    assertValidCol(spec, cleanCol);
    sqlParts.push(cleanCol);
  }
  return { sqlCols: sqlParts.length ? sqlParts.join(', ') : '*', aliasPaths };
}

function buildWhereClause(spec, filters) {
  const clauses = [];
  const params = [];
  for (const f of filters) {
    const col = assertValidCol(spec, f.col);
    if (f.op === 'eq') {
      if (f.val === null) {
        clauses.push(`${col} IS NULL`);
      } else {
        clauses.push(`${col} = ?`);
        params.push(serializeValue(spec, col, f.val));
      }
    } else if (f.op === 'neq') {
      if (f.val === null) {
        clauses.push(`${col} IS NOT NULL`);
      } else {
        clauses.push(`${col} != ?`);
        params.push(serializeValue(spec, col, f.val));
      }
    } else if (f.op === 'gt') {
      clauses.push(`${col} > ?`);
      params.push(serializeValue(spec, col, f.val));
    } else if (f.op === 'gte') {
      clauses.push(`${col} >= ?`);
      params.push(serializeValue(spec, col, f.val));
    } else if (f.op === 'lt') {
      clauses.push(`${col} < ?`);
      params.push(serializeValue(spec, col, f.val));
    } else if (f.op === 'lte') {
      clauses.push(`${col} <= ?`);
      params.push(serializeValue(spec, col, f.val));
    } else if (f.op === 'is') {
      if (f.val === null) clauses.push(`${col} IS NULL`);
      else {
        clauses.push(`${col} = ?`);
        params.push(serializeValue(spec, col, f.val));
      }
    } else if (f.op === 'not_is') {
      if (f.val === null) clauses.push(`${col} IS NOT NULL`);
      else {
        clauses.push(`${col} != ?`);
        params.push(serializeValue(spec, col, f.val));
      }
    } else if (f.op === 'in') {
      const vals = Array.isArray(f.val) ? f.val : [];
      if (!vals.length) {
        return { sql: 'WHERE 1 = 0', params: [], emptyShortCircuit: true };
      }
      clauses.push(`${col} IN (${vals.map(() => '?').join(', ')})`);
      for (const v of vals) params.push(serializeValue(spec, col, v));
    }
  }
  return {
    sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
    emptyShortCircuit: false
  };
}

function buildOrderClause(spec, orders) {
  if (!orders.length) return '';
  const parts = orders.map(o => {
    const col = assertValidCol(spec, o.col);
    return `${col} ${o.ascending === false ? 'DESC' : 'ASC'}`;
  });
  return `ORDER BY ${parts.join(', ')}`;
}

function sortRowsInMemory(rows, orders) {
  if (!orders.length || rows.length <= 1) return rows;
  return [...rows].sort((a, b) => {
    for (const o of orders) {
      const av = a?.[o.col];
      const bv = b?.[o.col];
      if (av === bv) continue;
      if (av === null || av === undefined) return o.ascending === false ? 1 : -1;
      if (bv === null || bv === undefined) return o.ascending === false ? -1 : 1;
      const cmp = av < bv ? -1 : 1;
      return o.ascending === false ? -cmp : cmp;
    }
    return 0;
  });
}

function prepareAttemptWritePayload(row, { isPatch = false } = {}) {
  const next = { ...row };
  if (Array.isArray(next.attempt_questions) && next.question_ids_json === undefined) {
    next.question_ids_json = extractQuestionIdStubs(next.attempt_questions);
  }
  if (next.status === 'submitted' && next.supabase_synced === undefined) {
    next.supabase_synced = 0;
  } else if (!isPatch && next.supabase_synced === undefined) {
    next.supabase_synced = 0;
  }
  return next;
}

class D1TableQuery {
  constructor(d1, tableName, spec, { supabaseDb = null, onSubmittedAttempt = null } = {}) {
    this.d1 = d1;
    this.tableName = tableName;
    this.spec = spec;
    this.supabaseDb = supabaseDb;
    this.onSubmittedAttempt = onSubmittedAttempt;
    this.mode = 'select';
    this.selectCols = '*';
    this.selectOpts = {};
    this.payload = null;
    this.upsertOpts = {};
    this.returnAfterWrite = false;
    this.filters = [];
    this.orders = [];
    this.limitVal = null;
    this.offsetVal = null;
    this.singleMode = null; // 'maybeSingle' | 'single'
  }

  select(cols = '*', opts = {}) {
    if (this.mode === 'select') {
      this.selectCols = cols;
      this.selectOpts = opts || {};
    } else {
      this.returnAfterWrite = true;
      this.selectCols = cols;
    }
    return this;
  }

  insert(rows) {
    this.mode = 'insert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  update(patch) {
    this.mode = 'update';
    this.payload = patch || {};
    return this;
  }

  upsert(rows, opts = {}) {
    this.mode = 'upsert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.upsertOpts = opts || {};
    return this;
  }

  delete() {
    this.mode = 'delete';
    return this;
  }

  eq(col, val) { this.filters.push({ op: 'eq', col, val }); return this; }
  neq(col, val) { this.filters.push({ op: 'neq', col, val }); return this; }
  gt(col, val) { this.filters.push({ op: 'gt', col, val }); return this; }
  gte(col, val) { this.filters.push({ op: 'gte', col, val }); return this; }
  lt(col, val) { this.filters.push({ op: 'lt', col, val }); return this; }
  lte(col, val) { this.filters.push({ op: 'lte', col, val }); return this; }
  in(col, vals) { this.filters.push({ op: 'in', col, val: Array.isArray(vals) ? vals : [] }); return this; }
  is(col, val) { this.filters.push({ op: 'is', col, val }); return this; }
  not(col, op, val) {
    if (op === 'is') this.filters.push({ op: 'not_is', col, val });
    else if (op === 'eq') this.filters.push({ op: 'neq', col, val });
    return this;
  }

  order(col, opts = {}) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n) {
    const num = Number(n);
    if (Number.isFinite(num) && num >= 0) this.limitVal = Math.floor(num);
    return this;
  }

  range(from, to) {
    const f = Math.max(0, Math.floor(Number(from) || 0));
    const t = Math.max(f, Math.floor(Number(to) || f));
    this.offsetVal = f;
    this.limitVal = t - f + 1;
    return this;
  }

  maybeSingle() { this.singleMode = 'maybeSingle'; return this; }
  single() { this.singleMode = 'single'; return this; }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }

  async execute() {
    try {
      if (this.mode === 'select') return await this._execSelect();
      if (this.mode === 'insert') return await this._execInsert(false);
      if (this.mode === 'upsert') return await this._execInsert(true);
      if (this.mode === 'update') return await this._execUpdate();
      if (this.mode === 'delete') return await this._execDelete();
      return { data: null, error: { message: 'Unsupported D1 query mode' } };
    } catch (error) {
      return {
        data: null,
        error: {
          code: 'D1_ERR',
          message: String(error?.message || 'D1 query failed')
        }
      };
    }
  }

  _findLargeInFilterIndex() {
    return this.filters.findIndex(f => f.op === 'in' && Array.isArray(f.val) && f.val.length > D1_MAX_IN_CHUNK);
  }

  async _execSelect() {
    const spec = this.spec;
    const isCountHead = this.selectOpts?.count === 'exact' && this.selectOpts?.head === true;
    const largeInIdx = this._findLargeInFilterIndex();

    if (largeInIdx !== -1) {
      const targetFilter = this.filters[largeInIdx];
      const uniqueVals = [...new Set(targetFilter.val)];
      const chunks = [];
      for (let i = 0; i < uniqueVals.length; i += D1_MAX_IN_CHUNK) {
        chunks.push(uniqueVals.slice(i, i + D1_MAX_IN_CHUNK));
      }
      if (!chunks.length) {
        return isCountHead ? { data: null, count: 0, error: null } : { data: this.singleMode ? null : [], error: null };
      }

      if (isCountHead) {
        const stmts = chunks.map(chunk => {
          const cloned = this.filters.map((f, idx) => (idx === largeInIdx ? { ...f, val: chunk } : f));
          const w = buildWhereClause(spec, cloned);
          return this.d1.prepare(`SELECT COUNT(*) AS cnt FROM ${spec.d1Table} ${w.sql}`).bind(...w.params);
        });
        const results = typeof this.d1.batch === 'function'
          ? await this.d1.batch(stmts)
          : await Promise.all(stmts.map(s => s.all()));
        let total = 0;
        for (const r of results) total += Number(r?.results?.[0]?.cnt || 0);
        return { data: null, count: total, error: null };
      }

      const { sqlCols, aliasPaths } = parseSelectExpression(spec, this.selectCols);
      const stmts = chunks.map(chunk => {
        const cloned = this.filters.map((f, idx) => (idx === largeInIdx ? { ...f, val: chunk } : f));
        const w = buildWhereClause(spec, cloned);
        return this.d1.prepare(`SELECT ${sqlCols} FROM ${spec.d1Table} ${w.sql}`).bind(...w.params);
      });
      const results = typeof this.d1.batch === 'function'
        ? await this.d1.batch(stmts)
        : await Promise.all(stmts.map(s => s.all()));
      let rows = [];
      for (const r of results) {
        for (const row of r?.results || []) rows.push(deserializeRow(spec, row, aliasPaths));
      }
      rows = sortRowsInMemory(rows, this.orders);
      const start = this.offsetVal || 0;
      if (this.limitVal !== null) rows = rows.slice(start, start + this.limitVal);
      else if (start > 0) rows = rows.slice(start);
      return this._wrapSelectResult(rows);
    }

    const w = buildWhereClause(spec, this.filters);
    if (w.emptyShortCircuit) {
      if (isCountHead) return { data: null, count: 0, error: null };
      return this._wrapSelectResult([]);
    }

    if (isCountHead) {
      const row = await this.d1
        .prepare(`SELECT COUNT(*) AS cnt FROM ${spec.d1Table} ${w.sql}`)
        .bind(...w.params)
        .first();
      return { data: null, count: Number(row?.cnt || 0), error: null };
    }

    const { sqlCols, aliasPaths } = parseSelectExpression(spec, this.selectCols);
    const orderSql = buildOrderClause(spec, this.orders);
    let limitSql = '';
    if (this.limitVal !== null) {
      limitSql = this.offsetVal !== null ? `LIMIT ${this.limitVal} OFFSET ${this.offsetVal}` : `LIMIT ${this.limitVal}`;
    } else if (this.offsetVal !== null) {
      limitSql = `LIMIT -1 OFFSET ${this.offsetVal}`;
    }
    const sql = `SELECT ${sqlCols} FROM ${spec.d1Table} ${w.sql} ${orderSql} ${limitSql}`.trim();
    const res = await this.d1.prepare(sql).bind(...w.params).all();
    const rows = (res?.results || []).map(r => deserializeRow(spec, r, aliasPaths));
    return this._wrapSelectResult(rows);
  }

  _wrapSelectResult(rows) {
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null };
    }
    if (this.singleMode === 'single') {
      if (!rows.length) return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
      return { data: rows[0], error: null };
    }
    return { data: rows, error: null };
  }

  async _execInsert(isUpsert) {
    const spec = this.spec;
    const rawRows = Array.isArray(this.payload) ? this.payload : [];
    if (!rawRows.length) return { data: this.returnAfterWrite ? [] : null, error: null };

    const conflictCol = this.upsertOpts?.onConflict
      ? assertValidCol(spec, String(this.upsertOpts.onConflict).split(',')[0].trim())
      : spec.pk;
    const ignoreDup = Boolean(this.upsertOpts?.ignoreDuplicates);
    const returned = [];
    let hasSubmitted = false;

    for (const rawItem of rawRows) {
      const item = this.tableName === 'mc_practice_attempts'
        ? prepareAttemptWritePayload(rawItem, { isPatch: false })
        : rawItem;
      if (this.tableName === 'mc_practice_attempts' && item.status === 'submitted') {
        hasSubmitted = true;
      }
      const cols = Object.keys(item).filter(c => spec.columns.has(c) && item[c] !== undefined);
      if (!cols.length) continue;
      const placeholders = cols.map(() => '?').join(', ');
      const vals = cols.map(c => serializeValue(spec, c, item[c]));
      let sql;
      if (isUpsert && ignoreDup) {
        sql = `INSERT OR IGNORE INTO ${spec.d1Table} (${cols.join(', ')}) VALUES (${placeholders})`;
      } else if (isUpsert) {
        const updateCols = cols.filter(c => c !== conflictCol);
        const setClause = updateCols.length
          ? `DO UPDATE SET ${updateCols.map(c => `${c} = excluded.${c}`).join(', ')}`
          : 'DO NOTHING';
        sql = `INSERT INTO ${spec.d1Table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictCol}) ${setClause}`;
      } else {
        sql = `INSERT INTO ${spec.d1Table} (${cols.join(', ')}) VALUES (${placeholders})`;
      }

      if (this.returnAfterWrite) {
        const { sqlCols, aliasPaths } = parseSelectExpression(spec, this.selectCols);
        const res = await this.d1.prepare(`${sql} RETURNING ${sqlCols}`).bind(...vals).all();
        for (const r of res?.results || []) returned.push(deserializeRow(spec, r, aliasPaths));
      } else {
        await this.d1.prepare(sql).bind(...vals).run();
      }
    }

    if (hasSubmitted && typeof this.onSubmittedAttempt === 'function') {
      try { this.onSubmittedAttempt(); } catch {}
    }

    if (this.returnAfterWrite) return this._wrapSelectResult(returned);
    return { data: null, error: null };
  }

  async _execUpdate() {
    const spec = this.spec;
    const patch = this.tableName === 'mc_practice_attempts'
      ? prepareAttemptWritePayload(this.payload || {}, { isPatch: true })
      : (this.payload || {});
    const cols = Object.keys(patch).filter(c => spec.columns.has(c) && patch[c] !== undefined);
    if (!cols.length) return { data: this.returnAfterWrite ? [] : null, error: null };

    const w = buildWhereClause(spec, this.filters);
    if (w.emptyShortCircuit) return { data: this.returnAfterWrite ? [] : null, error: null };

    const setClause = cols.map(c => `${c} = ?`).join(', ');
    const setVals = cols.map(c => serializeValue(spec, c, patch[c]));
    const params = [...setVals, ...w.params];
    const baseSql = `UPDATE ${spec.d1Table} SET ${setClause} ${w.sql}`.trim();

    let result;
    if (this.returnAfterWrite) {
      const { sqlCols, aliasPaths } = parseSelectExpression(spec, this.selectCols);
      const res = await this.d1.prepare(`${baseSql} RETURNING ${sqlCols}`).bind(...params).all();
      const rows = (res?.results || []).map(r => deserializeRow(spec, r, aliasPaths));
      result = this._wrapSelectResult(rows);
    } else {
      await this.d1.prepare(baseSql).bind(...params).run();
      result = { data: null, error: null };
    }

    if (
      this.tableName === 'mc_practice_attempts' &&
      patch.status === 'submitted' &&
      typeof this.onSubmittedAttempt === 'function'
    ) {
      try { this.onSubmittedAttempt(); } catch {}
    }
    return result;
  }

  async _execDelete() {
    const spec = this.spec;
    const largeInIdx = this._findLargeInFilterIndex();
    if (largeInIdx !== -1) {
      const targetFilter = this.filters[largeInIdx];
      const uniqueVals = [...new Set(targetFilter.val)];
      const stmts = [];
      for (let i = 0; i < uniqueVals.length; i += D1_MAX_IN_CHUNK) {
        const chunk = uniqueVals.slice(i, i + D1_MAX_IN_CHUNK);
        const cloned = this.filters.map((f, idx) => (idx === largeInIdx ? { ...f, val: chunk } : f));
        const w = buildWhereClause(spec, cloned);
        stmts.push(this.d1.prepare(`DELETE FROM ${spec.d1Table} ${w.sql}`).bind(...w.params));
      }
      if (stmts.length) {
        if (typeof this.d1.batch === 'function') await this.d1.batch(stmts);
        else {
          for (const s of stmts) await s.run();
        }
      }
    } else {
      const w = buildWhereClause(spec, this.filters);
      if (!w.emptyShortCircuit) {
        await this.d1.prepare(`DELETE FROM ${spec.d1Table} ${w.sql}`).bind(...w.params).run();
      }
    }

    // Mirror deletes of practice attempts to Supabase compact summary table (best-effort)
    // so deleted exams/attempts do not leave stale summary rows behind.
    if (this.tableName === 'mc_practice_attempts' && this.supabaseDb && typeof this.supabaseDb.from === 'function') {
      try {
        let q = this.supabaseDb.from('mc_practice_attempts').delete();
        for (const f of this.filters) {
          if (f.op === 'eq') q = q.eq(f.col, f.val);
          else if (f.op === 'in') q = q.in(f.col, f.val);
          else if (f.op === 'neq') q = q.neq(f.col, f.val);
          else if (f.op === 'lt') q = q.lt(f.col, f.val);
          else if (f.op === 'lte') q = q.lte(f.col, f.val);
          else if (f.op === 'gt') q = q.gt(f.col, f.val);
          else if (f.op === 'gte') q = q.gte(f.col, f.val);
        }
        await q;
      } catch {}
    }

    return { data: null, error: null };
  }
}

async function computeD1PracticeStats(d1, examIds) {
  const cleanIds = [...new Set((Array.isArray(examIds) ? examIds : []).filter(v => typeof v === 'string' && v))];
  if (!cleanIds.length) return [];
  const agg = new Map();
  for (let i = 0; i < cleanIds.length; i += D1_MAX_IN_CHUNK) {
    const chunk = cleanIds.slice(i, i + D1_MAX_IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    const sql = `
      SELECT
        exam_id,
        COUNT(*) AS total,
        SUM(CASE WHEN max_score > 0 AND (CAST(score AS REAL) / max_score) < 0.2 THEN 1 ELSE 0 END) AS b0,
        SUM(CASE WHEN max_score > 0 AND (CAST(score AS REAL) / max_score) >= 0.2 AND (CAST(score AS REAL) / max_score) < 0.4 THEN 1 ELSE 0 END) AS b1,
        SUM(CASE WHEN max_score > 0 AND (CAST(score AS REAL) / max_score) >= 0.4 AND (CAST(score AS REAL) / max_score) < 0.6 THEN 1 ELSE 0 END) AS b2,
        SUM(CASE WHEN max_score > 0 AND (CAST(score AS REAL) / max_score) >= 0.6 AND (CAST(score AS REAL) / max_score) < 0.8 THEN 1 ELSE 0 END) AS b3,
        SUM(CASE WHEN max_score > 0 AND (CAST(score AS REAL) / max_score) >= 0.8 THEN 1 ELSE 0 END) AS b4
      FROM practice_attempts
      WHERE status = 'submitted' AND is_preview = 0 AND exam_id IN (${placeholders})
      GROUP BY exam_id
    `;
    const res = await d1.prepare(sql).bind(...chunk).all();
    for (const r of res?.results || []) {
      agg.set(r.exam_id, {
        exam_id: r.exam_id,
        total: Number(r.total || 0),
        b0: Number(r.b0 || 0),
        b1: Number(r.b1 || 0),
        b2: Number(r.b2 || 0),
        b3: Number(r.b3 || 0),
        b4: Number(r.b4 || 0)
      });
    }
  }
  return [...agg.values()];
}

export function createHybridDb(supabaseDb, d1, { onSubmittedAttempt = null } = {}) {
  if (!d1 || typeof d1.prepare !== 'function') return supabaseDb;
  return {
    _d1: d1,
    _supabase: supabaseDb,
    storage: supabaseDb?.storage,
    from(tableName) {
      const spec = TABLE_SPECS[tableName];
      if (spec) {
        return new D1TableQuery(d1, tableName, spec, { supabaseDb, onSubmittedAttempt });
      }
      return supabaseDb.from(tableName);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'mc_increment_ops_usage') {
        try {
          const pDate = String(params?.p_date || '').slice(0, 10);
          const pReqs = Math.max(0, Math.round(Number(params?.p_requests) || 0));
          const pApi = Math.max(0, Math.round(Number(params?.p_api_bytes) || 0));
          const pHost = Math.max(0, Math.round(Number(params?.p_hosting_bytes) || 0));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(pDate)) return { data: null, error: { message: 'invalid_date' } };
          await d1
            .prepare(
              `INSERT INTO ops_usage_daily (usage_date, worker_requests, api_egress_bytes, hosting_transfer_bytes, updated_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(usage_date) DO UPDATE SET
                 worker_requests = worker_requests + excluded.worker_requests,
                 api_egress_bytes = api_egress_bytes + excluded.api_egress_bytes,
                 hosting_transfer_bytes = hosting_transfer_bytes + excluded.hosting_transfer_bytes,
                 updated_at = excluded.updated_at`
            )
            .bind(pDate, pReqs, pApi, pHost, Date.now())
            .run();
          return { data: true, error: null };
        } catch (error) {
          return { data: null, error: { code: 'D1_ERR', message: String(error?.message || 'ops_usage_failed') } };
        }
      }
      if (fnName === 'mc_practice_stats') {
        try {
          const rows = await computeD1PracticeStats(d1, params?.p_exam_ids);
          return { data: rows, error: null };
        } catch (error) {
          return { data: null, error: { code: 'D1_ERR', message: String(error?.message || 'stats_failed') } };
        }
      }
      if (fnName === 'mc_consume_rate') {
        try {
          const row = await d1
            .prepare(
              'INSERT INTO rate_limits (id, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(id) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count'
            )
            .bind(String(params?.p_id || ''), Number(params?.p_expiry || 0), Number(params?.p_max || 1))
            .first();
          return { data: Boolean(row), error: null };
        } catch (error) {
          return { data: null, error: { code: 'D1_ERR', message: String(error?.message || 'rate_failed') } };
        }
      }
      return supabaseDb.rpc(fnName, params);
    }
  };
}

/**
 * Surgical lightweight /draft path on Cloudflare D1.
 * Avoids reading or rewriting heavy `attempt_questions` and `results` columns.
 */
export async function saveAttemptDraftFastD1(
  d1,
  {
    attemptId,
    examId,
    uid,
    activeDeviceToken = null,
    responses = null,
    draftMeta = null,
    now = Date.now(),
    graceMs = 10_000
  }
) {
  const row = await d1
    .prepare(
      `SELECT id, exam_id, uid, is_preview, practice_mode, selected_section, selected_combination,
              status, started_at, deadline_at, active_device_token, section_states,
              question_ids_json, responses, draft_meta, draft_updated_at,
              fullscreen_exit_count, submission_reason, revision
       FROM practice_attempts
       WHERE id = ? AND exam_id = ?`
    )
    .bind(attemptId, examId)
    .first();

  if (!row || row.uid !== uid) {
    throw new ApiError(404, 'Không tìm thấy lượt làm bài.');
  }
  if (row.status !== 'in_progress') {
    return { conflictStatus: row.status, serverNow: now };
  }
  if (row.active_device_token && row.active_device_token !== activeDeviceToken) {
    return { deviceSuperseded: true };
  }
  const deadlineAt = Number(row.deadline_at || 0);
  if (deadlineAt > 0 && now > deadlineAt + graceMs) {
    throw new ApiError(409, 'Bài thi đã hết thời gian.');
  }

  const sectionStates = safeJsonParse(row.section_states, {});
  let qStubs = safeJsonParse(row.question_ids_json, []);
  let needsBackfillStubs = false;
  if (!Array.isArray(qStubs) || !qStubs.length) {
    const qRow = await d1
      .prepare('SELECT attempt_questions FROM practice_attempts WHERE id = ? AND exam_id = ?')
      .bind(attemptId, examId)
      .first();
    const fullQs = safeJsonParse(qRow?.attempt_questions, []);
    qStubs = extractQuestionIdStubs(fullQs);
    needsBackfillStubs = qStubs.length > 0;
  }

  const allowedQuestionIds = new Set(
    qStubs
      .filter(q => {
        if (sectionStates.all?.status === 'in_progress') {
          return !sectionStates.all.expiresAt || now <= sectionStates.all.expiresAt + graceMs;
        }
        const st = sectionStates[q.section || 'part_1'];
        return st && st.status === 'in_progress' && (!st.expiresAt || now <= st.expiresAt + graceMs);
      })
      .map(q => q.id)
  );

  const prevPacked = safeJsonParse(row.responses, {});
  const prevMeta = prevPacked && typeof prevPacked._attemptMeta === 'object' ? prevPacked._attemptMeta : {};
  const prevReports = Array.isArray(prevPacked?._questionReports) ? prevPacked._questionReports : null;
  const nextResponses = {};
  for (const [k, v] of Object.entries(prevPacked || {})) {
    if (k !== '_attemptMeta' && k !== '_questionReports') nextResponses[k] = v;
  }
  if (responses && typeof responses === 'object') {
    for (const [qId, val] of Object.entries(responses)) {
      if (allowedQuestionIds.has(qId)) {
        nextResponses[qId] = val;
      }
    }
  }

  const prevDraftMeta = safeJsonParse(row.draft_meta, { flagged: [], currentQuestionId: null });
  const nextDraftMeta =
    draftMeta && typeof draftMeta === 'object'
      ? {
          ...prevDraftMeta,
          flagged: Array.isArray(draftMeta.flagged) ? draftMeta.flagged.slice(0, 200) : (prevDraftMeta.flagged || []),
          currentQuestionId:
            typeof draftMeta.currentQuestionId === 'string'
              ? draftMeta.currentQuestionId.slice(0, 64)
              : (prevDraftMeta.currentQuestionId ?? null)
        }
      : prevDraftMeta;

  const revision = Number(row.revision || 1);
  const nextRevision = revision + 1;
  const packedNext = {
    ...nextResponses,
    _attemptMeta: {
      ...prevMeta,
      status: 'in_progress',
      draftMeta: nextDraftMeta,
      draftUpdatedAt: now,
      revision: nextRevision
    },
    ...(prevReports && prevReports.length ? { _questionReports: prevReports } : {})
  };

  const sql = needsBackfillStubs
    ? `UPDATE practice_attempts
       SET responses = ?, draft_meta = ?, draft_updated_at = ?, question_ids_json = ?, revision = ?
       WHERE id = ? AND uid = ? AND revision = ?
       RETURNING id`
    : `UPDATE practice_attempts
       SET responses = ?, draft_meta = ?, draft_updated_at = ?, revision = ?
       WHERE id = ? AND uid = ? AND revision = ?
       RETURNING id`;
  const params = needsBackfillStubs
    ? [JSON.stringify(packedNext), JSON.stringify(nextDraftMeta), now, JSON.stringify(qStubs), nextRevision, attemptId, uid, revision]
    : [JSON.stringify(packedNext), JSON.stringify(nextDraftMeta), now, nextRevision, attemptId, uid, revision];

  const updated = await d1.prepare(sql).bind(...params).first();
  if (!updated) {
    throw new ApiError(409, 'Bài làm đã thay đổi. Vui lòng tải lại.');
  }
  return { ok: true, serverNow: now, draftUpdatedAt: now };
}

export async function readExamPackCacheD1(d1, driveFileId, expectedSha = '') {
  if (!d1 || typeof d1.prepare !== 'function' || !driveFileId) return null;
  try {
    const row = await d1
      .prepare('SELECT sha256, payload_json FROM exam_pack_cache WHERE drive_file_id = ?')
      .bind(driveFileId)
      .first();
    if (!row || typeof row.payload_json !== 'string') return null;
    if (expectedSha && row.sha256 && row.sha256 !== expectedSha) return null;
    return JSON.parse(row.payload_json);
  } catch {
    return null;
  }
}

export async function writeExamPackCacheD1(d1, driveFileId, sha256 = '', payloadObjOrJson, now = Date.now()) {
  if (!d1 || typeof d1.prepare !== 'function' || !driveFileId) return false;
  try {
    const text = typeof payloadObjOrJson === 'string' ? payloadObjOrJson : JSON.stringify(payloadObjOrJson);
    if (!text || text.length > 1_800_000) return false;
    await d1
      .prepare(
        `INSERT INTO exam_pack_cache (drive_file_id, sha256, payload_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(drive_file_id) DO UPDATE SET
           sha256 = excluded.sha256,
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at`
      )
      .bind(driveFileId, String(sha256 || ''), text, now)
      .run();
    return true;
  } catch {
    return false;
  }
}

export async function deleteExamPackCacheD1(d1, driveFileId) {
  if (!d1 || typeof d1.prepare !== 'function' || !driveFileId) return;
  try {
    await d1.prepare('DELETE FROM exam_pack_cache WHERE drive_file_id = ?').bind(driveFileId).run();
  } catch {}
}

export async function getD1StorageMetrics(d1) {
  if (!d1 || typeof d1.prepare !== 'function') return null;
  try {
    const [pcRes, psRes, attRes, unsyncedRes] = await Promise.all([
      d1.prepare('PRAGMA page_count').first().catch(() => null),
      d1.prepare('PRAGMA page_size').first().catch(() => null),
      d1.prepare('SELECT COUNT(*) AS cnt FROM practice_attempts').first().catch(() => null),
      d1.prepare("SELECT COUNT(*) AS cnt FROM practice_attempts WHERE status = 'submitted' AND supabase_synced = 0").first().catch(() => null)
    ]);
    const pageCount = Number(pcRes?.page_count || 0);
    const pageSize = Number(psRes?.page_size || 4096);
    const sizeBytes = pageCount > 0 && pageSize > 0 ? pageCount * pageSize : null;
    return {
      sizeBytes,
      attemptCount: Number(attRes?.cnt || 0),
      pendingSupabaseSyncCount: Number(unsyncedRes?.cnt || 0)
    };
  } catch {
    return null;
  }
}
