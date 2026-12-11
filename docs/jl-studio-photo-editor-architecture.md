# JL Studio Photo Editor — Arquitectura y prueba de concepto

**Estado:** arquitectura aprobada y POC frontend local implementada; pendiente validación manual y decisión de motor para la siguiente iteración.  
**Alcance:** aplicación independiente y reutilizable para productos de JL Studio. Photobook será un consumidor, no el propietario del editor.  
**Entorno:** rama `dev`; no desplegar ni conectar con producción.

## 1. Decisiones arquitectónicas

1. **Arquitectura híbrida:** JL Studio mantiene la experiencia, los contratos, el dominio de edición, la persistencia y la seguridad. Motores open source se incorporan detrás de adaptadores reemplazables.
2. **Producto independiente:** el editor tiene módulo, ruta y límites propios. No importa componentes internos de Photobook ni conoce sus sesiones.
3. **Integración por contrato:** cada producto consumidor entrega una referencia de origen autorizada y recibe un resultado/version ID. El editor no debe aceptar permisos implícitos desde un ID de fotografía.
4. **Original inmutable:** nunca se sobrescribe el archivo fuente. Cada exportación genera una nueva versión derivada.
5. **Edición no destructiva:** guardar proyecto significa guardar operaciones/estado editable; exportar significa producir un archivo rasterizado. Son operaciones distintas.
6. **Presets como capacidad de primera clase:** los presets son recursos independientes y reutilizables, no simples filtros ni ajustes guardados dentro de una fotografía. Se pueden aplicar, previsualizar, crear desde una edición, guardar, versionar, duplicar, organizar, compartir y archivar.
7. **Clean Architecture:** Domain y Application no dependen de Filerobot, Fabric, Canvas ni MinIO. Los adaptadores viven en Infrastructure o en el frontend como drivers.
8. **Persistencia PostgreSQL:** el acceso de aplicación a datos se realizará exclusivamente mediante Stored Procedures agrupados por entidad y parámetro `p_accion`. Ninguna consulta SQL en controladores o casos de uso.
9. **Seguridad:** JWT de usuario y RBAC Admin/Viewer para la herramienta. La autorización sobre la imagen fuente, el preset y el destino de la versión se valida en backend; nunca se confía en IDs enviados por el navegador.
10. **Almacenamiento:** originales, previews, miniaturas y versiones exportadas en almacenamiento privado compatible con S3/MinIO. Credenciales nunca llegan al browser; descargas mediante endpoint autorizado o URL firmada de vida corta.
11. **Independencia de Photobook:** no se cambia el esquema, las rutas, los permisos, el bucket ni el flujo existente de Photobook durante esta fase.

## 2. Arquitectura lógica

```text
JL Studio products
  ├── Photobook
  ├── Marketing assets
  └── Future studio tools
          │
          ▼
JL Studio Photo Editor (independent application/module)
  ├── Presentation: workspace, panels, preset browser, toolbar
  ├── Application: open source, apply/save preset, edit, save project, export
  ├── Domain: EditProject, EditOperation, Preset, PresetVersion, AssetVersion
  └── Editor Engine Port
        ├── Filerobot adapter (candidate: crop, adjustments, filters, annotations)
        ├── Custom Canvas/Konva adapter (custom tools and compositing)
        └── Future engine adapters
          │
          ▼
Backend API (JWT + RBAC)
  ├── Application use cases
  ├── Domain policies and ports
  └── Infrastructure adapters
        ├── PostgreSQL Stored Procedures
        ├── Private MinIO/S3 storage
        └── Image processing worker (future, for heavy exports)
```

### Límites y responsabilidades

| Componente | Responsabilidad |
|---|---|
| Presentation | UI propia JL Studio, Bootstrap 5, responsive, accesibilidad y biblioteca de presets |
| Application | Casos de uso y orquestación; no conoce SDKs ni SQL |
| Domain | Proyecto, operaciones, presets, versiones y validación de reglas |
| Editor Engine Port | Contrato neutral para cargar, transformar, serializar y exportar |
| Preset Service | Validar esquema, aplicar parámetros, crear y versionar presets, resolver compatibilidad |
| Engine adapters | Traducción del contrato a Filerobot/Canvas/Konva u otro motor |
| API | Autenticación, autorización, validación y límites de archivos |
| PostgreSQL | Metadatos y estado mediante Stored Procedures |
| MinIO | Objetos privados; originales, miniaturas y derivados separados |

