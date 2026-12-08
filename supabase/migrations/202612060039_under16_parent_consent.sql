-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Strengthen under-16 parental consent metadata & verification scope (Law 91/2025/QH15 Art. 24(2))
begin;

alter table public.mc_enrollment_requests
  add column if not exists parent_email text not null default ''
    check (length(parent_email) <= 254),
  add column if not exists guardian_consented boolean not null default false,
  add column if not exists guardian_verified_by text references public.mc_accounts(uid),
  add column if not exists guardian_verified_at timestamptz;

alter table public.mc_consent_logs
  drop constraint if exists mc_consent_logs_consent_scope_check;

alter table public.mc_consent_logs
  add constraint mc_consent_logs_consent_scope_check
  check (consent_scope in ('account_signup', 'staff_request', 'enrollment_submit', 'guardian_verification'));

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
  if p_scope not in ('account_signup', 'staff_request', 'enrollment_submit', 'guardian_verification') then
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

  if p_scope in ('account_signup', 'staff_request', 'enrollment_submit') then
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
  elsif p_scope = 'guardian_verification' then
    update public.mc_enrollment_requests
    set guardian_verified_by = nullif(coalesce(p_meta->>'verifiedBy', ''), ''),
        guardian_verified_at = v_ts
    where uid = p_uid;
  end if;
end;
$$;

revoke all on function public.mc_record_consent(text, text, text, text, bigint, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.mc_record_consent(text, text, text, text, bigint, text, text, text, jsonb)
  to service_role;

commit;
