-- ============================================================================
-- PHOTOBOOK — BORRADOR DE ESQUEMA Y FUNCIONES
-- PostgreSQL 17 | NO EJECUTAR EN PRODUCCIÓN
--
-- Estado: Fase 1 validada en PostgreSQL 17 aislado; no aplicar en producción sin autorización.
-- No está incluido en initialize.js.
-- Una sesión tiene exactamente un username/password compartido.
-- Las contraseñas se generan y hashean en backend (Argon2id).
-- ============================================================================
BEGIN;

-- Rol aislado para ser propietario de los objetos Photobook.
-- El usuario runtime nunca debe ser miembro de este rol.
DO $pb$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'photobook_owner') THEN
    CREATE ROLE photobook_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END;
$pb$;
ALTER ROLE photobook_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA public TO photobook_owner;
GRANT CREATE ON SCHEMA public TO photobook_owner;
GRANT SELECT (user_id, is_active, role), REFERENCES (user_id) ON public.app_user TO photobook_owner;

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

CREATE TABLE IF NOT EXISTS public.photobook_access (
  access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL UNIQUE REFERENCES public.photobook_session(session_id),
  username varchar(80) NOT NULL,
  password_hash varchar(255) NOT NULL,
  credential_version integer NOT NULL DEFAULT 1 CHECK (credential_version > 0),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_photobook_access_hash CHECK (length(password_hash) >= 30)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_photobook_access_username_ci
  ON public.photobook_access (lower(username));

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
  session_id uuid REFERENCES public.photobook_session(session_id),
  access_id uuid REFERENCES public.photobook_access(access_id),
  action varchar(80) NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_photobook_session_status_date
  ON public.photobook_session(status, event_date);
CREATE INDEX IF NOT EXISTS ix_photobook_photo_session_order
  ON public.photobook_photo(session_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS ix_photobook_audit_created
  ON public.photobook_audit_log(created_at);

-- Sesión + credencial se insertan en una misma transacción.
-- Username/password_hash son generados/calculados por el backend.
CREATE OR REPLACE FUNCTION public.usp_photobook_session(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_title varchar(180) DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_event_date date DEFAULT NULL,
  p_status varchar(20) DEFAULT NULL,
  p_access_username varchar(80) DEFAULT NULL,
  p_access_password_hash varchar(255) DEFAULT NULL,
  p_clear_description boolean DEFAULT false,
  p_clear_event_date boolean DEFAULT false
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.photobook_session%ROWTYPE;
  v_access_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.app_user
    WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
  END IF;

  IF p_accion = 'create' THEN
    IF length(btrim(coalesce(p_title, ''))) = 0
       OR length(btrim(coalesce(p_access_username, ''))) < 8
       OR p_access_password_hash IS NULL
       OR length(p_access_password_hash) < 30 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session or access data';
    END IF;

    INSERT INTO public.photobook_session(title, description, event_date, created_by)
    VALUES (btrim(p_title), p_description, p_event_date, p_actor_user_id)
    RETURNING * INTO r;

    INSERT INTO public.photobook_access(
      session_id, username, password_hash, created_by
    ) VALUES (
      r.session_id, lower(btrim(p_access_username)), p_access_password_hash, p_actor_user_id
    ) RETURNING access_id INTO v_access_id;

    INSERT INTO public.photobook_audit_log(actor_user_id, session_id, access_id, action, details)
    VALUES (p_actor_user_id, r.session_id, v_access_id, 'session.created',
      jsonb_build_object('title', r.title, 'status', r.status));

    RETURN NEXT jsonb_build_object(
      'session', to_jsonb(r),
      'access_id', v_access_id,
      'username', lower(btrim(p_access_username))
    );
    RETURN;
  ELSIF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(s) FROM public.photobook_session s
      ORDER BY s.created_at DESC;
    RETURN;
  ELSIF p_accion = 'get' THEN
    RETURN QUERY SELECT to_jsonb(s) FROM public.photobook_session s
      WHERE s.session_id = p_session_id;
    RETURN;
  ELSIF p_accion = 'update' THEN
    IF p_status IS NOT NULL AND p_status NOT IN ('Draft', 'Active') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Use archive action to archive a session';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.photobook_session
      WHERE session_id = p_session_id AND status = 'Archived'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Archived sessions are immutable';
    END IF;
    UPDATE public.photobook_session
       SET title = CASE WHEN p_title IS NULL THEN title ELSE btrim(p_title) END,
           description = CASE WHEN p_clear_description THEN NULL WHEN p_description IS NULL THEN description ELSE p_description END,
           event_date = CASE WHEN p_clear_event_date THEN NULL WHEN p_event_date IS NULL THEN event_date ELSE p_event_date END,
           status = coalesce(p_status, status),
           updated_at = now()
     WHERE session_id = p_session_id
     RETURNING * INTO r;
    IF FOUND THEN
      INSERT INTO public.photobook_audit_log(actor_user_id, session_id, action, details)
      VALUES (p_actor_user_id, r.session_id, 'session.updated',
        jsonb_build_object('status', r.status));
      RETURN NEXT to_jsonb(r);
    END IF;
    RETURN;
  ELSIF p_accion = 'archive' THEN
    UPDATE public.photobook_session SET status = 'Archived', updated_at = now()
     WHERE session_id = p_session_id AND status <> 'Archived' RETURNING * INTO r;
    IF FOUND THEN
      UPDATE public.photobook_access
         SET revoked_at = coalesce(revoked_at, now()),
             credential_version = credential_version + 1,
             updated_at = now()
       WHERE session_id = p_session_id
       RETURNING access_id INTO v_access_id;
      INSERT INTO public.photobook_audit_log(actor_user_id, session_id, access_id, action, details)
      VALUES (p_actor_user_id, r.session_id, v_access_id, 'session.archived', '{}'::jsonb);
      RETURN NEXT to_jsonb(r);
    END IF;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown session action';
END;
$$;

CREATE OR REPLACE FUNCTION public.usp_photobook_access(
  p_accion varchar(20),
  p_actor_user_id uuid DEFAULT NULL,
  p_access_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_username varchar(80) DEFAULT NULL,
  p_password_hash varchar(255) DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL,
  p_credential_version integer DEFAULT NULL,
  p_lock_seconds integer DEFAULT 900,
  p_max_attempts integer DEFAULT 5
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.photobook_access%ROWTYPE;
BEGIN
  IF p_accion IN ('list', 'regenerate', 'revoke') THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.app_user
      WHERE user_id = p_actor_user_id AND is_active AND role = 'Administrador'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Forbidden';
    END IF;
  END IF;

  IF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(a) - 'password_hash'
      FROM public.photobook_access a
      WHERE p_session_id IS NULL OR a.session_id = p_session_id;
    RETURN;
  ELSIF p_accion = 'regenerate' THEN
    IF p_password_hash IS NULL OR length(p_password_hash) < 30 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid password hash';
    END IF;
    UPDATE public.photobook_access
       SET password_hash = p_password_hash,
           credential_version = credential_version + 1,
           failed_attempts = 0,
           locked_until = NULL,
           expires_at = p_expires_at,
           updated_at = now()
     WHERE access_id = p_access_id AND revoked_at IS NULL
     RETURNING * INTO r;
    IF FOUND THEN
      INSERT INTO public.photobook_audit_log(actor_user_id, session_id, access_id, action, details)
      VALUES (p_actor_user_id, r.session_id, r.access_id, 'credentials.regenerated',
        jsonb_build_object('credential_version', r.credential_version));
      RETURN NEXT to_jsonb(r) - 'password_hash';
    END IF;
    RETURN;
  ELSIF p_accion = 'revoke' THEN
    UPDATE public.photobook_access SET revoked_at = now(), updated_at = now()
     WHERE access_id = p_access_id AND revoked_at IS NULL
     RETURNING * INTO r;
    IF FOUND THEN RETURN NEXT to_jsonb(r) - 'password_hash'; END IF;
    RETURN;
  ELSIF p_accion = 'authenticate_lookup' THEN
    RETURN QUERY
      SELECT jsonb_build_object(
        'access_id', a.access_id,
        'session_id', a.session_id,
        'username', a.username,
        'password_hash', a.password_hash,
        'credential_version', a.credential_version
      )
      FROM public.photobook_access a
      JOIN public.photobook_session s ON s.session_id = a.session_id
      WHERE lower(a.username) = lower(p_username)
        AND a.revoked_at IS NULL
        AND (a.expires_at IS NULL OR a.expires_at > now())
        AND (a.locked_until IS NULL OR a.locked_until <= now())
        AND s.status = 'Active';
    RETURN;
  ELSIF p_accion = 'login_failure' THEN
    UPDATE public.photobook_access
       SET failed_attempts = failed_attempts + 1,
           locked_until = CASE
             WHEN failed_attempts + 1 >= greatest(1, least(p_max_attempts, 20))
               THEN now() + make_interval(secs => greatest(60, least(p_lock_seconds, 86400)))
             ELSE locked_until
           END,
           updated_at = now()
     WHERE lower(username) = lower(p_username)
       AND revoked_at IS NULL
     RETURNING * INTO r;
    IF FOUND THEN
      INSERT INTO public.photobook_audit_log(session_id, access_id, action, details)
      VALUES (r.session_id, r.access_id, 'portal.login_failed',
        jsonb_build_object('failed_attempts', r.failed_attempts));
    END IF;
    RETURN;
  ELSIF p_accion = 'login_success' THEN
    UPDATE public.photobook_access
       SET failed_attempts = 0, locked_until = NULL, updated_at = now()
     WHERE access_id = p_access_id
       AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > now())
     RETURNING * INTO r;
    IF FOUND THEN
      INSERT INTO public.photobook_audit_log(session_id, access_id, action, details)
      VALUES (r.session_id, r.access_id, 'portal.login_succeeded', '{}'::jsonb);
    END IF;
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
      p_width, p_height, p_sort_order, p_actor_user_id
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

CREATE OR REPLACE FUNCTION public.usp_photobook_gallery(
  p_accion varchar(20),
  p_access_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_credential_version integer DEFAULT NULL,
  p_photo_id uuid DEFAULT NULL
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_valid boolean;
BEGIN
  IF p_accion NOT IN ('list', 'photo') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown gallery action';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.photobook_access a
    JOIN public.photobook_session s ON s.session_id = a.session_id
    WHERE a.access_id = p_access_id
      AND a.session_id = p_session_id
      AND a.credential_version = p_credential_version
      AND a.revoked_at IS NULL
      AND (a.expires_at IS NULL OR a.expires_at > now())
      AND (a.locked_until IS NULL OR a.locked_until <= now())
      AND s.status = 'Active'
  ) INTO v_valid;

  IF NOT v_valid THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Gallery access denied';
  END IF;

  IF p_accion = 'list' THEN
    RETURN QUERY SELECT to_jsonb(p) FROM public.photobook_photo p
      WHERE p.session_id = p_session_id AND p.deleted_at IS NULL
      ORDER BY p.sort_order, p.created_at;
    RETURN;
  END IF;

  RETURN QUERY SELECT to_jsonb(p) FROM public.photobook_photo p
    WHERE p.photo_id = p_photo_id
      AND p.session_id = p_session_id
      AND p.deleted_at IS NULL;
END;
$$;

-- Transferir tablas y funciones al propietario dedicado.
ALTER TABLE public.photobook_session OWNER TO photobook_owner;
ALTER TABLE public.photobook_access OWNER TO photobook_owner;
ALTER TABLE public.photobook_photo OWNER TO photobook_owner;
ALTER TABLE public.photobook_audit_log OWNER TO photobook_owner;

ALTER FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) OWNER TO photobook_owner;
ALTER FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) OWNER TO photobook_owner;
ALTER FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) OWNER TO photobook_owner;
ALTER FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) OWNER TO photobook_owner;

-- La función SECURITY DEFINER necesita permisos sobre app_user y es dueña
-- de las tablas Photobook. El runtime sólo ejecuta funciones; no accede a tablas.
REVOKE CREATE ON SCHEMA public FROM photobook_owner;
REVOKE ALL ON public.photobook_session, public.photobook_access,
  public.photobook_photo, public.photobook_audit_log FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) FROM PUBLIC;


COMMIT;
