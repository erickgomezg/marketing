# Photobook — Modelo de datos y migración

**Estado:** modelo y controles de Fase 1 validados en PostgreSQL 17 aislado; administración, carga y portal de Fases 2–5 incorporados en `dev`; migración real aún no aplicada.  
**Motor:** PostgreSQL 17.  
**Fecha:** 2026-12-07.

## 1. Convenciones

- Esquema `public`, coherente con la aplicación actual.
- UUID como identificadores.
- Timestamps `timestamptz` en UTC.
- Nombres `snake_case`.
- Integridad mediante PK, FK, UNIQUE y CHECK.
- Acceso de negocio exclusivamente mediante funciones `usp_photobook_*` con parámetro inicial `p_accion varchar(20)`.
- Operaciones administrativas verifican actor activo con rol exacto `Administrador`.

## 2. Entidades

### photobook_session

Representa una sesión fotográfica.

| Campo | Tipo | Regla |
|---|---|---|
| session_id | uuid | PK |
| title | varchar(180) | requerido |
| description | text | opcional |
| event_date | date | opcional |
| status | varchar(20) | Draft, Active, Archived (Archived terminal) |
| created_by | uuid | FK app_user |
| created_at / updated_at | timestamptz | auditoría temporal |

### photobook_access

Credencial única de acceso por sesión (relación 1:1).

| Campo | Tipo | Regla |
|---|---|---|
| access_id | uuid | PK |
| session_id | uuid | FK UNIQUE photobook_session |
| username | varchar(80) | requerido, único, generado aleatoriamente |
| password_hash | varchar(255) | Argon2id, nunca texto plano |
| credential_version | integer | default 1; aumenta al regenerar contraseña |
| failed_attempts | integer | contador de intentos fallidos |
| locked_until | timestamptz | bloqueo temporal opcional |
| expires_at | timestamptz | opcional |
| revoked_at | timestamptz | opcional |
| created_by | uuid | FK app_user |
| created_at / updated_at | timestamptz | auditoría temporal |

Reglas:
- UNIQUE `session_id`: exactamente un registro de acceso por sesión.
- UNIQUE `lower(username)`: no distinguir mayúsculas/minúsculas.
- El username se mantiene al regenerar contraseña.
- La contraseña en claro se genera en backend y se entrega una sola vez.
- La regeneración actualiza hash, incrementa versión y reinicia bloqueo/contador.
- No se permite recuperar la contraseña anterior.
- Archivar una sesión revoca la credencial e incrementa su versión; una sesión archivada no se puede reactivar mediante update.

### photobook_photo

Metadatos de una fotografía privada almacenada en MinIO.

| Campo | Tipo | Regla |
|---|---|---|
| photo_id | uuid | PK |
| session_id | uuid | FK photobook_session |
| object_key | varchar(512) | clave interna privada, UNIQUE |
| original_filename | varchar(255) | metadato saneado |
| content_type | varchar(100) | MIME validado |
| size_bytes | bigint | mayor que cero |
| width / height | integer | opcional |
| sort_order | integer | orden de galería |
| uploaded_by | uuid | FK app_user |
| created_at | timestamptz | auditoría temporal |
| deleted_at | timestamptz | borrado lógico |

### photobook_audit_log

Registro mínimo de acciones administrativas y seguridad.

| Campo | Tipo | Regla |
|---|---|---|
| audit_id | uuid | PK |
| actor_user_id | uuid | FK app_user, nullable para eventos de portal |
| session_id | uuid | FK photobook_session, nullable |
| access_id | uuid | FK photobook_access, nullable |
| action | varchar(80) | requerido |
| details | jsonb | sólo metadatos no secretos |
| created_at | timestamptz | default now() |

Nunca registrar contraseñas, hashes, tokens, secretos MinIO ni URLs prefirmadas.

## 3. Relaciones

- `app_user 1:N photobook_session` por creador.
- `photobook_session 1:1 photobook_access`.
- `photobook_session 1:N photobook_photo`.
- Eventos auditables pueden referenciar actor, sesión y acceso.
- No existen tablas `photobook_client` ni de grupos.

## 4. Autorización

- Administrador: administra sesiones, credenciales y fotos.
- Viewer: sin permisos de administración ni carga.
- Cliente externo: sólo lectura de la galería de la sesión autenticada.
- Toda operación de galería verifica JWT de portal y además comprueba en DB que access_id, session_id y credential_version coincidan con un acceso vigente, no revocado, no vencido, no bloqueado y asociado a una sesión Active.
- Conocer UUID de sesión, foto o acceso no concede autorización.

## 5. Índices

- UNIQUE sobre `photobook_access(session_id)`.
- UNIQUE sobre `lower(username)`.
- `photobook_photo(session_id, deleted_at, sort_order)`.
- UNIQUE sobre `photobook_photo(object_key)`.
- `photobook_audit_log(created_at)`.
- `photobook_session(status, event_date)`.

## 6. Flujo de credenciales

