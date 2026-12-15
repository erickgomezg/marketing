# ADR-SI-003: Inspección exclusiva de fanpages públicas

- Estado: Aceptada
- Fecha: 2026-12-15
- Área: Social Intelligence

## Contexto

Social Intelligence necesita permitir la inspección manual del HTML de fanpages sociales. El alcance se limita a Facebook, Instagram y TikTok; no se inspeccionan sitios web generales ni contenido que requiera autenticación.

## Decisión

1. Mantener una lista cerrada de hosts oficiales admitidos para las tres plataformas.
2. Inspeccionar únicamente páginas accesibles públicamente sin iniciar sesión.
3. Mantener HTTPS, validación DNS contra destinos no públicos, restricciones de host para redirecciones y recursos, límites de tamaño/tiempo y `respectRobotsTxtFile: true`.
4. Detectar señales claras de muro de autenticación (rutas de login, mensajes de inicio de sesión y formularios de contraseña). En esos casos devolver `status: login_required` sin exponer ni presentar el HTML del muro como si fuera la fanpage.
5. No automatizar inicios de sesión, usar cookies de usuario, resolver CAPTCHA ni intentar superar controles de acceso.
6. Conservar la inspección híbrida: Cheerio primero y Playwright solo si la captura estática fue permitida y no produjo metadatos útiles.
7. No cambiar el worker periódico ni la persistencia de snapshots. La inspección manual sigue protegida por autenticación y rol Administrador.
8. La interfaz debe explicar el alcance público y distinguir una página que requiere login de una captura exitosa.

## Consecuencias

- Algunas páginas públicas pueden no ser inspeccionables por restricciones de robots, bloqueos de plataforma, limitaciones geográficas o detección automatizada. Esos resultados se informan sin intentar eludirlos.
- La detección de muros de login usa señales heurísticas; no garantiza identificar todos los cambios de interfaz de las plataformas.
- El HTML visible es una vista previa limitada a 50 KB, con un máximo de 1 MB para el documento recibido.

## Validación

Las pruebas unitarias deben cubrir rutas de autenticación, formularios de contraseña y contenido público normal. La validación real contra las plataformas queda sujeta a que permitan la consulta pública en el momento de la inspección.
