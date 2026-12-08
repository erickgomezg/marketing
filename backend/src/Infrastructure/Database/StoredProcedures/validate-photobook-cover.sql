-- Verifica la migración de portada y sus permisos sin tocar datos productivos.
DO $cover_schema$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='photobook_session' AND column_name='cover_photo_id') THEN
  RAISE EXCEPTION 'cover_photo_id is missing';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname='usp_photobook_cover' AND prosecdef) THEN
  RAISE EXCEPTION 'usp_photobook_cover must be SECURITY DEFINER';
 END IF;
 IF has_function_privilege('public','public.usp_photobook_cover(varchar,uuid,uuid,uuid,varchar)','EXECUTE') THEN
  RAISE EXCEPTION 'PUBLIC must not execute usp_photobook_cover';
 END IF;
 IF NOT has_function_privilege('ai_marketing_app','public.usp_photobook_cover(varchar,uuid,uuid,uuid,varchar)','EXECUTE') THEN
  RAISE EXCEPTION 'Runtime must execute usp_photobook_cover';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='photobook_prevent_cover_delete' AND NOT tgisinternal) THEN
  RAISE EXCEPTION 'Cover deletion guard trigger is missing';
 END IF;
END;
$cover_schema$;
