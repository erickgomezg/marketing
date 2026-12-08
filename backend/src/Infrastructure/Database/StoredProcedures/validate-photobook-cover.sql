-- Verifica la migración de portada y sus permisos sin tocar datos productivos.
DO $cover_schema$
DECLARE v_function oid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='photobook_session' AND column_name='cover_photo_id') THEN
  RAISE EXCEPTION 'cover_photo_id is missing';
 END IF;
 SELECT p.oid INTO v_function FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname='usp_photobook_cover' AND p.prosecdef;
 IF v_function IS NULL THEN RAISE EXCEPTION 'usp_photobook_cover must be SECURITY DEFINER'; END IF;
 IF EXISTS (
   SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
   WHERE p.oid=v_function AND acl.grantee=0 AND acl.privilege_type='EXECUTE'
 ) THEN RAISE EXCEPTION 'PUBLIC must not execute usp_photobook_cover'; END IF;
 IF NOT has_function_privilege('ai_marketing_app',v_function,'EXECUTE') THEN
  RAISE EXCEPTION 'Runtime must execute usp_photobook_cover';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='photobook_prevent_cover_delete' AND NOT tgisinternal) THEN
  RAISE EXCEPTION 'Cover deletion guard trigger is missing';
 END IF;
END;
$cover_schema$;