## 3. Presets: diseño funcional y de dominio

### Experiencia de usuario

La biblioteca de presets tendrá categorías y filtros para facilitar la selección:

- **Mis presets:** creados por el usuario.
- **JL Studio:** presets oficiales compartidos por administradores.
- **Del proyecto/equipo:** presets compartidos dentro del ámbito autorizado.
- **Favoritos:** accesos rápidos personales.
- **Recientes:** últimos presets aplicados.

Cada preset tendrá una miniatura de referencia, nombre, descripción, categoría, autor, fecha/versión y compatibilidad. La miniatura sirve para descubrir el estilo; no debe confundirse con la receta editable.

Flujo esperado:
1. Seleccionar una fotografía y abrir la biblioteca.
2. Previsualizar el preset sin alterar la edición actual.
3. Aplicarlo de forma no destructiva.
4. Ajustar manualmente los parámetros resultantes.
5. Guardar la edición como proyecto o crear un preset nuevo desde los ajustes actuales.
6. Elegir visibilidad y ámbito de uso antes de guardar.

### Tipos de preset

- **Color y tono:** exposición, brillo, contraste, luces, sombras, blancos, negros, saturación, vibrance y temperatura, según soporte del motor.
- **Looks creativos:** estilos cálidos, fríos, vintage, cinematográficos, blanco y negro, etc.
- **Efectos:** viñeta, grano, desenfoque y otros efectos que el motor soporte.
- **Composición/plantilla (fase posterior):** presets que incluyan capas, textos, tipografía, posiciones, máscaras o elementos gráficos. Se mantendrán separados de los presets fotográficos simples.

### Modelo de dominio

- `Preset`: id, name, description, category, ownerUserId, scope, visibility, status, currentVersionId, createdAt, updatedAt.
- `PresetVersion`: id, presetId, versionNumber, schemaVersion, engineAdapter, engineVersion, parameters, createdAt, createdBy.
- `PresetFavorite`: userId, presetId, createdAt.
- `PresetAsset`: presetId, previewObjectKey, previewMime, previewChecksum (la miniatura es opcional y nunca reemplaza los parámetros).

Ámbitos propuestos:
- `private`: sólo propietario.
- `team`: miembros autorizados del equipo/organización.
- `studio`: catálogo oficial JL Studio administrado por Admin.

### Reglas de aplicación y compatibilidad

- Aplicar un preset crea una operación dentro del proyecto; no modifica el preset ni el original.
- La edición manual posterior no modifica el preset de origen.
- Guardar como preset crea uno nuevo o una nueva versión explícita; nunca muta silenciosamente una versión publicada.
- Las versiones de preset son inmutables. Un preset nuevo puede derivarse de uno existente, registrando su origen.
- Los parámetros se guardan en un esquema neutral y versionado. Si un adaptador necesita datos propios, se guardan en un payload separado identificado por motor y versión.
- Al aplicar un preset incompatible, el sistema debe informar qué operaciones no puede traducir; no debe descartar silenciosamente parámetros.
- Un preset puede definir una lista de operaciones soportadas, valores y límites. El backend valida el esquema y los rangos.
- La miniatura se genera a partir de una imagen de muestra autorizada o una imagen de catálogo; no almacenar fotografías privadas de clientes como previews globales.
- La aplicación masiva a varias fotos será una capacidad posterior y deberá ofrecer previsualización y confirmación antes de exportar.

## 4. Evaluación del motor open source

### Candidato inicial: Filerobot Image Editor

