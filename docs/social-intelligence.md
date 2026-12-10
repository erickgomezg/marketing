# Social Intelligence — arquitectura y avance

**Estado:** implementación inicial en `dev`.  
**Motor:** PostgreSQL 17.  
**Arquitectura:** Clean Architecture; persistencia mediante funciones PL/pgSQL invocadas exclusivamente por repositorios.

## Objetivo funcional

Administrar páginas de Facebook, Instagram y TikTok de clientes y competidores, vinculadas a un negocio de AI Marketing Manager. El registro de URLs es independiente de la conexión OAuth: una URL pública no demuestra propiedad, autorización ni acceso a insights.

## Implementado en la primera entrega

- Nueva sección `/social-intelligence` en la navegación.
- Administrador: registro masivo de hasta 100 URLs por solicitud, una por línea.
- Detección de Facebook, Instagram y TikTok por host.
- Normalización de URL de perfil/página, incluyendo enlaces sin esquema, parámetros de tracking y URLs de video TikTok que contienen el perfil.
- Rechazo de dominios no admitidos y rutas que no representan perfiles/páginas.
- Clasificación como `client` o `competitor`.
- Frecuencia configurable por página (60 a 10,080 minutos).
- Detección de duplicados en el lote y en base de datos.
- Fallos parciales por URL: un enlace inválido no bloquea los demás.
- Estado inicial `PendingValidation`; no se muestran métricas inventadas.
- Listado por negocio para Administrador y Viewer según permisos de negocio/plataforma.
- Auditoría de alta de páginas.
- Tabla `si_tracked_page` y función `usp_social_intelligence_page_manage`.
- Privilegios DML directos revocados para el rol runtime sobre la tabla; la rutina usa `SECURITY DEFINER`, valida el usuario y exige rol Administrador para registrar.

## Contratos API

### Listar páginas

`GET /api/social-intelligence/pages?businessId={uuid}`

Requiere JWT. Administrador ve todas las plataformas del negocio; Viewer sólo las plataformas autorizadas.

### Registro masivo

`POST /api/social-intelligence/pages/bulk`

Requiere JWT + rol Administrador.

Payload:

```json
{
  "businessId": "uuid",
  "urls": [
    "https://www.facebook.com/example",
    "https://www.instagram.com/example/",
    "https://www.tiktok.com/@example"
  ],
  "pageType": "client",
  "captureIntervalMinutes": 1440
}
```

La respuesta contiene total, registradas, duplicadas, rechazadas y resultado individual por URL.

## Modelo y estados

`si_tracked_page` mantiene negocio, plataforma, clasificación, URL original y canónica, identificador legible, estado, frecuencia y timestamps de captura.

Estados:
- `PendingValidation`: registrada, todavía no validada con proveedor.
- `Active`: validada y habilitada para captura.
- `Paused`: seguimiento detenido por configuración.
- `Unavailable`: el proveedor confirmó que no está disponible.
- `AccessRequired`: requiere autorización o permisos adicionales.

No se asigna `Active` durante el registro de URL.

## Restricciones de proveedores

- Meta Graph API es la integración inicial para páginas y cuentas propias con autorización y permisos aprobados.
- Los datos de competidores sólo se consultarán cuando la API oficial exponga esa métrica para esa página y el caso de uso esté permitido.
- Instagram requiere cuenta profesional y asociación/configuración compatible cuando la API lo exija.
- TikTok requiere su aplicación y scopes aprobados; no se asume acceso público a seguidores, comentarios o analítica.
- No se utilizará scraping como proveedor principal ni se sortearán controles de acceso.
- Cada métrica futura deberá guardar origen, permiso/capacidad, fecha de observación y estado de disponibilidad. Un dato no disponible no equivale a cero.

## Próximas entregas

1. Resolver y validar perfiles contra proveedores oficiales, empezando por Meta.
2. Asociar páginas propias a conexiones Meta existentes sin duplicar OAuth; guardar referencias externas y capacidades.
3. Implementar baseline de métricas y publicaciones permitidas, con snapshots históricos.
4. Añadir comentarios/interacciones sólo cuando la API y permisos lo permitan.
5. Crear scheduler/worker desacoplado, idempotente, con backoff, rate limiting y frecuencia configurable.
6. Incorporar adaptador TikTok con OAuth y scopes aprobados.
7. Construir dashboard de evolución y comparativas cliente/competidor.

## Validación pendiente de entorno

Los cambios están versionados en GitHub sobre `dev`. Aún se debe ejecutar en un entorno de desarrollo:
- `docker compose run --rm database-init`
- `docker compose run --rm backend npm test`
- `docker compose run --rm frontend npm run build`
- `docker compose run --rm frontend npm run lint`
- Prueba API con Administrador y Viewer, incluyendo aislamiento de negocio/plataforma y lotes parcialmente inválidos.

No ejecutar migraciones ni despliegues directamente en producción como parte de esta fase.
