-- YAPAC 3.0: apply after 04-notifications-organization.sql. Safe to re-run.
-- Preserves existing accounts, attendance, announcements, archived chats, subscriptions,
-- VAPID secrets and the existing scheduled worker. No destructive data migration.
begin;

-- Disable the conversation module without deleting messages or history.
drop trigger if exists yapac_inbox_chat on public.yapac_chat_messages;
revoke select on public.yapac_chat_messages from anon, authenticated;
revoke insert (room, body) on public.yapac_chat_messages from anon, authenticated;
drop policy if exists yapac_chat_read on public.yapac_chat_messages;
drop policy if exists yapac_chat_send on public.yapac_chat_messages;
create or replace function yapac_private.inbox_visible(item yapac_private.inbox)
returns boolean language sql stable security definer set search_path = '' as $$
  select (item).module not in ('chat-general','chat-rehearsals') and (case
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


-- Only the owning member can request a real, server-sent diagnostic for their device.
create table if not exists yapac_private.push_tests (
  inbox_id bigint primary key references yapac_private.inbox(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  requested_at timestamptz not null default now(),
  outcome text not null default 'queued' check(outcome in ('queued','sent','gone','retry','failed')),
  updated_at timestamptz not null default now()
);
create index if not exists yapac_push_test_recent on yapac_private.push_tests(user_id,requested_at desc);
alter table yapac_private.push_tests enable row level security;
revoke all on yapac_private.push_tests from public, anon, authenticated;
grant select, update on yapac_private.push_tests to service_role;

create or replace function public.yapac_test_push(device_endpoint text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid(); new_inbox bigint; test_dispatch uuid := gen_random_uuid();
begin
  if owner_id is null or not exists (
    select 1 from public.yapac_push_subscriptions s where s.user_id = owner_id and s.endpoint = device_endpoint
  ) or not (yapac_private.member_push_access(owner_id) or exists(
    select 1 from public.yapac_applications a where a.user_id = owner_id and a.status = 'pending'
  )) then raise exception 'Enable phone notifications on this device first.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('yapac-test:' || owner_id::text, 0));
  if exists (select 1 from yapac_private.push_tests t where t.user_id = owner_id and t.requested_at > now() - interval '45 seconds')
    then raise exception 'Please wait 45 seconds before sending another test.'; end if;
  insert into yapac_private.inbox(user_id,module,route,title,body)
  values(owner_id,'account','account','Phone notification test','Your YAPAC phone notification is working if you received this system alert.')
  returning id into new_inbox;
  insert into yapac_private.push_tests(inbox_id,user_id,endpoint) values(new_inbox,owner_id,device_endpoint);
  insert into yapac_private.push_deliveries(inbox_id,endpoint,dispatch_id) values(new_inbox,device_endpoint,test_dispatch);
  return jsonb_build_object('status','queued','requested_at',now());
end;
$$;
create or replace function public.yapac_push_test_status(device_endpoint text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) - 'endpoint' - 'user_id' - 'inbox_id' from yapac_private.push_tests t
  where t.user_id = auth.uid() and t.endpoint = device_endpoint
  order by t.requested_at desc limit 1;
$$;
revoke all on function public.yapac_test_push(text), public.yapac_push_test_status(text) from public, anon, authenticated;
grant execute on function public.yapac_test_push(text), public.yapac_push_test_status(text) to authenticated;

-- A returning device whose subscription was recreated gets one summary of recent
-- unread updates, rather than flooding it with each individually missed alert.
create or replace function public.yapac_catch_up_push(device_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid(); unread integer; summary_id bigint;
begin
  if owner_id is null or not yapac_private.member_push_access(owner_id) or not exists (
    select 1 from public.yapac_push_subscriptions s where s.user_id=owner_id and s.endpoint=device_endpoint
  ) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('yapac-catchup:'||owner_id::text,0));
  if exists (select 1 from yapac_private.inbox n where n.user_id=owner_id and n.title='You have unread updates'
    and n.created_at>now()-interval '1 day') then return; end if;
  select count(*) into unread from yapac_private.inbox n where n.user_id=owner_id and n.read_at is null
    and n.created_at>now()-interval '7 days' and n.title not in ('Phone notification test','You have unread updates')
    and yapac_private.inbox_visible(n);
  if unread=0 then return; end if;
  insert into yapac_private.inbox(user_id,module,route,title,body)
    values(owner_id,'announcements','home','You have unread updates',unread::text||' recent updates are waiting in your notification center.')
    returning id into summary_id;
  insert into yapac_private.push_deliveries(inbox_id,endpoint,dispatch_id)
    values(summary_id,device_endpoint,gen_random_uuid());
end;
$$;
revoke all on function public.yapac_catch_up_push(text) from public, anon, authenticated;
grant execute on function public.yapac_catch_up_push(text) to authenticated;

-- Administrative reminders are published announcements and use the existing durable
-- inbox and push publication triggers. A request UUID prevents duplicate broadcasts.
create table if not exists yapac_private.reminder_requests (
  request_id uuid primary key,
  sender_id uuid not null references auth.users(id) on delete cascade,
  notice_id uuid not null references public.yapac_announcements(id) on delete cascade,
  member_count integer not null, device_count integer not null,
  created_at timestamptz not null default now()
);
create index if not exists yapac_reminder_notice on yapac_private.reminder_requests(notice_id);
create index if not exists yapac_reminder_sender_recent on yapac_private.reminder_requests(sender_id,created_at desc);
alter table yapac_private.reminder_requests enable row level security;
revoke all on yapac_private.reminder_requests from public, anon, authenticated;
grant select on yapac_private.reminder_requests to service_role;
create or replace function public.yapac_send_reminder(request_key uuid, headline text, message text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); saved_id uuid; members integer; devices integer; previous yapac_private.reminder_requests%rowtype;
begin
  if actor is null or not exists(select 1 from public.yapac_officers where user_id = actor)
    then raise exception 'Only administrators can send reminders.' using errcode = '42501'; end if;
  if request_key is null or headline is null or message is null
    or char_length(btrim(headline)) not between 1 and 100 or char_length(btrim(message)) not between 1 and 1000
    then raise exception 'Enter a title (1–100 characters) and message (1–1000 characters).'; end if;
  perform pg_advisory_xact_lock(hashtextextended('yapac-reminder:' || actor::text,0));
  select * into previous from yapac_private.reminder_requests where request_id = request_key and sender_id = actor;
  if found then return jsonb_build_object('notice_id',previous.notice_id,'members',previous.member_count,'devices',previous.device_count); end if;
  if exists (select 1 from yapac_private.reminder_requests where sender_id = actor and created_at > now() - interval '30 seconds')
    then raise exception 'Please wait 30 seconds before sending another reminder.'; end if;
  select cardinality(yapac_private.notification_members()) into members;
  select count(*) into devices from public.yapac_push_subscriptions s where yapac_private.member_push_access(s.user_id);
  insert into public.yapac_announcements(title,kind,body,is_published,audience)
  values('Reminder: ' || btrim(headline),'update',btrim(message),true,'all') returning id into saved_id;
  insert into yapac_private.reminder_requests(request_id,sender_id,notice_id,member_count,device_count)
    values(request_key,actor,saved_id,members,devices);
  return jsonb_build_object('notice_id',saved_id,'members',members,'devices',devices);
end;
$$;
revoke all on function public.yapac_send_reminder(uuid,text,text) from public, anon, authenticated;
grant execute on function public.yapac_send_reminder(uuid,text,text) to authenticated;

-- Keep retries available for a full week. Preserve visibility and target ownership.
drop function if exists public.yapac_claim_push_jobs();
create function public.yapac_claim_push_jobs()
returns table (
  delivery_id bigint, claim_id uuid, announcement_id uuid, title text,
  endpoint text, p256dh text, auth_secret text, dispatch_id uuid, notification_type text, event_id uuid, notification_route text, notification_body text
)
language plpgsql set search_path = '' as $$
begin
  update yapac_private.push_tests as t set outcome='failed',updated_at=now()
  where t.outcome in ('queued','retry') and t.requested_at <= now()-interval '7 days';
  delete from yapac_private.push_deliveries as job
  where job.created_at <= now() - interval '7 days'
    or (job.attempts >= 32 and job.available_at <= now());

  return query
  with due as (
    select job.id
    from yapac_private.push_deliveries as job
    left join public.yapac_announcements as announcement on announcement.id = job.announcement_id
    left join public.yapac_events as event_record on event_record.id = job.event_id
    left join public.yapac_applications as application on application.user_id = job.application_user_id
    left join yapac_private.inbox as item on item.id = job.inbox_id
    join public.yapac_push_subscriptions as subscriber on subscriber.endpoint = job.endpoint
    where (yapac_private.member_push_access(subscriber.user_id) or
      (item.module = 'account' and item.user_id = subscriber.user_id and exists (
        select 1 from public.yapac_applications a where a.user_id = subscriber.user_id and a.status = 'pending'
      )))
      and ((announcement.is_published and (announcement.audience = 'all' or exists (
        select 1 from public.yapac_notice_recipients as recipient
        where recipient.notice_id = announcement.id and recipient.user_id = subscriber.user_id
      ))) or event_record.is_published or job.attendance_id is not null
      or (application.status = 'approved' and application.user_id = subscriber.user_id)
      or (item.user_id = subscriber.user_id and (item.read_at is null or exists (select 1 from yapac_private.push_tests t where t.inbox_id = item.id)) and yapac_private.inbox_visible(item)))
      and job.available_at <= now() and job.attempts < 32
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
    job.event_id, item.route, case when exists (select 1 from yapac_private.reminder_requests r where r.notice_id=announcement.id) then left(announcement.body,180) else null end
  from claimed as job
  left join public.yapac_announcements as announcement on announcement.id = job.announcement_id
  left join public.yapac_events as event_record on event_record.id = job.event_id
  left join yapac_private.inbox as item on item.id = job.inbox_id
  join public.yapac_push_subscriptions as subscription on subscription.endpoint = job.endpoint;
end;
$$;

revoke all on function public.yapac_claim_push_jobs() from public, anon, authenticated;
grant execute on function public.yapac_claim_push_jobs() to service_role;

create or replace function public.yapac_finish_push_job(target_id bigint, target_claim uuid, outcome text)
returns void language plpgsql set search_path = '' as $$
declare job yapac_private.push_deliveries%rowtype;
begin
  select * into job from yapac_private.push_deliveries where id = target_id and lease_id = target_claim;
  if not found then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('yapac-endpoint:'||job.endpoint,0));
  select * into job from yapac_private.push_deliveries where id = target_id and lease_id = target_claim for update;
  if not found then return; end if;
  if outcome not in ('sent','gone','retry','failed') then raise exception 'Invalid delivery outcome'; end if;
  update yapac_private.push_tests
  set outcome = case when $3 = 'retry' and job.attempts >= 32 then 'failed' else $3 end, updated_at = now()
  where inbox_id = job.inbox_id;
  if outcome = 'gone' then
    delete from public.yapac_push_subscriptions where endpoint = job.endpoint;
  elsif outcome = 'retry' and job.attempts < 32 and job.created_at > now() - interval '7 days' then
    update yapac_private.push_deliveries set available_at = now() + least(360, 2 * (2 ^ least(job.attempts-1, 8))) * interval '1 minute', lease_id = null
    where id = target_id and lease_id = target_claim;
  else
    delete from yapac_private.push_deliveries where id = target_id and lease_id = target_claim;
  end if;
end;
$$;
revoke all on function public.yapac_finish_push_job(bigint,uuid,text) from public, anon, authenticated;
grant execute on function public.yapac_finish_push_job(bigint,uuid,text) to service_role;
commit;