- Licencia MIT.
- Componente React; el proyecto actual usa React 18.3.1.
- La rama 4.9.1 documenta compatibilidad React 18 con `react-konva` 18.x y `styled-components` >=5.3.5.
- Herramientas documentadas: crop, resize, rotate/flip, ajustes, filtros, anotaciones/dibujo, watermark, undo/redo y estado de diseño experimental.
- La API `onSave(imageData, designState)` permite separar exportación de estado de edición.
- Riesgo/limitación: no equivale a Photoshop completo; la gestión avanzada de capas, máscaras, selección compleja, composición y retoque profesional requiere módulos propios u otro motor.
- Decisión: adoptarlo como primer adaptador a validar en una fase técnica separada; no acoplar dominio ni persistencia a su modelo interno. Debemos comprobar que los controles que usemos permitan exportar/serializar de forma estable los parámetros que componen los presets.

### Referencias evaluadas

- Filerobot Image Editor: https://github.com/scaleflex/filerobot-image-editor
- miniPaint: https://github.com/viliusle/miniPaint — referencia de UX/capacidades de capas; su UI standalone no es React-native.
- Fabric.js: https://github.com/fabricjs/fabric.js — alternativa de bajo nivel para composición de objetos y herramientas propias.
- Editx: https://github.com/amrelbialy/editx — candidato de observación; validar madurez y compatibilidad antes de adoptarlo.

## 5. Contratos de dominio propuestos

- `AssetReference`: producto propietario, identificador del recurso, versión origen y autorización contextual.
- `EditProject`: id, asset reference, engine-independent document state, schema version, created/updated timestamps.
- `EditOperation`: operación normalizada, parámetros validados, orden y versión de herramienta.
- `Preset`: identidad estable, propietario, ámbito, visibilidad, categoría y versión vigente.
- `PresetVersion`: versión inmutable con esquema de parámetros, versión de esquema, adaptador y compatibilidad del motor.
- `AssetVersion`: id, project id, object key, MIME, dimensions, checksum, created by, created at.
- `EditorEnginePort`: `load(source)`, `apply(operation)`, `undo()`, `redo()`, `serialize()`, `export(options)`, `dispose()`.
- `PresetCompatibilityPort`: valida y traduce parámetros de preset al adaptador activo, devolviendo incompatibilidades explícitas.

El estado del motor open source puede conservarse como payload de adaptador versionado, pero el dominio debe conservar también metadatos neutrales y la versión del esquema para migraciones futuras.

## 6. Persistencia propuesta (no implementada)

Funciones PostgreSQL, agrupadas por entidad y con `p_accion`:

- `usp_photo_editor_project(p_accion, ...)`: create, get, update_state, list, archive.
- `usp_photo_editor_operation(p_accion, ...)`: append, list, remove, reorder.
- `usp_photo_editor_asset_version(p_accion, ...)`: create, get, list, mark_failed, archive.
- `usp_photo_editor_preset(p_accion, ...)`: create, get, list, update_metadata, publish, archive, duplicate.
- `usp_photo_editor_preset_version(p_accion, ...)`: create_version, get, list, set_current.
- `usp_photo_editor_preset_favorite(p_accion, ...)`: add, remove, list.

Los Stored Procedures deben validar autorización/propiedad cuando aplique y devolver errores de dominio claros. Los permisos de equipo/organización se validarán además en el caso de uso.

La creación de una versión de asset debe registrar estado `pending`, subir el objeto, y confirmar `ready`; ante error, reconciliar estado y objeto huérfano. No se debe marcar como lista una versión cuyo objeto no se haya verificado.

No se crea ninguna migración ni Stored Procedure en esta POC.

## 7. Seguridad y almacenamiento

- JWT obligatorio en API privada; Admin administra y publica presets oficiales; Viewer sólo consulta/aplica presets visibles y recursos que ya tenga autorizados. Las capacidades exactas deben alinearse con el RBAC vigente.
- Revalidar el permiso de origen, preset y destino en cada operación; no confiar en un `assetId`, `projectId` o `presetId` aislado.
- Validar MIME real, extensión, firma, dimensiones y tamaño. Límites configurables por producto y tipo de exportación.
- Desactivar SVG/HTML como entrada en la primera versión para reducir superficie de ataque.
- MinIO privado con service account de mínimo privilegio; no reutilizar credenciales root.
- Nombres de objetos aleatorios, sin nombre original ni datos personales.
- Antivirus/validación adicional y límites de memoria para procesamiento pesado antes de producción.
- URLs firmadas de corta duración; no registrar tokens ni URLs completas.
- La POC actual sólo usa archivos locales del navegador y no sube datos ni guarda proyectos.

