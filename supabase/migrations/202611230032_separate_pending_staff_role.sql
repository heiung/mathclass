-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
begin;

alter table public.mc_accounts
  add column if not exists pending_staff_role text
  check (pending_staff_role in ('teacher', 'assistant'));

update public.mc_accounts
set pending_staff_role = case when 'teacher' = any(roles) then 'teacher' else 'assistant' end,
    roles = array_remove(array_remove(roles, 'teacher'), 'assistant')
where status = 'pending'
  and roles && array['teacher', 'assistant']::text[]
  and pending_staff_role is null;

create or replace function public.mc_request_staff_role(p_uid text, p_role text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  acct public.mc_accounts%rowtype;
begin
  if p_role not in ('teacher', 'assistant') then
    raise exception 'invalid staff role';
  end if;
  select * into acct from public.mc_accounts where uid = p_uid for update;
  if not found or acct.status <> 'pending' then
    raise exception 'MC_ENROLLMENT_CONFLICT';
  end if;
  if exists (select 1 from public.mc_enrollment_requests where uid = p_uid) then
    raise exception 'MC_ENROLLMENT_CONFLICT';
  end if;
  if acct.pending_staff_role is null and coalesce(cardinality(acct.roles), 0) = 0 then
    update public.mc_accounts set pending_staff_role = p_role where uid = p_uid;
    return p_role;
  elsif acct.pending_staff_role = p_role and coalesce(cardinality(acct.roles), 0) = 0 then
    return p_role;
  end if;
  raise exception 'MC_ENROLLMENT_CONFLICT';
end;
$$;
revoke all on function public.mc_request_staff_role(text, text) from public, anon, authenticated;
grant execute on function public.mc_request_staff_role(text, text) to service_role;

create or replace function public.mc_submit_enrollment(p_uid text, p_id text, p_previous_version integer, p_row jsonb, p_policy text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  old_row public.mc_enrollment_requests%rowtype;
  new_row public.mc_enrollment_requests%rowtype;
begin
  if jsonb_typeof(p_row) <> 'object' or p_policy is null or length(p_policy) not between 1 and 20 then
    raise exception 'invalid enrollment';
  end if;
  perform 1
  from public.mc_accounts
  where uid = p_uid
    and status = 'pending'
    and pending_staff_role is null
    and not (roles && array['admin', 'teacher', 'assistant']::text[])
  for update;
  if not found then
    raise exception 'MC_ENROLLMENT_CONFLICT';
  end if;
  new_row = jsonb_populate_record(null::public.mc_enrollment_requests, p_row);
  if new_row.uid <> p_uid or new_row.version <> p_previous_version + 1 or new_row.status <> 'pending' then
    raise exception 'invalid enrollment';
  end if;
  if not exists (
    select 1 from public.mc_classes
    where id = new_row.class_id and school_year_id = new_row.school_year_id and not archived and enrollment_open
  ) then
    raise exception 'MC_ENROLLMENT_CONFLICT';
  end if;
  select * into old_row from public.mc_enrollment_requests where uid = p_uid for update;
  if found then
    if old_row.id <> p_id or old_row.version <> p_previous_version or old_row.status not in ('pending', 'needs_revision') then
      raise exception 'MC_ENROLLMENT_CONFLICT';
    end if;
    update public.mc_enrollment_requests
    set applicant_role = new_row.applicant_role,
        school_year_id = new_row.school_year_id,
        class_id = new_row.class_id,
        full_name = new_row.full_name,
        date_of_birth = new_row.date_of_birth,
        school_name = new_row.school_name,
        student_phone = new_row.student_phone,
        parent_name = new_row.parent_name,
        parent_phone = new_row.parent_phone,
        parent_relation = new_row.parent_relation,
        photo_path = new_row.photo_path,
        status = 'pending',
        admin_notes = '',
        updated_at = new_row.updated_at,
        version = new_row.version
    where id = p_id;
  else
    if p_previous_version <> 0 then
      raise exception 'MC_ENROLLMENT_CONFLICT';
    end if;
    insert into public.mc_enrollment_requests(
      id, uid, applicant_role, school_year_id, class_id, full_name, date_of_birth,
      school_name, student_phone, parent_name, parent_phone, parent_relation,
      photo_path, status, admin_notes, updated_at, version
    ) values (
      p_id, p_uid, new_row.applicant_role, new_row.school_year_id, new_row.class_id, new_row.full_name, new_row.date_of_birth,
      new_row.school_name, new_row.student_phone, new_row.parent_name, new_row.parent_phone, new_row.parent_relation,
      new_row.photo_path, 'pending', '', new_row.updated_at, new_row.version
    );
  end if;
  insert into public.mc_enrollment_audit(request_id, actor_uid, event, version)
  values (p_id, p_uid, 'consent_privacy:' || p_policy, new_row.version);
  return p_id;
end;
$$;
revoke all on function public.mc_submit_enrollment(text, text, integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.mc_submit_enrollment(text, text, integer, jsonb, text) to service_role;

create or replace function public.mc_review_enrollment(p_id text, p_actor text, p_version integer, p_action text, p_class text, p_child text, p_notes text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.mc_enrollment_requests%rowtype;
  c public.mc_classes%rowtype;
  v_target public.mc_accounts%rowtype;
  v_admin boolean;
  v_event text;
  v_payload jsonb;
  v_email text;
begin
  select * into r from public.mc_enrollment_requests where id = p_id for update;
  if not found then raise exception 'missing request'; end if;
  if r.uid = p_actor then raise exception 'self review forbidden'; end if;
  select exists(
    select 1 from public.mc_accounts where uid = p_actor and status = 'active' and 'admin' = any(roles)
  ) into v_admin;
  if not v_admin and not exists(
    select 1
    from public.mc_class_memberships m
    join public.mc_accounts a on a.uid = m.uid
    where a.uid = p_actor and a.status = 'active' and 'teacher' = any(a.roles)
      and m.class_id = r.class_id and m.member_role = 'teacher' and m.status = 'active'
  ) then
    raise exception 'not authorized';
  end if;
  if r.version <> p_version then raise exception 'request changed'; end if;
  if p_action not in ('approve', 'request_revision', 'reject') then raise exception 'invalid action'; end if;
  v_event = r.id || '-' || r.version::text || '-' || p_action;
  if r.status in ('approved', 'rejected') then
    if (r.status = 'approved' and p_action = 'approve') or (r.status = 'rejected' and p_action = 'reject') then
      return v_event;
    end if;
    raise exception 'already reviewed';
  end if;
  if r.status = 'needs_revision' and p_action = 'request_revision' then
    return v_event;
  end if;

  select * into v_target from public.mc_accounts where uid = r.uid and status <> 'disabled' for update;
  if not found then raise exception 'account unavailable'; end if;

  select * into c from public.mc_classes where id = coalesce(nullif(p_class, ''), r.class_id);
  if not found or c.school_year_id <> r.school_year_id then raise exception 'invalid class'; end if;
  if not v_admin and not exists(
    select 1 from public.mc_class_memberships
    where uid = p_actor and class_id = c.id and member_role = 'teacher' and status = 'active'
  ) then
    raise exception 'destination not authorized';
  end if;

  if p_action = 'approve' then
    if v_target.pending_staff_role is not null or (v_target.roles && array['admin', 'teacher', 'assistant']::text[]) then
      raise exception 'MC_ENROLLMENT_CONFLICT';
    end if;
    if r.applicant_role = 'parent' then
      if not exists(
        select 1
        from public.mc_class_memberships m
        join public.mc_accounts a on a.uid = m.uid
        where a.uid = p_child and a.uid <> r.uid and a.status = 'active' and 'student' = any(a.roles)
          and m.class_id = c.id and m.member_role = 'student' and m.status = 'active'
      ) then
        raise exception 'select enrolled child';
      end if;
      insert into public.mc_parent_links(parent_uid, student_uid, status)
      values (r.uid, p_child, 'active')
      on conflict(parent_uid, student_uid) do update set status = 'active';
    else
      insert into public.mc_class_memberships(class_id, uid, member_role, status)
      values (c.id, r.uid, 'student', 'active')
      on conflict(class_id, uid, member_role) do update set status = 'active';
    end if;
    update public.mc_accounts
    set status = 'active',
        pending_staff_role = null,
        roles = (
          select array_agg(distinct x)
          from unnest(array_remove(array_remove(array_remove(roles, 'admin'), 'teacher'), 'assistant') || array[r.applicant_role]) x
        )
    where uid = r.uid;
  elsif p_action = 'request_revision' then
    if p_notes is null or length(trim(p_notes)) not between 1 and 2000 then
      raise exception 'notes required';
    end if;
  else
    update public.mc_accounts
    set status = 'disabled',
        pending_staff_role = null
    where uid = r.uid and status = 'pending';
  end if;

  update public.mc_enrollment_requests
  set status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'needs_revision' end,
      class_id = c.id,
      admin_notes = coalesce(p_notes, ''),
      reviewed_by = p_actor,
      updated_at = now()
  where id = r.id;

  insert into public.mc_enrollment_audit(request_id, actor_uid, event, version)
  values (r.id, p_actor, p_action, r.version);

  if p_action <> 'reject' then
    select email into v_email from public.mc_accounts where uid = r.uid;
    v_payload = jsonb_build_object(
      'full_name', r.full_name,
      'admin_notes', coalesce(p_notes, ''),
      'class_name', c.name,
      'school_year_name', (select name from public.mc_school_years where id = c.school_year_id),
      'schedule', c.schedule
    );
    insert into public.mc_mail_outbox(id, request_id, template, recipient, payload)
    values (
      v_event,
      r.id,
      case when p_action = 'approve' and r.applicant_role = 'parent' then 'parent_approval_notice'
           when p_action = 'approve' then 'approval_notice'
           else 'revision_request' end,
      v_email,
      v_payload
    ) on conflict do nothing;
  end if;
  return v_event;
end;
$$;
revoke all on function public.mc_review_enrollment(text, text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.mc_review_enrollment(text, text, integer, text, text, text, text) to service_role;

commit;
