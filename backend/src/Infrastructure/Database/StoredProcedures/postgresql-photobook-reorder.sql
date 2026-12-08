-- PHOTOBOOK — REORDENAMIENTO PERSISTENTE DE FOTOGRAFÍAS
-- PostgreSQL 17 | Migración aditiva
-- Requiere la estructura Photobook ya aplicada y el rol ai_marketing_app.
-- No altera datos existentes ni elimina objetos.
BEGIN;

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'photobook_owner' AND rolcanlogin = false)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_marketing_app' AND rolcanlogin = true)
     OR to_regclass('public.photobook_photo') IS NULL
     OR to_regclass('public.photobook_session') IS NULL
     OR to_regclass('public.photobook_audit_log') IS NULL THEN
    RAISE EXCEPTION 'Photobook prerequisites are missing; migration aborted';
  END IF;
END;
$preflight$;

-- Las cargas nuevas se agregan al final del orden existente.
CREATE OR REPLACE FUNCTION public.usp_photobook_photo(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_photo_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_object_key varchar(512) DEFAULT NULL,
  p_original_filename varchar(255) DEFAULT NULL,
  p_content_type varchar(100) DEFAULT NULL,
  p_size_bytes bigint DEFAULT NULL,
  p_width integer DEFAULT NULL,
  p_height integer DEFAULT NULL,
  p_sort_order integer DEFAULT 0
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r public.photobook_photo%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.app_user
    WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_accion = 'create' THEN
    LOCK TABLE public.photobook_photo IN SHARE ROW EXCLUSIVE MODE;
    IF p_object_key IS NULL OR p_original_filename IS NULL OR p_content_type IS NULL
       OR p_size_bytes IS NULL OR p_size_bytes <= 0
       OR NOT EXISTS (SELECT 1 FROM public.photobook_session WHERE session_id = p_session_id AND status <> 'Archived') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid photo metadata';
    END IF;
    INSERT INTO public.photobook_photo(
      session_id, object_key, original_filename, content_type, size_bytes,
      width, height, sort_order, uploaded_by
    ) VALUES (
      p_session_id, p_object_key, p_original_filename, p_content_type, p_size_bytes,
      p_width, p_height,
      coalesce((SELECT max(existing.sort_order) + 1
        FROM public.photobook_photo existing
        WHERE existing.session_id = p_session_id AND existing.deleted_at IS NULL), 0),
      p_actor_user_id
    ) RETURNING * INTO r;
    INSERT INTO public.photobook_audit_log(actor_user_id, session_id, action, details)
    VALUES (p_actor_user_id, r.session_id, 'photo.uploaded', 
      jsonb_build_object('photo_id', r.photo_id, 'content_type', r.content_type, 'size_bytes', r.size_bytes));
    RETURN NEXT to_jsonb(r); RETURN;
  ELSIF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(p) FROM public.photobook_photo p
      WHERE p.session_id = p_session_id AND p.deleted_at IS NULL
      ORDER BY p.sort_order, p.created_at;
    RETURN;
  ELSIF p_accion = 'delete' THEN
    UPDATE public.photobook_photo SET deleted_at = now()
      WHERE photo_id = p_photo_id AND deleted_at IS NULL
      RETURNING * INTO r;
    IF FOUND THEN
      INSERT INTO public.photobook_audit_log(actor_user_id, session_id, action, details)
      VALUES (p_actor_user_id, r.session_id, 'photo.deleted',
        jsonb_build_object('photo_id', r.photo_id));
      RETURN NEXT to_jsonb(r);
    END IF;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown photo action';
END;
$$;

-- Operación atómica: exige la lista completa y exacta de fotos activas de la sesión.
-- El bloqueo de tabla serializa reordenamientos frente a cargas y eliminaciones concurrentes.
CREATE OR REPLACE FUNCTION public.usp_photobook_photo_order(
  p_accion varchar(20),
  p_actor_user_id uuid,
  p_session_id uuid,
  p_photo_ids uuid[]
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_photo_count integer;
  v_requested_count integer;
BEGIN
  IF p_accion <> 'reorder' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown photo order action';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.app_user
    WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_photo_ids IS NULL OR cardinality(p_photo_ids) < 1 OR cardinality(p_photo_ids) > 1000
     OR EXISTS (
       SELECT 1 FROM unnest(p_photo_ids) AS supplied(photo_id)
       GROUP BY supplied.photo_id HAVING count(*) > 1
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid photo order';
  END IF;

  LOCK TABLE public.photobook_photo IN SHARE ROW EXCLUSIVE MODE;

  IF NOT EXISTS (
    SELECT 1 FROM public.photobook_session
    WHERE session_id = p_session_id AND status <> 'Archived'
  ) THEN
    RETURN;
  END IF;

  SELECT count(*)::integer INTO v_photo_count
  FROM public.photobook_photo
  WHERE session_id = p_session_id AND deleted_at IS NULL;

  v_requested_count := cardinality(p_photo_ids);
  IF v_photo_count <> v_requested_count OR EXISTS (
    SELECT 1
    FROM unnest(p_photo_ids) AS supplied(photo_id)
    LEFT JOIN public.photobook_photo photo
      ON photo.photo_id = supplied.photo_id
     AND photo.session_id = p_session_id
     AND photo.deleted_at IS NULL
    WHERE photo.photo_id IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Photo order does not match session photos';
  END IF;

  UPDATE public.photobook_photo photo
     SET sort_order = supplied.position::integer - 1
    FROM unnest(p_photo_ids) WITH ORDINALITY AS supplied(photo_id, position)
   WHERE photo.photo_id = supplied.photo_id
     AND photo.session_id = p_session_id
     AND photo.deleted_at IS NULL;

  INSERT INTO public.photobook_audit_log(actor_user_id, session_id, action, details)
  VALUES (p_actor_user_id, p_session_id, 'photos.reordered',
    jsonb_build_object('photo_count', v_photo_count));

  RETURN NEXT jsonb_build_object('session_id', p_session_id, 'photo_count', v_photo_count);
  RETURN;
END;
$$;

ALTER FUNCTION public.usp_photobook_photo_order(varchar, uuid, uuid, uuid[]) OWNER TO photobook_owner;
REVOKE ALL ON FUNCTION public.usp_photobook_photo_order(varchar, uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.usp_photobook_photo_order(varchar, uuid, uuid, uuid[]) TO ai_marketing_app;

COMMIT;