## 8. Prueba de concepto 0.1

Ruta interna: `/photo-editor` (requiere sesión de usuario Administrador por el guard de rol actual).

Incluye:
- Abrir JPG, PNG y WebP localmente.
- Vista previa en Canvas.
- Brillo, contraste y saturación.
- Rotación en pasos de 90 grados y volteo horizontal.
- Restablecer ajustes.
- Exportar PNG a descarga local.
- Diseño responsive con panel de herramientas, área de trabajo e inspector.

No incluye:
- Persistencia, API, Stored Procedures, MinIO ni conexión con Photobook.
- Presets persistentes (biblioteca, crear/editar/publicar/compartir), aunque la estructura de dominio ya está definida.
- Capas, máscaras, pinceles, clonado, selección avanzada ni historial persistente.
- Garantía de calidad profesional para archivos RAW, CMYK o imágenes gigantes.

La POC usa un motor Canvas temporal para probar la experiencia y el límite del módulo. No constituye la decisión de motor de producción. Filerobot se valida como adaptador en la siguiente iteración; herramientas avanzadas se construirán detrás del mismo contrato.

## 9. Fases siguientes

1. **Validación POC 0.1:** abrir, ajustar, rotar, voltear, restablecer, exportar y probar responsive.
2. **Spike Filerobot:** integrar versión estable fijada, resolver dependencias React 18, medir bundle, probar CORS, memoria, save callback, serialización y compatibilidad de presets.
3. **Dominio y API:** contratos, casos de uso, JWT/RBAC y Stored Procedures con pruebas aisladas.
4. **Presets v1:** biblioteca, categorías, búsqueda, favoritos, previsualización, aplicar, crear desde edición, guardar y versionar; comenzar con presets fotográficos de color/tono.
5. **Proyectos no destructivos:** guardar estado, operaciones, versiones y recuperación.
6. **Herramientas propias:** capas, texto, máscaras, pinceles, clonado y composición según resultados de evaluación.
7. **Integración Photobook:** botón/acción que abre el editor con referencia autorizada y devuelve una nueva versión; sin modificar el original ni el portal público.
8. **Hardening y producción:** límites, procesamiento asíncrono, observabilidad, pruebas de seguridad, rendimiento y plan de rollback.

## 10. Criterios de aceptación antes de integrar

- El original permanece idéntico tras editar/exportar.
- Dos proyectos pueden editar el mismo original sin pisarse.
- El proyecto puede reabrirse con la misma versión de motor o una migración explícita de estado.
- Un preset aplicado se puede ajustar sin cambiar el preset guardado.
- Una versión de preset es inmutable y puede volver a aplicarse de forma reproducible.
- La incompatibilidad entre preset y motor se comunica sin pérdida silenciosa de parámetros.
- Los exports se asocian a una versión y checksum.
- Admin/Viewer se aplica también en backend.
- Ninguna ruta de aplicación ejecuta SQL directo.
- El módulo puede ser consumido por Photobook sin importar componentes ni tablas internas de Photobook.
- No se despliega hasta completar pruebas y autorización expresa.

## 11. Estado y decisiones

- Arquitectura híbrida aprobada.
- Alcance independiente/reutilizable aprobado.
- Presets incorporados como capacidad de primera clase en el diseño.
- POC frontend 0.1 implementada en `dev`; requiere validación local.
- No se añadieron dependencias externas en esta POC.
- No se crearon tablas, Stored Procedures ni endpoints.
- No se modificó Photobook.
- No se desplegó ni se ejecutó ninguna operación en producción.


## 12. Iteración 0.2 — biblioteca inicial de presets

**Estado:** implementada en frontend sobre `dev`; pendiente validación de CI y prueba funcional antes de autorizar producción.

