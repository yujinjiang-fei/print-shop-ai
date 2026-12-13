-- Run after deploying the print-shop-files function.
-- Store the Edge Function URL and CRON_SECRET in Supabase Vault first:
-- select vault.create_secret(
--   'https://cdxisukyvxgharastunx.supabase.co/functions/v1/print-shop-files',
--   'print_shop_cleanup_url'
-- );
-- select vault.create_secret('YOUR_CRON_SECRET', 'print_shop_cleanup_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid)
from cron.job
where jobname = 'print-shop-daily-file-cleanup';

select cron.schedule(
  'print-shop-daily-file-cleanup',
  '*/15 * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'print_shop_cleanup_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets where name = 'print_shop_cleanup_secret'
        )
      ),
      body := '{"action":"cleanup"}'::jsonb
    );
  $$
);
