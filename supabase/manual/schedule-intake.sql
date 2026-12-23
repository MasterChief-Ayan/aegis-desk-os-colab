-- Runs email intake every minute. Paste into Supabase → SQL Editor AFTER the app is deployed.
-- Replace the two values marked PASTE. This file is not a migration (it holds your address).
--
-- Before running: Supabase → Database → Extensions → enable "pg_cron" and "pg_net".

-- 1. Store the cron secret safely (Vault). PASTE the same INTAKE_CRON_SECRET as in .env.
select vault.create_secret('PASTE-INTAKE_CRON_SECRET-HERE', 'intake_cron_secret');

-- 2. Call the app every minute. PASTE your app address (APP_URL) in place of YOUR-APP.
select cron.schedule('aegis-intake', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-APP/api/intake/run',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'intake_cron_secret')
    ),
    timeout_milliseconds := 30000
  );
$$);

-- Check it is running (after a few minutes):
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Stop it:
--   select cron.unschedule('aegis-intake');
