-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
begin;

alter table public.mc_assignments
 add column if not exists notified_at bigint check (notified_at is null or notified_at >= 0);

create table if not exists public.mc_assignment_reviews (
 id text primary key check (id ~ '^[A-Za-z0-9_-]{1,128}$'),
 assignment_id text not null references public.mc_assignments(id) on delete cascade,
 class_id text not null references public.mc_classes(id) on delete cascade,
 student_uid text not null references public.mc_accounts(uid) on delete cascade,
 completion_status text not null check (completion_status in ('complete', 'incomplete', 'not_done')),
 note text not null default '' check (length(note) <= 2000),
 reviewed_by text not null references public.mc_accounts(uid),
 updated_at bigint not null check (updated_at >= 0),
 notified_at bigint check (notified_at is null or notified_at >= 0),
 unique (assignment_id, student_uid)
);

create index if not exists mc_assignment_reviews_class_idx
 on public.mc_assignment_reviews (class_id, assignment_id, updated_at desc);

create index if not exists mc_assignment_reviews_student_idx
 on public.mc_assignment_reviews (student_uid, updated_at desc);

alter table public.mc_assignment_reviews enable row level security;
revoke all on public.mc_assignment_reviews from public, anon, authenticated;
grant select, insert, update, delete on public.mc_assignment_reviews to service_role;

commit;
