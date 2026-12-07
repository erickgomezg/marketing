# Photobook — Arquitectura

**Estado:** Fase 1 validada en PostgreSQL aislado; Fase 2 de administración implementada en `dev`, pendiente de validación CI y activación controlada de la migración en producción.  
**Rama:** `dev`.  
**Fecha:** 2026-12-07.

## 1. Objetivo y alcance confirmado

Photobook es un módulo integrado en AI Marketing Manager para administrar sesiones fotográficas y galerías privadas.

- Sólo el rol existente `Administrador` administra sesiones, credenciales y fotografías.
- `Viewer` no tiene permisos de administración ni carga.
- No existen entidades de grupos ni clientes en este alcance.
- Cada sesión tiene exactamente un usuario y una contraseña compartidos con el cliente o destinatarios de esa sesión.
- Las credenciales se generan automáticamente al crear la sesión.
- La contraseña se muestra una sola vez al administrador que crea la sesión. Sólo se conserva su hash Argon2id.
- Un administrador puede regenerar la contraseña; la anterior deja de ser válida.
- El acceso externo es de lectura y queda limitado a una única sesión.

## 2. Contexto técnico verificado en `dev`

- Backend Node.js + Express con módulos ES.
- PostgreSQL 17 mediante `pg`.
- Conexión central: `Infrastructure/Database/Connection/postgres.js`.
- `executeFunction(name, values)` ejecuta funciones `usp_*` y devuelve el primer campo de cada fila como `recordset`.
- Inicializador: `Infrastructure/Database/initialize.js`.
- El inicializador carga tres scripts existentes y concede DML sobre todas las tablas públicas y EXECUTE sobre todas las funciones al usuario de aplicación configurado.
- El backend usa `ai_marketing_app` como runtime en el Compose inspeccionado; es `NOSUPERUSER`, sin membresías, con `USAGE` pero sin `CREATE` en `public`.
- La auditoría observó que `app_user` es superusuario y propietario de las tablas/funciones existentes; el runtime tiene DML sobre las 15 tablas existentes y EXECUTE sobre casi todas las funciones. No hay default privileges configurados.
- Las únicas funciones existentes `SECURITY DEFINER` son las dos de WhatsApp, propiedad de `app_user`, con `search_path=public`. Se mantienen fuera del alcance de esta fase para evitar regresiones.
- MinIO actual: `Infrastructure/Storage/minio.js` sólo comprueba que exista el bucket. Compose configura el backend con las mismas credenciales que MinIO usa como root; Photobook no reutilizará esas credenciales.
- Bucket compartido actual: `ai-marketing-manager`; Photobook usará un bucket privado separado.
- Roles existentes: `Administrador` y `Viewer`.

## 3. Arquitectura Clean

1. **Domain:** invariantes de sesión, acceso y fotografía.
2. **Application:** crear sesión con credenciales, listar/editar/archivar sesiones, regenerar/revocar credenciales, cargar/eliminar fotos y consultar galería.
3. **Infrastructure:** repositorios PostgreSQL que invocan únicamente funciones `usp_photobook_*`; proveedor Argon2id; emisor/verificador de token del portal; adaptador MinIO.
4. **Presentation:** controladores/rutas Express, validación HTTP, JWT de portal y middleware administrativo JWT + RBAC.

Las rutas, controladores y casos de uso no ejecutan SQL ni acceden al pool. La persistencia se realiza mediante funciones PostgreSQL con parámetro inicial `p_accion`.

## 4. Ciclo de vida de credenciales

### Creación

1. El caso de uso valida la solicitud y confirma que el actor autenticado es Administrador.
2. Backend genera un username aleatorio no predecible y una contraseña criptográficamente aleatoria.
3. Backend calcula el hash Argon2id; la contraseña en claro nunca llega a PostgreSQL.
4. Una operación de base de datos crea la sesión y su único registro de acceso de forma atómica.
5. La respuesta administrativa devuelve la contraseña en claro una sola vez. No se registra en logs, auditoría ni almacenamiento persistente.

Si falla la transacción, no se entrega ninguna credencial. Si la respuesta se pierde después del commit, el administrador debe regenerar la contraseña; no existe recuperación de la contraseña anterior.

### Regeneración

- El username permanece estable; se genera una nueva contraseña aleatoria.
- Se reemplaza el hash, se incrementa `credential_version` y se limpian bloqueos de autenticación.
- Los tokens emitidos con una versión anterior quedan invalidados en la siguiente comprobación de galería.
- La contraseña nueva se muestra una sola vez.

### Autenticación pública

1. El cliente envía username y contraseña por HTTPS.
2. Backend obtiene el hash mediante una función interna, comprueba Argon2id y valida estado, expiración y bloqueo.
3. Fallos incrementan un contador atómico; al superar el umbral se aplica bloqueo temporal.
4. Éxito limpia el contador y emite un JWT de portal de corta duración con claims mínimos: `sub=access_id`, `sid=session_id`, `ver=credential_version`, `iat`, `exp`, `iss` y `aud`.
5. Cada operación de galería valida firma, emisor, audiencia, expiración y versión/estado de credencial en PostgreSQL.

El `access_id` y el `session_id` nunca son secretos ni autorizan por sí solos. El hash no se expone en endpoints públicos. Las respuestas de login no revelan si el username existe.

## 5. Modelo funcional

