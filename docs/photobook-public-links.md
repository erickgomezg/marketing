# Photobook — enlaces públicos y separación del portal

**Estado:** implementación en `dev`; pendiente validación CI, migración controlada y configuración DNS/TLS del subdominio.  
**Fecha:** 2026-12-07.

## Experiencia

- Administración permanece en `https://agency.jlcreativestudio.agency/photobook`.
- Portal cliente separado en `https://pb.jlcreativestudio.agency/{publicSlug}/gallery`.
- El `publicSlug` es un identificador aleatorio de 13 dígitos; no autentica por sí solo.
- El cliente sólo introduce una contraseña de exactamente 10 caracteres del alfabeto `a-z0-9`.
- La contraseña se genera con `crypto.randomInt`, garantiza al menos una letra minúscula y un número, se procesa con Argon2id y sólo se muestra una vez al administrador.
- El administrador puede regenerar la contraseña; la versión anterior queda invalidada.
- El enlace se mantiene estable al regenerar la contraseña.

## Persistencia

- Migración aditiva: `backend/src/Infrastructure/Database/StoredProcedures/postgresql-photobook-public-links.sql`.
- Añade `photobook_access.public_slug`, constraint de 13 dígitos e índice único.
- Los accesos existentes reciben un slug durante el backfill; sesiones, fotografías y auditoría se conservan.
- La columna `username` heredada permanece sólo por compatibilidad del esquema y no se muestra ni se usa como credencial pública. El campo posicional histórico `p_access_username` de `usp_photobook_session` recibe el slug hasta una futura migración de limpieza de contrato.
- Las operaciones siguen usando funciones almacenadas `usp_photobook_session` y `usp_photobook_access`; no se incorpora SQL en la capa de aplicación.

## Seguridad del portal

- El JWT de portal incluye el slug y queda vinculado a `access_id`, `session_id` y `credential_version`.
- El middleware compara el slug de la URL con el claim firmado.
- Cookie `photobook_access_v2` (`HttpOnly`, `Secure`, `SameSite=Strict`), con Path limitado a `/api/photobook/public/{slug}`.
- Rate limit en las rutas públicas; el bloqueo de intentos continúa en PostgreSQL.
- El portal sólo expone login, logout y lectura de galería.
- Nginx devuelve 404 para el resto de rutas `/api/` en el host `pb`; las rutas administrativas siguen en el host `agency`.

## Infraestructura externa pendiente

1. Crear registro DNS `A` (o `CNAME` según proveedor) para `pb.jlcreativestudio.agency`, apuntando al mismo punto de entrada público que ya atiende el dominio `agency`.
2. Asegurar que el proxy/TLS público tenga certificado válido para `pb.jlcreativestudio.agency`; el Nginx del contenedor recibe HTTP interno y no administra por sí solo el certificado público.
3. Configurar en el archivo de entorno de producción `PHOTOBOOK_PUBLIC_MEDIA_BASE_URL=https://pb.jlcreativestudio.agency`. No imprimir ni compartir el archivo `.env`.
4. Verificar que el proxy externo reenvíe el host `pb.jlcreativestudio.agency` al Nginx del stack.
5. Aplicar la migración SQL después de validar en PostgreSQL aislado y contar con respaldo; no ejecutar automáticamente `database-init`.
6. Desplegar backend, frontend y Nginx en forma controlada, sólo después de autorización.

## Sesiones ya existentes

La migración asigna un enlace numérico a cada acceso existente y conserva su hash actual. Como las contraseñas anteriores tenían un formato diferente, el portal nuevo exige 10 caracteres `a-z0-9`; por tanto, el administrador deberá usar **Regenerar contraseña** en cada sesión que quiera compartir bajo el nuevo formato. El enlace existente asignado por la migración permanece estable.


## Portada de sesión

La administración permite seleccionar una fotografía como portada desde el modal de fotografías y quitar esa selección. La referencia se guarda en `photobook_session.cover_photo_id`, con FK compuesta que impide asignar una foto de otra sesión. Un trigger impide eliminar lógicamente una fotografía mientras siga siendo portada; primero debe seleccionarse otra o quitar la portada.

El portal consulta `GET /api/photobook/public/{publicSlug}/cover` antes del login. El endpoint sólo devuelve título y metadatos de portada, nunca el listado de fotos. La URL de portada se firma por 120 segundos. El resto de la galería sigue protegido por contraseña, cookie HttpOnly y JWT de portal.

La migración aditiva `backend/src/Infrastructure/Database/StoredProcedures/postgresql-photobook-cover.sql` requiere respaldo y ejecución manual controlada; no se incorpora al inicializador automático. Debe aplicarse después de las migraciones Photobook de base y enlaces públicos.


## Descripción en la portada pública

La portada del cliente muestra el título y la descripción guardada al crear o editar la sesión. No se presenta la fecha del evento en ese espacio ni se sustituye la descripción por texto genérico. `GET /api/photobook/public/{publicSlug}/cover` entrega `title`, `description` y los metadatos mínimos de portada; no expone el listado de fotografías. La función `usp_photobook_cover` devuelve la descripción desde `photobook_session.description` mediante la migración aditiva `postgresql-photobook-public-description.sql`.
