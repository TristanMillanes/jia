-- YAPAC 2.1 upgrade. Run after the V2 01-schema.sql. Safe to re-run.
-- Preserves existing accounts, attendance, push subscriptions, secrets and cron.
begin;

create table if not exists yapac_private.inbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  module text not null check (module in ('announcements','meetings','minutes','events','attendance','chat-general','chat-rehearsals','account','approvals','applications','roles','admin-attendance','organization')),
  route text not null,
  title text not null,
  body text not null,
  notice_id uuid references public.yapac_announcements(id) on delete cascade,
  event_id uuid references public.yapac_events(id) on delete cascade,
  approval_target uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz
);
create index if not exists yapac_inbox_user_recent on yapac_private.inbox (user_id, id desc);
create index if not exists yapac_inbox_unread on yapac_private.inbox (user_id, module, id desc) where read_at is null;
alter table yapac_private.inbox enable row level security;
revoke all on yapac_private.inbox from public, anon, authenticated;
grant select on yapac_private.inbox to service_role;

alter table yapac_private.push_deliveries add column if not exists inbox_id bigint references yapac_private.inbox(id) on delete cascade;
alter table yapac_private.push_deliveries drop constraint if exists yapac_push_single_target;
alter table yapac_private.push_deliveries add constraint yapac_push_single_target
  check (num_nonnulls(announcement_id, attendance_id, event_id, application_user_id, inbox_id) = 1);
create index if not exists yapac_push_inbox on yapac_private.push_deliveries(inbox_id);

-- Only approved member and admin accounts are eligible for member content.
create or replace function yapac_private.notification_members()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(member.user_id), '{}'::uuid[]) from (
    select user_id from public.yapac_officers
    union
    select user_id from public.yapac_applications where status = 'approved'
  ) member;
$$;

-- Recheck visibility when reading the inbox or delivering a queued alert.
create or replace function yapac_private.inbox_visible(item yapac_private.inbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select (case
    when (item).module in ('approvals','applications','roles','admin-attendance') then
      exists(select 1 from public.yapac_officers a where a.user_id = (item).user_id)
    when (item).module = 'account' then
      exists(select 1 from auth.users a where a.id = (item).user_id)
    else yapac_private.member_push_access((item).user_id)
    end)
    and ((item).module <> 'approvals' or exists (
      select 1 from public.yapac_applications a where a.user_id = (item).approval_target and a.status = 'pending'
    ))
    and ((item).notice_id is null or exists (
      select 1 from public.yapac_announcements n where n.id = (item).notice_id and n.is_published
      and (n.audience = 'all' or exists(
        select 1 from public.yapac_notice_recipients r where r.notice_id = n.id and r.user_id = (item).user_id
      ))
    ))
    and ((item).event_id is null or exists (
      select 1 from public.yapac_events e where e.id = (item).event_id and e.is_published
    ));
$$;

-- A single event writes durable unread indicators; optional phone deliveries use the existing queue.
create or replace function yapac_private.notify_users(
  recipients uuid[], module_key text, destination text, headline text, message text,
  phone boolean default false, target_notice uuid default null, target_event uuid default null,
  applicant uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare batch uuid := gen_random_uuid();
begin
  with added as (
    insert into yapac_private.inbox(user_id,module,route,title,body,notice_id,event_id,approval_target)
    select distinct recipient,module_key,destination,headline,message,target_notice,target_event,applicant
    from unnest(coalesce(recipients, '{}'::uuid[])) as t(recipient)
    where recipient is not null and exists(select 1 from auth.users u where u.id = recipient)
    returning id,user_id
  )
  insert into yapac_private.push_deliveries(inbox_id,endpoint,dispatch_id)
  select added.id,s.endpoint,batch from added
  join public.yapac_push_subscriptions s on s.user_id = added.user_id
  where phone;
end;
$$;
revoke all on function yapac_private.notification_members() from public, anon, authenticated;
revoke all on function yapac_private.inbox_visible(yapac_private.inbox) from public, anon, authenticated;
revoke all on function yapac_private.notify_users(uuid[],text,text,text,text,boolean,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function yapac_private.inbox_visible(yapac_private.inbox) to service_role;

-- Personal inbox. No direct access to other users' notification records.
create or replace function public.yapac_notification_snapshot()
returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as materialized (
    select n.* from yapac_private.inbox n
    where n.user_id = auth.uid() and yapac_private.inbox_visible(n)
  ), unread as (
    select module, count(*) as total from visible where read_at is null group by module
  ), recent as (
    select id,module,route,title,body,created_at,read_at from visible order by id desc limit 60
  )
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(module,total) from unread), '{}'::jsonb),
    'watermark', coalesce((select max(id) from visible),0),
    'items', coalesce((select jsonb_agg(to_jsonb(recent) order by recent.id desc) from recent),'[]'::jsonb)
  );
