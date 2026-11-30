-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Theo dõi hạn mức tài nguyên hệ thống (Supabase DB, egress, worker requests, Firebase Hosting transfer)
begin;

create table if not exists public.mc_ops_usage_daily (
  usage_date date primary key,
  worker_requests bigint not null default 0 check (worker_requests >= 0),
  api_egress_bytes bigint not null default 0 check (api_egress_bytes >= 0),
  hosting_transfer_bytes bigint not null default 0 check (hosting_transfer_bytes >= 0),
  updated_at bigint not null default 0
);

alter table public.mc_ops_usage_daily enable row level security;
revoke all on public.mc_ops_usage_daily from public, anon, authenticated;
grant select, insert, update, delete on public.mc_ops_usage_daily to service_role;

create or replace function public.mc_increment_ops_usage(
  p_date date,
  p_requests integer default 0,
  p_api_bytes bigint default 0,
  p_hosting_bytes bigint default 0
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_requests bigint = greatest(0, coalesce(p_requests, 0))::bigint;
  v_api_bytes bigint = greatest(0, coalesce(p_api_bytes, 0))::bigint;
  v_hosting_bytes bigint = greatest(0, coalesce(p_hosting_bytes, 0))::bigint;
  v_now bigint = (extract(epoch from now()) * 1000)::bigint;
begin
  if p_date is null or (v_requests = 0 and v_api_bytes = 0 and v_hosting_bytes = 0) then
    return;
  end if;

  insert into public.mc_ops_usage_daily (
    usage_date,
    worker_requests,
    api_egress_bytes,
    hosting_transfer_bytes,
    updated_at
  )
  values (
    p_date,
    v_requests,
    v_api_bytes,
    v_hosting_bytes,
    v_now
  )
  on conflict (usage_date) do update
  set
    worker_requests = public.mc_ops_usage_daily.worker_requests + excluded.worker_requests,
    api_egress_bytes = public.mc_ops_usage_daily.api_egress_bytes + excluded.api_egress_bytes,
    hosting_transfer_bytes = public.mc_ops_usage_daily.hosting_transfer_bytes + excluded.hosting_transfer_bytes,
    updated_at = v_now;
end;
$$;

revoke all on function public.mc_increment_ops_usage(date, integer, bigint, bigint) from public, anon, authenticated;
grant execute on function public.mc_increment_ops_usage(date, integer, bigint, bigint) to service_role;

create or replace function public.mc_get_db_quota_metrics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_db_bytes bigint = 0;
  v_tables_bytes bigint = 0;
  v_month_start_ms bigint = (extract(epoch from date_trunc('month', now() at time zone 'utc')) * 1000)::bigint;
  v_mau bigint = 0;
begin
  v_db_bytes = coalesce(pg_database_size(current_database()), 0)::bigint;

  select coalesce(sum(pg_total_relation_size(c.oid)), 0)::bigint
  into v_tables_bytes
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname like 'mc_%';

  select count(distinct uid)::bigint
  into v_mau
  from (
    select uid from public.mc_active_presence where last_seen_at >= v_month_start_ms
    union
    select uid from public.mc_sessions where created_at >= v_month_start_ms
    union
    select actor_uid as uid from public.mc_audit_logs where created_at >= v_month_start_ms and actor_uid is not null
  ) active_uids;

  return jsonb_build_object(
    'db_size_bytes', v_db_bytes,
    'mc_tables_bytes', v_tables_bytes,
    'monthly_active_users', coalesce(v_mau, 0)
  );
end;
$$;

revoke all on function public.mc_get_db_quota_metrics() from public, anon, authenticated;
grant execute on function public.mc_get_db_quota_metrics() to service_role;

commit;
