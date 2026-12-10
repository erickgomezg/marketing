# ADR-DB-001: PostgreSQL como motor relacional definitivo

- **Estado:** Aceptada
- **Fecha:** 2026-12-10
- **Decisión autorizada por:** responsable del producto/proyecto
- **Ámbito:** AI Marketing Manager

## Contexto

El Plan Maestro v3 describía SQL Server y Stored Procedures como estándar. Sin embargo, la rama `dev` ya ejecuta PostgreSQL 17 mediante Docker Compose. El backend runtime utiliza el pool `pg`, los repositorios `Postgres*` y funciones PL/pgSQL. `initialize.js` aplica scripts PostgreSQL y provisiona un rol runtime separado. También existen scripts y adaptadores SQL Server heredados que generan una discrepancia documental y técnica.

Se solicitó resolver la contradicción antes de iniciar Social Intelligence. El responsable autorizó formalizar PostgreSQL como motor definitivo y actualizar las decisiones arquitectónicas.

## Decisión

1. PostgreSQL 17 será el único motor relacional para nuevas funcionalidades y evolución del sistema.
2. `pg` será el único driver relacional de runtime para nuevas implementaciones.
3. Las operaciones de negocio se encapsularán en funciones PL/pgSQL o procedimientos PostgreSQL, organizados por entidad.
4. Para entidades nuevas y contratos que se refactoricen, las rutinas de entidad centralizarán las acciones mediante `p_accion` cuando aplique. Es la equivalencia funcional de `@accion`; PostgreSQL no admite la sintaxis literal `@accion`. Las funciones `usp_*` existentes conservan sus firmas actuales hasta que una migración específica demuestre que es seguro unificarlas; no se hará una reescritura masiva.
5. Los repositorios de Infrastructure serán la única capa runtime que invoque estas rutinas. No se permite SQL de negocio ad hoc desde Presentation, Application o Domain.
6. DDL, grants, provisioning y migraciones quedan limitados a scripts/bootstrap de Infrastructure ejecutados fuera del proceso API runtime.
7. El rol de aplicación tendrá mínimo privilegio; no usará el rol administrativo ni acceso DML general innecesario.
8. Clean Architecture, JWT, RBAC (Administrador y Viewer), aislamiento por negocio, auditoría y cifrado de tokens permanecen como requisitos obligatorios.

## Evidencia de implementación vigente en `dev`

- `docker-compose.yml` define `postgres:17-alpine`, volumen `postgres_data` y servicios `database-init` y `admin-bootstrap`.
- `backend/src/Infrastructure/Database/Connection/postgres.js` contiene el adaptador PostgreSQL.
- `backend/src/Infrastructure/Database/initialize.js` importa el pool PostgreSQL y aplica scripts `postgresql-*.sql`.
- Existen repositorios `PostgresAuthRepository`, `PostgresAccessRepository`, `PostgresMetaConnectionRepository` y otros.
- Existen funciones PL/pgSQL para autenticación, autorización, Meta y WhatsApp.
- El rol runtime se configura mediante `APP_DB_USER` y `APP_DB_PASSWORD`.

## Alternativas consideradas

### A. Migrar el runtime a SQL Server

Descartada. Exigiría una migración de persistencia y datos, reescritura de repositorios/rutinas, validación de compatibilidad del host y riesgo innecesario para funcionalidades ya operativas en PostgreSQL.

### B. Formalizar PostgreSQL

Aceptada. Alinea el plan con el runtime vigente, evita una migración no justificada y permite concentrar el esfuerzo en estabilidad, seguridad y nuevas capacidades.

## Consecuencias

### Positivas
- Una única tecnología relacional soportada por el runtime.
- Menos complejidad de infraestructura y menor riesgo de bifurcar persistencia.
- Reutilización del modelo actual de negocios, cuentas sociales, permisos y conexiones Meta.
- Funciones PostgreSQL versionadas y contratos de repositorio consistentes.

### Costes y riesgos
- Documentación antigua y artefactos SQL Server deben marcarse como legado y limpiarse mediante tarea separada.
- La convención `p_accion` debe aplicarse de manera consistente; no se debe copiar literalmente la sintaxis T-SQL `@accion`.
- Los permisos PostgreSQL actuales deben auditarse: el inicializador histórico concede algunos privilegios amplios que deberán reducirse con cambios compatibles y pruebas.
- Backups, WAL/PITR, restauración, monitoreo y actualizaciones PostgreSQL deben quedar definidos antes de producción.

## Alcance y no-alcance

Esta ADR formaliza la decisión y la documentación. **No migra datos, no elimina adaptadores SQL Server heredados, no modifica volúmenes ni ejecuta operaciones contra producción.** La eliminación de `mssql`, `sqlServer.js`, repositorios `Sql*`, scripts T-SQL y volumen legacy queda pendiente de auditoría de dependencias y despliegues.

## Plan de seguimiento

1. Actualizar el Plan Maestro y documentación operativa para reflejar PostgreSQL.
2. Mantener los contratos de persistencia existentes y refactorizarlos sólo con análisis de dependencias, migración compatible y pruebas.
2. Auditar referencias a SQL Server/mssql en runtime, tests, workflows y despliegues.
3. Definir estrategia de permisos mínimos PostgreSQL sin romper módulos existentes.
4. Validar backups y restauración en entorno aislado.
5. Iniciar Social Intelligence reutilizando PostgreSQL y conexiones/identidades existentes.