$$;
create or replace function public.yapac_mark_notifications_read(module_keys text[], through_id bigint, only_id bigint default null, destination text default null)
returns void language sql security definer set search_path = '' as $$
  update yapac_private.inbox n set read_at = now()
  where n.user_id = auth.uid() and n.read_at is null and n.id <= through_id
    and (module_keys is null or n.module = any(module_keys))
    and (only_id is null or n.id = only_id)
    and (destination is null or n.route = destination)
    and yapac_private.inbox_visible(n);
$$;
revoke all on function public.yapac_notification_snapshot() from public, anon, authenticated;
revoke all on function public.yapac_mark_notifications_read(text[],bigint,bigint,text) from public, anon, authenticated;
grant execute on function public.yapac_notification_snapshot() to authenticated;
grant execute on function public.yapac_mark_notifications_read(text[],bigint,bigint,text) to authenticated;

-- Organization chart exposes only name and assigned position (no emails, IDs or other profile fields).
create or replace function public.yapac_organization_chart()
returns table (position text, full_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not yapac_private.member_push_access(auth.uid()) then
    raise exception 'Approved member access is required.' using errcode = '42501';
  end if;
  return query
    select a.member_position, a.full_name from public.yapac_applications a
    where a.status = 'approved' and a.member_role = 'org_officer' and a.member_position is not null
    order by a.member_position, a.full_name, a.user_id;
end;
$$;
revoke all on function public.yapac_organization_chart() from public, anon, authenticated;
grant execute on function public.yapac_organization_chart() to authenticated;

-- Chat: no sender self-alert; phone messages contain no message text or sender identity.
create or replace function yapac_private.inbox_chat()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform yapac_private.notify_users(array_remove(yapac_private.notification_members(),new.sender_id),
    'chat-' || new.room, 'chat/' || new.room,
    case when new.room = 'general' then 'New message · General' else 'New message · Rehearsals' end,
    'Open YAPAC to read the new chat message.', true);
  return new;
end;
$$;

-- Existing event/notice push triggers remain. Inbox triggers add unread tracking without duplicate phone pushes.
create or replace function yapac_private.inbox_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.is_published then return new; end if;
  if tg_op = 'UPDATE' then
    if old.is_published and row(old.title,old.description,old.category,old.venue,old.starts_at,old.ends_at,old.activity_status)
      is not distinct from row(new.title,new.description,new.category,new.venue,new.starts_at,new.ends_at,new.activity_status)
      then return new; end if;
  end if;
  perform yapac_private.notify_users(array_remove(yapac_private.notification_members(),auth.uid()),
    'events','event/' || new.id,new.title,'Event details have been published or updated.',false,null,new.id);
  return new;
end;
$$;

create or replace function yapac_private.inbox_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare targets uuid[]; module_key text;
begin
  if not new.is_published then return new; end if;
  if tg_op = 'UPDATE' then
    if old.is_published and row(old.title,old.kind,old.body,old.notice_no,old.meeting_at,old.venue,old.attachment_path,old.activity_status)
      is not distinct from row(new.title,new.kind,new.body,new.notice_no,new.meeting_at,new.venue,new.attachment_path,new.activity_status)
      then return new; end if;
  end if;
  select coalesce(array_agg(id), '{}'::uuid[]) into targets
  from unnest(yapac_private.notification_members()) as t(id)
  where id is distinct from auth.uid() and (new.audience = 'all' or exists (
    select 1 from public.yapac_notice_recipients r where r.notice_id = new.id and r.user_id = id
  ));
  module_key := case new.kind when 'meeting' then 'meetings' when 'minutes' then 'minutes' else 'announcements' end;
  perform yapac_private.notify_users(targets,module_key,'notice/' || new.id::text,new.title,
    'A campus notice has been published or updated.',false,new.id);
  return new;
end;
$$;

create or replace function yapac_private.inbox_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if row(old.status,old.remarks) is not distinct from row(new.status,new.remarks) then return new; end if;
  end if;
  perform yapac_private.notify_users(array[new.user_id],'attendance','attendance','Attendance updated',
    'Open My Attendance to view your record.',false);
  return new;
end;
$$;

-- Account approval, membership role changes and the live organization chart.
create or replace function yapac_private.inbox_application()
returns trigger language plpgsql security definer set search_path = '' as $$
declare admins uuid[]; old_position text; new_position text;
begin
  select coalesce(array_agg(a.user_id), '{}'::uuid[]) into admins from public.yapac_officers a;
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform yapac_private.notify_users(array_remove(admins,auth.uid()),'approvals','officer/approvals',
        'New account request','An applicant is waiting for administrator approval.',true,null,null,new.user_id);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.status is distinct from new.status and new.status = 'pending' then
      perform yapac_private.notify_users(array_remove(admins,auth.uid()),'approvals','officer/approvals',
        'Account awaiting review','An account is pending administrator approval.',true,null,null,new.user_id);
    end if;
    if row(old.status,old.member_role,old.member_position) is distinct from row(new.status,new.member_role,new.member_position) then
      perform yapac_private.notify_users(array_remove(admins,auth.uid()),'applications','officer/applications',
        'Member account updated','An administrator updated member access or classification.',true);
      perform yapac_private.notify_users(array[new.user_id],'account','account',
        case when new.status = 'approved' and old.status <> 'approved' then 'Account approved' else 'Account updated' end,
        'Open your account to check your access and assigned role.',
        new.status = 'approved' and old.status = 'approved');
    end if;
  end if;
  if tg_op <> 'INSERT' then
    if old.status = 'approved' and old.member_role = 'org_officer' then old_position := old.member_position; end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.status = 'approved' and new.member_role = 'org_officer' then new_position := new.member_position; end if;
  end if;
  if old_position is distinct from new_position then
    perform yapac_private.notify_users(array_remove(yapac_private.notification_members(),auth.uid()),
      'organization','organization','Organization chart updated','An officer position has changed. View the current lineup.',true);
  elsif tg_op = 'UPDATE' and new_position is not null and old.full_name is distinct from new.full_name then
    perform yapac_private.notify_users(array_remove(yapac_private.notification_members(),auth.uid()),
      'organization','organization','Organization chart updated','An officer profile has changed.',true);
  end if;
  return null;
end;
$$;

create or replace function yapac_private.inbox_system_role()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; admins uuid[];
begin
  if tg_op = 'DELETE' then target := old.user_id; else target := new.user_id; end if;
  if not exists(select 1 from auth.users where id = target) then return null; end if;
  select coalesce(array_agg(a.user_id), '{}'::uuid[]) into admins from public.yapac_officers a;
  perform yapac_private.notify_users(array_remove(admins,auth.uid()),'roles','officer/roles','System role changed',
    'Open Roles & Access to review the updated account directory.',true);
  perform yapac_private.notify_users(array[target],'account','account','System access updated',
    'Your administrator changed your account role.',true);
  return null;
end;
$$;

create or replace function yapac_private.inbox_admin_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare admins uuid[];
begin
  select coalesce(array_agg(a.user_id), '{}'::uuid[]) into admins from public.yapac_officers a;
  perform yapac_private.notify_users(array_remove(admins,new.officer_id),'admin-attendance','officer/attendance',
    'Attendance activity updated','An administrator saved an attendance submission.',true);
  return new;
end;
$$;

revoke all on function yapac_private.inbox_chat(), yapac_private.inbox_event(), yapac_private.inbox_notice(),
  yapac_private.inbox_attendance(), yapac_private.inbox_application(), yapac_private.inbox_system_role(),
  yapac_private.inbox_admin_attendance() from public, anon, authenticated;

drop trigger if exists yapac_inbox_chat on public.yapac_chat_messages;
create trigger yapac_inbox_chat after insert on public.yapac_chat_messages for each row execute function yapac_private.inbox_chat();
drop trigger if exists yapac_inbox_event on public.yapac_events;
create trigger yapac_inbox_event after insert or update on public.yapac_events for each row execute function yapac_private.inbox_event();
drop trigger if exists yapac_inbox_notice on public.yapac_announcements;
create trigger yapac_inbox_notice after insert or update on public.yapac_announcements for each row execute function yapac_private.inbox_notice();
drop trigger if exists yapac_inbox_attendance on public.yapac_attendance_records;
create trigger yapac_inbox_attendance after insert or update on public.yapac_attendance_records for each row execute function yapac_private.inbox_attendance();
drop trigger if exists yapac_inbox_application on public.yapac_applications;
create trigger yapac_inbox_application after insert or update or delete on public.yapac_applications for each row execute function yapac_private.inbox_application();
drop trigger if exists yapac_inbox_system_role on public.yapac_officers;
create trigger yapac_inbox_system_role after insert or delete on public.yapac_officers for each row execute function yapac_private.inbox_system_role();
drop trigger if exists yapac_inbox_admin_attendance on yapac_private.attendance_uploads;
create trigger yapac_inbox_admin_attendance after insert on yapac_private.attendance_uploads for each row execute function yapac_private.inbox_admin_attendance();

-- Preserve the existing meeting audience workflow, including newly added invitees.
create or replace function public.yapac_save_notice(
  target_id uuid, expected_update timestamptz, notice jsonb, people uuid[]
)
returns public.yapac_announcements language plpgsql security definer set search_path = '' as $$
declare
  old_notice public.yapac_announcements%rowtype;
  saved public.yapac_announcements%rowtype;
  audience_choice text := coalesce(notice ->> 'audience', 'all');
  selected_ids uuid[] := coalesce(people, '{}'::uuid[]);
  previous_ids uuid[];
  was_published boolean;
  next_attachment text := nullif(notice ->> 'attachment_path', '');
  extra_dispatch uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.yapac_officers where user_id = auth.uid()) then
    raise exception 'Only YAPAC officers can save announcements.' using errcode = '42501';
  end if;
  if audience_choice not in ('all', 'selected')
    or (audience_choice = 'selected' and notice ->> 'kind' is distinct from 'meeting') then
    raise exception 'Choose a valid audience for the notice.' using errcode = '22023';
  end if;
  if audience_choice = 'selected' then
    if cardinality(selected_ids) = 0 or not (
      selected_ids <@ (select coalesce(array_agg(person.user_id), '{}'::uuid[]) from public.yapac_active_people() as person)
    ) then
      raise exception 'Select at least one confirmed, approved recipient.' using errcode = '22023';
    end if;
  else
    selected_ids := '{}'::uuid[];
  end if;
  if next_attachment is not null and not exists (
    select 1 from storage.objects where bucket_id = 'yapac-meeting-notices' and name = next_attachment
  ) then
    raise exception 'Upload the PDF or DOCX attachment again.' using errcode = '22023';
  end if;

  if target_id is null then
    insert into public.yapac_announcements (title, kind, body)
    values (btrim(notice ->> 'title'), notice ->> 'kind', btrim(notice ->> 'body'))
    returning * into old_notice;
  else
    select * into old_notice from public.yapac_announcements where id = target_id for update;
    if not found or old_notice.updated_at is distinct from expected_update then
      raise exception 'This notice changed. Refresh the list and open it again.' using errcode = '40001';
    end if;
  end if;
  if old_notice.kind = 'meeting' and notice ->> 'kind' is distinct from 'meeting'
    and (old_notice.activity_status <> 'planned' or exists (
      select 1 from public.yapac_attendance_sessions where meeting_id = old_notice.id
    )) then
    raise exception 'Keep this record as a meeting notice because it already has a lifecycle or attendance.';
  end if;
  was_published := old_notice.is_published;
  select coalesce(array_agg(user_id), '{}'::uuid[]) into previous_ids
  from public.yapac_notice_recipients where notice_id = old_notice.id;

  delete from public.yapac_notice_recipients
  where notice_id = old_notice.id and not (user_id = any(selected_ids));
  insert into public.yapac_notice_recipients (notice_id, user_id)
  select old_notice.id, selected.user_id from unnest(selected_ids) as selected(user_id)
  on conflict do nothing;

  -- Remove pending pushes for people excluded by this edit.
  if audience_choice = 'selected' then
    delete from yapac_private.push_deliveries as job
    using public.yapac_push_subscriptions as subscription
    where job.announcement_id = old_notice.id and job.endpoint = subscription.endpoint
      and not (subscription.user_id = any(selected_ids));
  end if;
  update public.yapac_announcements
  set title = btrim(notice ->> 'title'), kind = notice ->> 'kind', body = btrim(notice ->> 'body'),
    notice_no = nullif(btrim(notice ->> 'notice_no'), ''), venue = nullif(btrim(notice ->> 'venue'), ''),
    meeting_at = nullif(notice ->> 'meeting_at', '')::timestamptz,
    is_published = coalesce((notice ->> 'is_published')::boolean, false),
    attachment_path = next_attachment, audience = audience_choice
  where id = old_notice.id returning * into saved;

  -- The publication trigger handles new publications and attachment replacements.
  -- For an audience-only edit, notify the people who were just added.
  if was_published and saved.is_published and old_notice.audience = 'selected'
    and row(old_notice.title, old_notice.kind, old_notice.body, old_notice.notice_no, old_notice.meeting_at, old_notice.venue, old_notice.attachment_path, old_notice.activity_status)
      is not distinct from row(saved.title, saved.kind, saved.body, saved.notice_no, saved.meeting_at, saved.venue, saved.attachment_path, saved.activity_status) then
    perform yapac_private.notify_users(
      array(select member_id from unnest(yapac_private.notification_members()) as m(member_id)
        where not (member_id = any(previous_ids)) and member_id is distinct from auth.uid()
          and (audience_choice = 'all' or member_id = any(selected_ids))),
      'meetings', 'notice/' || saved.id::text, saved.title,
      'You have been added to a meeting notice.', false, saved.id);
    insert into yapac_private.push_deliveries (announcement_id, endpoint, dispatch_id)
    select saved.id, subscription.endpoint, extra_dispatch from public.yapac_push_subscriptions as subscription
    where yapac_private.member_push_access(subscription.user_id) and not (subscription.user_id = any(previous_ids))
      and (audience_choice = 'all' or subscription.user_id = any(selected_ids));
  end if;
  return saved;