Incluye:
- Biblioteca con ocho presets fotográficos iniciales: Natural, Golden Warm, Soft Portrait, Cinematic, Vivid, Matte, Black & White y Fade.
- Búsqueda por nombre/descripción y filtros por categoría.
- Aplicación de presets sobre brillo, contraste y saturación mediante un esquema neutral `schemaVersion: 1`.
- Aplicar un preset reemplaza los tres parámetros soportados, pero el usuario puede seguir ajustándolos sin alterar el preset original.
- Guardar un preset personalizado con nombre y descripción.
- Eliminar presets personalizados guardados localmente.
- Validación de esquema y límites de parámetros entre 0 y 200.
- Persistencia provisional mediante `localStorage` del navegador.

**Limitaciones explícitas de esta iteración:**
- Los presets personalizados son privados del navegador/perfil local; no se sincronizan entre dispositivos ni usuarios.
- No hay todavía API, PostgreSQL, Stored Procedures, favoritos sincronizados, permisos de equipo ni catálogo oficial administrado.
- Las miniaturas son muestras gráficas de estilo, no una simulación exacta del resultado aplicado a la fotografía.
- Los ocho presets iniciales son recetas de los tres parámetros que el Canvas actual soporta; no incluyen temperatura, exposición, luces, sombras, curvas ni efectos avanzados.
- No se integra Filerobot en esta iteración. Se conserva el motor Canvas validado mientras se realiza el spike de compatibilidad por separado.

La persistencia local es una etapa de experiencia de usuario y no debe presentarse como la biblioteca multiusuario de producción definida en el modelo de dominio. La siguiente fase de backend deberá implementar autorización JWT/RBAC y Stored Procedures por entidad antes de habilitar ámbitos `team` o `studio`.


## 13. Alcance de producto: editor fotográfico separado del editor de video

El producto que se desarrolla en este módulo es exclusivamente un **editor de imágenes estáticas**. No se incorporarán controles ni conceptos de reproducción de video durante estas fases.

Quedan fuera de este alcance: reproducción, clips, pistas de audio/video, sincronización temporal, transiciones de video, render de secuencias y exportación de películas. El editor de video será un producto/módulo independiente, con su propio análisis de requisitos y arquitectura cuando el editor fotográfico esté terminado.

La interfaz fotográfica puede adoptar patrones profesionales de aplicaciones creativas (panel de herramientas, lienzo, inspector, capas estáticas, máscaras, historial y biblioteca de presets), pero no una timeline de reproducción.

## 14. Plan de ejecución del editor fotográfico hasta el hito 2

### Hito 1 — Workspace fotográfico profesional
- Rediseñar el espacio de trabajo sin alterar la ruta ni los permisos actuales.
- Mantener un lienzo central y paneles contextuales de herramientas e inspector.
- Añadir controles de zoom/ajuste al área visible y visualización de dimensiones.
- Añadir comparación antes/después sin modificar el archivo fuente.
- Mejorar estados vacíos, carga, errores, accesibilidad y responsive.
- Mantener el motor Canvas actual mientras se valida un adaptador alternativo; no añadir una dependencia de edición sin spike reproducible.

### Hito 2 — Edición fotográfica no destructiva en cliente
- Historial de acciones con undo/redo y límites de memoria explícitos.
- Modelo neutral de operaciones para ajustes y transformaciones.
- Capas estáticas iniciales con selección, visibilidad y orden, sólo cuando exista un modelo real de composición; no simular capas si el motor no las soporta.
- Exportación con validación de dimensiones, MIME y errores.
- Pruebas de regresión para conservar el original, orden de transformaciones, exportación y presets.
- Documentar qué funciones continúan siendo POC local y cuáles quedan listas para conectarse a API.

### Puerta de calidad antes de despliegue
No se autoriza despliegue por el mero hecho de que el bundle compile. Se requiere:
1. Build limpio de frontend y lint sin errores atribuibles al módulo.
2. Pruebas automatizadas de operaciones, historial, presets y exportación.
3. Validación manual en escritorio y móvil con JPG, PNG y WebP.
4. Verificar que abrir/cambiar/cerrar imágenes libera object URLs y no deja estado anterior.
5. Confirmar que exportar nunca modifica el archivo original.
6. Revisión del diff para asegurar que no se tocaron Photobook, autenticación, configuración Docker/MinIO ni otros módulos ajenos.
7. Validación visual en entorno de preview aislado.

