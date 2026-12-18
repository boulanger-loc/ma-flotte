-- TEST only. Invoke at 2-minute intervals. Time-bound, single-use HMAC proof; no long-lived secret leaves config.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
revoke all on schema net from public, anon, authenticated;
revoke all on all tables in schema net from public, anon, authenticated;
revoke all on all functions in schema net from public, anon, authenticated;
select cron.schedule('flotte-web-push-test','*/2 * * * *',$job$
select net.http_post(
 url:='https://tlbgmbuywnmiuoukgogp.supabase.co/functions/v1/push-test',
 headers:=jsonb_build_object('Content-Type','application/json','x-flotte-push-proof',slot||':'||encode(extensions.hmac(slot,cron_token,'sha256'),'hex')),
 body:='{}'::jsonb,timeout_milliseconds:=45000
) from public.push_test_config cross join lateral (select floor(extract(epoch from now()) / 120)::bigint::text as slot) s where id=1;
$job$);
