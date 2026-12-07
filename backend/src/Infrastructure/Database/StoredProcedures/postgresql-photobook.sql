-- ============================================================================
-- PHOTOBOOK — PROPUESTA SQL INICIAL
-- PostgreSQL 17 | NO EJECUTAR EN PRODUCCIÓN
--
-- Este archivo NO está incluido en initialize.js.
-- Pendiente: revisión de privilegios, contratos de repositorio y pruebas aisladas.
-- Cada entidad expone una función usp_photobook_* con p_accion.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.photobook_session (
  session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(180) NOT NULL CHECK (length(btrim(title)) > 0),
  description text,
  event_date date,
  status varchar(20) NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Active', 'Archived')),
  created_by uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.photobook_client (
  client_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name varchar(180) NOT NULL CHECK (length(btrim(display_name)) > 0),
  email varchar(320),
  phone varchar(40),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.photobook_access (
  access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.photobook_session(session_id),
  client_id uuid NOT NULL REFERENCES public.photobook_client(client_id),
  password_hash varchar(255) NOT NULL,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_photobook_access_session_client UNIQUE (session_id, client_id),
  CONSTRAINT ck_photobook_access_hash CHECK (length(password_hash) >= 30)
);

CREATE TABLE IF NOT EXISTS public.photobook_photo (
  photo_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.photobook_session(session_id),
  object_key varchar(512) NOT NULL UNIQUE,
  original_filename varchar(255) NOT NULL,
  content_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  sort_order integer NOT NULL DEFAULT 0,
  uploaded_by uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.photobook_audit_log (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES public.app_user(user_id),
  client_id uuid REFERENCES public.photobook_client(client_id),
  session_id uuid REFERENCES public.photobook_session(session_id),
  action varchar(80) NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_photobook_session_status_date
  ON public.photobook_session(status, event_date);
CREATE INDEX IF NOT EXISTS ix_photobook_access_client_session
  ON public.photobook_access(client_id, session_id);
CREATE INDEX IF NOT EXISTS ix_photobook_photo_session_order
  ON public.photobook_photo(session_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS ix_photobook_audit_created
  ON public.photobook_audit_log(created_at);

-- Todas las funciones administrativas vuelven a comprobar el actor en DB.
-- SECURITY DEFINER requiere owner controlado, search_path fijo y grants explícitos.
CREATE OR REPLACE FUNCTION public.usp_photobook_session(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_title varchar(180) DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_event_date date DEFAULT NULL,
  p_status varchar(20) DEFAULT NULL
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE r public.photobook_session%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_user
                 WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_accion = 'create' THEN
    IF length(btrim(coalesce(p_title, ''))) = 0 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session title';
    END IF;
    INSERT INTO public.photobook_session(title, description, event_date, created_by)
    VALUES (btrim(p_title), p_description, p_event_date, p_actor_user_id)
    RETURNING * INTO r;
    RETURN NEXT to_jsonb(r); RETURN;
  ELSIF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(s) FROM public.photobook_session s ORDER BY s.created_at DESC;
    RETURN;
  ELSIF p_accion = 'get' THEN
    RETURN QUERY SELECT to_jsonb(s) FROM public.photobook_session s WHERE s.session_id = p_session_id;
    RETURN;
  ELSIF p_accion = 'update' THEN
    UPDATE public.photobook_session
       SET title = coalesce(nullif(btrim(p_title), ''), title),
           description = coalesce(p_description, description),
           event_date = coalesce(p_event_date, event_date),
           status = coalesce(p_status, status),
           updated_at = now()
     WHERE session_id = p_session_id
       AND (p_status IS NULL OR p_status IN ('Draft', 'Active', 'Archived'))
    RETURNING * INTO r;
    IF FOUND THEN RETURN NEXT to_jsonb(r); END IF;
    RETURN;
  ELSIF p_accion = 'archive' THEN
    UPDATE public.photobook_session SET status = 'Archived', updated_at = now()
     WHERE session_id = p_session_id RETURNING * INTO r;
    IF FOUND THEN RETURN NEXT to_jsonb(r); END IF;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown session action';
END;
$$;

CREATE OR REPLACE FUNCTION public.usp_photobook_client(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_client_id uuid DEFAULT NULL,
  p_display_name varchar(180) DEFAULT NULL,
  p_email varchar(320) DEFAULT NULL,
  p_phone varchar(40) DEFAULT NULL,
  p_is_active boolean DEFAULT NULL
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE r public.photobook_client%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_user
                 WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_accion = 'create' THEN
    IF length(btrim(coalesce(p_display_name, ''))) = 0 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid client name';
    END IF;
    INSERT INTO public.photobook_client(display_name, email, phone, created_by)
    VALUES (btrim(p_display_name), nullif(lower(btrim(p_email)), ''), nullif(btrim(p_phone), ''), p_actor_user_id)
    RETURNING * INTO r;
    RETURN NEXT to_jsonb(r); RETURN;
  ELSIF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(c) FROM public.photobook_client c ORDER BY c.created_at DESC;
    RETURN;
  ELSIF p_accion = 'get' THEN
    RETURN QUERY SELECT to_jsonb(c) FROM public.photobook_client c WHERE c.client_id = p_client_id;
    RETURN;
  ELSIF p_accion = 'update' THEN
    UPDATE public.photobook_client
       SET display_name = coalesce(nullif(btrim(p_display_name), ''), display_name),
           email = CASE WHEN p_email IS NULL THEN email ELSE nullif(lower(btrim(p_email)), '') END,
           phone = CASE WHEN p_phone IS NULL THEN phone ELSE nullif(btrim(p_phone), '') END,
           is_active = coalesce(p_is_active, is_active),
           updated_at = now()
     WHERE client_id = p_client_id
    RETURNING * INTO r;
    IF FOUND THEN RETURN NEXT to_jsonb(r); END IF;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown client action';
END;
$$;

CREATE OR REPLACE FUNCTION public.usp_photobook_access(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_access_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_client_id uuid DEFAULT NULL,
  p_password_hash varchar(255) DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE r public.photobook_access%ROWTYPE;
BEGIN
  IF p_accion IN ('create', 'list', 'revoke') THEN
    IF NOT EXISTS (SELECT 1 FROM public.app_user
                   WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador') THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
    END IF;
  END IF;

  IF p_accion = 'create' THEN
    IF p_password_hash IS NULL OR length(p_password_hash) < 30 OR
       NOT EXISTS (SELECT 1 FROM public.photobook_session WHERE session_id = p_session_id) OR
       NOT EXISTS (SELECT 1 FROM public.photobook_client WHERE client_id = p_client_id AND is_active) OR
       (p_expires_at IS NOT NULL AND p_expires_at <= now()) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid access data';
    END IF;
    INSERT INTO public.photobook_access(session_id, client_id, password_hash, expires_at, created_by)
    VALUES (p_session_id, p_client_id, p_password_hash, p_expires_at, p_actor_user_id)
    RETURNING * INTO r;
    RETURN NEXT to_jsonb(r); RETURN;
  ELSIF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(a) FROM public.photobook_access a
      WHERE (p_session_id IS NULL OR a.session_id = p_session_id)
        AND (p_client_id IS NULL OR a.client_id = p_client_id)
      ORDER BY a.created_at DESC;
    RETURN;
  ELSIF p_accion = 'revoke' THEN
    UPDATE public.photobook_access SET revoked_at = now()
      WHERE access_id = p_access_id AND revoked_at IS NULL
    RETURNING * INTO r;
    IF FOUND THEN RETURN NEXT to_jsonb(r); END IF;
    RETURN;
  ELSIF p_accion = 'credential' THEN
    -- Uso interno del backend: devuelve el hash para verificación Argon2id.
    -- No exponer esta acción a rutas públicas ni a clientes externos.
    RETURN QUERY
      SELECT to_jsonb(a) FROM public.photobook_access a
      JOIN public.photobook_client c ON c.client_id = a.client_id
      JOIN public.photobook_session s ON s.session_id = a.session_id
      WHERE a.access_id = p_access_id AND c.is_active AND s.status = 'Active'
        AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now());
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown access action';
END;
$$;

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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE r public.photobook_photo%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_user
                 WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_accion = 'create' THEN
    IF p_object_key IS NULL OR p_original_filename IS NULL OR p_content_type IS NULL OR
       p_size_bytes IS NULL OR p_size_bytes <= 0 OR
       NOT EXISTS (SELECT 1 FROM public.photobook_session WHERE session_id = p_session_id) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid photo metadata';
    END IF;
    INSERT INTO public.photobook_photo(session_id, object_key, original_filename, content_type,
      size_bytes, width, height, sort_order, uploaded_by)
    VALUES (p_session_id, p_object_key, p_original_filename, p_content_type,
      p_size_bytes, p_width, p_height, p_sort_order, p_actor_user_id)
    RETURNING * INTO r;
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
    IF FOUND THEN RETURN NEXT to_jsonb(r); END IF;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown photo action';
END;
$$;

-- La autorización de galería pública requiere validar el access_id en cada llamada.
-- Esta función devuelve sólo fotos de la sesión vinculada a una credencial vigente.
CREATE OR REPLACE FUNCTION public.usp_photobook_gallery(
  p_accion varchar(20),
  p_access_id uuid DEFAULT NULL,
  p_photo_id uuid DEFAULT NULL
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE v_session_id uuid;
BEGIN
  IF p_accion <> 'list' AND p_accion <> 'photo' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown gallery action';
  END IF;

  SELECT a.session_id INTO v_session_id
    FROM public.photobook_access a
    JOIN public.photobook_client c ON c.client_id = a.client_id
    JOIN public.photobook_session s ON s.session_id = a.session_id
   WHERE a.access_id = p_access_id AND c.is_active AND s.status = 'Active'
     AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now());

  IF v_session_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Gallery access denied';
  END IF;

  IF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(p) FROM public.photobook_photo p
      WHERE p.session_id = v_session_id AND p.deleted_at IS NULL
      ORDER BY p.sort_order, p.created_at;
    RETURN;
  END IF;

  RETURN QUERY SELECT to_jsonb(p) FROM public.photobook_photo p
    WHERE p.photo_id = p_photo_id AND p.session_id = v_session_id AND p.deleted_at IS NULL;
END;
$$;

-- No grants de tabla al rol runtime aquí: initialize.js actualmente concede DML
-- global a public y debe corregirse/revisarse antes de activar este módulo.
-- El acceso a estas funciones requiere GRANT EXECUTE explícito al rol runtime,
-- después de cerrar la auditoría de permisos del inicializador.
REVOKE ALL ON public.photobook_session, public.photobook_client, public.photobook_access,
  public.photobook_photo, public.photobook_audit_log FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_client(varchar, uuid, uuid, varchar, varchar, varchar, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, uuid, varchar, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid) FROM PUBLIC;

COMMIT;
