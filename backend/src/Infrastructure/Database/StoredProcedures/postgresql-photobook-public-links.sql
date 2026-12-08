-- PHOTOBOOK — LINKS PÚBLICOS Y CONTRASEÑA CORTA
-- PostgreSQL 17 | Migración aditiva, conserva sesiones, fotos y auditoría.
-- Ejecutar sólo después de respaldo y autorización explícita.
BEGIN;

ALTER TABLE public.photobook_access
  ADD COLUMN IF NOT EXISTS public_slug varchar(13);

-- Asigna un identificador numérico a los accesos ya existentes.
-- El slug sólo localiza la galería; la contraseña sigue siendo obligatoria.
DO $backfill$
DECLARE
  v_access record;
  v_slug varchar(13);
BEGIN
  FOR v_access IN
    SELECT access_id FROM public.photobook_access WHERE public_slug IS NULL
  LOOP
    LOOP
      v_slug := lpad(floor(random() * 10000000000000)::bigint::text, 13, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.photobook_access WHERE public_slug = v_slug
      );
    END LOOP;
    UPDATE public.photobook_access SET public_slug = v_slug
      WHERE access_id = v_access.access_id;
  END LOOP;
END;
$backfill$;

ALTER TABLE public.photobook_access
  ALTER COLUMN public_slug SET NOT NULL;

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ck_photobook_access_public_slug'
      AND conrelid = 'public.photobook_access'::regclass
  ) THEN
    ALTER TABLE public.photobook_access
      ADD CONSTRAINT ck_photobook_access_public_slug
      CHECK (public_slug ~ '^[0-9]{13}$');
  END IF;
END;
$constraint$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_photobook_access_public_slug
  ON public.photobook_access(public_slug);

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
       OR length(coalesce(p_access_username, '')) <> 13
       OR translate(coalesce(p_access_username, ''), '0123456789', '') <> ''
       OR p_access_password_hash IS NULL
       OR length(p_access_password_hash) < 30 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session or access data';
    END IF;

    INSERT INTO public.photobook_session(title, description, event_date, created_by)
    VALUES (btrim(p_title), p_description, p_event_date, p_actor_user_id)
    RETURNING * INTO r;

    INSERT INTO public.photobook_access(
      session_id, username, public_slug, password_hash, created_by
    ) VALUES (
      r.session_id, 'legacy_' || p_access_username, p_access_username, p_access_password_hash, p_actor_user_id
    ) RETURNING access_id INTO v_access_id;

    INSERT INTO public.photobook_audit_log(actor_user_id, session_id, access_id, action, details)
    VALUES (p_actor_user_id, r.session_id, v_access_id, 'session.created',
      jsonb_build_object('title', r.title, 'status', r.status));

    RETURN NEXT jsonb_build_object(
      'session', to_jsonb(r),
      'access_id', v_access_id,
      'public_slug', p_access_username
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
    RETURN QUERY SELECT to_jsonb(a) - 'password_hash' - 'username'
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
      RETURN NEXT to_jsonb(r) - 'password_hash' - 'username';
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
        'public_slug', a.public_slug,
        'password_hash', a.password_hash,
        'credential_version', a.credential_version
      )
      FROM public.photobook_access a
      JOIN public.photobook_session s ON s.session_id = a.session_id
      WHERE a.public_slug = p_username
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
     WHERE public_slug = p_username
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

REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) TO ai_marketing_app;

COMMIT;

       OR p_access_password_hash IS NULL
       OR length(p_access_password_hash) < 30 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session or access data';
    END IF;

    INSERT INTO public.photobook_session(title, description, event_date, created_by)
    VALUES (btrim(p_title), p_description, p_event_date, p_actor_user_id)
    RETURNING * INTO r;

    INSERT INTO public.photobook_access(
      session_id, username, public_slug, password_hash, created_by
    ) VALUES (
      r.session_id, 'legacy_' || p_access_username, p_access_username, p_access_password_hash, p_actor_user_id
    ) RETURNING access_id INTO v_access_id;

    INSERT INTO public.photobook_audit_log(actor_user_id, session_id, access_id, action, details)
    VALUES (p_actor_user_id, r.session_id, v_access_id, 'session.created',
      jsonb_build_object('title', r.title, 'status', r.status));

    RETURN NEXT jsonb_build_object(
      'session', to_jsonb(r),
      'access_id', v_access_id,
      'public_slug', p_access_username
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
    RETURN QUERY SELECT to_jsonb(a) - 'password_hash' - 'username'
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
      RETURN NEXT to_jsonb(r) - 'password_hash' - 'username';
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
        'public_slug', a.public_slug,
        'password_hash', a.password_hash,
        'credential_version', a.credential_version
      )
      FROM public.photobook_access a
      JOIN public.photobook_session s ON s.session_id = a.session_id
      WHERE a.public_slug = p_username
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
     WHERE public_slug = p_username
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

REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) TO ai_marketing_app;

COMMIT;
