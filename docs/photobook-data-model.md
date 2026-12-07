# Photobook — Modelo de datos y migración

**Estado:** propuesta inicial, pendiente de revisión.  
**Motor:** PostgreSQL 17.  
**Fecha:** 2026-12-07.

## 1. Convenciones

- Esquema `public`, coherente con el backend actual.
- UUID para identificadores de entidades.
- Timestamps `timestamptz` almacenados en UTC.
- Nombres `snake_case`.
- Integridad mediante PK, FK, UNIQUE y CHECK.
- Acceso de negocio exclusivamente por funciones PostgreSQL `usp_photobook_*` con parámetro inicial `p_accion varchar(20)`.
- Las funciones administrativas verifican actor activo con rol `Administrador`.

## 2. Entidades

### photobook_session

Representa una colección fotográfica.

| Campo | Tipo | Regla |
|---|---|---|
| session_id | uuid | PK |
| title | varchar(180) | requerido |
| description | text | opcional |
| event_date | date | opcional |
| status | varchar(20) | Draft, Active, Archived |
| created_by | uuid | FK app_user |
| created_at / updated_at | timestamptz | auditoría temporal |

### photobook_client

Persona/cliente que puede recibir acceso a galerías.

| Campo | Tipo | Regla |
|---|---|---|
| client_id | uuid | PK |
| display_name | varchar(180) | requerido |
| email | varchar(320) | opcional |
| phone | varchar(40) | opcional |
| is_active | boolean | default true |
| created_by | uuid | FK app_user |
| created_at / updated_at | timestamptz | auditoría temporal |

No se impone unicidad global al correo en esta propuesta: un correo compartido puede representar más de un cliente y la regla de deduplicación debe confirmarse con el flujo de negocio.

### photobook_access

Relación cliente-sesión y credencial de acceso.

| Campo | Tipo | Regla |
|---|---|---|
| access_id | uuid | PK |
| session_id | uuid | FK photobook_session |
| client_id | uuid | FK photobook_client |
| password_hash | varchar(255) | Argon2id; nunca texto plano |
| expires_at | timestamptz | opcional |
| revoked_at | timestamptz | opcional |
| created_by | uuid | FK app_user |
| created_at | timestamptz | auditoría temporal |

UNIQUE `(session_id, client_id)` mantiene una relación activa lógica por pareja. Si se requiere historial de múltiples credenciales emitidas, se deberá separar una entidad de credenciales/versiones antes de implementar; no se debe sobrescribir silenciosamente el historial.

### photobook_photo

Metadatos de una fotografía almacenada en MinIO.

| Campo | Tipo | Regla |
|---|---|---|
| photo_id | uuid | PK |
| session_id | uuid | FK photobook_session |
| object_key | varchar(512) | clave interna privada |
| original_filename | varchar(255) | sólo metadato saneado |
| content_type | varchar(100) | MIME validado |
| size_bytes | bigint | mayor que cero |
| width / height | integer | opcional |
| sort_order | integer | orden en galería |
| uploaded_by | uuid | FK app_user |
| created_at | timestamptz | auditoría temporal |
| deleted_at | timestamptz | borrado lógico |

UNIQUE `object_key`; índices por `session_id, sort_order` y por accesos vigentes.

### photobook_audit_log

Registro mínimo de acciones administrativas y de seguridad.

| Campo | Tipo | Regla |
|---|---|---|
| audit_id | uuid | PK |
| actor_user_id | uuid | FK app_user, nullable para eventos de portal |
| client_id / session_id | uuid | referencias opcionales |
| action | varchar(80) | requerido |
| details | jsonb | sólo metadatos no secretos |
| created_at | timestamptz | default now() |

No almacenar contraseñas, hashes de contraseñas, tokens de acceso, secretos MinIO ni URLs prefirmadas.

## 3. Relaciones

- `app_user 1:N photobook_session` por creador.
- `app_user 1:N photobook_client` por creador.
- `photobook_session N:M photobook_client` mediante `photobook_access`.
- `photobook_session 1:N photobook_photo`.
- Eventos auditables referencian actor, cliente y/o sesión.

## 4. Reglas de autorización

- Administrador: administración total del módulo.
- Viewer: sin permisos de administración ni carga.
- Cliente externo: sólo lectura de las fotos de sesiones asociadas a su acceso, mientras cliente y acceso estén activos, no revocados y no vencidos.
- Toda consulta de foto debe comprobar la relación de acceso; no basta con conocer `photo_id` o `session_id`.
- La autorización se aplica también al generar URL prefirmada, no sólo al listar la galería.

## 5. Índices propuestos

- `photobook_access(client_id, session_id)` UNIQUE.
- `photobook_access(session_id)`.
- `photobook_photo(session_id, deleted_at, sort_order)`.
- `photobook_photo(object_key)` UNIQUE.
- `photobook_audit_log(created_at)`.
- `photobook_session(status, event_date)`.

## 6. Migración y rollback

La migración será aditiva: crear tablas, índices y funciones nuevas sin alterar tablas existentes ni cambiar roles globales.

Orden previsto:
1. Crear tablas y constraints.
2. Crear índices.
3. Crear funciones `usp_photobook_*`.
4. Ajustar grants con un cambio separado y auditado en el inicializador.
5. Añadir el script a `schemaFiles` sólo después de pruebas en una base aislada.

Rollback:
- Deshabilitar primero rutas/casos de uso Photobook.
- Revocar EXECUTE de funciones Photobook al runtime.
- Retirar tablas y funciones sólo si se confirma que no contienen datos que deban conservarse y existe respaldo verificado.
- No ejecutar DROP automático en producción como parte del despliegue.

## 7. Decisiones pendientes antes de implementar

- ¿Un cliente puede compartir correo/teléfono con otro? La propuesta permite correos repetidos.
- ¿Una pareja cliente-sesión tendrá una sola credencial vigente o historial de credenciales? La propuesta inicial limita a una relación.
- ¿Qué formatos y tamaño máximo de fotografía se permitirán?
- ¿Se conservará el archivo original además de una versión optimizada/thumbnail?
- ¿El acceso público se autenticará con correo + contraseña o con código/contraseña de sesión?
- ¿Cuál será la retención y política de eliminación de fotografías?
