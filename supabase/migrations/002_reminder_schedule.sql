-- Runs the reminder job at 9 AM Pacific (17:00 UTC), Monday to Friday.
-- Run this only after the send-reminders function is deployed.
-- Before running, replace the two placeholders:
--   YOUR-PROJECT-REF  the part before .supabase.co in your Project URL
--   PASTE-CRON-SECRET the same CRON_SECRET you saved in Edge Function secrets

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('PASTE-CRON-SECRET', 'quire_cron_secret');

select cron.schedule(
  'quire-reminders-weekdays',
  '0 17 * * 1-5',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'quire_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
