
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.flotte_sync (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flotte_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles,public.flotte_sync FROM anon,authenticated;
GRANT SELECT, UPDATE(is_active) ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flotte_sync TO authenticated;
GRANT ALL ON public.profiles,public.flotte_sync TO service_role;
CREATE SCHEMA app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated;
CREATE FUNCTION app_private.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND is_admin AND is_active)
$$;
CREATE FUNCTION app_private.is_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND is_active)
$$;
REVOKE ALL ON FUNCTION app_private.is_admin(),app_private.is_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.is_admin(),app_private.is_active() TO authenticated;
CREATE FUNCTION app_private.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.profiles(id,email,is_active,is_admin)
 VALUES(NEW.id,COALESCE(NEW.email,''),true,false)
 ON CONFLICT(id) DO NOTHING;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.handle_new_user() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app_private.handle_new_user();
CREATE POLICY "Lecture propre profil ou admin" ON public.profiles FOR SELECT TO authenticated
 USING ((SELECT auth.uid())=id OR (SELECT app_private.is_admin()));
CREATE POLICY "Modification par admin uniquement" ON public.profiles FOR UPDATE TO authenticated
 USING ((SELECT app_private.is_admin())) WITH CHECK ((SELECT app_private.is_admin()));
CREATE POLICY "Gestion stricte de sa propre flotte" ON public.flotte_sync FOR ALL TO authenticated
 USING ((SELECT auth.uid())::text=id AND (SELECT app_private.is_active()))
 WITH CHECK ((SELECT auth.uid())::text=id AND (SELECT app_private.is_active()));
CREATE POLICY "Admin lecture flotte_sync" ON public.flotte_sync FOR SELECT TO authenticated
 USING ((SELECT app_private.is_admin()));
DO $realtime$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
   ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles, public.flotte_sync;
 END IF;
END
$realtime$;

