-- PHOTOBOOK — PORTADA DE SESIÓN. Migración aditiva PostgreSQL 17.
-- Aplicar manualmente después de respaldo; no se ejecuta desde initialize.js.
BEGIN;
DO $preflight$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='photobook_owner' AND rolcanlogin=false)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_marketing_app' AND rolcanlogin=true)
 OR to_regclass('public.photobook_session') IS NULL OR to_regclass('public.photobook_photo') IS NULL
 OR to_regclass('public.photobook_audit_log') IS NULL THEN RAISE EXCEPTION 'Photobook prerequisites are missing'; END IF;
END; $preflight$;
ALTER TABLE public.photobook_session ADD COLUMN IF NOT EXISTS cover_photo_id uuid;
DO $constraint$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_photobook_photo_id_session' AND conrelid='public.photobook_photo'::regclass)
 THEN ALTER TABLE public.photobook_photo ADD CONSTRAINT uq_photobook_photo_id_session UNIQUE(photo_id,session_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_photobook_session_cover_photo' AND conrelid='public.photobook_session'::regclass)
 THEN ALTER TABLE public.photobook_session ADD CONSTRAINT fk_photobook_session_cover_photo FOREIGN KEY(cover_photo_id,session_id) REFERENCES public.photobook_photo(photo_id,session_id) ON DELETE RESTRICT; END IF;
END; $constraint$;
CREATE OR REPLACE FUNCTION public.usp_photobook_cover(p_accion varchar(20),p_actor_user_id uuid DEFAULT NULL,p_session_id uuid DEFAULT NULL,p_photo_id uuid DEFAULT NULL,p_public_slug varchar(13) DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_session public.photobook_session%ROWTYPE; v_photo public.photobook_photo%ROWTYPE;
BEGIN
 IF p_accion IN ('set','clear') THEN
  IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE user_id=p_actor_user_id AND is_active AND role='Administrador') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Forbidden'; END IF;
  SELECT * INTO v_session FROM public.photobook_session WHERE session_id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v_session.status='Archived' THEN RETURN; END IF;
  IF p_accion='set' THEN
   SELECT * INTO v_photo FROM public.photobook_photo WHERE photo_id=p_photo_id AND session_id=p_session_id AND deleted_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Cover photo must belong to the session'; END IF;
   UPDATE public.photobook_session SET cover_photo_id=p_photo_id,updated_at=now() WHERE session_id=p_session_id RETURNING * INTO v_session;
  ELSE UPDATE public.photobook_session SET cover_photo_id=NULL,updated_at=now() WHERE session_id=p_session_id RETURNING * INTO v_session; END IF;
  INSERT INTO public.photobook_audit_log(actor_user_id,session_id,action,details) VALUES(p_actor_user_id,p_session_id,'session.cover_updated',jsonb_build_object('cover_photo_id',v_session.cover_photo_id));
  RETURN NEXT jsonb_build_object('session_id',v_session.session_id,'cover_photo_id',v_session.cover_photo_id); RETURN;
 ELSIF p_accion='public_get' THEN
  RETURN QUERY SELECT jsonb_build_object('title',s.title,'cover_photo_id',p.photo_id,'object_key',p.object_key,'original_filename',p.original_filename,'content_type',p.content_type)
  FROM public.photobook_access a JOIN public.photobook_session s ON s.session_id=a.session_id
  LEFT JOIN public.photobook_photo p ON p.photo_id=s.cover_photo_id AND p.session_id=s.session_id AND p.deleted_at IS NULL
  WHERE a.public_slug=p_public_slug AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at>now()) AND s.status='Active'; RETURN;
 END IF;
 RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown cover action';
END; $$;
ALTER FUNCTION public.usp_photobook_cover(varchar,uuid,uuid,uuid,varchar) OWNER TO photobook_owner;
REVOKE ALL ON FUNCTION public.usp_photobook_cover(varchar,uuid,uuid,uuid,varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.usp_photobook_cover(varchar,uuid,uuid,uuid,varchar) TO ai_marketing_app;

-- Evita dejar una portada apuntando a una fotografía eliminada lógicamente.
CREATE OR REPLACE FUNCTION public.trg_photobook_prevent_cover_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $cover_guard$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.photobook_session
                 WHERE session_id=OLD.session_id AND cover_photo_id=OLD.photo_id) THEN
    RAISE EXCEPTION USING ERRCODE='23503', MESSAGE='Select another cover before deleting this photo';
  END IF;
  RETURN NEW;
END; $cover_guard$;
ALTER FUNCTION public.trg_photobook_prevent_cover_delete() OWNER TO photobook_owner;
REVOKE ALL ON FUNCTION public.trg_photobook_prevent_cover_delete() FROM PUBLIC;
DROP TRIGGER IF EXISTS photobook_prevent_cover_delete ON public.photobook_photo;
CREATE TRIGGER photobook_prevent_cover_delete
BEFORE UPDATE OF deleted_at ON public.photobook_photo
FOR EACH ROW EXECUTE FUNCTION public.trg_photobook_prevent_cover_delete();

COMMIT;