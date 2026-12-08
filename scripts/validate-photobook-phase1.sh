#!/usr/bin/env bash
set -euo pipefail

# Ejecutar sólo en una estación local de desarrollo. Nunca apunta al stack
# Docker Compose del proyecto ni a la base de datos de producción.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTAINER="photobook-phase1-validation-${PHOTOBOOK_TEST_CONTAINER_SUFFIX:-$(date +%s)}"
MEMORY="${PHOTOBOOK_TEST_MEMORY:-384m}"
CPUS="${PHOTOBOOK_TEST_CPUS:-1}"
PORT="${PHOTOBOOK_TEST_PORT:-55439}"
IMAGE="${PHOTOBOOK_POSTGRES_IMAGE:-postgres:17-alpine}"
SQL_DIR="$ROOT_DIR/backend/src/Infrastructure/Database/StoredProcedures"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: Docker es necesario para esta validación local." >&2
  exit 1
fi

echo "[1/5] Iniciando PostgreSQL aislado ($IMAGE) en 127.0.0.1:$PORT..."
docker run -d --name "$CONTAINER" \
  --memory="$MEMORY" --cpus="$CPUS" \
  -e POSTGRES_USER=app_user \
  -e POSTGRES_PASSWORD=photobook-local-only \
  -e POSTGRES_DB=photobook_validation \
  -p "127.0.0.1:$PORT:5432" \
  "$IMAGE" >/dev/null

for attempt in $(seq 1 40); do
  if docker exec "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation -Atqc 'SELECT 1' >/dev/null 2>&1; then
    break
  fi
  if [ "$attempt" -eq 40 ]; then
    echo "ERROR: PostgreSQL de validación no inició." >&2
    exit 1
  fi
  sleep 1
done

echo "[2/5] Creando fixture mínimo equivalente a app_user y runtime..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation <<'SQL'
CREATE TABLE public.app_user (
  user_id uuid PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT true,
  role varchar(30) NOT NULL CHECK (role IN ('Administrador', 'Viewer'))
);
INSERT INTO public.app_user(user_id, is_active, role)
VALUES ('11111111-1111-4111-8111-111111111111', true, 'Administrador');

CREATE ROLE ai_marketing_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
  PASSWORD 'photobook-local-only';
GRANT USAGE ON SCHEMA public TO ai_marketing_app;
SQL

echo "[3/5] Aplicando el modelo Photobook..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/postgresql-photobook.sql"

echo "[3b/5] Aplicando migración aditiva de ordenamiento de fotografías..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/postgresql-photobook-reorder.sql"

echo "[3c/5] Aplicando migración de enlaces públicos y contraseña corta..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/postgresql-photobook-public-links.sql"

echo "[3d/5] Aplicando migración de portada..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/postgresql-photobook-cover.sql"

echo "[4/5] Simulando los grants generales actuales y la excepción Photobook del inicializador..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ai_marketing_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ai_marketing_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ai_marketing_app;

REVOKE ALL ON public.photobook_session, public.photobook_access,
  public.photobook_photo, public.photobook_audit_log FROM ai_marketing_app;

REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) FROM PUBLIC, ai_marketing_app;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) FROM PUBLIC, ai_marketing_app;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) FROM PUBLIC, ai_marketing_app;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) FROM PUBLIC, ai_marketing_app;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_photo_order(varchar, uuid, uuid, uuid[]) FROM PUBLIC, ai_marketing_app;
REVOKE EXECUTE ON FUNCTION public.usp_photobook_cover(varchar, uuid, uuid, uuid, varchar) FROM PUBLIC, ai_marketing_app;

GRANT EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_photo_order(varchar, uuid, uuid, uuid[]) TO ai_marketing_app;
GRANT EXECUTE ON FUNCTION public.usp_photobook_cover(varchar, uuid, uuid, uuid, varchar) TO ai_marketing_app;
SQL

echo "[4b/5] Ejecutando el ciclo administrativo, portal y auditoría como runtime..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation <<'SQL'
SET ROLE ai_marketing_app;

SELECT result->'session'->>'session_id' AS session_id,
       result->>'access_id' AS access_id,
       result->>'public_slug' AS created_slug
FROM public.usp_photobook_session(
  'create', '11111111-1111-4111-8111-111111111111', NULL,
  'Photobook validation', NULL, NULL, NULL,
  '1234567890123', 'argon2id$validation-only-hash-string-not-a-real-password',
  false, false
) AS f(result)
\gset

SELECT result->>'session_id' AS updated_session
FROM public.usp_photobook_session(
  'update', '11111111-1111-4111-8111-111111111111', :'session_id',
  NULL, NULL, NULL, 'Active', NULL, NULL, false, false
) AS f(result)
\gset

SELECT result->>'photo_id' AS photo_id
FROM public.usp_photobook_photo(
  'create', '11111111-1111-4111-8111-111111111111', NULL, :'session_id',
  'photobook/validation.png', 'validation.png', 'image/png', 128, NULL, NULL, 0
) AS f(result)
\gset

SELECT result->>'photo_id' AS photo_id_2
FROM public.usp_photobook_photo(
  'create', '11111111-1111-4111-8111-111111111111', NULL, :'session_id',
  'photobook/validation-2.png', 'validation-2.png', 'image/png', 128, NULL, NULL, 0
) AS f(result)
\gset

