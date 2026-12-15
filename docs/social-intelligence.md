# Social Intelligence — arquitectura y avance

**Estado:** comercios y registro manual de fanpages implementados en `dev`; panel de seguidores y últimas cinco publicaciones disponible como maqueta con datos ilustrativos.  
**Motor:** PostgreSQL 17.  
**Arquitectura:** Clean Architecture; persistencia mediante funciones PL/pgSQL invocadas exclusivamente por repositorios.

## Objetivo funcional

Administrar comercios y sus páginas de Facebook, Instagram y TikTok como un módulo independiente de los espacios de trabajo de AI Marketing Manager. El acceso es exclusivo para Administradores; los usuarios Viewer no pueden acceder a la interfaz ni a los endpoints del módulo. El registro de URLs es independiente de la conexión OAuth: una URL pública no demuestra propiedad, autorización ni acceso a insights.

## Nueva estructura: comercios y fanpages\n\n- `si_commerce`: grupos de páginas por comercio, vinculados al espacio de trabajo (`business`) de AI Marketing Manager. Incluye nombre, descripción, estado, auditoría y timestamps.\n- `si_commerce_page`: relación preparada para registrar múltiples URLs por comercio. Cada URL tiene una sola `social_platform_id` (Facebook, Instagram o TikTok), URL original/canónica, handle y estado.\n- Relación: `si_commerce 1:N si_commerce_page`; una fila de fanpage representa una URL y una plataforma.\n- Función `usp_social_intelligence_commerce_manage(p_accion, ...)`: `list`, `create`, `update`, `deactivate`. El alta exige Administrador; el listado respeta acceso al espacio de trabajo.\n- API: `GET/POST /api/social-intelligence/commerces`, `PATCH /api/social-intelligence/commerces/:commerceId`, `POST /api/social-intelligence/commerces/:commerceId/deactivate`.\n- Interfaz `/social-intelligence`: crear y listar comercios, mostrar número de fanpages y desactivar sin borrar.\n\n
## Registro manual de fanpages y panel de maqueta

- Formulario por comercio: nombre visible, URL libre y plataforma seleccionada (Facebook, Instagram o TikTok).
- El alta **no valida ni consulta** la URL, no resuelve el perfil, no realiza solicitudes HTTP y no activa el worker anterior.
- La URL se almacena tal como fue ingresada en `si_commerce_page.submitted_url`; la plataforma se guarda por `social_platform_id`.
- Función de persistencia: `usp_social_intelligence_commerce_page_manage(p_accion, ...)`, acciones `register` y `list`.
- API: `POST /api/social-intelligence/commerces/:commerceId/pages` y `GET /api/social-intelligence/commerces/:commerceId/pages`.
- La vista muestra el listado de URLs y una maqueta de seguidores y últimas cinco publicaciones.
- Los contadores y publicaciones del panel están marcados como **datos ilustrativos**. No son métricas reales ni se guardan como observaciones.

## Funcionalidad anterior conservada en base de datos\n\nEl registro anterior `si_tracked_page` y su función permanecen en el esquema para no borrar información ni romper dependencias. La interfaz actual deja de utilizarlos como flujo principal y comienza con comercios. Los comercios antiguos conservan su `business_id`; los nuevos son independientes.\n\n## Implementado anteriormente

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
- Worker periódico integrado al backend (cada 5 minutos; procesa hasta 10 páginas por ciclo) para leer metadatos públicos Open Graph/HTML, con timeout, límite de respuesta, allowlist de dominios y sin seguir redirecciones externas.
- Histórico `si_page_snapshot` y consulta autenticada `GET /api/social-intelligence/pages/{pageId}/snapshots` (últimos 100 registros).
- Estados de captura: `available`, `access_required`, `unavailable` y `unsupported`; el estado de página se actualiza según el resultado.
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

## Matriz real de capacidades de plataforma (verificada en documentación oficial, diciembre 2026)

### Facebook

- Para páginas propias, la lectura de contenido depende de los permisos concedidos, el Page Access Token y las tareas asignadas al usuario.
- Para páginas públicas de terceros, Meta documenta Page Public Content Access (PPCA) y Page Public Metadata Access (PPMA) como features de aprobación para leer datos públicos. La disponibilidad no se presume por tener un token OAuth.
- La lectura de publicaciones públicas puede requerir PPCA. Los Page Insights privados requieren que el usuario pueda ejecutar la tarea `ANALYZE` sobre la página; no deben prometerse para competidores.
- Page Insights tiene límites de disponibilidad y retención; algunas métricas se deprecian y no todas se actualizan en tiempo real.

### Instagram

- Meta Business Discovery permite consultar perfiles públicos de tipo Business o Creator de terceros desde un Instagram Business/Creator que actúe como cuenta consultante.
- Los campos de perfil incluyen seguidores y cantidad de publicaciones; la expansión `media` puede devolver contadores de likes y comentarios en los medios compatibles.
- Requiere Instagram API with Facebook Login y permisos `instagram_basic`, `instagram_manage_insights` y `pages_read_engagement`; si el rol de Page fue concedido vía Business Manager, Meta puede requerir además `ads_management` o `ads_read`.
- Los perfiles personales, cuentas restringidas/age-gated o datos no expuestos por el endpoint no se tratarán como disponibles.
- Insights privados de una cuenta competidora no se pueden inferir a partir de Business Discovery.

### TikTok

