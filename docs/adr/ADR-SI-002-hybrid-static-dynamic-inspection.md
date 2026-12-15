# ADR-SI-002: Inspección híbrida estática y renderizada

- Estado: Aceptada para integración inicial
- Fecha: 2026-12-15
- Área: Social Intelligence

## Contexto

La inspección existente utiliza Crawlee con CheerioCrawler. Cheerio analiza el HTML recibido, pero no ejecuta JavaScript de la página. La prueba aislada de Chromium/Playwright confirmó que el navegador ejecuta JavaScript y que `page.content()` devuelve el DOM renderizado. Esa prueba local no demuestra que Facebook, Instagram o TikTok permitan acceder a sus páginas.

## Decisión

1. Mantener CheerioCrawler como primera opción por su menor consumo de recursos.
2. Agregar PlaywrightCrawler como segundo intento únicamente cuando la captura estática terminó correctamente, pero no expuso metadatos útiles.
3. No ejecutar el fallback cuando Cheerio indique omisión por robots.txt, error de red, URL no permitida u otro fallo.
4. Mantener `respectRobotsTxtFile: true` en ambos crawlers.
5. Utilizar un User-Agent identificable de JL Studio.
6. Restringir navegación y recursos del navegador a HTTPS y hosts sociales permitidos; validar DNS para reducir riesgo SSRF.
7. Limitar la ejecución a una solicitud concurrente, 35 segundos por solicitud, 1 MB de HTML y una espera breve de renderizado.
8. Mantener la captura periódica existente basada en `PublicSocialPageCaptureProvider`; este cambio afecta el endpoint manual de inspección, no el worker ni la persistencia de snapshots.
9. No inferir seguidores, publicaciones, likes o comentarios a partir del HTML si no están expuestos de forma verificable. Las métricas requieren APIs oficiales y permisos.

## Consecuencias

- El backend necesita Chromium y sus dependencias del sistema. La imagen de backend cambia a la imagen oficial de Playwright, con versión fijada.
- El contenedor usa el usuario no privilegiado `pwuser`.
- El tamaño de la imagen Docker aumenta y el consumo de memoria/CPU será superior durante una inspección dinámica.
- Las restricciones de robots y host se mantienen; Playwright no es un mecanismo para eludir controles de acceso.
- La inspección manual puede devolver estados `skipped`, `rejected`, `crawl_failed` o `captured`.

## Validación pendiente

La prueba local de Chromium está completada. La compilación de la nueva imagen, la suite backend y la prueba de inspección dentro del contenedor deben ejecutarse después de hacer pull en el servidor. No se considera validado en producción hasta completar esos pasos.