- Una sesión tiene exactamente un acceso (`photobook_access.session_id UNIQUE`).
- Un acceso tiene un username único, hash Argon2id, versión de credencial, control de intentos, vencimiento y revocación.
- Una sesión contiene muchas fotografías.
- Un acceso autenticado sólo puede consultar fotografías de la sesión asociada.
- No se implementa CRUD de clientes ni grupos.

## 6. Seguridad administrativa y de base de datos

- Todas las rutas administrativas exigen JWT de usuario activo y rol exacto `Administrador`.
- Las funciones administrativas repiten la validación del actor en base de datos.
- El rol `Viewer` no recibe autorización de administración Photobook.
- Funciones `SECURITY DEFINER`: owner dedicado `photobook_owner` (`NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`), `search_path = pg_catalog, pg_temp`, revocación a PUBLIC y EXECUTE explícito sólo al runtime requerido.
- `photobook_owner` recibe SELECT sobre `app_user` y propiedad de las cuatro tablas y cuatro funciones Photobook. No se concede membresía de ese rol al runtime.
- El inicializador, después de sus grants globales heredados, detecta si existe `photobook_session`, revoca DML directo del runtime en las cuatro tablas y concede EXECUTE sólo sobre las cuatro funciones Photobook.
- El runtime no debe ser superusuario ni propietario de las tablas/funciones.
- El inicializador conserva temporalmente sus grants globales heredados para no romper Auth, Meta y WhatsApp. Para Photobook añade una excepción explícita de mínimo privilegio después de esos grants; no se cambian permisos globales de otros módulos.
- Rate limit en gateway/API y bloqueo atómico en DB; mensajes de login genéricos.
- Auditoría sin contraseñas, hashes, tokens ni URLs firmadas.

## 7. MinIO

- Se reutiliza el servicio MinIO existente, pero Photobook tendrá un bucket dedicado `photobook-private`, separado de `ai-marketing-manager`.
- El bucket Photobook será privado y tendrá una cuenta de servicio independiente con permisos limitados a ese bucket. El backend Photobook no utilizará las credenciales root que hoy recibe la aplicación.
- No se cambiará la política del bucket compartido ni se habilitará acceso anónimo.
- La clave de objeto se genera en backend con aleatoriedad criptográfica y no contiene el nombre original ni IDs secuenciales.
- No entregar credenciales MinIO al navegador.
- El adapter futuro tendrá operaciones acotadas: put, get/stream, remove y presignedGet.
- Autorizar antes de emitir URL prefirmada de lectura de vida corta.
- Validar MIME real, extensión, tamaño y dimensiones antes de publicar metadatos.
- El inicializador actual sólo crea el bucket configurado y no establece una política específica. El bucket dedicado y su service account aún no existen; deben aprovisionarse antes de habilitar cargas.
- La eliminación de metadatos y del objeto físico debe ser reconciliable; no borrar el objeto antes de confirmar autorización.

## 8. Persistencia y contrato de funciones

Funciones previstas, agrupadas por entidad y con `p_accion`:

- `usp_photobook_session`: create (crea sesión + acceso en una transacción), list, get, update, archive.
- `usp_photobook_access`: list, regenerate, revoke, authenticate_lookup, login_failure, login_success.
- `usp_photobook_photo`: create, list, delete.
- `usp_photobook_gallery`: list y photo; requiere contexto autenticado (access_id, session_id y credential_version) y vuelve a validar acceso vigente.

El SQL está preparado como migración de Fase 1, pero no es contrato de producción hasta pasar la validación aislada. Las firmas de las cuatro funciones están alineadas con el bloque condicional de grants del inicializador. La función de creación atómica evita sesiones huérfanas sin credenciales.

## 9. Fases actualizadas

1. **Diseño y seguridad:** arquitectura, modelo, funciones, grants, migración y rollback.
2. **Administración de sesiones:** CRUD administrativo y generación automática de credenciales.
3. **Fotografías:** carga segura a MinIO y metadatos.
4. **Acceso público:** login, bloqueo, JWT de portal, regeneración y revocación.
5. **Galería:** visualización, orden y descargas.
6. **Validación:** RBAC, aislamiento, expiración, revocación, abuso, tipos/tamaños, rendimiento y regresión.

## 10. Bloqueos antes de activar

- Confirmar qué usuario DB usa el backend en local y producción; eliminar el uso runtime de superusuario.
- Diseñar y probar grants mínimos sin regresiones en módulos existentes.
- Probar el SQL en PostgreSQL aislado.
- Definir límites de tamaño, formatos permitidos, política de originales/miniaturas y retención.
- Confirmar que el bucket MinIO se mantiene privado y que la política no afecta otros módulos.

## 11. Estado operativo

- Fase 1: migración y grants superaron la validación aislada en PostgreSQL 17. El SQL continúa excluido de `schemaFiles` y no se ha aplicado a la base de datos real.
- Fase 2: `dev` contiene el repositorio `PostgresPhotobookRepository`, `PhotobookAdministrationService`, rutas administrativas protegidas por JWT + `Administrador` y pantalla de gestión de sesiones.
- La administración permite crear, listar, editar, activar/desactivar, archivar sesiones y regenerar credenciales. La contraseña se genera aleatoriamente, se almacena sólo como hash Argon2id y se devuelve una sola vez.
- El workflow de GitHub Actions valida sintaxis, pruebas unitarias del servicio y migración/grants en PostgreSQL aislado.
- No se han aplicado migraciones a PostgreSQL real ni se han aprovisionado bucket/service account MinIO. No se debe habilitar el uso operativo hasta aprobar y ejecutar esos pasos de forma controlada.
- Fases 3 a 6 siguen pendientes.