- Display API requiere que el creador autorice la aplicación y permite leer información básica del perfil y videos autorizados; no se debe asumir que expone seguidores o métricas de cualquier competidor.
- Research API sí documenta follower_count y métricas de videos/comentarios, pero sus herramientas están destinadas a investigadores cualificados y proyectos no comerciales. La documentación oficial excluye expresamente a creadores, anunciantes y usuarios comerciales como elegibles.
- Por tanto, el módulo no usará Research API para una plataforma comercial de marketing. Para competidores TikTok, cualquier proveedor externo debe pasar evaluación contractual, legal, de privacidad, licencia y estabilidad antes de integrarse.

### Implicación para el producto

El registro y seguimiento de URLs funciona para las tres plataformas, pero la captura efectiva será por capacidades:
- Facebook: competidores públicos sólo después de aprobación PPCA/PPMA.
- Instagram: competidores Business/Creator mediante Business Discovery, cuando haya una cuenta consultante autorizada.
- TikTok: inicialmente cuentas que autoricen Display API; el seguimiento competitivo de perfiles ajenos queda bloqueado hasta encontrar una fuente comercial permitida.

No se mostrarán métricas como cero cuando el dato esté restringido: se registrará `unavailable`, `permission_required` o `unsupported` con su causa.

### Referencias oficiales

- Meta Page: https://developers.facebook.com/docs/graph-api/reference/page/
- Meta Page posts: https://developers.facebook.com/docs/graph-api/reference/page-post/
- Meta Page Insights: https://developers.facebook.com/docs/graph-api/reference/page/insights/
- Meta Instagram Business Discovery: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery
- TikTok Display API: https://developers.tiktok.com/docs/en/display-api-overview
- TikTok Research API eligibility: https://developers.tiktok.com/products/research-api/
- TikTok Research API FAQ: https://developers.tiktok.com/docs/en/research-api-faq/

## Alcance exacto de esta versión

La captura automática actual sólo guarda metadatos públicos de perfil (título, descripción, imagen y URL canónica) cuando la página los entrega en HTML. **No captura todavía seguidores, publicaciones, likes ni comentarios**: esos campos quedan explícitamente como no expuestos y no se convierten en cero. Tampoco usa Playwright, sesiones, cookies, APIs oficiales ni servicios externos de scraping. Instagram y TikTok pueden responder con páginas de acceso requerido o contenido no disponible; esos casos quedan registrados con su causa.

## Próximas entregas

1. Adaptadores por plataforma capaces de extraer publicaciones y contadores visibles sin eludir controles, con fixtures y pruebas por variante de página.
2. Baseline histórico de seguidores, publicaciones, likes y comentarios sólo cuando el origen los exponga de forma verificable.
3. Dashboard de evolución y comparativas cliente/competidor.
4. Worker desacoplado con cola y política de reintentos para escalar a varias réplicas.

## Despliegue y validación

La migración conserva las filas existentes: permite `business_id` nulo en `si_commerce` para los nuevos registros, sin borrar los comercios vinculados previamente. El CRUD independiente utiliza `usp_social_intelligence_commerce_manage` y las fanpages `usp_social_intelligence_commerce_page_manage`. La interfaz utiliza el CRUD de comercios y el registro manual de URLs en `si_commerce_page`. El panel de métricas sigue siendo una maqueta; no hay captura real de seguidores ni publicaciones. `database-init` aplica la estructura, las funciones y los permisos al iniciar el stack.

## Validación pendiente de entorno

Los cambios están versionados en GitHub sobre `dev`. Aún se debe ejecutar en un entorno de desarrollo:
- `docker compose run --rm database-init`
- `docker compose run --rm backend npm test`
- `docker compose run --rm frontend npm run build`
- `docker compose run --rm frontend npm run lint`
- Prueba API con Administrador y Viewer, incluyendo aislamiento de negocio/plataforma y lotes parcialmente inválidos.

No ejecutar migraciones ni despliegues directamente en producción como parte de esta fase.


## Fase Crawlee: inspección inicial de HTML

- Dependencia incorporada: `crawlee@^4.0.1` (Apache-2.0). Crawlee 4 requiere Node.js 22.15 o superior; la imagen del backend usa Node 22 Alpine.
- Se utiliza inicialmente `CheerioCrawler`: realiza HTTP y parsea HTML sin ejecutar JavaScript. Esta fase permite inspeccionar HTML inicial y metadatos; no promete obtener datos que se carguen sólo después de ejecutar JavaScript.
- Endpoint Admin: `POST /api/social-intelligence/commerces/:commerceId/pages/:pageId/inspect`. Sólo inspecciona una URL ya registrada y perteneciente al comercio solicitado.
- Se devuelve una vista previa de hasta 50 KB del HTML, tamaño total limitado a 1 MB y metadatos Open Graph/Twitter/canonical. El HTML no se persiste en PostgreSQL en esta fase.
- Respeta robots.txt, limita la inspección a una solicitud, concurrencia 1, sin reintentos y con timeout.
- Se valida HTTPS, allowlist de dominios sociales y resolución DNS pública antes de iniciar la inspección. Se comprueba también que la URL final siga en la allowlist.
- No se ejecuta JavaScript, no se inicia sesión, no se resuelven CAPTCHAs ni se evaden controles de acceso.
- Próximo paso después de observar respuestas reales: comparar HTML por plataforma, identificar campos repetibles y recién entonces diseñar columnas y Stored Procedures de extracción/histórico. No almacenar HTML completo ni definir aún un esquema de métricas basado en datos supuestos.
"
- El primer inspector usa `CheerioCrawler` de Crawlee v4 y ejecuta la petición con `followRedirect: false`; las redirecciones no se siguen automáticamente.
