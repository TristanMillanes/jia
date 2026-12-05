-- Run after deploying the send-push Edge Function and setting its secrets.
-- Keep this configured copy private. It contains the worker job secret.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  site_project_url text := 'https://REPLACE_PROJECT_REF.supabase.co';
  job_secret text := 'REPLACE_WITH_YAPAC_PUSH_JOB_SECRET';
  url_id uuid;
  secret_id uuid;
begin
  if site_project_url !~ '^https://[a-z0-9]+\.supabase\.co$' or job_secret !~ '^[a-f0-9]{64}$' then
    raise exception 'Enter the Supabase project URL and the 64-character YAPAC_PUSH_JOB_SECRET.';
  end if;

  select id into url_id from vault.secrets where name = 'yapac_project_url';
  if url_id is null then
    perform vault.create_secret(site_project_url, 'yapac_project_url');
  else
    perform vault.update_secret(url_id, site_project_url);
  end if;

  select id into secret_id from vault.secrets where name = 'yapac_push_job_secret';
  if secret_id is null then
    perform vault.create_secret(job_secret, 'yapac_push_job_secret');
  else
    perform vault.update_secret(secret_id, job_secret);
  end if;

  if exists (select 1 from cron.job where jobname = 'yapac-send-push') then
    perform cron.unschedule('yapac-send-push');
  end if;

  perform cron.schedule(
    'yapac-send-push',
    '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'yapac_project_url')
          || '/functions/v1/send-push',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-YAPAC-Job-Secret', (
            select decrypted_secret from vault.decrypted_secrets where name = 'yapac_push_job_secret'
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      );
    $job$
  );
end;
$$;
commit;
