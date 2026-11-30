-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Practice room fullscreen proctoring event log and attempt proctoring/submission metadata
begin;

create table if not exists public.mc_practice_proctor_events (
  id bigint generated always as identity primary key,
  created_at bigint not null,
  attempt_id text not null references public.mc_practice_attempts(id) on delete cascade,
  exam_id text not null references public.mc_exams(id) on delete cascade,
  uid text not null references public.mc_accounts(uid) on delete cascade,
  exam_type text not null default 'thptqg' check (exam_type in ('thptqg', 'hsa', 'tsa', 'class')),
  exam_title text not null default '' check (length(exam_title) <= 250),
  event_type text not null check (event_type in (
    'fullscreen_enter',
    'fullscreen_exit_warning',
    'fullscreen_return',
    'fullscreen_auto_submit',
    'fullscreen_unsupported_fallback'
  )),
  warning_count integer not null default 0 check (warning_count >= 0 and warning_count <= 99),
  max_warnings integer not null default 3 check (max_warnings between 1 and 20),
  section_key text not null default 'all' check (length(section_key) <= 32),
  question_number integer check (question_number is null or (question_number >= 0 and question_number <= 500)),
  device_type text not null default 'unknown' check (device_type in ('desktop', 'tablet', 'mobile', 'unknown')),
  viewport text not null default '' check (length(viewport) <= 32),
  detail text not null default '' check (length(detail) <= 300),
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object')
);

create index if not exists mc_practice_proctor_events_created_idx
  on public.mc_practice_proctor_events(created_at desc);

create index if not exists mc_practice_proctor_events_attempt_idx
  on public.mc_practice_proctor_events(attempt_id, created_at desc);

create index if not exists mc_practice_proctor_events_uid_idx
  on public.mc_practice_proctor_events(uid, created_at desc);

create index if not exists mc_practice_proctor_events_type_idx
  on public.mc_practice_proctor_events(event_type, created_at desc);

alter table public.mc_practice_attempts
  add column if not exists fullscreen_exit_count integer not null default 0 check (fullscreen_exit_count >= 0 and fullscreen_exit_count <= 99),
  add column if not exists submission_reason text not null default 'manual' check (submission_reason in ('manual', 'time_expired', 'fullscreen_violation_limit'));

create index if not exists mc_practice_attempts_submitted_idx
  on public.mc_practice_attempts(submitted_at desc);

create index if not exists mc_practice_attempts_uid_status_idx
  on public.mc_practice_attempts(uid, status, submitted_at desc);

alter table public.mc_practice_proctor_events enable row level security;

revoke all on public.mc_practice_proctor_events from public, anon, authenticated;
grant select, insert, update, delete on public.mc_practice_proctor_events to service_role;
grant usage, select on sequence public.mc_practice_proctor_events_id_seq to service_role;

commit;
