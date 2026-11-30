-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
begin;

create table if not exists public.mc_notice_reads (
  notice_id text not null references public.mc_notices(id) on delete cascade,
  uid text not null references public.mc_accounts(uid) on delete cascade,
  seen_at bigint not null check (seen_at >= 0),
  primary key (notice_id, uid)
);

create index if not exists mc_notice_reads_uid_idx
  on public.mc_notice_reads (uid, seen_at desc);

alter table public.mc_notice_reads enable row level security;
revoke all on public.mc_notice_reads from public, anon, authenticated;
grant select, insert, update, delete on public.mc_notice_reads to service_role;

commit;
