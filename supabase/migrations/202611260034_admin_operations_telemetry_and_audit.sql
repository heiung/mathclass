-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Admin-only operations telemetry (active presence + signal quality) & centralized audit logs
begin;

create table if not exists public.mc_active_presence (
  session_id text primary key check (session_id ~ '^[a-f0-9]{64}$'),
  uid text not null references public.mc_accounts(uid) on delete cascade,
  active_role text not null default '' check (length(active_role) <= 32),
  current_path text not null default '/' check (length(current_path) <= 180),
  last_seen_at bigint not null,
  started_at bigint not null,
  rtt_ms integer check (rtt_ms is null or (rtt_ms >= 0 and rtt_ms <= 60000)),
  api_latency_ms integer check (api_latency_ms is null or (api_latency_ms >= 0 and api_latency_ms <= 60000)),
  downlink_mbps real check (downlink_mbps is null or (downlink_mbps >= 0 and downlink_mbps <= 10000)),
  effective_type text not null default '' check (length(effective_type) <= 24),
  signal_quality text not null default 'unknown' check (signal_quality in ('excellent', 'good', 'fair', 'poor', 'unknown')),
  client_error_count integer not null default 0 check (client_error_count >= 0),
  request_count integer not null default 0 check (request_count >= 0),
  device_type text not null default 'unknown' check (device_type in ('desktop', 'tablet', 'mobile', 'unknown')),
  browser_label text not null default '' check (length(browser_label) <= 64),
  cf_colo text not null default '' check (length(cf_colo) <= 16),
  cf_country text not null default '' check (length(cf_country) <= 16),
  ip_hash text not null default '' check (length(ip_hash) <= 32),
  visibility_state text not null default 'visible' check (visibility_state in ('visible', 'hidden'))
);

create index if not exists mc_active_presence_last_seen_idx
  on public.mc_active_presence(last_seen_at desc);

create index if not exists mc_active_presence_uid_idx
  on public.mc_active_presence(uid, last_seen_at desc);

create table if not exists public.mc_audit_logs (
  id bigint generated always as identity primary key,
  created_at bigint not null,
  actor_uid text references public.mc_accounts(uid) on delete set null,
  actor_name text not null default '' check (length(actor_name) <= 160),
  actor_email text not null default '' check (length(actor_email) <= 254),
  actor_role text not null default '' check (length(actor_role) <= 32),
  category text not null check (category in ('auth', 'admin', 'class', 'attendance', 'notice', 'lesson', 'assignment', 'practice', 'forum', 'enrollment', 'system')),
  action text not null check (length(action) between 1 and 80),
  summary text not null default '' check (length(summary) <= 300),
  target_type text not null default '' check (length(target_type) <= 48),
  target_id text not null default '' check (length(target_id) <= 160),
  http_method text not null default '' check (length(http_method) <= 10),
  route text not null default '' check (length(route) <= 160),
  status_code integer not null default 200 check (status_code between 100 and 599),
  outcome text not null default 'success' check (outcome in ('success', 'denied', 'error')),
  duration_ms integer check (duration_ms is null or (duration_ms >= 0 and duration_ms <= 600000)),
  cf_colo text not null default '' check (length(cf_colo) <= 16),
  ip_hash text not null default '' check (length(ip_hash) <= 32),
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object')
);

create index if not exists mc_audit_logs_created_idx
  on public.mc_audit_logs(created_at desc);

create index if not exists mc_audit_logs_category_idx
  on public.mc_audit_logs(category, created_at desc);

create index if not exists mc_audit_logs_outcome_idx
  on public.mc_audit_logs(outcome, created_at desc);

create index if not exists mc_audit_logs_actor_idx
  on public.mc_audit_logs(actor_uid, created_at desc);

alter table public.mc_active_presence enable row level security;
alter table public.mc_audit_logs enable row level security;

revoke all on public.mc_active_presence, public.mc_audit_logs from public, anon, authenticated;
grant select, insert, update, delete on public.mc_active_presence, public.mc_audit_logs to service_role;
grant usage, select on sequence public.mc_audit_logs_id_seq to service_role;

create or replace function public.mc_cleanup_expired_auth()
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  now_ms bigint = (extract(epoch from now()) * 1000)::bigint;
  cutoff bigint = now_ms - 86400000;
  audit_cutoff bigint = now_ms - 15552000000;
  total integer = 0;
  removed integer;
begin
  delete from public.mc_sessions where ctid in (
    select ctid from public.mc_sessions where expires_at < cutoff limit 1000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  delete from public.mc_rate_limits where ctid in (
    select ctid from public.mc_rate_limits where expires_at < cutoff limit 1000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  delete from public.mc_otp_challenges where ctid in (
    select ctid from public.mc_otp_challenges
    where case when payload->>'expiresAt' ~ '^[0-9]{1,15}$' then (payload->>'expiresAt')::bigint < cutoff else false end
    limit 1000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  delete from public.mc_active_presence where ctid in (
    select ctid from public.mc_active_presence where last_seen_at < cutoff limit 1000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  delete from public.mc_audit_logs where ctid in (
    select ctid from public.mc_audit_logs where created_at < audit_cutoff limit 2000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  return total;
end;
$$;

revoke all on function public.mc_cleanup_expired_auth() from public, anon, authenticated;
grant execute on function public.mc_cleanup_expired_auth() to service_role;

commit;
