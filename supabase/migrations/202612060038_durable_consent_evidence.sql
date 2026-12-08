-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Durable verifiable consent evidence (Law 91/2025/QH15 Art. 9; Decree 356/2025/ND-CP Art. 6)
-- Ensures initial account signup & staff registration consent records are never purged during audit log cleanup.
begin;

alter table public.mc_accounts
  add column if not exists consented_at timestamptz,
  add column if not exists consented_policy_version text
    check (consented_policy_version is null or length(consented_policy_version) between 1 and 20),
  add column if not exists staff_consented_at timestamptz,
  add column if not exists staff_consented_policy_version text
    check (staff_consented_policy_version is null or length(staff_consented_policy_version) between 1 and 20);

create table if not exists public.mc_consent_logs (
  id text primary key check (length(id) between 1 and 128),
  uid text not null check (length(uid) between 1 and 128),
  consent_scope text not null check (consent_scope in ('account_signup', 'staff_request', 'enrollment_submit')),
  policy_version text not null check (length(policy_version) between 1 and 20),
  consented_at bigint not null,
  auth_provider text not null default '' check (length(auth_provider) <= 40),
  email_hash text not null default '' check (length(email_hash) <= 64),
  ip_hash text not null default '' check (length(ip_hash) <= 64),
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object')
);

create index if not exists mc_consent_logs_uid_idx
  on public.mc_consent_logs(uid, consented_at desc);

alter table public.mc_consent_logs enable row level security;
revoke all on public.mc_consent_logs from public, anon, authenticated;
grant select, insert, update, delete on public.mc_consent_logs to service_role;

create or replace function public.mc_record_consent(
  p_id text,
  p_uid text,
  p_scope text,
  p_policy text,
  p_consented_at bigint,
  p_provider text default '',
  p_email_hash text default '',
  p_ip_hash text default '',
  p_meta jsonb default '{}'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ts timestamptz;
begin
  if p_id is null or length(p_id) not between 1 and 128 then
    raise exception 'invalid consent id';
  end if;
  if p_uid is null or length(p_uid) not between 1 and 128 then
    raise exception 'invalid consent uid';
  end if;
  if p_scope not in ('account_signup', 'staff_request', 'enrollment_submit') then
    raise exception 'invalid consent scope';
  end if;
  if p_policy is null or length(p_policy) not between 1 and 20 then
    raise exception 'invalid policy version';
  end if;
  if p_consented_at is null or p_consented_at <= 0 then
    raise exception 'invalid consent timestamp';
  end if;

  insert into public.mc_consent_logs(
    id, uid, consent_scope, policy_version, consented_at, auth_provider, email_hash, ip_hash, meta
  ) values (
    p_id,
    p_uid,
    p_scope,
    p_policy,
    p_consented_at,
    coalesce(left(p_provider, 40), ''),
    coalesce(left(p_email_hash, 64), ''),
    coalesce(left(p_ip_hash, 64), ''),
    case when p_meta is not null and jsonb_typeof(p_meta) = 'object' then p_meta else '{}'::jsonb end
  )
  on conflict (id) do nothing;

  v_ts = to_timestamp(p_consented_at / 1000.0);

  update public.mc_accounts
  set consented_at = coalesce(consented_at, v_ts),
      consented_policy_version = coalesce(consented_policy_version, p_policy),
      staff_consented_at = case
        when p_scope = 'staff_request' then coalesce(staff_consented_at, v_ts)
        else staff_consented_at
      end,
      staff_consented_policy_version = case
        when p_scope = 'staff_request' then p_policy
        else staff_consented_policy_version
      end
  where uid = p_uid;
end;
$$;

revoke all on function public.mc_record_consent(text, text, text, text, bigint, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.mc_record_consent(text, text, text, text, bigint, text, text, text, jsonb)
  to service_role;

-- Backfill durable consent logs from existing mc_enrollment_audit (Student/Parent submissions)
insert into public.mc_consent_logs(id, uid, consent_scope, policy_version, consented_at, meta)
select
  'bf_enr_' || a.id::text,
  a.actor_uid,
  'enrollment_submit',
  left(nullif(substr(a.event, length('consent_privacy:') + 1), ''), 20),
  (extract(epoch from a.created_at) * 1000)::bigint,
  jsonb_build_object('requestId', a.request_id, 'version', a.version)
from public.mc_enrollment_audit a
where a.event like 'consent_privacy:%'
  and length(substr(a.event, length('consent_privacy:') + 1)) between 1 and 20
on conflict (id) do nothing;

-- Backfill durable consent logs from existing mc_audit_logs (Auth signup & Staff requests)
insert into public.mc_consent_logs(id, uid, consent_scope, policy_version, consented_at, ip_hash, meta)
select
  'bf_aud_' || l.id::text,
  l.actor_uid,
  case when l.route = '/api/enrollment/staff-request' then 'staff_request' else 'account_signup' end,
  coalesce(nullif(left(l.meta->>'policyVersion', 20), ''), '1.2'),
  l.created_at,
  coalesce(left(l.ip_hash, 64), ''),
  l.meta
from public.mc_audit_logs l
where l.actor_uid is not null
  and coalesce(l.meta->>'consentPrivacy', '') = 'true'
  and l.route in ('/api/auth/begin', '/api/enrollment/staff-request')
on conflict (id) do nothing;

-- Backfill mc_accounts durable consent columns from mc_consent_logs
with first_consent as (
  select distinct on (uid)
    uid,
    to_timestamp(consented_at / 1000.0) as ts,
    policy_version
  from public.mc_consent_logs
  order by uid, consented_at asc
)
update public.mc_accounts acc
set consented_at = coalesce(acc.consented_at, fc.ts),
    consented_policy_version = coalesce(acc.consented_policy_version, fc.policy_version)
from first_consent fc
where acc.uid = fc.uid
  and (acc.consented_at is null or acc.consented_policy_version is null);

with latest_staff_consent as (
  select distinct on (uid)
    uid,
    to_timestamp(consented_at / 1000.0) as ts,
    policy_version
  from public.mc_consent_logs
  where consent_scope = 'staff_request'
  order by uid, consented_at desc
)
update public.mc_accounts acc
set staff_consented_at = coalesce(acc.staff_consented_at, sc.ts),
    staff_consented_policy_version = coalesce(acc.staff_consented_policy_version, sc.policy_version)
from latest_staff_consent sc
where acc.uid = sc.uid
  and (acc.staff_consented_at is null or acc.staff_consented_policy_version is null);

-- Update 12-month / 365-day cleanup so consent & data-rights records in mc_audit_logs are never purged either
create or replace function public.mc_cleanup_expired_auth()
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  now_ms bigint = (extract(epoch from now()) * 1000)::bigint;
  cutoff bigint = now_ms - 86400000;
  audit_cutoff bigint = least(
    now_ms - 31536000000,
    (extract(epoch from (now() - interval '12 months')) * 1000)::bigint
  );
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
    select ctid from public.mc_audit_logs
    where created_at < audit_cutoff
      and target_type not in ('data_rights_request', 'consent_evidence')
      and coalesce(meta->>'consentPrivacy', '') <> 'true'
    limit 2000
  );
  get diagnostics removed = row_count;
  total = total + removed;

  return total;
end;
$$;

revoke all on function public.mc_cleanup_expired_auth() from public, anon, authenticated;
grant execute on function public.mc_cleanup_expired_auth() to service_role;

commit;
