# ADR-SI-001: Registro de páginas y capacidades por proveedor

- **Estado:** Aceptada
- **Fecha:** 2026-12-10
- **Módulo:** Social Intelligence

## Contexto

El módulo necesita registrar URLs de clientes y competidores para Facebook, Instagram y TikTok, iniciar historial desde una captura baseline y seguir páginas periódicamente. Las plataformas no ofrecen las mismas métricas ni los mismos permisos; una URL pública no equivale a una conexión autenticada.

## Decisiones

1. El registro de página es independiente de OAuth y de las cuentas sociales propias.
2. Toda página pertenece a un negocio y se clasifica como `client` o `competitor`.
3. Se admiten URLs de Facebook, Instagram y TikTok; la normalización elimina parámetros de tracking y convierte enlaces de contenido a la URL del perfil sólo cuando el perfil está explícito.
4. El alta masiva admite fallos parciales; cada URL produce su propio resultado y los duplicados son idempotentes.
5. Las páginas comienzan en `PendingValidation`. Sólo un adaptador autorizado podrá marcarlas activas para captura.
6. La frecuencia se configura por página, pero no inicia captura mientras la página no haya sido validada y exista proveedor.
7. Administrador puede registrar y gestionar; Viewer sólo consulta páginas dentro de los negocios y plataformas autorizados.
8. Las rutinas PostgreSQL son el único acceso de persistencia runtime. El repositorio invoca `usp_social_intelligence_page_manage`; la función valida actor y permisos.
9. Las integraciones se implementan como adaptadores independientes por plataforma. No se presume paridad de métricas.
10. No se implementará scraping como mecanismo primario ni se eludirán permisos, restricciones o controles de plataforma.
11. Cada dato futuro llevará procedencia, capacidad/permisos, momento de observación y estado de disponibilidad. Ausencia de dato no equivale a cero.

## Consecuencias

- Permite empezar el catálogo y clasificación sin bloquearse por aprobaciones OAuth/API.
- La captura histórica requiere un hito separado de resolución de perfiles y autorización.
- Las métricas disponibles para competidores pueden ser menores que las de páginas propias.
- El scheduler y los workers se incorporarán cuando exista un contrato de captura estable por proveedor.

## Capacidades oficiales confirmadas

- Facebook competitor pages: PPCA/PPMA approval is required for public data; Page Insights remain tied to the Page's ANALYZE task and are not treated as competitor data.
- Instagram competitor Business/Creator accounts: Business Discovery can return public profile data (including followers/media counts) and media counters from an authorized Instagram Business/Creator actor, subject to documented permissions and visibility limits.
- TikTok Display API is creator-authorized. Research API exposes public account/video data but is for qualified non-commercial research; it is not a valid provider for this commercial marketing product.
- The UI and data model must distinguish unsupported, unavailable and permission-required metrics from a measured zero.