**Regla:** si un criterio crítico falla o no puede verificarse, el estado es pendiente y no se recomienda desplegar.


### Avance implementado en el hito 1/2 — pendiente de validación
- Se incorporó historial local de edición con deshacer/rehacer, limitado a 51 estados para acotar memoria.
- El historial registra ajustes, presets y transformaciones (rotación y volteo); al abrir una imagen nueva se reinicia para no mezclar documentos.
- Se incorporó comparación alternable entre la imagen original y la vista editada. La comparación no altera el original ni la exportación.
- Se añadieron controles de zoom (acercar, alejar, 100 % y ajustar al espacio disponible), con recálculo al cambiar el tamaño del área de trabajo y dimensiones visuales basadas en la orientación de la imagen.
- Se corrigió el cálculo del índice del historial al truncar estados y al crear una edición después de deshacer; cada snapshot conserva una copia independiente de los ajustes.
- Se reforzó el ciclo de vida de las imágenes: los eventos de carga obsoletos no pueden reemplazar el documento activo, los object URLs se liberan al cambiar/desmontar y la descarga revoca su URL después de iniciar la descarga.
- Se añadió una comprobación defensiva del contexto 2D antes de dibujar.
- Se extrajeron las funciones puras de estado/historial y normalización de presets a `photoEditorModel.js`; se agregaron pruebas con `node:test` para ramificación tras undo, límite de historial, copia de snapshots y rangos de presets. Comando: `npm run test:unit` desde `frontend/`.
- Se incorporó un modelo neutral y determinista de operaciones (`set-adjustment`, `rotate`, `flip-horizontal`, `apply-preset`, `reset`) que permite reproducir secuencias de edición sin depender de React o Canvas; se añadieron pruebas para orden/reproducción determinista de operaciones, reset y rechazo de operaciones/valores no soportados.
- Los gestos continuos de los sliders ahora generan una sola entrada de historial al terminar el gesto, en lugar de consumir múltiples estados durante cada movimiento; la vista previa sigue actualizándose en tiempo real y se soporta teclado.
- Se mantiene Canvas como motor temporal; no se agregó dependencia ni se conectó el editor a Photobook.
- **Estado de calidad:** zoom, helpers puros, modelo de operaciones y pruebas están publicados en `dev` (commits `bb97e9c`, `4e7d975`, `e6a2d81`, `57509e9`, `a74a2f3`, `493a84e`, `0048ef4`, `18793a3`, `5e510ac`, `cbfefb5`, `291cb1f`). Se ejecutaron localmente las nueve pruebas del modelo puro en un entorno Node aislado: 9/9 aprobadas. Esta ejecución valida el modelo copiado desde el contenido de `dev`, pero no sustituye correr `npm run test:unit` en el checkout completo. Build, lint y validación visual/manual siguen pendientes. No recomendar despliegue hasta ejecutar la puerta de calidad descrita arriba.


### Hardening de exportación y zoom — siguiente iteración del hito 2

- Se extrajeron helpers puros para calcular las dimensiones de salida según la rotación (0°, 90°, 180° y 270°) y validar que el resultado de exportación sea un Blob no vacío con MIME image/png.
- Antes de exportar, el componente comprueba que el canvas tenga dimensiones positivas y coincida con las dimensiones esperadas del documento y su rotación.
- La exportación maneja la ausencia de canvas.toBlob, errores síncronos, Blob nulo/vacío o MIME inesperado y fallos al iniciar la descarga; en esos casos informa al usuario y no presenta el archivo como exportado.
- El zoom mínimo se redujo a 1 % para permitir ajustar fotografías de dimensiones grandes con mayor precisión.
- Se añadieron pruebas unitarias para dimensiones con rotación y validación de Blob PNG.
- **Validación pendiente:** ejecutar npm run test:unit, build, lint y pruebas manuales en el checkout completo. La lógica pura añadida aún debe validarse en el entorno real del frontend; no autoriza despliegue por sí sola.


