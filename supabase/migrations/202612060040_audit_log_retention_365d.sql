-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Raise system audit log retention (mc_audit_logs) from 180 days to minimum 12 months / 365 days
-- Compliance: Point c, Clause 6, Article 16, Decree 333/2026/ND-CP (Cybersecurity Law 116/2025/QH15)
begin;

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
