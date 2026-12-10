# PostgreSQL y persistencia

## Motor definitivo

PostgreSQL 17 es el único motor relacional aprobado para AI Marketing Manager. La definición Compose activa utiliza `postgres:17-alpine`, el volumen `postgres_data` y una red de datos interna. No se requiere migración de datos PostgreSQL→SQL Server: la decisión formaliza el motor que ya utiliza el stack operativo de `dev`.

## Roles y responsabilidades

- Rol administrativo/bootstrap: sólo inicialización, cambios de esquema y provisioning.
- Rol runtime: `ai_marketing_app` (configurable mediante `APP_DB_USER`), con credenciales separadas.
- La API nunca utiliza la contraseña del rol administrativo.
- Los permisos del runtime deben reducirse progresivamente a `USAGE` y `EXECUTE` de rutinas autorizadas; evitar DML directo general sobre tablas de negocio.

## Contrato de acceso a datos

Las operaciones de negocio se implementan como funciones PL/pgSQL (o procedimientos cuando corresponda) por entidad. El parámetro `p_accion` representa la convención funcional equivalente a `@accion` de SQL Server; PostgreSQL no utiliza el prefijo literal `@`.

Acciones habituales: `save`, `get`, `list`, `update`, `delete`. Cada rutina valida acción, parámetros, permisos, invariantes y devuelve un contrato estable. Las rutinas deben ser pequeñas, idempotentes cuando corresponda y versionadas en `backend/src/Infrastructure/Database/StoredProcedures/`. Los contratos `usp_*` que ya existen mantienen sus firmas; `p_accion` se adopta para nuevas entidades y refactorizaciones aprobadas, no mediante una reescritura masiva. Los contratos `usp_*` que ya existen mantienen sus firmas; `p_accion` se adopta para nuevas entidades y refactorizaciones aprobadas, no mediante una reescritura masiva.

Los repositorios de Infrastructure son la única capa runtime autorizada para invocar estas rutinas. Controladores, casos de uso y servicios no ejecutan SQL. DDL, GRANT/REVOKE y provisioning son excepciones limitadas a inicializadores/migraciones ejecutados fuera del runtime API.

## Modelo existente y autorización

La base existente contiene entidades de usuarios, negocios, plataformas sociales, cuentas sociales, conexiones externas, permisos por negocio/plataforma, sesiones y auditoría. Se deben reutilizar estos límites y conexiones en Social Intelligence; no crear un segundo sistema OAuth.

Las funciones que devuelven datos deben aplicar autorización en base de datos: validar usuario activo, rol, negocio solicitado y permisos asignados. Un Viewer sólo puede leer los negocios/plataformas autorizados; Administrador mantiene las facultades administrativas definidas por la aplicación. El middleware HTTP es defensa adicional, no sustituto de autorización en persistencia.

## Inicialización y scripts existentes

`backend/src/Infrastructure/Database/initialize.js` usa el pool PostgreSQL para provisionar el rol runtime, aplicar scripts SQL versionados y configurar grants. Entre los scripts actualmente aplicados están:

- `postgresql-phase-2.sql`
- `postgresql-meta-integration.sql`
- `postgresql-whatsapp.sql`

Otros scripts PostgreSQL específicos (por ejemplo Photobook) se aplican de acuerdo con la migración/feature correspondiente; no asumir que todo archivo SQL se ejecuta automáticamente.

El repositorio conserva scripts SQL Server históricos y el paquete `mssql`; están fuera del camino de ejecución PostgreSQL activo. La limpieza de estos artefactos requiere inventario de imports, tests, pipelines y despliegues, y no forma parte de la formalización documental.

## Backups, restauración y operación

El volumen Docker protege frente a recreación de contenedores, pero no sustituye backups. En producción:
- Programar backups completos y WAL/PITR según RPO/RTO acordados.
- Copiar backups cifrados fuera del host/servidor.
- Probar restauraciones periódicamente en una instancia aislada.
- Monitorizar conexiones, locks, espacio, autovacuum y crecimiento.
- Mantener límites de pool acordes con `max_connections`.
- Aplicar actualizaciones menores de PostgreSQL con ventana y rollback.
- No ejecutar `docker compose down -v` como procedimiento normal.

La restauración debe validarse antes de reanudar el tráfico de API.