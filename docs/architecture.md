# Arquitectura vigente

**Estado:** PostgreSQL 17 es el motor relacional definitivo (ADR-DB-001). Este documento describe la arquitectura activa observada en la rama `dev`; no implica que todos los módulos funcionales estén terminados.

## Servicios y runtime

Docker Compose define Nginx, frontend, backend, PostgreSQL 17, Redis y MinIO, además de jobs de inicialización separados. PostgreSQL usa el volumen `postgres_data`; Redis y MinIO tienen volúmenes independientes.

- **Nginx:** única entrada HTTP publicada; enruta frontend y API.
- **Frontend:** React/Vite y build estático para producción.
- **Backend:** Node.js/Express organizado en Clean Architecture.
- **PostgreSQL:** base relacional primaria; red interna, volumen persistente.
- **Redis:** cache/colas; no sustituye la persistencia relacional.
- **MinIO:** almacenamiento de objetos.

La API runtime utiliza el rol PostgreSQL restringido `ai_marketing_app`; `database-init` y `admin-bootstrap` son procesos separados con credenciales de bootstrap. El secreto administrativo no debe llegar al contenedor backend runtime.

## Clean Architecture y acceso a datos

`Domain`, `Application`, `Infrastructure` y `Presentation` separan reglas de negocio, casos de uso, adaptadores y HTTP. Los casos de uso no dependen del driver `pg`.

Las operaciones de negocio se encapsulan en funciones/procedimientos PL/pgSQL versionados bajo `backend/src/Infrastructure/Database/StoredProcedures/`. Los repositorios de Infrastructure son la única capa runtime que invoca estas rutinas. Las consultas ad hoc quedan prohibidas en controladores, casos de uso y servicios de aplicación.

Las funciones se organizan por entidad y aceptan `p_accion` para operaciones como `save`, `get`, `list`, `update` y `delete`, cuando tenga sentido. `p_accion` es la convención PostgreSQL equivalente a `@accion`; no es sintaxis literal de PostgreSQL. DDL, grants y provisioning se ejecutan únicamente desde scripts/bootstrap de Infrastructure, no desde endpoints de negocio.

## Seguridad y autorización

- JWT de acceso y cookie HttpOnly según la implementación vigente.
- RBAC inicial: Administrador y Viewer.
- El backend autentica y obtiene identidad/rol desde la persistencia; no confía en IDs o roles enviados por frontend.
- Las rutinas que leen o modifican datos de un negocio deben recibir el usuario autenticado y validar autorización/aislamiento del negocio dentro de PostgreSQL.
- Tokens externos cifrados en reposo; nunca registrarlos en logs.
- Roles runtime con mínimo privilegio; no usar el rol administrativo desde la API.

Los nombres de roles actuales en algunas tablas son `Administrador` y `Viewer`; cualquier normalización debe realizarse con migración compatible y sin romper cuentas existentes.

## Integraciones

Meta OAuth y las conexiones existentes deben reutilizarse. Social Intelligence no debe crear un segundo almacén OAuth ni duplicar credenciales. Facebook, Instagram y TikTok se integrarán mediante adaptadores/proveedores independientes, con capacidades documentadas por plataforma y permiso.

## Salud y operación

`GET /health` valida el proceso API. `GET /health/ready` verifica PostgreSQL, Redis y MinIO. SIGTERM/SIGINT deben cerrar servidor y pools. Backups y restauraciones PostgreSQL deben probarse periódicamente; los volúmenes Docker no sustituyen backups externos.

## Compatibilidad y legado

El repositorio aún contiene artefactos históricos de SQL Server (por ejemplo, `mssql`, `sqlServer.js`, repositorios `Sql*`, scripts SQL Server y referencias antiguas del plan). No se deben usar para nuevas funcionalidades. Su eliminación se hará en una tarea separada después de un análisis de referencias, tests, workflows y despliegues. No se eliminarán automáticamente en este cambio documental.

La definición Compose actual conserva un volumen `sqlserver_data` comentado como legado no montado. No representa un servicio SQL Server activo.