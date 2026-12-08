-- PHOTOBOOK — VALIDACIÓN DE ENLACES PÚBLICOS
-- Sólo lectura: ejecutar después de postgresql-photobook-public-links.sql.
-- No modifica objetos ni datos.
SELECT
  column_name,
  data_type,
  is_nullable,
  character_maximum_length
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'photobook_access'
  AND column_name = 'public_slug';

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'photobook_access'
  AND indexname = 'uq_photobook_access_public_slug';

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.photobook_access'::regclass
  AND conname = 'ck_photobook_access_public_slug';

DO $check$
DECLARE
  v_column_count integer;
BEGIN
  SELECT count(*) INTO v_column_count
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'photobook_access'
    AND column_name = 'public_slug'
    AND data_type = 'character varying'
    AND character_maximum_length = 13
    AND is_nullable = 'NO';

  IF v_column_count <> 1 THEN
    RAISE EXCEPTION 'photobook_access.public_slug is missing or has an invalid definition';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'photobook_access'
      AND indexname = 'uq_photobook_access_public_slug'
      AND indexdef ILIKE '%UNIQUE%'
  ) THEN
    RAISE EXCEPTION 'Unique public slug index is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.photobook_access'::regclass
      AND conname = 'ck_photobook_access_public_slug'
      AND pg_get_constraintdef(oid) ILIKE '%13%'
  ) THEN
    RAISE EXCEPTION 'Public slug format constraint is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.photobook_access
    WHERE public_slug IS NULL OR public_slug !~ '^[0-9]{13}$'
  ) THEN
    RAISE EXCEPTION 'One or more public slugs do not contain exactly 13 digits';
  END IF;
END;
$check$;
