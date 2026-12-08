-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Cloudflare D1 edge schema for MC high-concurrency runtime (1,000+ simultaneous exam takers).
-- Private server-side state; never expose D1 bindings directly to clients.

CREATE TABLE IF NOT EXISTS otp_challenges (
  uid TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);

CREATE TABLE IF NOT EXISTS rate_limits (
  id TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS active_presence (
  session_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  active_role TEXT NOT NULL DEFAULT '',
  current_path TEXT NOT NULL DEFAULT '/',
  last_seen_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  rtt_ms INTEGER,
  api_latency_ms INTEGER,
  downlink_mbps REAL,
  effective_type TEXT NOT NULL DEFAULT '',
  signal_quality TEXT NOT NULL DEFAULT 'unknown',
  client_error_count INTEGER NOT NULL DEFAULT 0,
  request_count INTEGER NOT NULL DEFAULT 0,
  device_type TEXT NOT NULL DEFAULT 'unknown',
  browser_label TEXT NOT NULL DEFAULT '',
  cf_colo TEXT NOT NULL DEFAULT '',
  cf_country TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  visibility_state TEXT NOT NULL DEFAULT 'visible'
);
CREATE INDEX IF NOT EXISTS active_presence_last_seen ON active_presence(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS active_presence_uid ON active_presence(uid, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS ops_usage_daily (
  usage_date TEXT PRIMARY KEY,
  worker_requests INTEGER NOT NULL DEFAULT 0,
  api_egress_bytes INTEGER NOT NULL DEFAULT 0,
  hosting_transfer_bytes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_pack_cache (
  drive_file_id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS exam_pack_cache_updated ON exam_pack_cache(updated_at DESC);

CREATE TABLE IF NOT EXISTS practice_attempts (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  is_preview INTEGER NOT NULL DEFAULT 0,
  practice_mode TEXT NOT NULL DEFAULT 'full',
  selected_section TEXT,
  selected_combination TEXT,
  status TEXT NOT NULL DEFAULT 'in_progress',
  started_at INTEGER,
  deadline_at INTEGER,
  submitted_at INTEGER,
  active_device_token TEXT,
  current_section INTEGER NOT NULL DEFAULT 1,
  section_states TEXT NOT NULL DEFAULT '{}',
  attempt_questions TEXT NOT NULL DEFAULT '[]',
  question_ids_json TEXT NOT NULL DEFAULT '[]',
  responses TEXT NOT NULL DEFAULT '{}',
  draft_meta TEXT NOT NULL DEFAULT '{}',
  draft_updated_at INTEGER,
  score REAL DEFAULT 0,
  max_score REAL DEFAULT 0,
  results TEXT NOT NULL DEFAULT '[]',
  fullscreen_exit_count INTEGER NOT NULL DEFAULT 0,
  submission_reason TEXT NOT NULL DEFAULT 'manual',
  revision INTEGER NOT NULL DEFAULT 1,
  supabase_synced INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS practice_attempts_exam_uid ON practice_attempts(exam_id, uid);
CREATE INDEX IF NOT EXISTS practice_attempts_uid_status ON practice_attempts(uid, status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS practice_attempts_exam_status ON practice_attempts(exam_id, status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS practice_attempts_submitted ON practice_attempts(submitted_at DESC);
CREATE INDEX IF NOT EXISTS practice_attempts_sync ON practice_attempts(supabase_synced, status);

CREATE TABLE IF NOT EXISTS practice_proctor_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  attempt_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  exam_type TEXT NOT NULL DEFAULT 'thptqg',
  exam_title TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL,
  warning_count INTEGER NOT NULL DEFAULT 0,
  max_warnings INTEGER NOT NULL DEFAULT 3,
  section_key TEXT NOT NULL DEFAULT 'all',
  question_number INTEGER,
  device_type TEXT NOT NULL DEFAULT 'unknown',
  viewport TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS practice_proctor_events_created ON practice_proctor_events(created_at DESC);
CREATE INDEX IF NOT EXISTS practice_proctor_events_attempt ON practice_proctor_events(attempt_id, created_at DESC);
CREATE INDEX IF NOT EXISTS practice_proctor_events_exam ON practice_proctor_events(exam_id, created_at DESC);
CREATE INDEX IF NOT EXISTS practice_proctor_events_uid ON practice_proctor_events(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS practice_proctor_events_type ON practice_proctor_events(event_type, created_at DESC);

-- Durable verifiable consent evidence (never purged by session/audit cleanup).
CREATE TABLE IF NOT EXISTS consent_logs (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  consent_scope TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  consented_at INTEGER NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT '',
  email_hash TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS consent_logs_uid_time ON consent_logs(uid, consented_at DESC);
