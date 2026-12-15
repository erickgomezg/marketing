import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getPool } from './Connection/postgres.js';

const appUser = process.env.APP_DB_USER || 'ai_marketing_app';
const appPassword = process.env.APP_DB_PASSWORD;
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(appUser) || !appPassword) {
  throw new Error('APP_DB_USER and APP_DB_PASSWORD are required for application-role provisioning');
}

const pool = await getPool();
try {
  const role = await pool.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appUser]);
  const roleSql = await pool.query(
    'SELECT format($1::text, $2::text, $3::text) AS statement',
    [
      role.rowCount
        ? 'ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION'
        : 'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION',
      appUser,
      appPassword,
    ],
  );
  await pool.query(roleSql.rows[0].statement);

  const schemaFiles = [
    './StoredProcedures/postgresql-phase-2.sql',
    './StoredProcedures/postgresql-meta-integration.sql',
    './StoredProcedures/postgresql-social-intelligence.sql',
    './StoredProcedures/postgresql-whatsapp.sql',
  ];
  for (const relativePath of schemaFiles) {
    const schemaPath = fileURLToPath(new URL(relativePath, import.meta.url));
    await pool.query(await readFile(schemaPath, 'utf8'));
  }

  const grantStatements = [
    'GRANT USAGE ON SCHEMA public TO %I',
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I',
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I',
    'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO %I',
    'REVOKE EXECUTE ON FUNCTION public.usp_auth_bootstrapadministrator(character varying, character varying, character varying) FROM PUBLIC, %I',
    'REVOKE EXECUTE ON FUNCTION public.usp_whatsapp_configuration_get() FROM PUBLIC, %I',
    'GRANT EXECUTE ON FUNCTION public.usp_whatsapp_configuration_get() TO %I',
    'GRANT EXECUTE ON FUNCTION public.usp_whatsapp_configuration_save(character varying, character varying, uuid) TO %I',
  ];
  for (const template of grantStatements) {
    const result = await pool.query('SELECT format($1::text, $2::text) AS statement', [template, appUser]);
    await pool.query(result.rows[0].statement);
  }

  const socialIntelligenceGrants = [
    'REVOKE ALL ON public.si_tracked_page FROM %I',
    'REVOKE ALL ON public.si_commerce FROM %I',
    'REVOKE ALL ON public.si_commerce_page FROM %I',
    'GRANT EXECUTE ON FUNCTION public.usp_social_intelligence_commerce_manage(character varying, uuid, uuid, uuid, jsonb) TO %I',
    'GRANT EXECUTE ON FUNCTION public.usp_social_intelligence_commerce_page_manage(character varying, uuid, uuid, uuid, jsonb) TO %I',
    'GRANT EXECUTE ON FUNCTION public.usp_social_intelligence_page_manage(character varying, uuid, uuid, uuid, jsonb) TO %I',
    'GRANT EXECUTE ON FUNCTION public.usp_social_intelligence_capture_manage(character varying, uuid, uuid, jsonb) TO %I',
    'REVOKE ALL ON public.si_page_snapshot FROM %I',
  ];
  for (const template of socialIntelligenceGrants) {
    const result = await pool.query('SELECT format($1::text, $2::text) AS statement', [template, appUser]);
    await pool.query(result.rows[0].statement);
  }

  // Photobook is deliberately optional until its migration is approved and
  // added to schemaFiles. If present, undo the broad grants above for its
  // tables and expose only its four stored procedures to the runtime role.
  const photobookInstalled = await pool.query(
    "SELECT to_regclass('public.photobook_session') IS NOT NULL AS installed",
  );
  if (photobookInstalled.rows[0].installed) {
    const photobookGrantStatements = [
      'REVOKE ALL ON public.photobook_session, public.photobook_access, public.photobook_photo, public.photobook_audit_log FROM %I',
      'REVOKE EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) FROM PUBLIC, %I',
      'REVOKE EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) FROM PUBLIC, %I',
      'REVOKE EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) FROM PUBLIC, %I',
      'REVOKE EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) FROM PUBLIC, %I',
      'GRANT EXECUTE ON FUNCTION public.usp_photobook_session(varchar, uuid, uuid, varchar, text, date, varchar, varchar, varchar, boolean, boolean) TO %I',
      'GRANT EXECUTE ON FUNCTION public.usp_photobook_access(varchar, uuid, uuid, uuid, varchar, varchar, timestamptz, integer, integer, integer) TO %I',
      'GRANT EXECUTE ON FUNCTION public.usp_photobook_photo(varchar, uuid, uuid, uuid, varchar, varchar, varchar, bigint, integer, integer, integer) TO %I',
      'GRANT EXECUTE ON FUNCTION public.usp_photobook_gallery(varchar, uuid, uuid, integer, uuid) TO %I',
    ];
    for (const template of photobookGrantStatements) {
      const result = await pool.query(
        'SELECT format($1::text, $2::text) AS statement',
        [template, appUser],
      );
      await pool.query(result.rows[0].statement);
    }
  }
  console.log(JSON.stringify({ level: 'info', event: 'postgres_schema_applied', applicationRole: appUser }));
} finally {
  await pool.end();
}
