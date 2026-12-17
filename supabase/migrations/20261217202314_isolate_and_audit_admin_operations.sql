CREATE TABLE app_private.admin_audit_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid NOT NULL,
 target_id uuid NOT NULL,
 previous_active boolean NOT NULL,
 new_active boolean NOT NULL,
 CHECK (actor_id <> target_id AND previous_active <> new_active)
);
ALTER TABLE app_private.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.admin_audit_log FROM PUBLIC, anon, authenticated;
CREATE INDEX admin_audit_created_idx ON app_private.admin_audit_log(created_at DESC,id DESC);

CREATE FUNCTION app_private.admin_overview()
RETURNS TABLE(id uuid,email text,is_active boolean,is_admin boolean,created_at timestamptz,vehicle_count integer,updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT app_private.is_admin() THEN RAISE EXCEPTION 'Acces administrateur refuse' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT p.id,p.email,p.is_active,p.is_admin,p.created_at,
 CASE WHEN pg_catalog.jsonb_typeof(f.data->'vehicles')='array'
 THEN pg_catalog.jsonb_array_length(f.data->'vehicles') ELSE 0 END,
 f.updated_at
 FROM public.profiles p LEFT JOIN public.flotte_sync f ON f.id=p.id::text
 ORDER BY p.created_at DESC,p.id;
END;
$$;

CREATE FUNCTION app_private.admin_set_active(p_target uuid,p_active boolean,p_expected_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_actor uuid := auth.uid();
 v_target_admin boolean;
 v_previous boolean;
BEGIN
 IF v_actor IS NULL OR NOT app_private.is_admin() THEN
  RAISE EXCEPTION 'Acces administrateur refuse' USING ERRCODE='42501';
 END IF;
 IF p_target IS NULL OR p_target=v_actor OR p_active IS NULL OR p_expected_active IS NULL THEN
  RAISE EXCEPTION 'Action interdite' USING ERRCODE='22023';
 END IF;
 SELECT p.is_admin,p.is_active INTO v_target_admin,v_previous
 FROM public.profiles p WHERE p.id=p_target FOR UPDATE;
 IF NOT FOUND OR v_target_admin THEN
  RAISE EXCEPTION 'Compte introuvable ou protege' USING ERRCODE='22023';
 END IF;
 IF v_previous=p_active THEN RETURN false; END IF;
 IF v_previous<>p_expected_active THEN
  RAISE EXCEPTION 'Etat du compte modifie : actualisez la liste' USING ERRCODE='40001';
 END IF;
 UPDATE public.profiles p SET is_active=p_active WHERE p.id=p_target;
 INSERT INTO app_private.admin_audit_log(actor_id,target_id,previous_active,new_active)
 VALUES(v_actor,p_target,v_previous,p_active);
 RETURN true;
END;
$$;

CREATE FUNCTION app_private.admin_recent_audit()
RETURNS TABLE(created_at timestamptz,actor_email text,target_email text,previous_active boolean,new_active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT app_private.is_admin() THEN RAISE EXCEPTION 'Acces administrateur refuse' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT l.created_at,COALESCE(a.email,'Compte supprime'),COALESCE(t.email,'Compte supprime'),l.previous_active,l.new_active
 FROM app_private.admin_audit_log l
 LEFT JOIN public.profiles a ON a.id=l.actor_id
 LEFT JOIN public.profiles t ON t.id=l.target_id
 ORDER BY l.created_at DESC,l.id DESC LIMIT 50;
END;
$$;

REVOKE ALL ON FUNCTION app_private.admin_overview(),app_private.admin_set_active(uuid,boolean,boolean),app_private.admin_recent_audit() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.admin_overview(),app_private.admin_set_active(uuid,boolean,boolean),app_private.admin_recent_audit() TO authenticated;

CREATE FUNCTION public.admin_overview()
RETURNS TABLE(id uuid,email text,is_active boolean,is_admin boolean,created_at timestamptz,vehicle_count integer,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT * FROM app_private.admin_overview(); $$;

CREATE FUNCTION public.admin_set_active(p_target uuid,p_active boolean,p_expected_active boolean)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $$ SELECT app_private.admin_set_active(p_target,p_active,p_expected_active); $$;

CREATE FUNCTION public.admin_recent_audit()
RETURNS TABLE(created_at timestamptz,actor_email text,target_email text,previous_active boolean,new_active boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT * FROM app_private.admin_recent_audit(); $$;

REVOKE ALL ON FUNCTION public.admin_overview(),public.admin_set_active(uuid,boolean,boolean),public.admin_recent_audit() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_overview(),public.admin_set_active(uuid,boolean,boolean),public.admin_recent_audit() TO authenticated;

-- L'administrateur n'a plus besoin d'accéder au JSON financier des autres flottes.
DROP POLICY "Admin lecture flotte_sync" ON public.flotte_sync;
-- Toute activation ou désactivation doit passer par l'opération contrôlée et journalisée.
DROP POLICY "Modification par admin uniquement" ON public.profiles;
REVOKE UPDATE ON public.profiles FROM authenticated,anon;
REVOKE UPDATE(is_active) ON public.profiles FROM authenticated,anon;

