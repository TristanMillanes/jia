-- Read-only operational diagnostics. Run in the Supabase SQL Editor as project administrator.
-- A provider accepting an alert is not a guarantee that the device displayed it.
select jobname, schedule, active from cron.job where jobname='yapac-send-push';
select d.start_time,d.end_time,d.status,d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where j.jobname='yapac-send-push' order by d.start_time desc limit 10;

select count(*) as registered_devices, count(distinct user_id) as opted_in_accounts
from public.yapac_push_subscriptions;
select count(*) as queued,
  count(*) filter(where lease_id is not null) as leased,
  count(*) filter(where attempts > 0) as retried,
  min(created_at) as oldest_queued
from yapac_private.push_deliveries;
select outcome,count(*) from yapac_private.push_tests
where requested_at > now()-interval '1 day' group by outcome order by outcome;
