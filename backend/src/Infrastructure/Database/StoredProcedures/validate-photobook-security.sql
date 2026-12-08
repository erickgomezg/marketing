-- PHOTOBOOK — VALIDACIÓN POST-MIGRACIÓN (sólo lectura)
-- Ejecutar exclusivamente en una base de pruebas PostgreSQL 17 después de
-- aplicar postgresql-photobook.sql y el bloque de grants de initialize.js.

-- 1. El propietario debe ser un rol no-login, sin privilegios administrativos.
SELECT
  rolname,
  rolcanlogin,
  rolinherit,
  rolsuper,
  rolcreatedb,
  rolcreaterole,
  rolreplication
FROM pg_roles
WHERE rolname = 'photobook_owner';

-- 2. Las cuatro tablas deben pertenecer al owner dedicado y el runtime no
-- debe tener permisos DML efectivos.
SELECT
  c.relname AS objeto,
  pg_get_userbyid(c.relowner) AS propietario,
  has_table_privilege('ai_marketing_app', c.oid, 'SELECT') AS runtime_select,
  has_table_privilege('ai_marketing_app', c.oid, 'INSERT') AS runtime_insert,
  has_table_privilege('ai_marketing_app', c.oid, 'UPDATE') AS runtime_update,
  has_table_privilege('ai_marketing_app', c.oid, 'DELETE') AS runtime_delete
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'photobook_session',
    'photobook_access',
    'photobook_photo',
    'photobook_audit_log'
  )
ORDER BY c.relname;

-- 3. Las funciones Photobook deben ser SECURITY DEFINER, pertenecer al owner,
-- usar search_path endurecido y ser ejecutables por el runtime.
SELECT
  p.proname AS funcion,
  pg_get_function_identity_arguments(p.oid) AS argumentos,
  pg_get_userbyid(p.proowner) AS propietario,
  p.prosecdef AS security_definer,
  p.proconfig AS configuracion,
  has_function_privilege('ai_marketing_app', p.oid, 'EXECUTE') AS runtime_execute,
  EXISTS (
    SELECT 1
    FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
  ) AS public_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'usp_photobook_session',
    'usp_photobook_access',
    'usp_photobook_photo',
    'usp_photobook_gallery',
    'usp_photobook_photo_order'
  )
ORDER BY p.proname;

-- 4. El runtime no debe heredar el rol owner ni poder crear objetos en public.
SELECT
  pg_has_role('ai_marketing_app', 'photobook_owner', 'MEMBER') AS runtime_is_owner_member,
  has_schema_privilege('ai_marketing_app', 'public', 'CREATE') AS runtime_can_create_public;

-- Criterios esperados:
-- * photobook_owner: rolcanlogin=false; rolinherit=false; todos los flags
--   administrativos=false.
-- * Tablas: propietario=photobook_owner; todos los runtime_* = false.
-- * Funciones (incluida usp_photobook_photo_order): propietario=photobook_owner; security_definer=true;
--   configuracion contiene search_path=pg_catalog, pg_temp;
--   runtime_execute=true; public_execute=false.
-- * runtime_is_owner_member=false; runtime_can_create_public=false.

-- 5. Aserciones: cualquier desviación detiene el script con error.
DO $check$
DECLARE
  v_table_count integer;
  v_function_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'photobook_owner'
      AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
      AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication
  ) THEN
    RAISE EXCEPTION 'photobook_owner role configuration is invalid';
  END IF;

  SELECT count(*) INTO v_table_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('photobook_session','photobook_access','photobook_photo','photobook_audit_log')
    AND pg_get_userbyid(c.relowner) = 'photobook_owner'
    AND NOT has_table_privilege('ai_marketing_app', c.oid, 'SELECT')
    AND NOT has_table_privilege('ai_marketing_app', c.oid, 'INSERT')
    AND NOT has_table_privilege('ai_marketing_app', c.oid, 'UPDATE')
    AND NOT has_table_privilege('ai_marketing_app', c.oid, 'DELETE');
  IF v_table_count <> 4 THEN
    RAISE EXCEPTION 'Photobook table ownership or runtime privileges are invalid (validated % of 4)', v_table_count;
  END IF;

  SELECT count(*) INTO v_function_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('usp_photobook_session','usp_photobook_access','usp_photobook_photo','usp_photobook_gallery','usp_photobook_photo_order')
    AND pg_get_userbyid(p.proowner) = 'photobook_owner'
    AND p.prosecdef
    AND 'search_path=pg_catalog, pg_temp' = ANY(coalesce(p.proconfig, ARRAY[]::text[]))
    AND has_function_privilege('ai_marketing_app', p.oid, 'EXECUTE')
    AND NOT EXISTS (
      SELECT 1
      FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
      WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
    );
  IF v_function_count <> 5 THEN
    RAISE EXCEPTION 'Photobook function ownership, SECURITY DEFINER or EXECUTE grants are invalid (validated % of 5)', v_function_count;
  END IF;

  IF pg_has_role('ai_marketing_app', 'photobook_owner', 'MEMBER')
     OR has_schema_privilege('ai_marketing_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Runtime role has an unsafe schema or owner privilege';
  END IF;
END;
$check$;