### Hardening de carga de imágenes — iteración 0.2.1

- Se valida que el archivo exista, tenga tamaño mayor que cero y use exactamente uno de los formatos admitidos: JPEG, PNG o WebP.
- El control de selección se limpia al iniciar cada intento, permitiendo volver a elegir el mismo archivo sin tener que seleccionar otro primero.
- La creación del object URL se maneja con control de errores; si falla, el documento activo no se reemplaza.
- Se agregaron pruebas unitarias para archivos válidos, ausentes, vacíos y MIME no soportados.
- Esta validación de tipo MIME es una defensa de interfaz, no una verificación criptográfica del contenido. La decodificación del navegador continúa siendo necesaria y la validación de firma/tamaño real debe reforzarse en cualquier futura carga al backend.


### Ciclo de vida de decodificación — iteración 0.2.2

- La decodificación de la imagen solicita modo asíncrono para evitar trabajo síncrono innecesario durante la carga.
- Antes de aceptar la imagen en el estado del editor se validan dimensiones positivas y enteros seguros.
- Si el navegador no puede decodificar el archivo o devuelve dimensiones inválidas, se limpia la referencia al object URL; el efecto de ciclo de vida lo revoca y se limpia el nombre del documento fallido.
- Se agregaron pruebas unitarias para dimensiones decodificadas válidas e inválidas.
- No se impone un límite arbitrario de megapíxeles ni se reduce la resolución original; la exportación conserva las dimensiones fuente. El consumo de memoria de imágenes de gran formato sigue requiriendo validación manual en navegadores/dispositivos objetivo.


### Renderizado defensivo del Canvas — iteración 0.2.3

- El renderizado calcula las dimensiones de salida con el mismo helper validado por exportación, incluyendo rotaciones de 90° y 270°.
- Se comprueba que el navegador haya aceptado las dimensiones solicitadas para el Canvas y que el contexto 2D esté disponible.
- Las operaciones de transformación y dibujo quedan protegidas ante excepciones del navegador; la restauración del contexto se intenta siempre que se haya guardado correctamente.
- El estado del lienzo sólo se marca como listo después de completar el dibujo. La exportación permanece deshabilitada mientras el lienzo no esté listo o si el renderizado falla.
- Si el navegador no puede procesar la imagen por límites de memoria o del Canvas, se informa al usuario y se conserva el archivo original local sin alterarlo.
- No se introduce un límite arbitrario de megapíxeles ni se reduce la resolución de salida.
- **Validación pendiente:** pruebas unitarias, build, lint y pruebas manuales con imágenes grandes y rotaciones. Esta mejora no autoriza por sí sola el despliegue.

## 14. Iteración 0.3 — revelado tonal y color RGB

**Estado:** implementado en frontend sobre `dev`; pendiente ejecución de pruebas, revisión de rendimiento y validación manual antes de despliegue.

Incluye:
- Motor neutral de tablas LUT para niveles de entrada/salida y gamma.
- Curvas independientes para RGB maestro, rojo, verde y azul, con cinco puntos de control editables por canal.
- Histograma de luminancia calculado desde los píxeles de la imagen.
- Procesamiento de píxeles en Canvas después de los ajustes globales existentes.
- Integración de los parámetros de color en los snapshots del historial cuando se registra una operación.
- Controles de revelado agrupados y colapsables para no saturar el espacio de trabajo.

Decisiones y límites:
- El original local permanece inmutable; la operación se aplica sobre el lienzo de salida.
- La implementación procesa píxeles en el navegador mediante Canvas/ImageData; no sube la fotografía ni usa backend.
- Las curvas usan interpolación lineal entre cinco puntos de control; no son todavía curvas Bézier de puntos libres.
- El histograma actual muestra luminancia. Los datos RGB por canal se calculan en el motor, pero todavía no se exponen como superposición visual.
- La iteración no incluye todavía exposición, temperatura, matiz, altas luces, sombras, blancos/negros independientes ni HSL.
- Debe verificarse consumo de memoria y tiempo en fotografías de alta resolución. No autorizar producción hasta ejecutar unit tests, lint, build y pruebas manuales de edición/exportación.
