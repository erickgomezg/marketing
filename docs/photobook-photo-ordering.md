# Photobook — Reordenamiento de fotografías

**Fecha:** 2026-12-07  
**Rama:** dev  
**Alcance:** orden visual persistente en administración y portal público.

## Decisión

El orden de presentación se almacena en `photobook_photo.sort_order`. La administración envía la secuencia completa de UUID de fotografías de una sesión. El backend valida formato, duplicados y tamaño máximo; PostgreSQL valida que la secuencia sea exactamente el conjunto de fotografías activas de esa sesión y aplica las posiciones en una única operación transaccional.

La galería pública ya consulta `usp_photobook_gallery` ordenando por `sort_order, created_at`; no requiere cambios de contrato ni frontend público.

## Cambios

- Administración: arrastrar y soltar tarjetas; controles de flecha para teclado y pantallas táctiles.
- Endpoint administrativo: `PATCH /api/photobook/sessions/:sessionId/photos/order`.
- Servicio de aplicación: validación de UUID, duplicados y límite de 1000 fotografías.
- Repositorio: invoca `usp_photobook_photo_order`; no ejecuta SQL directo.
- Función almacenada: exige actor activo con rol Administrador, sesión no archivada y conjunto exacto de fotos. Bloquea escrituras concurrentes sobre la tabla durante el reordenamiento, actualiza posiciones y registra auditoría.
- Las nuevas cargas se agregan al final del orden existente.
- La interfaz revierte al orden del servidor si falla el guardado.

## Migración

Archivo aditivo: `backend/src/Infrastructure/Database/StoredProcedures/postgresql-photobook-reorder.sql`.

Requiere que la migración base Photobook ya esté aplicada. No elimina ni recrea tablas, fotografías, bucket u objetos MinIO. Reemplaza el cuerpo de `usp_photobook_photo` conservando firma, owner y ACL para que las nuevas cargas reciban `max(sort_order)+1`. Crea la función de reordenamiento y concede EXECUTE únicamente al runtime.

## Validación pendiente antes de producción

- Ejecutar pruebas unitarias de servicio y validación HTTP.
- Aplicar migración en PostgreSQL aislado y comprobar orden, rollback transaccional, sesión ajena, UUID duplicados, fotos borradas y cargas nuevas al final.
- Validar grants/owner/SECURITY DEFINER de la nueva función.
- En producción: respaldo verificado, aplicar únicamente esta migración aditiva con autorización, validar y luego desplegar backend/frontend coordinadamente.
- No ejecutar `database-init` ni `docker compose up` general.