1. Backend genera username aleatorio y contraseña criptográficamente aleatoria.
2. Backend calcula Argon2id.
3. Una sola operación transaccional crea sesión y acceso con hash.
4. La respuesta devuelve la contraseña en claro sólo una vez al administrador.
5. Regenerar contraseña conserva username, cambia hash, incrementa credential_version y limpia intentos/bloqueo.
6. Revocar o archivar sesión bloquea acceso futuro.

La contraseña no se almacena en texto plano ni se registra en logs/auditoría. Si se pierde la respuesta de creación, se regenera la contraseña; nunca se recupera la anterior.

## 7. Funciones PostgreSQL previstas

Todas reciben `p_accion varchar(20)` como primer parámetro. La función de sesión añade `p_clear_description` y `p_clear_event_date` para permitir limpiar explícitamente campos opcionales sin confundir NULL con ausencia de actualización:

- `usp_photobook_session`: create (inserta sesión y acceso atómicamente), list, get, update, archive.
- `usp_photobook_access`: list, regenerate, revoke, authenticate_lookup, login_failure, login_success.
- `usp_photobook_photo`: create, list, delete.
- `usp_photobook_gallery`: list, photo.

Las acciones de autenticación interna sólo se invocan desde backend; nunca se exponen como rutas directas ni devuelven hashes al navegador. La función gallery recibe access_id, session_id y credential_version procedentes de un JWT validado y vuelve a verificar el estado en DB.

## 8. Propiedad y permisos PostgreSQL

- Owner dedicado: `photobook_owner`, `NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`.
- El owner recibe `USAGE` en `public`, `SELECT` sobre `app_user`, y es propietario de las cuatro tablas y cuatro funciones Photobook.
- Las funciones usan `SECURITY DEFINER SET search_path = pg_catalog, pg_temp`; los objetos de negocio están cualificados con esquema.
- PUBLIC no recibe EXECUTE ni privilegios sobre tablas Photobook.
- El runtime no recibe DML sobre tablas Photobook. El inicializador aplica esta excepción después de sus grants generales y concede EXECUTE explícito sólo a las funciones Photobook.
- No se cambia el esquema de permisos de Auth, Meta o WhatsApp; el permiso directo actual de runtime sobre sus tablas queda fuera del alcance de esta migración.
- La migración requiere un usuario de inicialización con capacidad de crear roles y transferir propiedad. No debe ejecutarse con el runtime.

## 9. Migración y rollback

La migración será aditiva y no debe alterar tablas existentes ni permisos globales de otros módulos.

Orden:
1. Revisar usuario DB real de runtime y sustituir cualquier uso de superusuario por rol no privilegiado.
2. Diseñar owner dedicado no-login para funciones `SECURITY DEFINER`.
3. Crear tablas, constraints e índices.
4. Crear funciones y revocar EXECUTE a PUBLIC.
5. Conceder sólo permisos explícitos al runtime y validar que no tenga DML directo en tablas Photobook.
6. Probar en PostgreSQL aislado con roles equivalentes a local/producción.
7. Auditar regresión de Auth, Meta y WhatsApp.
8. Añadir script a `schemaFiles` sólo después de aprobación y validación.

Rollback:
- Deshabilitar primero rutas/casos de uso Photobook.
- Revocar EXECUTE de funciones Photobook.
- Conservar datos; retirar tablas sólo con aprobación explícita y respaldo verificado.
- No ejecutar DROP automático en producción.

## 10. Pendientes de producto/operación

- Retención y eliminación definitiva de originales.
- Generación opcional de miniaturas/variantes para optimizar galerías extensas.
- Duración y política de renovación de credenciales de acceso por sesión.

## 11. Estado

- La migración y los permisos de Fase 1 pasaron la validación aislada en PostgreSQL 17 mediante `scripts/validate-photobook-phase1.sh`.
- Fase 2 incluye endpoints administrativos y UI en `dev`; todas las rutas exigen JWT y rol `Administrador`.
- Fases 3–5 incluyen carga privada, portal con JWT/cookie HttpOnly y galería con URLs prefirmadas de corta duración.
- Los procedimientos almacenados registran eventos de administración, autenticación del portal y gestión de fotografías en `photobook_audit_log`; el runtime no tiene permisos DML directos sobre esa tabla.
- Formatos de carga: JPG/JPEG, PNG y WebP; máximo 20 MiB por archivo.
- Las URLs de objetos se sirven a través de Nginx en `/photobook-media/`; MinIO permanece sin puertos publicados y el proxy usa la red interna `minio-proxy`.
- El workflow `.github/workflows/photobook-phase1-validation.yml` ejecuta pruebas unitarias, build frontend, comprobaciones de sintaxis y validación de PostgreSQL aislado.
- El SQL sigue excluido de `schemaFiles`; no se ha aplicado a la base de datos real.
- El bucket privado `photobook-private` y la cuenta de servicio MinIO dedicada aún deben aprovisionarse y configurarse mediante `PHOTOBOOK_MINIO_ACCESS_KEY`, `PHOTOBOOK_MINIO_SECRET_KEY` y `PHOTOBOOK_PUBLIC_MEDIA_BASE_URL`.
- La validación integral en despliegue controlado y las pruebas de regresión siguen pendientes.