SELECT * FROM public.usp_photobook_photo_order(
  'reorder', '11111111-1111-4111-8111-111111111111', :'session_id',
  ARRAY[:'photo_id_2', :'photo_id']::uuid[]
);

SELECT 1 / CASE WHEN array_agg(result->>'photo_id' ORDER BY (result->>'sort_order')::integer)
  = ARRAY[:'photo_id_2', :'photo_id']::text[] THEN 1 ELSE 0 END AS photo_order_assertion
FROM public.usp_photobook_photo(
  'list', '11111111-1111-4111-8111-111111111111', NULL, :'session_id',
  NULL, NULL, NULL, NULL, NULL, NULL, 0
) AS f(result);

SELECT * FROM public.usp_photobook_cover('set', '11111111-1111-4111-8111-111111111111', :'session_id', :'photo_id_2', NULL);
SELECT 1 / CASE WHEN count(*) = 1 THEN 1 ELSE 0 END AS public_cover_assertion
FROM public.usp_photobook_cover('public_get', NULL, NULL, NULL, :'created_slug') AS f(result)
WHERE result->>'object_key' = 'photobook/validation-2.png';

DO $cover_delete_guard$
DECLARE v_session_id uuid; v_photo_id uuid;
BEGIN
  SELECT s.session_id, s.cover_photo_id INTO v_session_id, v_photo_id
  FROM public.photobook_session s
  JOIN public.photobook_access a ON a.session_id=s.session_id
  WHERE a.public_slug='1234567890123';
  BEGIN
    PERFORM * FROM public.usp_photobook_photo('delete', '11111111-1111-4111-8111-111111111111', v_photo_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0);
    RAISE EXCEPTION 'Expected selected cover deletion to fail';
  EXCEPTION WHEN SQLSTATE '23503' THEN NULL;
  END;
END;
$cover_delete_guard$;

SELECT * FROM public.usp_photobook_cover('clear', '11111111-1111-4111-8111-111111111111', :'session_id', NULL, NULL);

SELECT result->>'photo_id' AS photo_id_3
FROM public.usp_photobook_photo(
  'create', '11111111-1111-4111-8111-111111111111', NULL, :'session_id',
  'photobook/validation-3.png', 'validation-3.png', 'image/png', 128, NULL, NULL, 0
) AS f(result)
\gset

SELECT 1 / CASE WHEN array_agg(result->>'photo_id' ORDER BY (result->>'sort_order')::integer)
  = ARRAY[:'photo_id_2', :'photo_id', :'photo_id_3']::text[] THEN 1 ELSE 0 END AS new_upload_appends_assertion
FROM public.usp_photobook_photo(
  'list', '11111111-1111-4111-8111-111111111111', NULL, :'session_id',
  NULL, NULL, NULL, NULL, NULL, NULL, 0
) AS f(result);

SELECT result->>'access_id' AS found_access_id,
       result->>'public_slug' AS found_slug
FROM public.usp_photobook_access(
  'authenticate_lookup', NULL, NULL, NULL, :'created_slug', NULL, NULL, NULL, 900, 5
) AS f(result)
\gset

SELECT 1 / CASE WHEN :'found_slug' = :'created_slug' THEN 1 ELSE 0 END AS public_slug_lookup_assertion;

SELECT 1 / CASE WHEN count(*) = 3 THEN 1 ELSE 0 END AS gallery_list_assertion
FROM public.usp_photobook_gallery('list', :'found_access_id', :'session_id', 1, NULL);

SELECT 1 / CASE WHEN count(*) = 1 THEN 1 ELSE 0 END AS gallery_photo_assertion
FROM public.usp_photobook_gallery('photo', :'found_access_id', :'session_id', 1, :'photo_id');

SELECT * FROM public.usp_photobook_access(
  'login_success', NULL, :'found_access_id', NULL, NULL, NULL, NULL, NULL, 900, 5
);
SELECT * FROM public.usp_photobook_access(
  'login_failure', NULL, NULL, NULL, :'created_slug', NULL, NULL, NULL, 900, 5
);

SELECT 1 / CASE WHEN count(*) = 1 THEN 1 ELSE 0 END AS photo_delete_assertion
FROM public.usp_photobook_photo(
  'delete', '11111111-1111-4111-8111-111111111111', :'photo_id',
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0
) AS f(result);

RESET ROLE;

DO $assert_hash_redaction$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.usp_photobook_access(
    'list', '11111111-1111-4111-8111-111111111111', NULL, NULL,
    NULL, NULL, NULL, NULL, 900, 5
  ) AS f(result)
  WHERE result ? 'password_hash';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Photobook access list exposed password_hash';
  END IF;
END;
$assert_hash_redaction$;

SELECT 1 / CASE WHEN count(*) >= 8 THEN 1 ELSE 0 END AS audit_trail_assertion
FROM public.photobook_audit_log
WHERE session_id = :'session_id';
SQL

echo "[5/5] Ejecutando verificaciones de ownership, SECURITY DEFINER y privilegios..."
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/validate-photobook-security.sql"


docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \
  < "$SQL_DIR/validate-photobook-public-links.sql"

docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation \\
  < "$SQL_DIR/validate-photobook-cover.sql"

docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U app_user -d photobook_validation <<'SQL'
SET ROLE ai_marketing_app;
SELECT count(*) AS session_rows
FROM public.usp_photobook_session('list', '11111111-1111-4111-8111-111111111111');
RESET ROLE;
SQL

echo "OK: validación aislada terminada. El contenedor temporal será eliminado."
