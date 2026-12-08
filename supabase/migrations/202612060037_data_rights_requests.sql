-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
-- Personal data subject rights requests (Law 91/2025/QH15 & Decree 356/2025/ND-CP)
begin;

create table if not exists public.mc_data_rights_requests (
  id text primary key check (id ~ '^dr_[A-Za-z0-9_-]{8,64}$'),
  uid text references public.mc_accounts(uid) on delete set null,
  requester_name text not null default '' check (length(requester_name) <= 160),
  requester_email text not null default '' check (length(requester_email) <= 254),
  requester_role text not null default '' check (length(requester_role) <= 64),
  student_code text check (student_code is null or length(student_code) <= 32),
  request_type text not null check (request_type in ('profile_correction', 'withdraw_consent', 'delete_account')),
  details text not null check (length(details) between 5 and 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  admin_note text not null default '' check (length(admin_note) <= 2000),
  resolved_by text references public.mc_accounts(uid) on delete set null,
  created_at bigint not null,
  updated_at bigint not null,
  resolved_at bigint
);

create index if not exists mc_data_rights_requests_status_idx
  on public.mc_data_rights_requests(status, created_at desc);

create index if not exists mc_data_rights_requests_uid_idx
  on public.mc_data_rights_requests(uid, created_at desc);

alter table public.mc_data_rights_requests enable row level security;

revoke all on public.mc_data_rights_requests from public, anon, authenticated;
grant select, insert, update, delete on public.mc_data_rights_requests to service_role;

commit;