end;
$$;
revoke all on function public.yapac_save_notice(uuid, timestamptz, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.yapac_save_notice(uuid, timestamptz, jsonb, uuid[]) to authenticated;

-- Preserve existing deliveries; new inbox deliveries use the same worker and secrets.
drop function if exists public.yapac_claim_push_jobs();
create function public.yapac_claim_push_jobs()
returns table (
  delivery_id bigint, claim_id uuid, announcement_id uuid, title text,
  endpoint text, p256dh text, auth_secret text, dispatch_id uuid, notification_type text, event_id uuid, notification_route text
)
language plpgsql set search_path = '' as $$
begin
  delete from yapac_private.push_deliveries as job
  where job.created_at <= now() - interval '1 day'
    or (job.attempts >= 5 and job.available_at <= now());

  return query
  with due as (
    select job.id
    from yapac_private.push_deliveries as job
    left join public.yapac_announcements as announcement on announcement.id = job.announcement_id
    left join public.yapac_events as event_record on event_record.id = job.event_id
    left join public.yapac_applications as application on application.user_id = job.application_user_id
    left join yapac_private.inbox as item on item.id = job.inbox_id
    join public.yapac_push_subscriptions as subscriber on subscriber.endpoint = job.endpoint
    where yapac_private.member_push_access(subscriber.user_id)
      and ((announcement.is_published and (announcement.audience = 'all' or exists (
        select 1 from public.yapac_notice_recipients as recipient
        where recipient.notice_id = announcement.id and recipient.user_id = subscriber.user_id
      ))) or event_record.is_published or job.attendance_id is not null
      or (application.status = 'approved' and application.user_id = subscriber.user_id)
      or (item.user_id = subscriber.user_id and item.read_at is null and yapac_private.inbox_visible(item)))
      and job.available_at <= now() and job.attempts < 5
    order by job.available_at, job.id
    limit 40
    for update of job skip locked
  ), claimed as (
    update yapac_private.push_deliveries as job
    set attempts = job.attempts + 1,
      available_at = now() + interval '5 minutes',
      lease_id = gen_random_uuid()
    from due where job.id = due.id
    returning job.*
  )
  select job.id, job.lease_id, announcement.id,
    case when job.inbox_id is not null then item.title
      when job.attendance_id is not null then 'Attendance posted'
      when job.application_user_id is not null then 'Account approved'
      when job.event_id is not null then event_record.title else announcement.title end,
    subscription.endpoint, subscription.p256dh, subscription.auth_secret, job.dispatch_id,
    case when job.inbox_id is not null then 'inbox'
      when job.attendance_id is not null then 'attendance'
      when job.application_user_id is not null then 'account'
      when job.event_id is not null then 'event' else 'announcement' end,
    job.event_id, item.route
  from claimed as job
  left join public.yapac_announcements as announcement on announcement.id = job.announcement_id
  left join public.yapac_events as event_record on event_record.id = job.event_id
  left join yapac_private.inbox as item on item.id = job.inbox_id
  join public.yapac_push_subscriptions as subscription on subscription.endpoint = job.endpoint;
end;
$$;

revoke all on function public.yapac_claim_push_jobs() from public, anon, authenticated;
grant execute on function public.yapac_claim_push_jobs() to service_role;
commit;
