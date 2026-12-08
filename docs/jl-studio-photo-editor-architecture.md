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
6. **Clean Architecture:** Domain y Application no dependen de Filerobot, Fabric, Canvas ni MinIO. Los adaptadores viven en Infrastructure o en el frontend como drivers.
7. **Persistencia PostgreSQL:** el acceso de aplicación a datos se realizará exclusivamente mediante Stored Procedures agrupados por entidad y parámetro `p_accion`. Ninguna consulta SQL en controladores o casos de uso.
8. **Seguridad:** JWT de usuario y RBAC Admin/Viewer para la herramienta. La autorización sobre la imagen fuente y el destino de la versión se valida en backend; nunca se confía en IDs enviados por el navegador.
9. **Almacenamiento:** originales, previews y versiones exportadas en almacenamiento privado compatible con S3/MinIO. Credenciales nunca llegan al browser; descargas mediante endpoint autorizado o URL firmada de vida corta.
10. **Independencia de Photobook:** no se cambia el esquema, las rutas, los permisos, el bucket ni el flujo existente de Photobook durante esta fase.

## 2. Arquitectura lógica

```text
JL Studio products
  ├── Photobook
  ├── Marketing assets
  └── Future studio tools
          │
          ▼
JL Studio Photo Editor (independent application/module)
  ├── Presentation: workspace, panels, toolbar, dialogs
  ├── Application: open source, apply operation, save project, export
  ├── Domain: EditProject, EditOperation, AssetVersion, policies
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
| Presentation | UI propia JL Studio, Bootstrap 5, responsive, accesibilidad |
| Application | Casos de uso y orquestación; no conoce SDKs ni SQL |
| Domain | Proyecto, operaciones, versiones, validación de reglas |
| Editor Engine Port | Contrato neutral para cargar, transformar, serializar y exportar |
| Engine adapters | Traducción del contrato a Filerobot/Canvas/Konva u otro motor |
| API | Autenticación, autorización, validación y límites de archivos |
| PostgreSQL | Metadatos y estado mediante Stored Procedures |
| MinIO | Objetos privados; originales inmutables y derivados separados |

## 3. Evaluación del motor open source

### Candidato inicial: Filerobot Image Editor

- Licencia MIT.
- Componente React; el proyecto actual usa React 18.3.1.
- La rama 4.9.1 documenta compatibilidad React 18 con `react-konva` 18.x y `styled-components` >=5.3.5.
- Herramientas documentadas: crop, resize, rotate/flip, ajustes, filtros, anotaciones/dibujo, watermark, undo/redo y estado de diseño experimental.
- La API `onSave(imageData, designState)` permite separar exportación de estado de edición.
- Riesgo/limitación: no equivale a Photoshop completo; la gestión avanzada de capas, máscaras, selección compleja, composición y retoque profesional requiere módulos propios u otro motor.
- Decisión: adoptarlo como primer adaptador a validar en una fase técnica separada; no acoplar dominio ni persistencia a su modelo interno.

### Referencias evaluadas

- Filerobot Image Editor: https://github.com/scaleflex/filerobot-image-editor
- miniPaint: https://github.com/viliusle/miniPaint — referencia de UX/capacidades de capas; su UI standalone no es React-native.
- Fabric.js: https://github.com/fabricjs/fabric.js — alternativa de bajo nivel para composición de objetos y herramientas propias.
- Editx: https://github.com/amrelbialy/editx — candidato de observación; validar madurez y compatibilidad antes de adoptarlo.

## 4. Contratos de dominio propuestos

- `AssetReference`: producto propietario, identificador del recurso, versión origen y autorización contextual.
- `EditProject`: id, asset reference, engine-independent document state, schema version, created/updated timestamps.
- `EditOperation`: operación normalizada, parámetros validados, orden y versión de herramienta.
- `AssetVersion`: id, project id, object key, MIME, dimensions, checksum, created by, created at.
- `EditorEnginePort`: `load(source)`, `apply(operation)`, `undo()`, `redo()`, `serialize()`, `export(options)`, `dispose()`.

El estado del motor open source puede conservarse como payload de adaptador versionado, pero el dominio debe conservar también metadatos neutrales y la versión del esquema para migraciones futuras.

## 5. Persistencia propuesta (no implementada)

Funciones PostgreSQL, agrupadas por entidad y con `p_accion`:

- `usp_photo_editor_project(p_accion, ...)`: create, get, update_state, list, archive.
- `usp_photo_editor_operation(p_accion, ...)`: append, list, remove, reorder.
- `usp_photo_editor_asset_version(p_accion, ...)`: create, get, list, mark_failed, archive.

La creación de una versión debe registrar estado `pending`, subir el objeto, y confirmar `ready`; ante error, reconciliar estado y objeto huérfano. No se debe marcar como lista una versión cuyo objeto no se haya verificado.

No se crea ninguna migración ni Stored Procedure en esta POC.

## 6. Seguridad y almacenamiento

- JWT obligatorio en API privada; Admin administra y exporta; Viewer sólo consulta recursos que ya tenga autorizados.
- Revalidar el permiso de origen y destino en cada operación; no confiar en un `assetId` o `projectId` aislado.
- Validar MIME real, extensión, firma, dimensiones y tamaño. Límites configurables por producto y tipo de exportación.
- Desactivar SVG/HTML como entrada en la primera versión para reducir superficie de ataque.
- MinIO privado con service account de mínimo privilegio; no reutilizar credenciales root.
- Nombres de objetos aleatorios, sin nombre original ni datos personales.
- Antivirus/validación adicional y límites de memoria para procesamiento pesado antes de producción.
- URLs firmadas de corta duración; no registrar tokens ni URLs completas.
- La POC actual sólo usa archivos locales del navegador y no sube datos ni guarda proyectos.

## 7. Prueba de concepto 0.1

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
- Capas, máscaras, pinceles, clonado, selección avanzada ni historial persistente.
- Garantía de calidad profesional para archivos RAW, CMYK o imágenes gigantes.

La POC usa un motor Canvas temporal para probar la experiencia y el límite del módulo. No constituye la decisión de motor de producción. Filerobot se valida como adaptador en la siguiente iteración; herramientas avanzadas se construirán detrás del mismo contrato.

## 8. Fases siguientes

1. **Validación POC 0.1:** abrir, ajustar, rotar, voltear, restablecer, exportar y probar responsive.
2. **Spike Filerobot:** integrar versión estable fijada, resolver dependencias React 18, medir bundle, probar CORS, memoria, save callback y serialización; mantenerlo detrás del adapter.
3. **Dominio y API:** contratos, casos de uso, JWT/RBAC y Stored Procedures con pruebas aisladas.
4. **Proyectos no destructivos:** guardar estado, operaciones, versiones y recuperación.
5. **Herramientas propias:** capas, texto, máscaras, pinceles, clonado y composición según resultados de evaluación.
6. **Integración Photobook:** botón/acción que abre el editor con referencia autorizada y devuelve una nueva versión; sin modificar el original ni el portal público.
7. **Hardening y producción:** límites, procesamiento asíncrono, observabilidad, pruebas de seguridad, rendimiento y plan de rollback.

## 9. Criterios de aceptación antes de integrar

- El original permanece idéntico tras editar/exportar.
- Dos proyectos pueden editar el mismo original sin pisarse.
- El proyecto puede reabrirse con la misma versión de motor o una migración explícita de estado.
- Los exports se asocian a una versión y checksum.
- Admin/Viewer se aplica también en backend.
- Ninguna ruta de aplicación ejecuta SQL directo.
- El módulo puede ser consumido por Photobook sin importar componentes ni tablas internas de Photobook.
- No se despliega hasta completar pruebas y autorización expresa.

## 10. Estado y decisiones

- Arquitectura híbrida aprobada.
- Alcance independiente/reutilizable aprobado.
- POC frontend 0.1 implementada en `dev`; requiere validación local.
- No se añadieron dependencias externas en esta POC.
- No se crearon tablas, Stored Procedures ni endpoints.
- No se modificó Photobook.
- No se desplegó ni se ejecutó ninguna operación en producción.
