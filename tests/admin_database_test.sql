DO $test$
DECLARE
 v_admin uuid := gen_random_uuid();
 v_other_admin uuid := gen_random_uuid();
 v_owner uuid := gen_random_uuid();
 v_other uuid := gen_random_uuid();
 v_n bigint;
 v_result boolean;
 v_old timestamptz := '2026-01-01 10:00:00+00';
BEGIN
 IF has_function_privilege('anon','public.admin_overview()','EXECUTE')
    OR has_function_privilege('anon','public.admin_set_active(uuid,boolean,boolean)','EXECUTE')
    OR has_function_privilege('anon','public.admin_recent_audit()','EXECUTE') THEN RAISE EXCEPTION 'anonymous RPC grants'; END IF;
 BEGIN
  -- Fictitious fixtures only; this entire subtransaction is intentionally rolled back.
  INSERT INTO auth.users(id,aud,role,email)
  SELECT u,'authenticated','authenticated','fixture-'||u::text||'@example.invalid'
  FROM unnest(ARRAY[v_admin,v_other_admin,v_owner,v_other]) u;
  UPDATE public.profiles SET is_admin=true WHERE id IN (v_admin,v_other_admin);
  INSERT INTO public.flotte_sync(id,data,updated_at) VALUES
  (v_admin::text,'{"year":2026,"vehicles":[{"id":"fixture-a"}],"mensuel":{}}',v_old),
  (v_owner::text,'{"year":2026,"vehicles":[{"id":"fixture-b"},{"id":"fixture-c"}],"mensuel":{}}',v_old),
  (v_other::text,'{"year":2026,"vehicles":[{"id":"fixture-d"}],"mensuel":{}}',v_old);

  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',v_owner,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.flotte_sync;
  IF v_n<>1 THEN RAISE EXCEPTION 'owner isolation failed'; END IF;
  BEGIN
   PERFORM * FROM public.admin_overview();
   RAISE EXCEPTION 'ordinary user accessed admin overview';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   PERFORM public.admin_set_active(v_other,false,true);
   RAISE EXCEPTION 'ordinary user toggled account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   UPDATE public.profiles SET is_admin=true WHERE id=v_owner;
   RAISE EXCEPTION 'ordinary user modified profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   PERFORM * FROM public.admin_recent_audit();
   RAISE EXCEPTION 'ordinary user read audit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.flotte_sync SET updated_at=v_old+interval '1 second' WHERE id=v_owner::text AND updated_at=v_old;
  GET DIAGNOSTICS v_n=ROW_COUNT;
  IF v_n<>1 THEN RAISE EXCEPTION 'first CAS update failed'; END IF;
  UPDATE public.flotte_sync SET updated_at=v_old+interval '2 seconds' WHERE id=v_owner::text AND updated_at=v_old;
  GET DIAGNOSTICS v_n=ROW_COUNT;
  IF v_n<>0 THEN RAISE EXCEPTION 'stale CAS update succeeded'; END IF;
  UPDATE public.flotte_sync SET updated_at=v_old+interval '3 seconds' WHERE id=v_other::text;
  GET DIAGNOSTICS v_n=ROW_COUNT;
  IF v_n<>0 THEN RAISE EXCEPTION 'cross-account write'; END IF;
  EXECUTE 'RESET ROLE';
  
  PERFORM set_config('request.jwt.claim.sub',v_admin::text,true);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',v_admin,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.flotte_sync;
  IF v_n<>1 THEN RAISE EXCEPTION 'admin can read other detailed fleets'; END IF;
  SELECT o.vehicle_count INTO v_n FROM public.admin_overview() o WHERE o.id=v_owner;
  IF v_n<>2 THEN RAISE EXCEPTION 'aggregate overview incorrect'; END IF;
  BEGIN
   UPDATE public.profiles SET is_active=false WHERE id=v_owner;
   RAISE EXCEPTION 'admin bypassed audited RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   PERFORM public.admin_set_active(v_admin,false,true);
   RAISE EXCEPTION 'self disable allowed';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
   PERFORM public.admin_set_active(v_other_admin,false,true);
   RAISE EXCEPTION 'other admin disable allowed';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  v_result := public.admin_set_active(v_owner,false,true);
  IF v_result IS DISTINCT FROM true THEN RAISE EXCEPTION 'disable failed'; END IF;
  v_result := public.admin_set_active(v_owner,false,true);
  IF v_result IS DISTINCT FROM false THEN RAISE EXCEPTION 'duplicate action not idempotent'; END IF;
  SELECT count(*) INTO v_n FROM public.admin_recent_audit() a WHERE a.target_email='fixture-'||v_owner::text||'@example.invalid' AND NOT a.new_active;
  IF v_n<>1 THEN RAISE EXCEPTION 'audit missing or duplicate'; END IF;
  BEGIN
   SELECT count(*) INTO v_n FROM app_private.admin_audit_log;
   RAISE EXCEPTION 'audit direct access allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',v_owner,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.flotte_sync;
  IF v_n<>0 THEN RAISE EXCEPTION 'disabled account still reads fleet'; END IF;
  UPDATE public.flotte_sync SET updated_at=now() WHERE id=v_owner::text;
  GET DIAGNOSTICS v_n=ROW_COUNT;
  IF v_n<>0 THEN RAISE EXCEPTION 'disabled account still writes fleet'; END IF;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub',v_admin::text,true);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',v_admin,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.admin_set_active(v_owner,true,false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'reactivation failed'; END IF;
  SELECT count(*) INTO v_n FROM public.admin_recent_audit() a WHERE a.target_email='fixture-'||v_owner::text||'@example.invalid';
  IF v_n<>2 THEN RAISE EXCEPTION 'reactivation audit missing'; END IF;
  EXECUTE 'RESET ROLE';
  RAISE SQLSTATE 'PZ001' USING MESSAGE='Rollback fictitious test fixtures';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
END
$test$;
SELECT 'PASS: owner isolation, stale CAS, denied cross-account write, admin RPC restrictions, aggregate overview, admin protections, idempotency, audit, disabled access, reactivation; all fixtures rolled back' AS verification;
