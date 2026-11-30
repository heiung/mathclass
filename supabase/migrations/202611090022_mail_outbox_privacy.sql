-- Copyright (c) 2026 HeiuNG. All Rights Reserved.
begin;

create or replace function public.mc_enrollment_urgent(p_id text,p_actor text) returns text language plpgsql security invoker set search_path='' as $$
declare r public.mc_enrollment_requests%rowtype;v_now bigint=(extract(epoch from clock_timestamp())*1000)::bigint;v_event text;v_payload jsonb;
begin
 select * into r from public.mc_enrollment_requests where id=p_id and uid=p_actor for update;
 if not found or r.status<>'pending' then raise exception 'request unavailable';end if;
 if r.urgent_notified_at is not null and r.urgent_notified_at>v_now-1800000 then raise exception 'wait 30 minutes';end if;
 v_event=r.id||'-urgent-'||(v_now/1800000)::text;
 select jsonb_build_object('full_name',r.full_name,'class_name',c.name,'school_year_name',y.name,'request_time',to_char(now() at time zone 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI')) into v_payload from public.mc_classes c join public.mc_school_years y on y.id=c.school_year_id where c.id=r.class_id;
 insert into public.mc_mail_outbox(id,request_id,template,recipient,payload) values(v_event,r.id,'urgent_admin_alert','admin@example.com',v_payload);
 update public.mc_enrollment_requests set urgent_notified_at=v_now where id=r.id;return v_event;
end;$$;

update public.mc_mail_outbox
set payload = case
 when template = 'lesson_reminder' and payload ? 'schedule_revision' then jsonb_build_object('schedule_revision', payload->'schedule_revision')
 else '{}'::jsonb
end
where status in ('sent', 'cancelled');

commit;
